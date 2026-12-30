import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster, isMasterAdmin } from "./admin-perms.server";
import { providerAllowedForBusiness, redactErrorText, type BusinessAiAccess } from "./ai-hub-rules";
import { readAllPages } from "./complete-read";

const scopeSchema = z.object({ businessId: z.string().regex(BUSINESS_ID_RE).optional() });
const itemSchema = z.object({ providerId: z.string().uuid(), label: z.string().trim().min(1).max(80), key: z.string().trim().min(8).max(500) });
type Scope = z.infer<typeof scopeSchema>;
type Context = { supabase: SupabaseClient<Database>; userId: string };

async function authorized(context: Context, scope: Scope) {
  const master = await isMasterAdmin(context);
  const bizId = scope.businessId;
  if (bizId) {
    if (!master) {
      const [permission, ...caps] = await Promise.all([
        context.supabase.rpc("can_manage_business", { _business_id: bizId }),
        ...(["view", "keys", "bulk_import"] as const).map((capability) =>
          context.supabase.rpc("business_ai_hub_allowed", { _business_id: bizId, _permission: capability }),
        ),
      ]);
      if (permission.error || !permission.data) throw new Error("Business access denied.");
      if (caps.some((result) => result.error || !result.data)) throw new Error("Key import permission denied.");
    }
  } else if (!master) {
    if (!(await hasPlatformPermOrMaster(context, "ai.manage"))) throw new Error("Admin AI access denied.");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (bizId && !master) {
    const access = await supabaseAdmin.from("business_ai_access").select("allow_byok").eq("business_id", bizId).maybeSingle();
    if (access.error || access.data?.allow_byok !== true) throw new Error("Own API keys are not enabled for this business.");
    const { loadModePolicy } = await import("./ai-access-policy.server");
    const { ownKeysAllowedByPolicy } = await import("./ai-access-modes");
    if (!ownKeysAllowedByPolicy((await loadModePolicy(supabaseAdmin as never, bizId)).enabled)) throw new Error("Own API keys (BYOK and Hybrid) are switched off for this account by the administrator.");
  }
  return supabaseAdmin;
}

function encryptionSecret() {
  const value = process.env["AI_KEYS_SECRET"];
  if (!value) throw new Error("Secure key storage is not configured.");
  return value;
}

async function provider(db: SupabaseClient<Database>, scope: Scope, id: string, callerIsMaster = false) {
  // Business imports may use any connectable allowed platform provider (its own keys are tested before use);
  // platform imports and business-owned gateways still need an active provider.
  const r = await db.from("ai_providers").select("*").eq("id", id).eq("catalogue_only", false).is("deleted_at", null).single();
  const needsActive = !scope.businessId || r.data?.business_owned;
  if (r.error || !r.data || (needsActive && !r.data.active) || (r.data.business_owned && r.data.business_id !== scope.businessId)) throw new Error("This provider is not available in this scope.");
  if (scope.businessId && !callerIsMaster && !r.data.business_owned) {
    const acc = await db.from("business_ai_access").select("allowed_provider_ids").eq("business_id", scope.businessId).maybeSingle();
    if (acc.error) throw new Error("Couldn't verify allowed AI providers for this business.");
    const allowed = acc.data as Pick<BusinessAiAccess, "allowed_provider_ids"> | null;
    if (!providerAllowedForBusiness(allowed, r.data.id)) {
      throw new Error("This AI provider is not allowed for your business.");
    }
  }
  return r.data;
}

async function ownedJob(db: SupabaseClient<Database>, scope: Scope, userId: string, jobId: string) {
  let query = db.from("ai_key_batch_jobs").select("*").eq("id", jobId).eq("created_by", userId);
  query = scope.businessId ? query.eq("scope", "business").eq("business_id", scope.businessId) : query.eq("scope", "platform").is("business_id", null);
  const r = await query.single();
  if (r.error || !r.data) throw new Error("This import is not available to your account.");
  return r.data;
}

export const aiBatchProviders = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const db = await authorized(context, data);
    const callerIsMaster = await isMasterAdmin(context);
    const r = await db.from("ai_providers").select("id, name, protocol, business_owned").eq("catalogue_only", false).is("deleted_at", null).or(data.businessId ? `business_owned.eq.false,and(business_id.eq.${data.businessId},active.eq.true)` : "and(business_owned.eq.false,active.eq.true)").order("name");
    if (r.error) throw new Error("Providers could not be loaded.");
    if (data.businessId && !callerIsMaster) {
      const acc = await db.from("business_ai_access").select("allowed_provider_ids").eq("business_id", data.businessId).maybeSingle();
      if (acc.error) throw new Error("Couldn't verify allowed AI providers for this business.");
      const allowed = acc.data as Pick<BusinessAiAccess, "allowed_provider_ids"> | null;
      return r.data.filter((p) => p.business_owned || providerAllowedForBusiness(allowed, p.id)).map(({ id, name, protocol }) => ({ id, name, protocol }));
    }
    return r.data.map(({ id, name, protocol }) => ({ id, name, protocol }));
  });

