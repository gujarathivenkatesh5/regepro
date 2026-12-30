import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { discoveredModelRows, discoverySaveErrorMessage } from "./ai-discovery-rules";
import { readAllPages } from "./complete-read";
import { redactErrorText } from "./ai-hub-rules";
import { providerModels } from "./ai-providers.server";
import { decryptSecret } from "./ai-crypto";

type Db = Pick<SupabaseClient<Database>, "from">;

export async function saveDiscoveredModels(db: Db, providerId: string, ids: readonly string[]) {
  const rows = discoveredModelRows(providerId, ids);
  for (let offset = 0; offset < rows.length; offset += 100) {
    const r = await db.from("ai_models").upsert(rows.slice(offset, offset + 100), { onConflict: "provider_id,model_id", ignoreDuplicates: true });
    if (r.error) throw new Error(discoverySaveErrorMessage(r.error));
  }
  return rows.length;
}

/** Marks previously discovered/pending models that disappeared from a full sync as disabled while preserving enabled/rejected overrides. */
export async function reconcileMissingDiscoveredModels(db: Db, providerId: string, ids: readonly string[]): Promise<number> {
  const live = new Set(ids.map((id) => id.trim()).filter(Boolean));
  if (!live.size) return 0;
  const existing = await readAllPages<{ id: string; model_id: string; status: string | null }>(
    (from, to) => db.from("ai_models").select("id,model_id,status").eq("provider_id", providerId).order("id").range(from, to),
  );
  const missing = existing.filter((m) => (m.status === "discovered" || m.status === "pending") && !live.has(m.model_id));
  const chunks: string[][] = [];
  for (let offset = 0; offset < missing.length; offset += 40) {
    chunks.push(missing.slice(offset, offset + 40).map((m) => m.id));
  }
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(async (batch) => {
      const r = await db.from("ai_models").update({ status: "disabled" }).in("id", batch);
      if (r.error) throw new Error("Missing models could not be disabled.");
    }));
  }
  return missing.length;
}

/** Provider request settings changed: pause affected keys and invalidate every dependent test result. */
export async function invalidateProviderVerification(db: Db, providerId: string, businessId?: string) {
  let keysQuery = db.from("ai_provider_keys").update({
    active: false,
    last_test_ok: null,
    last_error: "",
    discovery_status: "pending",
    discovery_error: "Provider settings changed; retest this key and rediscover models.",
  }).eq("provider_id", providerId);
  if (businessId) keysQuery = keysQuery.eq("business_id", businessId);
  const keysUpdate = await keysQuery;
  if (keysUpdate.error) throw new Error("Provider keys could not be paused safely.");

  const models = await readAllPages<{ id: string }>((from, to) => db.from("ai_models").select("id").eq("provider_id", providerId).order("id").range(from, to));
  const modelIds = models.map((model) => model.id);
  for (let offset = 0; offset < modelIds.length; offset += 40) {
    let testsQuery = db.from("ai_model_key_tests").update({ test_status: "untested", test_error: "Provider settings changed; retest this model.", tested_at: null }).in("model_id", modelIds.slice(offset, offset + 40));
    if (businessId) testsQuery = testsQuery.eq("business_id", businessId);
    const testsUpdate = await testsQuery;
    if (testsUpdate.error) throw new Error("Provider model tests could not be reset safely.");
  }
  if (!businessId) {
    const modelsUpdate = await db.from("ai_models").update({ test_status: "untested", test_error: "Provider settings changed; retest this model.", test_ok: null, tested_key_id: null, last_tested_at: null }).eq("provider_id", providerId);
    if (modelsUpdate.error) throw new Error("Provider models could not be marked for retesting.");
  }
}

