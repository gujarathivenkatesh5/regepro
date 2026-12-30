import { DEFAULT_ACCESS } from "./ai-hub-rules";
import { platformAiApproved, providerConnectionChanged } from "./ai-discovery-rules";
import { readAllPages } from "./complete-read";
import { BUSINESS_ID_RE } from "@/lib/business-id";
// Business owners/managers: "AI & API configuration" — own keys, own gateways (when allowed), model per feature,
// limits and usage. Manager rights are checked with the caller's session before the service-role client is used.
// Plain keys are never returned; only the last four characters.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { AI_FEATURE_IDS, KEY_STRATEGIES, ownDefaultStillUsable } from "./ai-features";
import { DEFAULT_AI_HUB_PERMISSIONS, aiHubPermissionAllowed, canManageBusinessAiKeys, canSelectAiMode, classifyAiError, featureAllowed, guessModelType, isRunnableTextGenerationModel, isTextGenerationModelType, isTransientAiFailure, modelAllowedForBusiness, providerAllowedForBusiness, type AiHubPermission } from "./ai-hub-rules";
import { isValidAiAnalyticsDateRange, type AiSummary } from "./ai-analytics";
import { applyModePolicy, effectiveStoredMode, modeBlockMessage, normalizePreferredMode, type EnabledModes } from "./ai-access-modes";
import type { CatalogProvider } from "./ai-catalog";
import type { UntypedDbClient } from "./untyped-db";

