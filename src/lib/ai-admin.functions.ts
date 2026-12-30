import { readAllPages } from "./complete-read";
import { BUSINESS_ID_RE } from "@/lib/business-id";
// Master Admin: outside AI providers, encrypted keys, model discovery and per-task routing.
// Admin role is checked with the caller's session before the service-role client is loaded.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { AI_FEATURE_IDS, KEY_STRATEGIES } from "./ai-features";
import { AI_MODEL_TYPES, canSelectAiMode, classifyAiError, hasVerifiedActiveKey, isRunnableTextGenerationModel, isSecretHeaderName, isTransientAiFailure, redactErrorText, redactSecretHeaders, stripSecretHeaders, AI_HUB_PERMISSION_IDS, DEFAULT_AI_HUB_PERMISSIONS } from "./ai-hub-rules";
import { platformAiApproved, providerConnectionChanged } from "./ai-discovery-rules";
import { isValidAiAnalyticsDateRange, type AiSummary } from "./ai-analytics";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import type { UntypedDbClient } from "./untyped-db";

type Ctx = { supabase: unknown; userId: string };
type AdminDb = UntypedDbClient & { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
async function admin(context: Ctx): Promise<AdminDb> {
  // Main admin, or a platform admin whose role includes "Manage AI providers".
  if (!(await hasPlatformPermOrMaster(context, "ai.manage"))) throw new Error("Only an admin with AI access can do this.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as AdminDb;
}
/** AI request history is readable with "Manage AI providers" or the narrower "View AI logs" / "Delete eligible AI logs". */
async function logViewer(context: Ctx): Promise<AdminDb> {
  if (!(await hasPlatformPermOrMaster(context, ["ai.manage", "ai_logs.view", "ai_logs.delete"]))) throw new Error('You need the "View AI logs" permission.');
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as AdminDb;
}
type Cell = string | number | boolean | null;
export type AdminRec = Record<string, Cell>;
function secret() { const s = process.env["AI_KEYS_SECRET"]; if (!s) throw new Error("Encryption secret is not set: add the AI_KEYS_SECRET backend secret in Project Settings → Secrets."); return s; }
function check<T>(r: { data: T; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data; }

async function requireTextModel(db: AdminDb, providerId: string | null, model: string, businessId: string | null = null) {
  if (!providerId) return;
  const provider = check(await db.from("ai_providers").select("active, catalogue_only, business_owned, business_id").eq("id", providerId).maybeSingle()) as { active: boolean; catalogue_only: boolean; business_owned: boolean; business_id: string | null } | null;
  if (!provider || provider.catalogue_only) {
    throw new Error("Choose an active provider with a tested connection.");
  }
  if (!businessId) {
    if (!provider.active || provider.business_owned) {
      throw new Error("Choose an active provider with a tested connection.");
    }
    const row = check(await db.from("ai_models").select("id, provider_id, model_id, status, test_status, model_type").eq("provider_id", providerId).eq("model_id", model).maybeSingle()) as { id: string; provider_id: string; model_id: string; status: string; test_status: string; model_type: string } | null;
    if (!row) {
      throw new Error("Choose a text-generation model that passed a real test and is enabled.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { scopedModelRows } = await import("./ai-model-runs.server");
    const [platformScoped] = await scopedModelRows(supabaseAdmin, [row], null);
    if (!platformScoped || !isRunnableTextGenerationModel(platformScoped)) {
      throw new Error("Choose a text-generation model that passed a real test and is enabled.");
    }
    return;
  }
  if (provider.business_owned && (provider.business_id !== businessId || !provider.active)) {
    throw new Error("Choose an active provider with a tested connection.");
  }
  const row = check(await db.from("ai_models").select("id, provider_id, model_id, status, test_status, model_type").eq("provider_id", providerId).eq("model_id", model).maybeSingle()) as { id: string; provider_id: string; model_id: string; status: string; test_status: string; model_type: string } | null;
  if (!row) {
    throw new Error("Choose a text-generation model that passed a real test and is enabled.");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { scopedModelRows } = await import("./ai-model-runs.server");
  const [businessScoped] = await scopedModelRows(supabaseAdmin, [row], businessId);
  if (businessScoped && isRunnableTextGenerationModel(businessScoped)) return;
  if (!provider.business_owned && provider.active) {
    const [platformScoped] = await scopedModelRows(supabaseAdmin, [row], null);
    if (platformScoped && isRunnableTextGenerationModel(platformScoped)) return;
  }
  throw new Error(
    provider.active || provider.business_owned
      ? "Choose a text-generation model that passed a real test and is enabled."
      : "This provider is inactive for the platform; choose a model that passed a real test with this business's own key.",
  );
}

export const AI_TASKS = [
  { task: "default", label: "Everything not listed below" },
  { task: "studio", label: "AI Studio assistants" },
] as const;

export const listAiSetup = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await admin(context);
  const [p, k, m, r, l, fr, st] = await Promise.all([
    db.from("ai_providers").select("*").is("deleted_at", null).eq("catalogue_only", false).order("position"),
    readAllPages<AdminRec>((from, to) =>
      db
        .from<AdminRec>("ai_provider_keys")
        .select("id, provider_id, label, last4, priority, active, monthly_limit, used_month, used_count, last_test_ok, last_test_at, last_error, created_at, role, weight, key_group, cooldown_until, last_success_at, last_used_at, rotated_at, daily_limit")
        .eq("scope", "platform")
        .order("priority")
        .order("id")
        .range(from, to),
    ).then((data) => ({ data, error: null })),
    readAllPages<AdminRec>((from, to) => db.from<AdminRec>("ai_models").select("*").order("model_id").order("id").range(from, to)).then((data) => ({ data, error: null })),
    db.from("ai_routes").select("*"),
    db.from("ai_call_logs").select("id, task, provider, model, ms, ok, error_kind, created_at").order("created_at", { ascending: false }).limit(50),
    db.from("ai_feature_routes").select("*").is("business_id", null),
    db.from<{ strategy: string | null }>("ai_platform_settings").select("strategy").eq("id", 1).maybeSingle(),
  ]);
  const providers: AdminRec[] = (check(p) as AdminRec[]).map((row) => ({
    ...row,
    extra_headers: redactSecretHeaders(row["extra_headers"] as unknown as Record<string, string> | null) as unknown as Cell,
  }));
  return { providers, keys: check(k) as AdminRec[], models: check(m) as AdminRec[], routes: check(r) as AdminRec[], logs: check(l) as AdminRec[], featureRoutes: (fr.data ?? []) as AdminRec[], strategy: String(st.data?.strategy ?? "priority"), secretSet: !!process.env["AI_KEYS_SECRET"] };
});

export const saveAiProvider = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1).max(80), protocol: z.enum(["openai", "anthropic", "gemini", "custom"]), base_url: z.string().url().regex(/^https:\/\//i).max(300), active: z.boolean(), notes: z.string().max(1000),
    auth_header: z.enum(["bearer", "x-api-key", "api-key", "none"]).optional(), timeout_ms: z.number().int().min(2000).max(120000).optional(), default_model: z.string().max(160).optional(), free_tier_note: z.string().max(500).optional(),
    max_retries: z.number().int().min(0).max(3).optional(),
    org_id: z.string().trim().max(120).nullable().optional(), project_id: z.string().trim().max(120).nullable().optional(), region: z.string().trim().max(80).nullable().optional(), api_version: z.string().trim().max(80).nullable().optional(),
    chat_path: z.string().trim().max(200).nullable().optional(), models_path: z.string().trim().max(200).nullable().optional(),
    extra_headers: z.record(z.string().regex(/^[A-Za-z0-9-]{1,60}$/), z.string().max(500)).refine((h) => Object.keys(h).length <= 10 && !Object.keys(h).some((k) => /^(host|content-length|authorization|cookie)$/i.test(k)), "Header not allowed").optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const { safeEndpoint } = await import("./ai-hub-rules");
    const safe = safeEndpoint(data.base_url);
    if (!safe.ok) throw new Error(safe.reason);
    const { endpointProblem } = await import("./ai/provider-registry");
    const mismatch = endpointProblem(data.protocol, data.base_url);
    if (mismatch) throw new Error(mismatch);
    let configChanged = false;
    let mergedHeaders = data.extra_headers;
    if (data.id) {
      const existing = check(await db.from("ai_providers").select("base_url, protocol, auth_header, timeout_ms, max_retries, default_model, extra_headers, org_id, project_id, region, api_version, chat_path, models_path").eq("id", data.id).maybeSingle()) as Record<string, unknown> | null;
      const existingHeaders = existing?.["extra_headers"];
      if (mergedHeaders && existingHeaders && typeof existingHeaders === "object" && !Array.isArray(existingHeaders)) {
        const savedHeaders = existingHeaders as Record<string, unknown>;
        mergedHeaders = Object.fromEntries(Object.entries(mergedHeaders).map(([k, v]) => [k, isSecretHeaderName(k) && v === "••••••••" && typeof savedHeaders[k] === "string" ? savedHeaders[k] : v]));
      }
      const comparedValues = { ...data, ...(mergedHeaders !== undefined ? { extra_headers: mergedHeaders } : {}) };
      configChanged = !!existing && providerConnectionChanged(existing, comparedValues);
      if (data.active && configChanged) throw new Error("Save the changed address while disabled, then test a key before enabling this provider.");
      if (data.active) {
        const verified = check(await db.from("ai_provider_keys").select("id").eq("provider_id", data.id).eq("scope", "platform").eq("active", true).eq("last_test_ok", true).limit(1)) as { id: string }[];
        if (!verified.length) throw new Error("Test at least one platform key before enabling this provider.");
      }
    } else if (data.active) {
      throw new Error("Save this provider while disabled, add a key, and test it before enabling.");
    }
    const { id, ...rest } = data;
    const v = { ...rest, ...(mergedHeaders !== undefined ? { extra_headers: mergedHeaders } : {}), active: data.active && !configChanged, catalogue_only: false, ...(configChanged ? { verification: "unverified", last_verified_at: null } : {}), ...(id ? {} : { is_custom: true }) };
    check(id ? await db.from("ai_providers").update({ ...v, updated_at: new Date().toISOString() }).eq("id", id) : await db.from("ai_providers").insert(v));
    if (id && configChanged) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { invalidateProviderVerification } = await import("./ai-discovery.server");
      await invalidateProviderVerification(supabaseAdmin, id);
    }
    return { ok: true };
  });

export const duplicateAiProvider = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const src = check(await db.from("ai_providers").select("name, protocol, base_url, auth_header, timeout_ms, max_retries, default_model, free_tier_note, notes, org_id, project_id, region, api_version, chat_path, models_path, extra_headers").eq("id", data.id).maybeSingle()) as Record<string, unknown> | null;
    if (!src) throw new Error("Provider not found");
    const { endpointProblem } = await import("./ai/provider-registry");
    const mismatch = endpointProblem(String(src["protocol"]), String(src["base_url"]));
    if (mismatch) throw new Error(`Fix this provider before copying it: ${mismatch}`);
    const copyName = `${String(src["name"]).slice(0, 68)} (Copy ${Math.floor(100 + Math.random() * 900)})`;
    const insertRow = {
      ...src,
      name: copyName,
      active: false,
      catalogue_only: false,
      is_custom: true,
      extra_headers: stripSecretHeaders(src["extra_headers"] as Record<string, string> | null),
    };
    const created = check(await db.from("ai_providers").insert(insertRow).select("id, name").single()) as { id: string; name: string };
    return created;
  });