export const startAiBatch = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.extend({ count: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), fileName: z.string().max(160).default("") }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await authorized(context, data);
    encryptionSecret();
    const r = await db.from("ai_key_batch_jobs").insert({ scope: data.businessId ? "business" : "platform", business_id: data.businessId ?? null, created_by: context.userId, expected_count: data.count, file_name: data.fileName.replace(/[^A-Za-z0-9_. -]/g, "_") }).select("id").single();
    if (r.error || !r.data) throw new Error("Import could not be started.");
    const audit = await db.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId ?? null, action: "ai_key.bulk_import_started", details: { job_id: r.data.id, count: data.count } });
    if (audit.error) throw new Error("Import audit could not be saved.");
    return r.data;
  });

export const uploadAiBatch = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.extend({ jobId: z.string().uuid(), offset: z.number().int().min(0), items: z.array(itemSchema).min(1).max(50) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await authorized(context, data);
    const callerIsMaster = await isMasterAdmin(context);
    const job = await ownedJob(db, data, context.userId, data.jobId);
    if (job.status !== "uploading" || data.offset + data.items.length > job.expected_count) throw new Error("Import upload is not available.");
    const secret = encryptionSecret();
    const { fingerprintAiKey, encryptImportedAiKey } = await import("./ai-key-import.server");
    const { decryptSecret } = await import("./ai-crypto");
    // Backfill only un-fingerprinted existing credentials in the same scope; no plaintext is persisted.
    const uniqueProviderIds = [...new Set(data.items.map((item) => item.providerId))];
    await Promise.all(uniqueProviderIds.map(async (id) => {
      await provider(db, data, id, callerIsMaster);
      const keys = await readAllPages((from, to) => {
        let query = db.from("ai_provider_keys").select("id, ciphertext, iv").eq("provider_id", id).is("fingerprint", null).order("id");
        query = data.businessId ? query.eq("business_id", data.businessId).eq("scope", "business") : query.eq("scope", "platform").is("business_id", null);
        return query.range(from, to);
      });
      for (let i = 0; i < keys.length; i += 10) {
        await Promise.all(keys.slice(i, i + 10).map(async (key) => {
          const fingerprint = await fingerprintAiKey(await decryptSecret(key.ciphertext, key.iv, secret), secret);
          const r = await db.from("ai_provider_keys").update({ fingerprint }).eq("id", key.id);
          if (r.error && r.error.code !== "23505") throw new Error("Existing duplicates could not be checked safely.");
        }));
      }
    }));
    const records: Array<{ job_id: string; row_number: number; provider_id: string; label: string; ciphertext: string; iv: string; last4: string; fingerprint: string }> = new Array(data.items.length);
    for (let i = 0; i < data.items.length; i += 10) {
      const slice = data.items.slice(i, i + 10);
      await Promise.all(slice.map(async (item, j) => {
        const index = i + j;
        records[index] = { job_id: data.jobId, row_number: data.offset + index, provider_id: item.providerId, label: item.label, ...await encryptImportedAiKey(item.key, secret) };
      }));
    }
    const r = await db.from("ai_key_batch_records").upsert(records, { onConflict: "job_id,row_number", ignoreDuplicates: true });
    if (r.error) throw new Error("The encrypted import chunk could not be saved.");
    return { uploaded: data.offset + data.items.length };
  });