const bid = z.string().regex(BUSINESS_ID_RE);
type Ctx = { supabase: unknown; userId: string };
type Db = UntypedDbClient & { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

async function manager(context: Ctx, businessId: string, required: AiHubPermission | readonly AiHubPermission[] = "view"): Promise<Db> {
  const master = await isMasterAdmin(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as Db;
  if (master) return db;
  const { data } = await (context.supabase as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> }).rpc("can_manage_business", { _business_id: businessId });
  if (!data) throw new Error("You can't manage this business.");
  const current = await access(db, businessId);
  const needed = typeof required === "string" ? [required] : required;
  if (needed.some((permission) => !aiHubPermissionAllowed(current.hub_permissions, permission))) {
    throw new Error("This AI hub capability hasn't been enabled for this business. Request it in Settings → Access & permissions.");
  }
  return db;
}
function secret() { const s = process.env["AI_KEYS_SECRET"]; if (!s) throw new Error("Encryption secret is not set: add the AI_KEYS_SECRET backend secret in Project Settings → Secrets."); return s; }
function check<T>(r: { data: T; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data; }
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
const audit = (db: Db, ctx: Ctx, businessId: string, action: string, details: Record<string, unknown>) => db.from("audit_logs").insert({ actor_id: ctx.userId, business_id: businessId, action, details });

/** After an own key is activated or removed: when the saved default model no longer has a working own key (or none
 * was chosen), save the approved, tested model on the business's own key provider so every AI feature uses it.
 * An owner's still-working choice is never overwritten. Failures here never undo the key change. */
async function syncOwnDefaultModel(db: Db, ctx: Ctx, businessId: string): Promise<{ providerId: string; model: string } | null> {
  try {
    const { data: a, error } = await db.from<{
      business_id: string;
      allow_byok: boolean;
      default_provider: string | null;
      default_model: string | null;
      allowed_provider_ids: string[];
      allowed_model_ids: string[];
    }>("business_ai_access").select("business_id, allow_byok, default_provider, default_model, allowed_provider_ids, allowed_model_ids").eq("business_id", businessId).maybeSingle();
    if (error || !a?.allow_byok) return null;
    const { loadOwnKeys, resolveOwnKeyRoute } = await import("./ai-own-route.server");
    const keys = await loadOwnKeys(db, businessId);
    if (ownDefaultStillUsable(a.default_provider, a.default_model, keys)) return null;
    const route = await resolveOwnKeyRoute(db, businessId, a, keys);
    if (!route) return null;
    check(await db.from("business_ai_access").update({ default_provider: route.providerId, default_model: route.model, fallback_provider: route.backupProviderId, fallback_model: route.backupModel, updated_at: new Date().toISOString() }).eq("business_id", businessId));
    await audit(db, ctx, businessId, "ai_default_model.auto_selected", { providerId: route.providerId, model: route.model });
    return { providerId: route.providerId, model: route.model };
  } catch (e) {
    console.error("Own AI default sync failed", short(e));
    return null;
  }
}

async function access(db: Db, businessId: string) {
  const { data, error } = await db.from("business_ai_access").select("*").eq("business_id", businessId).maybeSingle();
  if (error) throw new Error("AI permissions could not be loaded.");
  const resolved = { ...DEFAULT_ACCESS, ...(data ?? {}) };
  // The admin's AI mode switches narrow what this business may do (own keys, admin-managed models) everywhere below.
  const { loadModePolicy } = await import("./ai-access-policy.server");
  const policy = await loadModePolicy(db, businessId);
  const approved = { ...resolved, allow_platform: platformAiApproved(resolved) };
  const normalized = { ...approved, preferred_mode: normalizePreferredMode(approved) };
  return { ...applyModePolicy(normalized, policy.enabled), modePolicy: policy.enabled } as {
    modePolicy: EnabledModes;
    ai_enabled: boolean; allow_platform: boolean; allow_byok: boolean; allow_custom_gateway: boolean; allowed_features: string[];
    allowed_provider_ids?: string[]; allowed_model_ids?: string[]; allowed_capabilities?: string[];
    monthly_request_quota: number | null; daily_request_quota: number | null; monthly_budget_usd: number | null; rate_per_minute: number;
    hub_permissions: string[]; key_strategy?: string; preferred_mode: "platform" | "byok" | "hybrid" | null;
    hybrid_order?: "own_first" | "managed_first" | null;
  };
}

/** Providers this business may use: the admin's active providers plus its own gateways. */
/** Platform providers with an address are usable with the business's own tested keys even before the admin switches
 * them on for platform keys; business gateways must be verified (active). */
async function usableProvider(db: Db, businessId: string, providerId: string) {
  const { data: p } = await db.from<import("./ai-providers.server").ProviderRow & { business_owned: boolean; business_id: string | null; active: boolean }>("ai_providers").select("*").eq("id", providerId).eq("catalogue_only", false).is("deleted_at", null).maybeSingle();
  if (!p || (p.business_owned ? p.business_id !== businessId || !p.active : false)) throw new Error("This AI provider isn't available.");
  return p;
}

async function testableProvider(db: Db, businessId: string, providerId: string) {
  const { data: p, error } = await db.from<import("./ai-providers.server").ProviderRow & { business_owned: boolean; business_id: string | null }>("ai_providers").select("*").eq("id", providerId).eq("catalogue_only", false).is("deleted_at", null).maybeSingle();
  if (error || !p || (p.business_owned && p.business_id !== businessId)) throw new Error("This AI provider isn't available for testing.");
  return p;
}

async function requireBusinessTextModel(db: Db, businessId: string, providerId: string | null, model: string, master = false) {
  if (!providerId) return;
  if (!master) {
    const a = await access(db, businessId);
    if (!providerAllowedForBusiness(a, providerId)) throw new Error("This AI provider is not allowed for your business. Request it in Settings → Access & permissions.");
    if (!modelAllowedForBusiness(a, model)) throw new Error("This AI model is not allowed for your business. Request it in Settings → Access & permissions.");
  }
  await usableProvider(db, businessId, providerId);
  const { data: row, error } = await db.from<{ id: string; provider_id: string; model_id: string; status: string; test_status: string; model_type: string }>("ai_models").select("id,provider_id,model_id,status,test_status,model_type").eq("provider_id", providerId).eq("model_id", model).maybeSingle();
  if (error || !row) throw new Error("AI model could not be loaded.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { scopedModelRows } = await import("./ai-model-runs.server");
  const [scoped] = await scopedModelRows(supabaseAdmin, [row], businessId);
  if (!scoped || !isRunnableTextGenerationModel(scoped)) {
    throw new Error("Choose a text-generation model that passed a real test and is enabled.");
  }
}

export const myBusinessAi = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId);
    const a = await access(db, data.businessId);
    const can = (permission: AiHubPermission) => master || aiHubPermissionAllowed(a.hub_permissions, permission);
    const [c, k, p, own, r, l, br] = await Promise.all([
      can("usage") ? db.from("ai_business_counters").select("month, month_requests, day, day_requests, month_cost").eq("business_id", data.businessId).maybeSingle() : Promise.resolve({ data: null }),
      can("keys")
        ? readAllPages<Record<string, unknown>>((from, to) =>
            db
              .from<Record<string, unknown>>("ai_provider_keys")
              .select("id, provider_id, label, last4, active, priority, role, weight, key_group, branch_ids, cooldown_until, last_test_ok, last_test_at, last_success_at, last_error, rotated_at")
              .eq("business_id", data.businessId)
              .eq("scope", "business")
              .order("priority")
              .order("id")
              .range(from, to),
          ).then((data) => ({ data, error: null }))
        : Promise.resolve({ data: [] }),
      can("providers") || can("keys") || can("models") || can("routes") ? db.from("ai_providers").select("id, slug, name, categories, protocol, auth_header, catalogue_only, is_custom, business_owned, active, verification, base_url, notes, docs_url, region, api_version").eq("business_owned", false).is("deleted_at", null).order("position") : Promise.resolve({ data: [] }),
      can("providers") || can("routes") ? db.from("ai_providers").select("id, name, protocol, base_url, active, verification, auth_header, timeout_ms, max_retries, default_model").eq("business_id", data.businessId).eq("business_owned", true).is("deleted_at", null) : Promise.resolve({ data: [] }),
      can("routes") ? db.from("ai_feature_routes").select("feature, provider_id, model, backup_provider_id, backup_model").eq("business_id", data.businessId) : Promise.resolve({ data: [] }),
      can("logs") ? db.from("ai_call_logs").select("id, created_at, feature, provider, model, ok, ms, input_tokens, output_tokens, est_cost, error_kind").eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
      can("keys") ? db.from("branches").select("id, name").eq("business_id", data.businessId).is("deleted_at", null).is("archived_at", null).order("name") : Promise.resolve({ data: [] }),
    ]);
    for (const result of [c, k, p, own, r, l, br]) if ("error" in result && result.error) throw new Error("AI configuration could not be loaded.");
    // Root cause of the old "only Gemini" list: it showed only providers switched on for platform keys.
    // The catalogue now lists every provider; keys can be added to any connectable one allowed for this business.
    const catalog = ((p.data ?? []) as CatalogProvider[]).filter((x) => master || providerAllowedForBusiness(a, x.id));
    const providers = [...catalog.filter((x) => !x.catalogue_only).map((x) => ({ id: x.id, name: x.name })), ...((own.data ?? []) as { id: string; name: string }[])].filter((x) => master || providerAllowedForBusiness(a, x.id));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rawModels = (can("models") || can("routes")) && providers.length ? await readAllPages((from, to) => supabaseAdmin.from("ai_models").select("id,provider_id,model_id,alias,model_type,test_status").in("provider_id", providers.map((x) => x.id)).eq("status", "enabled").order("model_id").order("id").range(from, to)) : [];
    const { scopedModelRows } = await import("./ai-model-runs.server");
    const models = await scopedModelRows(supabaseAdmin, rawModels.filter((m) => master || modelAllowedForBusiness(a, m.model_id)), data.businessId);
    const month = new Date().toISOString().slice(0, 7); const day = new Date().toISOString().slice(0, 10);
    const cc = c.data as { month: string; month_requests: number; day: string; day_requests: number; month_cost: number } | null;
    return {
      access: a,
      usedThisMonth: cc?.month === month ? cc.month_requests : 0,
      usedToday: cc?.day === day ? cc.day_requests : 0,
      spentThisMonth: cc?.month === month ? Number(cc.month_cost) : 0,
      keys: (k.data ?? []) as { id: string; provider_id: string; label: string; last4: string; active: boolean; priority: number; role: string; weight: number; key_group: string; branch_ids: string[]; cooldown_until: string | null; last_test_ok: boolean | null; last_test_at: string | null; last_success_at: string | null; last_error: string; rotated_at: string | null }[],
      providers, catalog, branches: (br.data ?? []) as { id: string; name: string }[], gateways: (own.data ?? []) as { id: string; name: string; protocol: string; base_url: string; active: boolean; verification: string; auth_header: string; timeout_ms: number; max_retries: number; default_model: string }[],
      models: (models ?? []) as { provider_id: string; model_id: string; model_type: string; test_status: string }[],
      routes: (r.data ?? []) as { feature: string; provider_id: string | null; model: string; backup_provider_id: string | null; backup_model: string }[],
      logs: (l.data ?? []) as { id: number; created_at: string; feature: string; provider: string; model: string; ok: boolean; ms: number; input_tokens: number | null; output_tokens: number | null; est_cost: number | null; error_kind: string }[],
    };
  });