export const deleteAiProvider = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: z.string().uuid().parse(d.id) }))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const { deleteAiProviderSafely } = await import("./ai-provider-delete.server");
    const removed = await deleteAiProviderSafely(db, data.id);
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      action: "ai_provider.delete",
      details: { id: removed.id, name: removed.name, slug: removed.slug },
    });
    return { ok: true };
  });

async function verifyOnePlatformModel(db: AdminDb, keyId: string, providerId: string): Promise<string | null> {
  try {
    const existing = await db.from("ai_model_key_tests").select("model_id").eq("key_id", keyId).is("business_id", null).eq("scope", "platform").eq("test_status", "ok").limit(1);
    if (existing.error || (existing.data ?? []).length) return null;
    const [models, prov] = await Promise.all([
      readAllPages<{ id: string; model_id: string; status: string; model_type: string | null }>((from, to) =>
        db.from<{ id: string; model_id: string; status: string; model_type: string | null }>("ai_models")
          .select("id, model_id, status, model_type")
          .eq("provider_id", providerId)
          .in("status", ["enabled", "pending", "discovered"])
          .order("model_id")
          .order("id")
          .range(from, to),
      ),
      db.from("ai_providers").select("default_model").eq("id", providerId).maybeSingle(),
    ]);
    const preferred = (prov.data as { default_model?: string | null } | null)?.default_model ?? null;
    const rank = (id: string) => {
      const m = id.toLowerCase();
      if (m.includes("flash-lite") || m.includes("nano")) return 0;
      if (m.includes("flash") || m.includes("mini") || m.includes("haiku") || m.includes("instant")) return 1;
      if (m.includes("pro") || m.includes("opus") || m.includes("thinking")) return 3;
      return 2;
    };
    const { isTextGenerationModelType: isTextModel, guessModelType: classifyModel } = await import("./ai-hub-rules");
    const candidates = models
      .filter((m) => isTextModel(m.model_type || classifyModel(m.model_id)))
      .sort((a, b) => (Number(b.status === "enabled") - Number(a.status === "enabled")) || (rank(a.model_id) - rank(b.model_id)) || (Number(b.model_id === preferred) - Number(a.model_id === preferred)));
    const { runModelTest } = await import("./ai-model-test.server");
    for (const m of candidates.slice(0, 2)) {
      const r = await runModelTest(db, m.id, keyId, { businessId: null, scope: "platform" });
      if (r.ok) return r.model;
      if (r.errorKind && ["auth", "quota", "rate", "blocked"].includes(r.errorKind)) return null;
    }
    return null;
  } catch {
    return null;
  }
}