export const actOnAiBatch = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.extend({ jobId: z.string().uuid(), action: z.enum(["confirm", "cancel"]) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await authorized(context, data);
    await ownedJob(db, data, context.userId, data.jobId);
    const r = data.action === "confirm" ? await db.rpc("confirm_ai_key_batch", { _job: data.jobId }) : await db.rpc("cancel_ai_key_batch", { _job: data.jobId });
    if (r.error) throw new Error("The import action could not be completed.");
    if (data.action === "confirm") {
      // Auto-discover up to 10 newly imported keys so connectable provider keys activate seamlessly.
      const { discoverSavedKey } = await import("./ai-discovery.server");
      const imported = await db
        .from("ai_key_batch_records")
        .select("key_id")
        .eq("job_id", data.jobId)
        .eq("status", "imported")
        .not("key_id", "is", null)
        .limit(10);
      const keyIds = ((imported.data ?? []) as { key_id: string | null }[])
        .map((row) => row.key_id)
        .filter((id): id is string => Boolean(id));
      for (let i = 0; i < keyIds.length; i += 4) {
        await Promise.all(keyIds.slice(i, i + 4).map((kid) => discoverSavedKey(db, kid, data.businessId ?? null).catch(() => null)));
      }
    }
    return { ok: true };
  });

export const aiBatchHistory = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.extend({ jobId: z.string().uuid().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await authorized(context, data);
    let query = db.from("ai_key_batch_jobs").select("id, scope, file_name, status, expected_count, safe_error, created_at, completed_at").eq("created_by", context.userId);
    query = data.businessId ? query.eq("business_id", data.businessId).eq("scope", "business") : query.eq("scope", "platform").is("business_id", null);
    if (data.jobId) query = query.eq("id", data.jobId);
    const r = await query.order("created_at", { ascending: false }).limit(20);
    if (r.error) throw new Error("Import history could not be loaded.");
    const jobs = [];
    for (const job of r.data) {
      const records = await readAllPages((from, to) => db.from("ai_key_batch_records").select("row_number, provider_id, label, last4, status, safe_error, key_id").eq("job_id", job.id).order("row_number").range(from, to));
      jobs.push({ ...job, uploaded: records.length, imported: records.filter((row) => row.status === "imported").length, duplicates: records.filter((row) => row.status === "duplicate").length, failed: records.filter((row) => row.status === "failed").length, records: data.jobId ? records : [] });
    }
    return jobs;
  });

export const testAiBatchCandidate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.merge(itemSchema).parse(input))
  .handler(async ({ data, context }) => {
    const db = await authorized(context, data);
    const callerIsMaster = await isMasterAdmin(context);
    const p = await provider(db, data, data.providerId, callerIsMaster);
    const { providerModels } = await import("./ai-providers.server");
    try {
      const protocol = z.enum(["openai", "anthropic", "gemini", "custom"]).parse(p.protocol);
      const extra_headers = z.record(z.string(), z.string()).parse(p.extra_headers ?? {});
      const models = await providerModels({ ...p, protocol, extra_headers }, data.key);
      return { ok: true, models: models.length, error: "" };
    } catch (e) {
      return { ok: false, models: 0, error: redactErrorText(e instanceof Error ? e.message : String(e)).slice(0, 200) };
    }
  });