export const addMyAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, providerId: z.string().uuid(), label: z.string().trim().min(1).max(80), key: z.string().trim().min(8).max(500), priority: z.number().int().min(0).max(100).default(0), role: z.enum(["primary", "backup"]).default("primary"), weight: z.number().int().min(1).max(1000).default(1), keyGroup: z.string().trim().max(80).default(""), branchIds: z.array(z.string().uuid()).max(200).default([]) }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "keys"]);
    if (!master && !canManageBusinessAiKeys(await access(db, data.businessId))) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    const p = await testableProvider(db, data.businessId, data.providerId);
    if (!master && !p.business_owned && !providerAllowedForBusiness(await access(db, data.businessId), p.id)) throw new Error("This AI provider is not allowed for your business. Request it in Settings → Access & permissions.");
    const s = secret();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { discoverSavedKey } = await import("./ai-discovery.server");
    const { saveKeyThenDiscover } = await import("./ai-key-save.server");
    const { encryptImportedAiKey } = await import("./ai-key-import.server");
    const e = await encryptImportedAiKey(data.key, s);
    const result = await saveKeyThenDiscover(async () => {
      const ins = await db.from("ai_provider_keys").insert({ provider_id: data.providerId, label: data.label, priority: data.priority, role: data.role, weight: data.weight, key_group: data.keyGroup, branch_ids: data.branchIds, scope: "business", business_id: data.businessId, active: false, last_test_ok: null, discovery_status: "pending", ...e }).select("id").single();
      if (ins.error || !ins.data) throw new Error(/duplicate key|fingerprint/i.test(ins.error?.message ?? "") ? "This exact key is already saved for this provider." : /branch/i.test(ins.error?.message ?? "") ? "Choose branches that belong to this business." : "The key couldn't be saved.");
      return ins.data as { id: string };
    }, (saved) => discoverSavedKey(supabaseAdmin, saved.id, data.businessId));
    await audit(db, context, data.businessId, "ai_key.business_add", { provider: p.name, last4: e.last4 });
    let verifiedModel: string | null = null;
    let autoModel: Awaited<ReturnType<typeof syncOwnDefaultModel>> = null;
    if (result.discovery.ok) {
      verifiedModel = await checkOwnModel(db, data.businessId, result.saved.id, data.providerId);
      autoModel = await syncOwnDefaultModel(db, context, data.businessId);
    }
    return {
      ok: true,
      discoveryUnsupported: !result.discovery.ok,
      discoveryError: result.discovery.ok ? "" : `Key saved inactive. ${result.discovery.error}`,
      verifiedModel,
      autoModel,
    };
  });

/** After a key connects, run one real model check on it so AI features can use it straight away. Never throws. */
async function checkOwnModel(db: Db, businessId: string, keyId: string | null | undefined, providerId: string): Promise<string | null> {
  if (!keyId) return null;
  try {
    const { verifyOneOwnModel } = await import("./ai-own-route.server");
    return await verifyOneOwnModel(db, businessId, keyId, providerId, await access(db, businessId));
  } catch (e) { console.error("Own key model check failed", { businessId, providerId, error: short(e) }); return null; }
}

const keyRef = z.object({ businessId: bid, keyId: z.string().uuid() });

export const testMyAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => keyRef.parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "keys"]);
    if (!master && !canManageBusinessAiKeys(await access(db, data.businessId))) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    const k = check(await db.from("ai_provider_keys").select("provider_id, ciphertext, iv").eq("id", data.keyId).eq("business_id", data.businessId).single()) as { provider_id: string; ciphertext: string; iv: string };
    const p = await testableProvider(db, data.businessId, k.provider_id);
    const { decryptSecret } = await import("./ai-crypto"); const { providerModels } = await import("./ai-providers.server");
    const now = new Date().toISOString();
    try {
      const models = await providerModels(p, await decryptSecret(k.ciphertext, k.iv, secret()));
      check(await db.from("ai_provider_keys").update({ last_test_ok: true, last_test_at: now, last_success_at: now, last_error: "", active: true, discovery_status: "ok", discovery_error: null, last_discovered_at: now, discovered_model_count: models.length }).eq("id", data.keyId).eq("business_id", data.businessId));
      if (p.business_owned) check(await db.from("ai_providers").update({ active: true, verification: "verified", last_verified_at: now }).eq("id", p.id).eq("business_id", data.businessId));
      // Gateways owned by the business: newly seen models wait for admin approval.
      const { saveDiscoveredModels } = await import("./ai-discovery.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await saveDiscoveredModels(supabaseAdmin, p.id, models);
      check(await db.from("ai_provider_keys").update({ discovery_status: "ok", last_discovered_at: now, discovered_model_count: models.length, discovery_error: null }).eq("id", data.keyId).eq("business_id", data.businessId));
      // A connection test only lists models; make sure one model really answers on this key so AI features can run.
      const verifiedModel = await checkOwnModel(db, data.businessId, data.keyId, k.provider_id);
      return { ok: true, error: "", verifiedModel, autoModel: await syncOwnDefaultModel(db, context, data.businessId) };
    } catch (e) {
      const message = short(e);
      if (/discovery unsupported/i.test(message)) {
        const note = "This endpoint doesn't list models. Add a model ID in the Model Library, then test it.";
        check(await db.from("ai_provider_keys").update({ discovery_status: "unsupported", last_discovered_at: now, discovery_error: note }).eq("id", data.keyId).eq("business_id", data.businessId));
      return { ok: false, unsupported: true, error: note, autoModel: null };
      }
      if (isTransientAiFailure(classifyAiError(message))) {
        check(await db.from("ai_provider_keys").update({ discovery_status: "failed", last_discovered_at: now, discovery_error: message }).eq("id", data.keyId).eq("business_id", data.businessId));
        return { ok: false, transient: true, error: message, autoModel: null };
      }
      check(await db.from("ai_provider_keys").update({ last_test_ok: false, last_test_at: now, last_error: message, active: false, discovery_status: "failed", last_discovered_at: now, discovery_error: message }).eq("id", data.keyId).eq("business_id", data.businessId));
      if (p.business_owned) {
        const rem = await db.from("ai_provider_keys").select("id").eq("provider_id", p.id).eq("business_id", data.businessId).eq("scope", "business").eq("active", true).eq("last_test_ok", true).limit(1).maybeSingle();
        if (!rem.error && !rem.data) await db.from("ai_providers").update({ active: false, verification: "failed", last_verified_at: now }).eq("id", p.id).eq("business_id", data.businessId);
      }
      await syncOwnDefaultModel(db, context, data.businessId);
      return { ok: false, error: message, autoModel: null };
    }
  });