export const addAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ providerId: z.string().uuid(), label: z.string().trim().min(1).max(80), key: z.string().trim().min(8).max(500), priority: z.number().int().min(0).max(100), monthlyLimit: z.number().int().positive().nullable(), role: z.enum(["primary", "backup"]).default("primary"), weight: z.number().int().min(1).max(1000).default(1), keyGroup: z.string().trim().max(80).default("") }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const provider = check(await db.from("ai_providers").select("id").eq("id", data.providerId).eq("business_owned", false).eq("catalogue_only", false).is("deleted_at", null).single());
    if (!provider) throw new Error("Choose a connectable platform provider.");
    const { encryptSecret } = await import("./ai-crypto");
    const e = await encryptSecret(data.key, secret());
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { discoverSavedKey } = await import("./ai-discovery.server");
    const { saveKeyThenDiscover } = await import("./ai-key-save.server");
    const result = await saveKeyThenDiscover(async () => check(await db.from("ai_provider_keys").insert({ provider_id: data.providerId, label: data.label, priority: data.priority, monthly_limit: data.monthlyLimit, role: data.role, weight: data.weight, key_group: data.keyGroup, scope: "platform", business_id: null, active: false, last_test_ok: null, ...e }).select("id").single()) as { id: string }, (saved) => discoverSavedKey(supabaseAdmin, saved.id, null));
    const verifiedModel = result.discovery.ok ? await verifyOnePlatformModel(db, result.saved.id, data.providerId) : null;
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_key.platform_add", details: { label: data.label, last4: e.last4, role: data.role } });
    return { ok: true, discovery: result.discovery, verifiedModel };
  });

export const updateAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), label: z.string().trim().min(1).max(80).optional(), weight: z.number().int().min(1).max(1000).optional(), key_group: z.string().trim().max(80).optional(), active: z.boolean().optional(), priority: z.number().int().min(0).max(100).optional(), remove: z.boolean().optional(), role: z.enum(["primary", "backup"]).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const keyInfo = data.remove || data.active === false
      ? check(await db.from("ai_provider_keys").select("provider_id").eq("id", data.id).eq("scope", "platform").single()) as { provider_id: string }
      : null;
    if (data.active === true) {
      const key = check(await db.from("ai_provider_keys").select("last_test_ok").eq("id", data.id).eq("scope", "platform").single()) as { last_test_ok: boolean | null };
      if (key.last_test_ok !== true) throw new Error("Test this key successfully before enabling it.");
    }
    if (data.remove) {
      const { deleteAiKeySafely } = await import("./ai-provider-delete.server");
      await deleteAiKeySafely(db, data.id, { kind: "platform" });
      await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_key.platform_remove", details: { id: data.id } });
    } else { const { id, remove, ...values } = data; check(await db.from("ai_provider_keys").update(values).eq("id", id).eq("scope", "platform")); }
    if (keyInfo) {
      const rem = await db.from("ai_provider_keys").select("id").eq("provider_id", keyInfo.provider_id).eq("scope", "platform").eq("active", true).eq("last_test_ok", true).limit(1).maybeSingle();
      if (rem.error) throw new Error(`Key updated, but couldn't verify remaining active keys: ${rem.error.message}`);
      if (!rem.data) await db.from("ai_providers").update({ active: false }).eq("id", keyInfo.provider_id);
    }
    return { ok: true };
  });