/** The caller authorizes the saved key's scope before invoking this privileged helper. */
export async function discoverSavedKey(db: Db, keyId: string, businessId: string | null) {
  let query = db.from("ai_provider_keys").select("id,provider_id,ciphertext,iv,business_id,scope,rotated_at,last_test_ok").eq("id", keyId).eq("scope", businessId ? "business" : "platform");
  query = businessId ? query.eq("business_id", businessId) : query.is("business_id", null);
  const key = await query.single();
  if (key.error || !key.data) throw new Error("The saved key is not available in this scope.");
  const provider = await db.from("ai_providers").select("*").eq("id", key.data.provider_id).eq("catalogue_only", false).is("deleted_at", null).single();
  if (provider.error || !provider.data || (provider.data.business_owned && provider.data.business_id !== businessId)) throw new Error("The provider is not available in this scope.");
  const protocol = provider.data.protocol;
  if (protocol !== "openai" && protocol !== "anthropic" && protocol !== "gemini" && protocol !== "custom") throw new Error("Unsupported provider protocol.");
  const extra_headers: Record<string, string> = {};
  if (provider.data.extra_headers && typeof provider.data.extra_headers === "object" && !Array.isArray(provider.data.extra_headers)) {
    for (const [name, value] of Object.entries(provider.data.extra_headers)) if (typeof value === "string") extra_headers[name] = value;
  }
  const secret = process.env['AI_KEYS_SECRET'];
  if (!secret) throw new Error("AI key encryption is unavailable.");
  try {
    const ids = await providerModels({ ...provider.data, protocol, extra_headers }, await decryptSecret(key.data.ciphertext, key.data.iv, secret));
    const count = await saveDiscoveredModels(db, provider.data.id, ids);
    const unavailable = !businessId ? await reconcileMissingDiscoveredModels(db, provider.data.id, ids) : 0;
    let update = db.from("ai_provider_keys").update({ discovery_status: "ok", last_discovered_at: new Date().toISOString(), discovery_error: null, discovered_model_count: count }).eq("id", keyId);
    update = key.data.rotated_at ? update.eq("rotated_at", key.data.rotated_at) : update.is("rotated_at", null);
    const result = await update;
    if (result.error) throw new Error("Discovery status could not be saved.");
    // Automatic background test: a successful authenticated model listing is the same check as the manual
    // "Test" button, so a never-tested key switches on by itself. Keys that failed or were tested before keep their state.
    if (key.data.last_test_ok === null) {
      const now = new Date().toISOString();
      let activate = db.from("ai_provider_keys").update({ last_test_ok: true, last_test_at: now, last_error: "", active: true }).eq("id", keyId).is("last_test_ok", null);
      activate = key.data.rotated_at ? activate.eq("rotated_at", key.data.rotated_at) : activate.is("rotated_at", null);
      const activated = await activate;
      if (!activated.error && (!businessId || provider.data.business_owned)) {
        let prov = db.from("ai_providers").update({ active: true, verification: "verified", last_verified_at: now }).eq("id", provider.data.id);
        prov = businessId ? prov.eq("business_id", businessId) : prov;
        const provRes = await prov;
        if (provRes.error) console.error("[discoverSavedKey] provider activation failed", provRes.error.message);
      }
    }
    return { ok: true, models: count, unavailable, error: "" };
  } catch (error) {
    const message = redactErrorText(error instanceof Error ? error.message : "Discovery failed").slice(0, 500);
    await db.from("ai_provider_keys").update({ discovery_status: /discovery unsupported/i.test(message) ? "unsupported" : "failed", last_discovered_at: new Date().toISOString(), discovery_error: message }).eq("id", keyId);
    return { ok: false, models: 0, unavailable: 0, error: message };
  }
}

/** A persisted round-robin cursor bounds each scheduled run without skipping later tenants. */
export async function refreshAllKeyScopes(db: Db, limit = 200) {
  const keys = await readAllPages((from, to) => db.from("ai_provider_keys").select("id,business_id,scope,last_discovered_at").eq("active", true).order("id").range(from, to));
  keys.sort((a, b) => (a.last_discovered_at ?? "").localeCompare(b.last_discovered_at ?? "") || a.id.localeCompare(b.id));
  let models = 0;
  const errors: { provider: string; error: string }[] = [];
  const target = keys.slice(0, limit);
  for (let i = 0; i < target.length; i += 4) {
    await Promise.all(target.slice(i, i + 4).map(async (key) => {
      if (key.business_id) {
        const business = await db.from("businesses").select("account_status,deleted_at,archived_at").eq("id", key.business_id).single();
        if (
          business.error ||
          business.data?.account_status !== "active" ||
          business.data?.deleted_at ||
          business.data?.archived_at
        ) {
          const pauseRes = await db.from("ai_provider_keys").update({ last_discovered_at: new Date().toISOString(), discovery_status: "paused" }).eq("id", key.id);
          if (pauseRes.error) console.error("[refreshAllKeyScopes] pause update failed", pauseRes.error.message);
          return;
        }
      }
      try {
        const result = await discoverSavedKey(db, key.id, key.business_id);
        models += result.models;
        if (!result.ok) errors.push({ provider: key.id, error: result.error });
      } catch (error) {
        const message = redactErrorText(error instanceof Error ? error.message : "Discovery failed").slice(0, 500);
        await db.from("ai_provider_keys").update({ last_discovered_at: new Date().toISOString(), discovery_status: "failed", discovery_error: message }).eq("id", key.id);
        errors.push({ provider: key.id, error: message });
      }
    }));
  }
  return { providers: Math.min(keys.length, limit), added: models, errors };
}