export const updateMyAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => keyRef.extend({ label: z.string().trim().min(1).max(80).optional(), weight: z.number().int().min(1).max(1000).optional(), key_group: z.string().trim().max(80).optional(), active: z.boolean().optional(), priority: z.number().int().min(0).max(100).optional(), role: z.enum(["primary", "backup"]).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "keys"]);
    if (!master && !canManageBusinessAiKeys(await access(db, data.businessId))) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    const { businessId, keyId, ...v } = data;
    if (v.active === true) {
      const key = check(await db.from("ai_provider_keys").select("last_test_ok").eq("id", keyId).eq("business_id", businessId).single()) as { last_test_ok: boolean | null };
      if (key.last_test_ok !== true) throw new Error("Test this key successfully before enabling it.");
    }
    check(await db.from("ai_provider_keys").update(v).eq("id", keyId).eq("business_id", businessId).eq("scope", "business"));
    await audit(db, context, businessId, "ai_key.business_update", v);
    return { ok: true, autoModel: v.active === undefined ? null : await syncOwnDefaultModel(db, context, businessId) };
  });

export const rotateMyAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => keyRef.extend({ key: z.string().trim().min(8).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "keys"]);
    if (!master && !canManageBusinessAiKeys(await access(db, data.businessId))) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    const k = check(await db.from("ai_provider_keys").select("provider_id").eq("id", data.keyId).eq("business_id", data.businessId).single()) as { provider_id: string };
    const p = await testableProvider(db, data.businessId, k.provider_id);
    if (!master && !providerAllowedForBusiness(await access(db, data.businessId), p.id)) throw new Error("This provider isn't allowed for your business.");
    const { discoverSavedKey } = await import("./ai-discovery.server");
    const { saveKeyThenDiscover } = await import("./ai-key-save.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { encryptImportedAiKey } = await import("./ai-key-import.server");
    const e = await encryptImportedAiKey(data.key, secret());
    const now = new Date().toISOString();
    const result = await saveKeyThenDiscover(async () => {
      check(await db.from("ai_provider_keys").update({ ...e, rotated_at: now, last_test_ok: null, last_test_at: null, last_success_at: null, last_error: "", active: false, discovery_status: "pending", discovery_error: null, last_discovered_at: null, discovered_model_count: 0 }).eq("id", data.keyId).eq("business_id", data.businessId).eq("scope", "business").select("id").single());
      check(await db.from("ai_model_key_tests").delete().eq("key_id", data.keyId).eq("business_id", data.businessId).eq("scope", "business"));
      return { id: data.keyId };
    }, (saved) => discoverSavedKey(supabaseAdmin, saved.id, data.businessId));
    await audit(db, context, data.businessId, "ai_key.business_rotate", { last4: e.last4 });
    let verifiedModel: string | null = null;
    if (result.discovery.ok) {
      verifiedModel = await checkOwnModel(db, data.businessId, data.keyId, k.provider_id);
    }
    return { ok: true, discoveryUnsupported: !result.discovery.ok, discoveryError: result.discovery.ok ? "" : `Key replaced and inactive. ${result.discovery.error}`, verifiedModel, autoModel: await syncOwnDefaultModel(db, context, data.businessId) };
  });

export const removeMyAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => keyRef.parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "keys"]);
    if (!master && !canManageBusinessAiKeys(await access(db, data.businessId))) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { deleteAiKeySafely } = await import("./ai-provider-delete.server");
    await deleteAiKeySafely(supabaseAdmin as unknown as import("./untyped-db").UntypedDbClient, data.keyId, { kind: "business", businessId: data.businessId });
    await audit(db, context, data.businessId, "ai_key.business_remove", {});
    await syncOwnDefaultModel(db, context, data.businessId);
    return { ok: true };
  });

export const saveMyGateway = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid().optional(), name: z.string().trim().min(1).max(80), protocol: z.enum(["openai", "anthropic", "gemini", "custom"]), base_url: z.string().url().max(300), active: z.boolean(), auth_header: z.enum(["bearer", "x-api-key", "api-key", "none"]).optional(), timeout_ms: z.number().int().min(2000).max(120000).optional(), max_retries: z.number().int().min(0).max(3).optional(), default_model: z.string().max(160).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "providers"]);
    if (!master && !(await access(db, data.businessId)).allow_custom_gateway) throw new Error("Custom gateways aren't switched on for this business. Request it in Settings → Access & permissions.");
    const { safeEndpoint } = await import("./ai-hub-rules");
    const safe = safeEndpoint(data.base_url); if (!safe.ok) throw new Error(safe.reason);
    const { endpointProblem } = await import("./ai/provider-registry");
    const mismatch = endpointProblem(data.protocol, data.base_url); if (mismatch) throw new Error(mismatch);
    let configChanged = false;
    let existing: Record<string, unknown> | null = null;
    if (data.id) {
      existing = check(await db.from("ai_providers").select("protocol,base_url,auth_header,timeout_ms,max_retries,default_model,active,verification").eq("id", data.id).eq("business_id", data.businessId).eq("business_owned", true).maybeSingle()) as Record<string, unknown> | null;
      if (!existing) throw new Error("This gateway isn't available for your business.");
      configChanged = providerConnectionChanged(existing, data as unknown as Record<string, unknown>);
    }
    const { businessId, id, ...v } = data;
    const preserve = Boolean(id && existing && !configChanged);
    const row = {
      ...v,
      active: preserve ? Boolean(existing?.["active"]) && data.active : false,
      verification: preserve ? String(existing?.["verification"] ?? "unverified") : "unverified",
      business_id: businessId,
      business_owned: true,
      is_custom: true,
      catalogue_only: false,
    };
    check(id ? await db.from("ai_providers").update({ ...row, updated_at: new Date().toISOString() }).eq("id", id).eq("business_id", businessId).eq("business_owned", true) : await db.from("ai_providers").insert(row));
    if (id && configChanged) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { invalidateProviderVerification } = await import("./ai-discovery.server");
      await invalidateProviderVerification(supabaseAdmin, id, businessId);
    }
    await audit(db, context, businessId, "ai_gateway.save", { name: v.name });
    return { ok: true };
  });