/** Tests one key by listing the provider's models; on success the models are saved as "discovered". */
export const testAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: z.string().uuid().parse(d.id) }))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const k = check(await db.from("ai_provider_keys").select("*").eq("id", data.id).eq("scope", "platform").single()) as { provider_id: string; ciphertext: string; iv: string };
    const p = check(await db.from("ai_providers").select("*").eq("id", k.provider_id).single()) as import("./ai-providers.server").ProviderRow;
    const { endpointProblem } = await import("./ai/provider-registry");
    const mismatch = endpointProblem(p.protocol, p.base_url);
    if (mismatch) throw new Error(`This provider's connection settings can't work: ${mismatch}`);
    const { decryptSecret } = await import("./ai-crypto");
    const { providerModels } = await import("./ai-providers.server");
    try {
      const models = await providerModels(p, await decryptSecret(k.ciphertext, k.iv, secret()));
      const testedAt = new Date().toISOString();
      check(await db.from("ai_provider_keys").update({ last_test_ok: true, last_test_at: testedAt, last_error: "", active: true }).eq("id", data.id).eq("scope", "platform"));
      check(await db.from("ai_providers").update({ active: true, verification: "verified", last_verified_at: testedAt }).eq("id", k.provider_id));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { saveDiscoveredModels } = await import("./ai-discovery.server");
      await saveDiscoveredModels(supabaseAdmin, p.id, models);
      check(await db.from("ai_provider_keys").update({ discovery_status: "ok", last_discovered_at: testedAt, discovery_error: null, discovered_model_count: models.length }).eq("id", data.id).eq("scope", "platform"));
      const verifiedModel = await verifyOnePlatformModel(db, data.id, k.provider_id);
      return { ok: true, models: models.length, verifiedModel, error: "" };
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const testedAt = new Date().toISOString();
      if (/discovery unsupported/i.test(msg)) {
        const note = "This endpoint doesn't list models. Add a model ID and test generation from the Model Library.";
        check(await db.from("ai_provider_keys").update({ discovery_status: "unsupported", last_discovered_at: testedAt, discovery_error: note }).eq("id", data.id).eq("scope", "platform"));
        return { ok: false, models: 0, error: note, unsupported: true };
      }
      if (isTransientAiFailure(classifyAiError(msg))) {
        check(await db.from("ai_provider_keys").update({ discovery_status: "failed", last_discovered_at: testedAt, discovery_error: msg }).eq("id", data.id).eq("scope", "platform"));
        return { ok: false, models: 0, error: msg, transient: true };
      }
      check(await db.from("ai_provider_keys").update({ last_test_ok: false, last_test_at: testedAt, last_error: msg, active: false, discovery_status: "failed", last_discovered_at: testedAt, discovery_error: msg }).eq("id", data.id).eq("scope", "platform"));
      const rem = await db.from("ai_provider_keys").select("id").eq("provider_id", k.provider_id).eq("scope", "platform").eq("active", true).eq("last_test_ok", true).limit(1).maybeSingle();
      if (!rem.error && !rem.data) await db.from("ai_providers").update({ active: false, verification: "failed", last_verified_at: testedAt }).eq("id", k.provider_id);
      return { ok: false, models: 0, error: msg };
    }
  });

/** Replaces a key's secret but keeps its name, priority, limits and history. */
export const rotateAiKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), key: z.string().trim().min(8).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const keyRow = check(await db.from("ai_provider_keys").select("provider_id").eq("id", data.id).eq("scope", "platform").single()) as { provider_id: string };
    const { encryptSecret } = await import("./ai-crypto");
    const e = await encryptSecret(data.key, secret());
    check(await db.from("ai_provider_keys").update({ ...e, rotated_at: new Date().toISOString(), last_test_ok: null, last_error: "", active: false }).eq("id", data.id).eq("scope", "platform"));
    check(await db.from("ai_model_key_tests").delete().eq("key_id", data.id));
    const rem = await db.from("ai_provider_keys").select("id").eq("provider_id", keyRow.provider_id).eq("scope", "platform").eq("active", true).eq("last_test_ok", true).limit(1).maybeSingle();
    if (!rem.error && !rem.data) await db.from("ai_providers").update({ active: false, verification: "unverified", last_verified_at: null }).eq("id", keyRow.provider_id);
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_key.platform_rotate", details: { id: data.id, last4: e.last4 } });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { discoverSavedKey } = await import("./ai-discovery.server");
    const { saveKeyThenDiscover } = await import("./ai-key-save.server");
    const result = await saveKeyThenDiscover(async () => ({ id: data.id }), (saved) => discoverSavedKey(supabaseAdmin, saved.id, null));
    const verifiedModel = result.discovery.ok ? await verifyOnePlatformModel(db, data.id, keyRow.provider_id) : null;
    return { ok: true, discovery: result.discovery, verifiedModel };
  });