export const deleteMyGateway = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await manager(context, data.businessId, ["view", "providers"]);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { deleteAiProviderSafely } = await import("./ai-provider-delete.server");
    await deleteAiProviderSafely(supabaseAdmin as unknown as import("./untyped-db").UntypedDbClient, data.id, data.businessId);
    await audit(db, context, data.businessId, "ai_gateway.delete", {});
    return { ok: true };
  });

export const saveMyGatewayActive = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid(), active: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "providers"]);
    if (!master && !(await access(db, data.businessId)).allow_custom_gateway) {
      throw new Error("Custom gateways aren't switched on for this business. Request it in Settings → Access & permissions.");
    }
    const gw = check(await db.from("ai_providers").select("id, verification").eq("id", data.id).eq("business_id", data.businessId).eq("business_owned", true).is("deleted_at", null).maybeSingle()) as { id: string; verification: string | null } | null;
    if (!gw) throw new Error("This gateway isn't available for your business.");
    if (data.active && gw.verification !== "verified") {
      const okKey = await db.from("ai_provider_keys").select("id").eq("provider_id", gw.id).eq("business_id", data.businessId).eq("scope", "business").eq("active", true).eq("last_test_ok", true).limit(1).maybeSingle();
      if (okKey.error || !okKey.data) throw new Error("Test a key or model on this gateway before enabling it.");
    }
    check(await db.from("ai_providers").update({ active: data.active, updated_at: new Date().toISOString() }).eq("id", data.id).eq("business_id", data.businessId).eq("business_owned", true));
    await audit(db, context, data.businessId, "ai_gateway.toggle", { id: data.id, active: data.active });
    return { ok: true };
  });

/** Model per feature for this business's own keys; only admin-approved models are accepted. */
export const saveMyFeatureRoute = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, feature: z.enum(AI_FEATURE_IDS), providerId: z.string().uuid().nullable(), model: z.string().max(160), backupProviderId: z.string().uuid().nullable(), backupModel: z.string().max(160) }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "routes"]);
    const currentAccess = await access(db, data.businessId);
    if (!master && !canManageBusinessAiKeys(currentAccess)) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    if (!master && !featureAllowed(currentAccess, data.feature)) throw new Error("This AI feature isn't included for this business. See Settings → Access & permissions for why.");
    for (const [pid, m] of [[data.providerId, data.model], [data.backupProviderId, data.backupModel]] as const) {
      if (!pid) continue;
      await requireBusinessTextModel(db, data.businessId, pid, m, master);
    }
    check(await db.rpc("save_ai_feature_route", { _business: data.businessId, _feature: data.feature, _provider: data.providerId, _model: data.model, _backup: data.backupProviderId, _backup_model: data.backupModel }));
    await audit(db, context, data.businessId, "ai_route.business_update", { feature: data.feature });
    return { ok: true };
  });

/** Owner's own daily limit and monthly budget (the admin's monthly request quota stays as the upper bound). */
export const saveMyAiLimits = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, daily: z.number().int().min(0).max(1_000_000).nullable(), budget: z.number().min(0).max(1_000_000).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await manager(context, data.businessId, ["view", "limits"]);
    const v = { daily_request_quota: data.daily, monthly_budget_usd: data.budget, updated_at: new Date().toISOString() };
    const ex = await db.from("business_ai_access").select("business_id").eq("business_id", data.businessId).maybeSingle();
    check(ex.data ? await db.from("business_ai_access").update(v).eq("business_id", data.businessId) : await db.from("business_ai_access").insert({ business_id: data.businessId, ...v }));
    await audit(db, context, data.businessId, "ai_limits.business_update", { daily: data.daily, budget: data.budget });
    return { ok: true };
  });

export const saveMyAiStrategy = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, strategy: z.enum(KEY_STRATEGIES) }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "keys", "routes"]);
    if (!master && !canManageBusinessAiKeys(await access(db, data.businessId))) throw new Error("Missing permission: own AI API keys aren't enabled for this business. Request it in Settings → Access & permissions.");
    const existing = check(await db.from("business_ai_access").select("business_id").eq("business_id", data.businessId).maybeSingle()) as { business_id: string } | null;
    const patch = { key_strategy: data.strategy, updated_at: new Date().toISOString() };
    check(existing
      ? await db.from("business_ai_access").update(patch).eq("business_id", data.businessId)
      : await db.from("business_ai_access").insert({ business_id: data.businessId, ...patch }));
    await audit(db, context, data.businessId, "ai_strategy.business_update", { strategy: data.strategy });
    return { ok: true };
  });

export const saveMyAiMode = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, mode: z.enum(["platform", "byok", "hybrid"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await manager(context, data.businessId, ["view", "routes"]);
    const current = await access(db, data.businessId);
    const policyBlock = modeBlockMessage(data.mode, current.modePolicy);
    if (policyBlock) throw new Error(policyBlock);
    if (!canSelectAiMode(data.mode, current)) {
      throw new Error("Your administrator hasn't enabled that AI mode for this business. Request it in Settings → Access & permissions.");
    }
    const existing = check(await db.from("business_ai_access").select("business_id").eq("business_id", data.businessId).maybeSingle()) as { business_id: string } | null;
    const write = existing
      ? await db.from("business_ai_access").update({ preferred_mode: data.mode, updated_at: new Date().toISOString() }).eq("business_id", data.businessId)
      : await db.from("business_ai_access").insert({ business_id: data.businessId, preferred_mode: data.mode });
    check(write);
    await audit(db, context, data.businessId, "ai_mode.business_update", { mode: data.mode });
    return { ok: true };
  });