export const addAiModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ providerId: z.string().uuid(), modelId: z.string().trim().min(1).max(160) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const { guessModelType } = await import("./ai-hub-rules");
    check(await db.from("ai_models").upsert({ provider_id: data.providerId, model_id: data.modelId, manual: true, model_type: guessModelType(data.modelId), status: "pending", test_status: "untested" }, { onConflict: "provider_id,model_id" }));
    return { ok: true };
  });

export const saveFeatureRoute = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ feature: z.string().regex(/^[a-z_]{2,40}$/), providerId: z.string().uuid().nullable(), model: z.string().max(160), backupProviderId: z.string().uuid().nullable(), backupModel: z.string().max(160), byokPolicy: z.enum(["off", "optional", "preferred", "required"]), fallback: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    await requireTextModel(db, data.providerId, data.model);
    await requireTextModel(db, data.backupProviderId, data.backupModel);
    check(await db.rpc("save_ai_platform_feature_route", { _feature: data.feature, _provider: data.providerId, _model: data.model, _backup: data.backupProviderId, _backup_model: data.backupModel, _byok: data.byokPolicy, _fallback: data.fallback }));
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_route.update", details: { feature: data.feature } });
    return { ok: true };
  });

export const saveAiStrategy = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ strategy: z.enum(KEY_STRATEGIES) }).parse(d))
  .handler(async ({ data, context }) => { const db = await admin(context); check(await db.from("ai_platform_settings").update({ strategy: data.strategy, updated_at: new Date().toISOString() }).eq("id", 1)); return { ok: true }; });

export const setAiModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), status: z.enum(["pending", "enabled", "rejected", "disabled"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    if (data.status === "enabled") {
      const model = check(await db.from("ai_models").select("test_status").eq("id", data.id).single()) as { test_status: string };
      if (model.test_status !== "ok") {
        const keyOk = await db.from("ai_model_key_tests").select("key_id").eq("model_id", data.id).eq("scope", "platform").eq("test_status", "ok").limit(1).maybeSingle();
        if (keyOk.error || !keyOk.data) throw new Error("A successful real model test is required before approval.");
      }
    }
    check(await db.from("ai_models").update({ status: data.status }).eq("id", data.id));
    return { ok: true };
  });

export const saveAiRoute = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ task: z.string().regex(/^[a-z_]{2,40}$/), providerId: z.string().uuid().nullable(), model: z.string().max(160), fallback: z.boolean(), active: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    await requireTextModel(db, data.providerId, data.model);
    check(await db.from("ai_routes").upsert({ task: data.task, provider_id: data.providerId, model: data.model, fallback_to_builtin: data.fallback, active: data.active, updated_at: new Date().toISOString() }));
    return { ok: true };
  });

/** Health of background jobs and connections, read with the service role for the admin only. */
export const platformHealth = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await admin(context);
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [q, failed, runs, sync, wh] = await Promise.all([
    db.from("automation_queue").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("automation_queue").select("id", { count: "exact", head: true }).eq("status", "failed"),
    db.from("automation_runs").select("created_at").order("created_at", { ascending: false }).limit(1),
    // Aggregate counts of businesses' OWN Google connections (location chosen); no tokens or account details.
    db.from("integration_credentials").select("last_success_at, last_error").eq("provider", "owner_oauth_google_profile").eq("scope", "business").is("revoked_at", null).neq("account_id", ""),
    db.from("webhook_deliveries").select("ok").gte("created_at", since),
  ]);
  const syncs = ((sync.data ?? []) as { last_success_at: string | null; last_error: string | null }[]).map((r) => ({ last_synced_at: r.last_success_at, sync_error: r.last_error }));
  const hooks = (wh.data ?? []) as { ok: boolean }[];
  const [{ builtinAiConfigured }, { cronSecretConfigured }, { razorpayConfigured }, { emailConfigured }] = await Promise.all([
    import("./ai-builtin.server"),
    import("./cron-auth.server"),
    import("./razorpay.server"),
    import("./email.server"),
  ]);
  const whatsapp = Boolean(process.env["WHATSAPP_ACCESS_TOKEN"] && process.env["WHATSAPP_PHONE_NUMBER_ID"]);
  const sms = Boolean(process.env["SMS_PROVIDER_WEBHOOK_URL"]);
  const redis = Boolean(process.env["REDIS_URL"]);
  return {
    env: {
      ai: builtinAiConfigured(),
      google: !!process.env["GOOGLE_BUSINESS_PROFILE_API_KEY"],
      cron: cronSecretConfigured(),
      aiKeys: !!process.env["AI_KEYS_SECRET"],
      payments: razorpayConfigured(),
      email: emailConfigured(),
      whatsapp,
      sms,
      messaging: whatsapp || sms,
      redis,
    },
    queuePending: q.count ?? 0, queueFailed: failed.count ?? 0,
    lastAutomationRun: ((runs.data ?? []) as { created_at: string }[])[0]?.created_at ?? null,
    googleLinked: syncs.length, googleLastSync: syncs.map((s) => s.last_synced_at).filter(Boolean).sort().at(-1) ?? null, googleErrors: syncs.filter((s) => s.sync_error).length,
    webhooks24h: hooks.length, webhookFailures24h: hooks.filter((h) => !h.ok).length,
  };
});