export const saveMyDefaultModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, providerId: z.string().uuid().nullable(), model: z.string().trim().max(160) }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "routes"]);
    if (data.providerId) await requireBusinessTextModel(db, data.businessId, data.providerId, data.model, master);
    const existing = check(await db.from("business_ai_access").select("business_id").eq("business_id", data.businessId).maybeSingle()) as { business_id: string } | null;
    const patch = { default_provider: data.providerId, default_model: data.providerId ? data.model : "", updated_at: new Date().toISOString() };
    check(existing
      ? await db.from("business_ai_access").update(patch).eq("business_id", data.businessId)
      : await db.from("business_ai_access").insert({ business_id: data.businessId, ...patch }));
    await audit(db, context, data.businessId, "ai_default_model.business_update", { providerId: data.providerId, model: data.model });
    return { ok: true };
  });

/** Business AI overview — same layout as the admin hub, only this business's requests. */
export const myAiOverview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), provider: z.string().trim().max(120).default(""), model: z.string().trim().max(160).default(""), feature: z.string().trim().max(40).default(""), status: z.enum(["all", "success", "failed"]).default("all") }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await manager(context, data.businessId, ["view", "usage"]);
    if (!isValidAiAnalyticsDateRange(data.from, data.to)) throw new Error("Choose a valid date range of up to 366 days.");
    const [summaryResult, st] = await Promise.all([
      db.rpc("ai_usage_summary", { _from_date: data.from, _to_date: data.to, _provider: data.provider || null, _model: data.model || null, _business_id: data.businessId, _feature: data.feature || null, _ok: data.status === "all" ? null : data.status === "success" }),
      db.from<{ platform_fallback_enabled: boolean | null }>("ai_platform_settings").select("platform_fallback_enabled").eq("id", 1).maybeSingle(),
    ]);
    if (summaryResult.error || st.error || !summaryResult.data) throw new Error("AI usage could not be loaded.");
    const a = await access(db, data.businessId);
    const mode = effectiveStoredMode(a);
    const summary = summaryResult.data as AiSummary;
    return { summary: { ...summary, byBusiness: [] }, platformBackup: !!(st.data?.platform_fallback_enabled ?? true) && mode === "hybrid" && a.allow_platform };
  });

/** Every model (except rejected/off) for providers this business has a key for, with its verification state. */
export const myAiModels = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "models", "keys"]);
    const current = await access(db, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const keys = await readAllPages((from, to) => supabaseAdmin.from("ai_provider_keys").select("id,provider_id,label,active,last_test_ok").eq("business_id", data.businessId).eq("scope", "business").order("id").range(from, to));
    const pids = [...new Set(keys.map((k) => k.provider_id))].filter((id) => master || providerAllowedForBusiness(current, id));
    const rows = pids.length ? await readAllPages((from, to) => supabaseAdmin.from("ai_models").select("id,provider_id,model_id,model_type,status,test_status,test_error,last_tested_at,capabilities,context_window,max_output,price_in_per_m,price_out_per_m").in("provider_id", pids).in("status", ["enabled", "pending", "discovered"]).order("model_id").order("id").range(from, to)) : [];
    const { scopedModelRows } = await import("./ai-model-runs.server");
    const models = await scopedModelRows(supabaseAdmin, rows.filter((m) => master || modelAllowedForBusiness(current, m.model_id)), data.businessId);
    return { keys: keys.filter((k) => pids.includes(k.provider_id)), models };
  });

/** Reads the model list from the provider with this business's own key; new models start as "Pending verification". */
export const discoverMyModels = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, keyId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "models", "keys"]);
    if (!master && !canManageBusinessAiKeys(await access(db, data.businessId))) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { discoverSavedKey } = await import("./ai-discovery.server");
    const result = await discoverSavedKey(supabaseAdmin, data.keyId, data.businessId);
    if (!result.ok && /discovery unsupported/i.test(result.error)) return { found: 0, added: 0, unavailable: 0, unsupported: true, error: "This endpoint doesn't list models. Add a model ID in the Model Library, then test it." };
    if (!result.ok) throw new Error(result.error);
    await audit(db, context, data.businessId, "ai.models_discovered", { found: result.models, unavailable: result.unavailable });
    return { found: result.models, added: result.models, unavailable: result.unavailable };
  });

/** Adds a text model ID for a saved business key when its provider does not offer model discovery. */
export const addMyAiModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, providerId: z.string().uuid(), modelId: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9._:/+-]*$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "models", "keys"]);
    const current = await access(db, data.businessId);
    if (!master && !canManageBusinessAiKeys(current)) throw new Error("Own AI keys aren't enabled for this business.");
    if (!master && (!providerAllowedForBusiness(current, data.providerId) || !modelAllowedForBusiness(current, data.modelId))) throw new Error("This provider or model isn't allowed for your business.");
    const provider = await testableProvider(db, data.businessId, data.providerId);
    if (!provider.business_owned || provider.business_id !== data.businessId) throw new Error("Models for shared providers are added by the platform admin. Add your own provider to add custom models.");
    if (!isTextGenerationModelType(guessModelType(data.modelId))) throw new Error("Only text-generation models can be tested here.");
    const key = await db.from("ai_provider_keys").select("id").eq("provider_id", provider.id).eq("business_id", data.businessId).eq("scope", "business").limit(1).maybeSingle();
    if (key.error || !key.data) throw new Error("Save a key for this provider first.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    check(await supabaseAdmin.from("ai_models").upsert({ provider_id: provider.id, model_id: data.modelId, manual: true, model_type: guessModelType(data.modelId), status: "pending", test_status: "untested" }, { onConflict: "provider_id,model_id", ignoreDuplicates: true }));
    await audit(db, context, data.businessId, "ai.model_added_manually", { provider: provider.id, model: data.modelId });
    return { ok: true };
  });