/** Catalogue browser: every registered provider, searchable, 50 per page. */
export const listAiCatalogue = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ search: z.string().max(80).default(""), category: z.string().max(40).default(""), page: z.number().int().min(0).max(100).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    let q = db.from("ai_providers").select("id, name, protocol, base_url, active, catalogue_only, categories, docs_url, verification, free_tier_note, is_custom", { count: "exact" }).is("deleted_at", null);
    if (data.search) q = q.ilike("name", `%${data.search.replace(/[%_,()]/g, " ")}%`);
    if (data.category) q = q.contains("categories", [data.category]);
    const r = await q.order("position").range(data.page * 50, data.page * 50 + 49);
    if (r.error) throw new Error(r.error.message);
    return { rows: (r.data ?? []) as AdminRec[], total: r.count ?? 0 };
  });

/** Refreshes model lists for every active provider that has a working key. Shared with the daily job. */
export async function syncAllProviderModels(db: UntypedDbClient, trigger: "schedule" | "manual") {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { refreshAllKeyScopes } = await import("./ai-discovery.server");
  const result = await refreshAllKeyScopes(supabaseAdmin);
  check(await db.from("ai_platform_settings").update({ last_sync_at: new Date().toISOString() }).eq("id", 1));
  return result;
}

export const syncAiModelsNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await admin(context);
  return syncAllProviderModels(db, "manual");
});

export const saveAiModelInfo = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    id: z.string().uuid(),
    alias: z.string().trim().max(80).nullable().optional(),
    model_type: z.enum(AI_MODEL_TYPES),
    capabilities: z.array(z.string().trim().min(1).max(60)).max(20),
    context_window: z.number().int().positive().max(10_000_000).nullable(),
    max_output: z.number().int().positive().max(1_000_000).nullable(),
    price_in_per_m: z.number().min(0).max(10000).nullable(),
    price_out_per_m: z.number().min(0).max(10000).nullable(),
  }).parse(d))
  .handler(async ({ data, context }) => { const db = await admin(context); const { id, ...v } = data; check(await db.from("ai_models").update(v).eq("id", id)); return { ok: true }; });

/** Usage summary for the last 30 days, by business and by provider. */
export const aiUsageSummary = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await admin(context);
  const now = new Date();
  const from = new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  const to = now.toISOString().slice(0, 10);
  const [summary, runs, settings] = await Promise.all([
    db.rpc("ai_usage_summary", { _from_date: from, _to_date: to, _provider: null, _model: null, _business_id: null, _feature: null, _ok: null }),
    db.from("ai_model_sync_runs").select("*").order("started_at", { ascending: false }).limit(5),
    db.from("ai_platform_settings").select("*").eq("id", 1).maybeSingle(),
  ]);
  if (summary.error || runs.error || settings.error) throw new Error("AI usage could not be loaded.");
  return { ...(summary.data as AiSummary), runs: (runs.data ?? []) as AdminRec[], settings: (settings.data ?? null) as AdminRec | null };
});

const aiAnalyticsFilterSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  provider: z.string().trim().max(120).default(""), model: z.string().trim().max(160).default(""),
  businessId: z.string().regex(BUSINESS_ID_RE).or(z.literal("")).default(""),
  feature: z.string().trim().max(40).default(""), status: z.enum(["all", "success", "failed"]).default("all"),
  errorKind: z.string().trim().max(60).default(""),
});
type AiAnalyticsFilters = z.infer<typeof aiAnalyticsFilterSchema>;
function validateAnalyticsRange(filters: AiAnalyticsFilters) {
  if (!isValidAiAnalyticsDateRange(filters.from, filters.to)) throw new Error("Choose a valid date range of up to 366 days.");
}

export const aiFilteredUsageSummary = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => aiAnalyticsFilterSchema.parse(d))
  .handler(async ({ data, context }) => {
    validateAnalyticsRange(data);
    const db = await admin(context);
    const { data: summary, error } = await db.rpc("ai_usage_summary", {
      _from_date: data.from, _to_date: data.to, _provider: data.provider || null,
      _model: data.model || null, _business_id: data.businessId || null,
      _feature: data.feature || null, _ok: data.status === "all" ? null : data.status === "success",
    });
    if (error || !summary) throw new Error("Filtered AI usage could not be loaded.");
    return summary as AiSummary;
  });

export const aiAdminRequestLogs = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => aiAnalyticsFilterSchema.extend({ page: z.number().int().min(0).max(100_000).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    validateAnalyticsRange(data);
    const db = await logViewer(context);
    const from = new Date(`${data.from}T00:00:00.000Z`).toISOString();
    const to = new Date(Date.parse(`${data.to}T00:00:00.000Z`) + 86_400_000).toISOString();
    let query = db.from("ai_call_logs")
      .select("id, created_at, business_id, provider, model, feature, task, ok, ms, input_tokens, output_tokens, est_cost, error_kind, is_test, source, fallback, fallback_reason", { count: "exact" })
      .gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false })
      .range(data.page * 50, data.page * 50 + 49);
    if (data.provider) query = query.eq("provider", data.provider);
    if (data.model) query = query.eq("model", data.model);
    if (data.businessId) query = query.eq("business_id", data.businessId);
    if (data.feature) query = query.eq("feature", data.feature);
    if (data.status !== "all") query = query.eq("ok", data.status === "success");
    if (data.errorKind) query = query.eq("error_kind", data.errorKind);
    const { data: rows, error, count } = await query;
    if (error) throw new Error("AI request history could not be loaded.");
    return { rows: (rows ?? []) as AdminRec[], total: count ?? 0 };
  });

const accessSchema = z.object({
  businessId: z.string().regex(BUSINESS_ID_RE), ai_enabled: z.boolean(), allow_platform: z.boolean(), allow_byok: z.boolean(), allow_custom_gateway: z.boolean(),
  hub_permissions: z.array(z.enum(AI_HUB_PERMISSION_IDS)).max(20).default(DEFAULT_AI_HUB_PERMISSIONS),
  allowed_features: z.array(z.enum(AI_FEATURE_IDS)).max(20),
  default_provider: z.string().uuid().nullable(), default_model: z.string().max(160), fallback_provider: z.string().uuid().nullable(), fallback_model: z.string().max(160),
  monthly_request_quota: z.number().int().min(0).max(10_000_000).nullable(), daily_request_quota: z.number().int().min(0).max(1_000_000).nullable().default(null), monthly_budget_usd: z.number().min(0).max(1_000_000).nullable().default(null), rate_per_minute: z.number().int().min(1).max(600),
  allowed_provider_ids: z.array(z.string().uuid()).max(100).optional(),
  allowed_model_ids: z.array(z.string().trim().min(1).max(160)).max(200).optional(),
  allowed_capabilities: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  preferred_mode: z.enum(["platform", "byok", "hybrid"]).nullable().optional(),
  hybrid_order: z.enum(["own_first", "managed_first"]).nullable().optional(),
});

export const getBusinessAiAccess = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const [a, c, k] = await Promise.all([
      db.from("business_ai_access").select("*").eq("business_id", data.businessId).maybeSingle(),
      db.from("ai_business_counters").select("*").eq("business_id", data.businessId).maybeSingle(),
      db.from("ai_provider_keys").select("id, provider_id, label, last4, active, last_test_ok").eq("business_id", data.businessId),
    ]);
    return { access: (a.data ?? null) as AdminRec | null, counter: (c.data ?? null) as AdminRec | null, keys: (k.data ?? []) as AdminRec[] };
  });

export const saveBusinessAiAccess = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => accessSchema.parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    await requireTextModel(db, data.default_provider, data.default_model, data.businessId);
    await requireTextModel(db, data.fallback_provider, data.fallback_model, data.businessId);
    const { businessId, preferred_mode: requestedMode, hybrid_order: requestedHybridOrder, ...v } = data;
    const current = check(await db.from("business_ai_access").select("allow_platform, allow_byok, preferred_mode, hybrid_order, platform_approved_by, platform_approved_at, platform_approval_expires_at").eq("business_id", businessId).maybeSingle()) as {
      allow_platform: boolean; allow_byok: boolean; preferred_mode: string | null; hybrid_order: string | null;
      platform_approved_by: string | null; platform_approved_at: string | null; platform_approval_expires_at: string | null;
    } | null;
    const now = new Date().toISOString();
    const wasBoth = !!(current && current.allow_byok && platformAiApproved(current));
    const approvalPatch = {
      platform_approved_by: v.allow_platform ? context.userId : null,
      platform_approved_at: v.allow_platform ? now : null,
      platform_approval_expires_at: null,
    };
    const approvedPlatform = platformAiApproved({ allow_platform: v.allow_platform, ...approvalPatch });
    if (requestedMode != null && !canSelectAiMode(requestedMode, { allow_platform: approvedPlatform, allow_byok: v.allow_byok })) {
      throw new Error("The selected AI mode requires its matching permission switches (own keys / platform AI) to be enabled.");
    }
    const previousMode = current?.preferred_mode === "platform" || current?.preferred_mode === "byok" || current?.preferred_mode === "hybrid"
      ? current.preferred_mode
      : null;
    const preferred_mode: "platform" | "byok" | "hybrid" | null = requestedMode != null
      ? requestedMode
      : !wasBoth && v.allow_byok && approvedPlatform
        ? "hybrid"
        : v.allow_byok && approvedPlatform
          ? (previousMode && canSelectAiMode(previousMode, { allow_platform: approvedPlatform, allow_byok: v.allow_byok }) ? previousMode : "hybrid")
          : v.allow_byok
            ? "byok"
            : approvedPlatform
              ? "platform"
              : null;
    const hybrid_order = requestedHybridOrder !== undefined
      ? requestedHybridOrder
      : (current?.hybrid_order === "own_first" || current?.hybrid_order === "managed_first" ? current.hybrid_order : null);
    check(await db.from("business_ai_access").upsert({
      business_id: businessId,
      ...v,
      preferred_mode,
      hybrid_order,
      ...approvalPatch,
      updated_by: context.userId,
      updated_at: now,
    }));
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_access.update", business_id: businessId, details: { ...v, preferred_mode, hybrid_order } });
    return { ok: true };
  });

/** Admin AI overview: success/failure rates, 30-day trend, totals by provider/model/feature/business/key, own-key vs backup, recent errors. */
export const aiHubOverview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await admin(context);
  const from = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
  const to = new Date().toISOString().slice(0, 10);
  const [summaryResult, st, prov] = await Promise.all([
    db.rpc("ai_usage_summary", { _from_date: from, _to_date: to, _provider: null, _model: null, _business_id: null, _feature: null, _ok: null }),
    db.from<{ platform_fallback_enabled: boolean | null; fallback_provider_id: string | null; fallback_model: string | null }>("ai_platform_settings").select("strategy, platform_fallback_enabled, fallback_provider_id, fallback_model").eq("id", 1).maybeSingle(),
    db.from("ai_providers").select("id, name, active").eq("catalogue_only", false).is("deleted_at", null).eq("business_owned", false).order("position"),
  ]);
  if (summaryResult.error || st.error || prov.error || !summaryResult.data) throw new Error("AI overview could not be loaded.");
  return {
    summary: summaryResult.data as AiSummary,
    fallback: { enabled: st.data?.platform_fallback_enabled ?? true, providerId: (st.data?.fallback_provider_id ?? null) as string | null, model: String(st.data?.fallback_model ?? "") },
    providers: (prov.data ?? []) as { id: string; name: string; active: boolean }[],
  };
});