/** Request history for this business: provider, model, own key or backup, tokens, cost, errors. */
export const myAiLogs = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), status: z.enum(["all", "success", "failed"]).default("all"), feature: z.string().max(40).default(""), provider: z.string().max(120).default(""), model: z.string().max(160).default(""), page: z.number().int().min(0).max(200_000).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await manager(context, data.businessId, ["view", "logs"]);
    if (!isValidAiAnalyticsDateRange(data.from, data.to)) throw new Error("Choose a valid date range of up to 366 days.");
    const from = new Date(`${data.from}T00:00:00.000Z`).toISOString();
    const to = new Date(Date.parse(`${data.to}T00:00:00.000Z`) + 86_400_000).toISOString();
    let q = db.from("ai_call_logs").select("id, created_at, provider, model, feature, task, ok, est_cost, input_tokens, output_tokens, error_kind, is_test, source, fallback, fallback_reason, ms", { count: "exact" })
      .eq("business_id", data.businessId).gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false }).range(data.page * 50, data.page * 50 + 49);
    if (data.status !== "all") q = q.eq("ok", data.status === "success");
    if (data.feature) q = q.eq("feature", data.feature);
    if (data.provider) q = q.eq("provider", data.provider);
    if (data.model) q = q.eq("model", data.model);
    const { data: rows, error, count } = await q;
    if (error) throw new Error("AI request history could not be loaded.");
    return { rows: (rows ?? []) as { id: string; created_at: string; provider: string | null; model: string | null; feature: string | null; task: string | null; ok: boolean; est_cost: number | null; input_tokens: number | null; output_tokens: number | null; error_kind: string | null; is_test: boolean; source: string | null; fallback: boolean | null; fallback_reason: string | null; ms: number | null }[], total: count ?? 0 };
  });

/** Real test of one approved model with one of this business's own keys. */
export const testMyModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, modelId: z.string().uuid(), keyId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "models", "keys"]);
    const current = await access(db, data.businessId);
    if (!master && !canManageBusinessAiKeys(current)) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    const { data: m } = await db.from<{ status: string; model_type: string; provider_id: string; model_id: string }>("ai_models").select("status, model_type, provider_id, model_id").eq("id", data.modelId).maybeSingle();
    if (!m || m.status === "rejected" || m.status === "disabled" || !isTextGenerationModelType(m.model_type)) throw new Error("Choose an enabled text-generation model.");
    if (!master && (!providerAllowedForBusiness(current, m.provider_id) || !modelAllowedForBusiness(current, m.model_id))) throw new Error("This provider or model isn't allowed for your business.");
    const { runModelTest } = await import("./ai-model-test.server");
    const r = await runModelTest(db, data.modelId, data.keyId, { businessId: data.businessId, scope: "business" });
    await audit(db, context, data.businessId, "ai.model_tested", { model: r.model, ok: r.ok });
    return r;
  });

/** Complete resumable test run; every step rechecks manager and AI capabilities. */
export const testAndAllotMyModels = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, runId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "models", "keys", "routes"]);
    const current = await access(db, data.businessId);
    if (!master && !canManageBusinessAiKeys(current)) throw new Error("Own AI API keys are not enabled for this business.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { startModelRun, stepModelRun } = await import("./ai-model-runs.server");
    return data.runId ? stepModelRun(supabaseAdmin, context.userId, data.businessId, data.runId, current) : startModelRun(supabaseAdmin, context.userId, data.businessId, current);
  });

const importJobColumns = "id, business_id, created_by, provider_id, source_file_name, status, expected_count, next_offset, imported_count, duplicate_count, failed_count, errors, fingerprints_ready, created_at, updated_at, completed_at";
function importProgress(job: Record<string, unknown>) {
  return {
    id: String(job["id"]), status: String(job["status"]), expectedCount: Number(job["expected_count"]), nextOffset: Number(job["next_offset"]),
    importedCount: Number(job["imported_count"]), duplicateCount: Number(job["duplicate_count"]), failedCount: Number(job["failed_count"]),
    errors: Array.isArray(job["errors"]) ? (job["errors"] as string[]).slice(0, 20) : [], sourceFileName: String(job["source_file_name"] ?? ""),
  };
}

/** Starts a resumable import job; key values are sent only in subsequent short-lived chunks. */
export const startMyAiKeyImport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, providerId: z.string().uuid(), expectedCount: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), fileName: z.string().trim().max(160).default("") }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "keys", "bulk_import"]);
    const a = await access(db, data.businessId);
    if (!master && !canManageBusinessAiKeys(a)) throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    const provider = await usableProvider(db, data.businessId, data.providerId);
    const sourceFileName = data.fileName.replace(/[^A-Za-z0-9_. -]/g, "_").slice(0, 120);
    const { data: job, error } = await db.from("ai_key_import_jobs").insert({
      business_id: data.businessId, created_by: context.userId, provider_id: data.providerId,
      expected_count: data.expectedCount, source_file_name: sourceFileName,
    }).select(importJobColumns).single();
    if (error || !job) throw new Error("The import couldn't be started.");
    await audit(db, context, data.businessId, "ai_key.bulk_import_started", { provider: provider.name, count: data.expectedCount });
    return importProgress(job as Record<string, unknown>);
  });

/** Processes at most 50 keys per request. Retrying an already processed offset is safe and returns progress only. */
export const processMyAiKeyImportChunk = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    businessId: bid, jobId: z.string().uuid(), offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    items: z.array(z.object({ label: z.string().trim().max(80).default(""), key: z.string().trim().min(8).max(500) })).min(1).max(50),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await manager(context, data.businessId, ["view", "keys", "bulk_import"]);
    const { data: row } = await db.from("ai_key_import_jobs").select(importJobColumns).eq("id", data.jobId).eq("business_id", data.businessId).eq("created_by", context.userId).maybeSingle();
    if (!row) throw new Error("This import isn't available to your account.");
    const job = row as Record<string, unknown>;
    if (job["status"] !== "processing") return importProgress(job);
    if (!master && !canManageBusinessAiKeys(await access(db, data.businessId))) throw new Error("Your administrator has disabled API key management; this import is paused.");
    await usableProvider(db, data.businessId, String(job["provider_id"]));
    const nextOffset = Number(job["next_offset"]);
    if (data.offset < nextOffset) return importProgress(job);
    if (data.offset !== nextOffset) throw new Error("Continue this import from its current progress.");
    if (data.offset + data.items.length > Number(job["expected_count"])) throw new Error("The import batch is larger than the file preview.");

    const encryptionSecret = secret();
    const { decryptSecret, encryptSecret } = await import("./ai-crypto");
    const { fingerprintAiKey } = await import("./ai-key-import.server");
    const fingerprints = new Set<string>();
    if (!job["fingerprints_ready"]) {
      let page = 0;
      while (true) {
        const { data: existing, error } = await db.from("ai_provider_keys").select("id, ciphertext, iv, fingerprint")
          .eq("business_id", data.businessId).eq("provider_id", job["provider_id"]).eq("scope", "business")
          .order("created_at", { ascending: true }).range(page * 500, page * 500 + 499);
        if (error) throw new Error("Existing keys couldn't be checked; the import was paused safely.");
        const rows = (existing ?? []) as { id: string; ciphertext: string; iv: string; fingerprint: string | null }[];
        for (let i = 0; i < rows.length; i += 10) {
          await Promise.all(rows.slice(i, i + 10).map(async (existingKey) => {
            let fingerprint = existingKey.fingerprint;
            if (!fingerprint) {
              try { fingerprint = await fingerprintAiKey(await decryptSecret(existingKey.ciphertext, existingKey.iv, encryptionSecret), encryptionSecret); }
              catch { throw new Error("Existing keys couldn't be checked with the current encryption secret; no imported keys were changed."); }
              const { error: updateError } = await db.from("ai_provider_keys").update({ fingerprint }).eq("id", existingKey.id);
              if (updateError && updateError.code !== "23505") throw new Error("Existing key fingerprints couldn't be saved; the import was paused safely.");
            }
            fingerprints.add(fingerprint);
          }));
        }
        if (rows.length < 500) break;
        page += 1;
      }
      const { error: readyError } = await db.from("ai_key_import_jobs").update({ fingerprints_ready: true, updated_at: new Date().toISOString() }).eq("id", data.jobId).eq("created_by", context.userId);
      if (readyError) throw new Error("The import couldn't save its progress.");
    } else {
      let page = 0;
      while (true) {
        const { data: existing, error } = await db.from("ai_provider_keys").select("fingerprint")
          .eq("business_id", data.businessId).eq("provider_id", job["provider_id"]).eq("scope", "business").not("fingerprint", "is", null)
          .order("created_at", { ascending: true }).range(page * 500, page * 500 + 499);
        if (error) throw new Error("Existing keys couldn't be checked; the import was paused safely.");
        const rows = (existing ?? []) as { fingerprint: string | null }[];
        for (const key of rows) if (key.fingerprint) fingerprints.add(key.fingerprint);
        if (rows.length < 500) break;
        page += 1;
      }
    }

    let imported = 0; let duplicates = 0; let failed = 0;
    const addedErrors: string[] = [];
    // Compute HMAC fingerprints first so duplicate detection stays exact even with parallel encryption/inserts.
    const prepared: Array<{ index: number; item: { label: string; key: string }; fingerprint: string }> = [];
    for (let index = 0; index < data.items.length; index += 1) {
      const item = data.items[index];
      if (!item) continue;
      try {
        const fingerprint = await fingerprintAiKey(item.key, encryptionSecret);
        if (fingerprints.has(fingerprint)) { duplicates += 1; continue; }
        fingerprints.add(fingerprint);
        prepared.push({ index, item, fingerprint });
      } catch {
        failed += 1;
        if (addedErrors.length < 20) addedErrors.push(`Row ${data.offset + index + 1}: the key couldn't be processed.`);
      }
    }
    for (let i = 0; i < prepared.length; i += 10) {
      await Promise.all(prepared.slice(i, i + 10).map(async ({ index, item, fingerprint }) => {
        try {
          const encrypted = await encryptSecret(item.key, encryptionSecret);
          const { error } = await db.from("ai_provider_keys").insert({
            provider_id: job["provider_id"], business_id: data.businessId, scope: "business",
            label: item.label || `Imported key ${data.offset + index + 1}`, priority: 0, role: "primary",
            active: false, last_test_ok: false, ...encrypted, fingerprint,
          });
          if (error?.code === "23505") duplicates += 1;
          else if (error) { failed += 1; if (addedErrors.length < 20) addedErrors.push(`Row ${data.offset + index + 1}: the key couldn't be saved.`); }
          else imported += 1;
        } catch {
          failed += 1;
          if (addedErrors.length < 20) addedErrors.push(`Row ${data.offset + index + 1}: the key couldn't be processed.`);
        }
      }));
    }

    const offset = data.offset + data.items.length;
    const importedCount = Number(job["imported_count"]) + imported;
    const duplicateCount = Number(job["duplicate_count"]) + duplicates;
    const failedCount = Number(job["failed_count"]) + failed;
    const done = offset >= Number(job["expected_count"]);
    const status = done ? (failedCount === Number(job["expected_count"]) ? "failed" : failedCount > 0 ? "partial" : "completed") : "processing";
    const priorErrors = Array.isArray(job["errors"]) ? (job["errors"] as string[]) : [];
    const errors = [...priorErrors, ...addedErrors].slice(0, 20);
    const { data: updated, error: updateError } = await db.from("ai_key_import_jobs").update({
      next_offset: offset, imported_count: importedCount, duplicate_count: duplicateCount, failed_count: failedCount,
      errors, status, updated_at: new Date().toISOString(), ...(done ? { completed_at: new Date().toISOString() } : {}),
    }).eq("id", data.jobId).eq("created_by", context.userId).eq("next_offset", nextOffset).select(importJobColumns).single();
    if (updateError || !updated) throw new Error("The import batch was saved, but progress couldn't be updated. Retry this batch to continue safely.");
    if (done) await audit(db, context, data.businessId, "ai_key.bulk_import_completed", { imported: importedCount, duplicates: duplicateCount, failed: failedCount });
    return importProgress(updated as Record<string, unknown>);
  });

export const myAiKeyImportHistory = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await manager(context, data.businessId, ["view", "keys", "bulk_import"]);
    const { data: jobs, error } = await db.from("ai_key_import_jobs").select(importJobColumns).eq("business_id", data.businessId).eq("created_by", context.userId).order("created_at", { ascending: false }).limit(20);
    if (error) throw new Error("Import history couldn't be loaded.");
    return (jobs ?? []).map((job: Record<string, unknown>) => importProgress(job));
  });