export const saveAiPlatformFallback = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ enabled: z.boolean(), providerId: z.string().uuid().nullable(), model: z.string().max(160) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    await requireTextModel(db, data.providerId, data.model);
    check(await db.from("ai_platform_settings").upsert({ id: 1, platform_fallback_enabled: data.enabled, fallback_provider_id: data.providerId, fallback_model: data.providerId ? data.model : null, updated_at: new Date().toISOString() }));
    const { syncPlatformPolicyField } = await import("./ai-custom-policy.server");
    await syncPlatformPolicyField({ allowBuiltinFallback: data.enabled });
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai.platform_fallback", details: { enabled: data.enabled, model: data.model || null } });
    return { ok: true };
  });

/** Sends one tiny real request to a model with the chosen platform key and saves the result on the model. */
export const testAiModelNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ modelId: z.string().uuid(), keyId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    const { runModelTest } = await import("./ai-model-test.server");
    return runModelTest(db, data.modelId, data.keyId, { businessId: null, scope: "platform" });
  });

/** Compatibility entry points now reserve a complete, resumable test run instead of truncating at 10 or 30 models. */
export const testPendingModels = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ providerId: z.string().uuid().nullable().default(null) }).parse(d))
  .handler(async ({ data, context }) => {
    await admin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { startModelRun } = await import("./ai-model-runs.server");
    return startModelRun(supabaseAdmin, context.userId, null, null, data.providerId);
  });

export const testAndAllotAllModels = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ providerId: z.string().uuid().nullable().default(null), runId: z.string().uuid().optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await admin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { startModelRun, stepModelRun } = await import("./ai-model-runs.server");
    return data.runId ? stepModelRun(supabaseAdmin, context.userId, null, data.runId, null) : startModelRun(supabaseAdmin, context.userId, null, null, data.providerId);
  });

/** New-business AI setup policy: is the AI-key step required, optional or off, and may new businesses add own keys. */
export const getAiOnboardingPolicy = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await admin(context);
  const row = check(await db.from("ai_platform_settings").select("onboarding_ai_step, new_business_byok").eq("id", 1).maybeSingle()) as { onboarding_ai_step: "required" | "optional" | "off"; new_business_byok: boolean } | null;
  return { step: row?.onboarding_ai_step ?? "optional", newBusinessByok: row?.new_business_byok ?? true };
});

export const saveAiOnboardingPolicy = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ step: z.enum(["required", "optional", "off"]), newBusinessByok: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(context);
    check(await db.from("ai_platform_settings").update({ onboarding_ai_step: data.step, new_business_byok: data.newBusinessByok, updated_at: new Date().toISOString() }).eq("id", 1));
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_onboarding.update", details: data });
    return { ok: true };
  });

/** Integration diagnostics: one place that says what stops AI from working right now (no secrets revealed). */
export const aiDiagnostics = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await admin(context);
  const { endpointProblem } = await import("./ai/provider-registry");
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [prov, keys, models, logs] = await Promise.all([
    db.from("ai_providers").select("id, name, protocol, base_url, active, catalogue_only, verification").is("deleted_at", null).eq("business_owned", false),
    db.from("ai_provider_keys").select("id, provider_id, label, active, last_test_ok, last_error, last_test_at").eq("scope", "platform"),
    db.from("ai_models").select("id, provider_id, status, test_status"),
    db.from("ai_call_logs").select("ok, error_kind").gte("created_at", since).limit(5000),
  ]);
  if (prov.error || keys.error || models.error || logs.error) throw new Error("Diagnostics could not be loaded.");
  type P = { id: string; name: string; protocol: string; base_url: string; active: boolean; catalogue_only: boolean; verification: string };
  type K = { id: string; provider_id: string; label: string | null; active: boolean; last_test_ok: boolean | null; last_error: string | null; last_test_at: string | null };
  const providers = (prov.data ?? []) as P[];
  const keyRows = (keys.data ?? []) as K[];
  const name = new Map(providers.map((p) => [p.id, p.name]));
  const modelRows = (models.data ?? []) as { status: string; test_status: string }[];
  const logRows = (logs.data ?? []) as { ok: boolean; error_kind: string | null }[];
  return {
    secretSet: !!process.env["AI_KEYS_SECRET"],
    providers: { total: providers.length, directoryOnly: providers.filter((p) => p.catalogue_only).length, connectable: providers.filter((p) => !p.catalogue_only).length, active: providers.filter((p) => p.active).length },
    endpointProblems: providers.filter((p) => !p.catalogue_only).map((p) => ({ provider: p.name, problem: endpointProblem(p.protocol, p.base_url) })).filter((x): x is { provider: string; problem: string } => !!x.problem),
    keys: { total: keyRows.length, working: keyRows.filter((k) => k.active && k.last_test_ok === true).length, untested: keyRows.filter((k) => k.last_test_ok === null).length },
    failingKeys: keyRows.filter((k) => k.last_test_ok === false).map((k) => ({ provider: name.get(k.provider_id) ?? "Unknown", label: k.label ?? "", error: redactErrorText(k.last_error ?? "").slice(0, 300), testedAt: k.last_test_at })),
    models: { total: modelRows.length, approved: modelRows.filter((m) => m.status === "enabled").length, testedOk: modelRows.filter((m) => m.test_status === "ok").length },
    last24h: { requests: logRows.length, failed: logRows.filter((l) => !l.ok).length, auth: logRows.filter((l) => l.error_kind === "auth").length },
  };
});
