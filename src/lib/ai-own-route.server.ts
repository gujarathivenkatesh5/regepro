// Server helper: works out which provider/model a business's own tested keys use when the owner hasn't picked one.
// Rules are pure in ai-features.ts (pickOwnKeyRoute); this only loads the rows. Reads are scoped to one business.
import { modelAllowedForBusiness, providerAllowedForBusiness, isRunnableTextGenerationModel, isTextGenerationModelType, type BusinessAiAccess } from "./ai-hub-rules";
import { pickOwnKeyRoute, verifiedKeyProviders, type OwnKeyRef, type OwnModelRef, type OwnRoute } from "./ai-features";
import { readAllPages } from "./complete-read";

type Db = { from: (t: string) => any };

export async function loadOwnKeys(db: Db, businessId: string): Promise<OwnKeyRef[]> {
  const { data, error } = await db.from("ai_provider_keys").select("provider_id, priority, active, last_test_ok").eq("business_id", businessId).eq("scope", "business");
  if (error) throw new Error("AI keys could not be loaded.");
  return (data ?? []) as OwnKeyRef[];
}

export async function resolveOwnKeyRoute(db: Db, businessId: string, access: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null, keys?: OwnKeyRef[]): Promise<OwnRoute | null> {
  const own = keys ?? await loadOwnKeys(db, businessId);
  const providerIds = verifiedKeyProviders(own);
  if (!providerIds.length) return null;
  const [models, providers] = await Promise.all([
    readAllPages<OwnModelRef & { id: string }>((from, to) => db.from("ai_models").select("id,provider_id,model_id,status,test_status,model_type").in("provider_id", providerIds).eq("status", "enabled").order("id").range(from, to)).then((data) => ({ data, error: null })),
    db.from("ai_providers").select("id, default_model, business_owned, business_id").in("id", providerIds).is("deleted_at", null),
  ]);
  if (models.error || providers.error) return null;
  // Never borrow another business's own gateway.
  const provRows = ((providers.data ?? []) as { id: string; default_model: string | null; business_owned: boolean | null; business_id: string | null }[]).filter((p) => !p.business_owned || p.business_id === businessId);
  const providerDefaults: Record<string, string | null> = {};
  for (const p of provRows) providerDefaults[p.id] = p.default_model;
  const allowedIds = new Set(provRows.map((p) => p.id));
  const tests = await readAllPages<{ model_id: string; key_id: string; test_status: string }>((from, to) => db.from("ai_model_key_tests").select("model_id,key_id,test_status").eq("business_id", businessId).eq("scope", "business").order("key_id").order("model_id").range(from, to));
  const activeKeys = await readAllPages<{ id: string }>((from, to) => db.from("ai_provider_keys").select("id").eq("business_id", businessId).eq("scope", "business").eq("active", true).eq("last_test_ok", true).order("id").range(from, to));
  const keyIds = new Set(activeKeys.map((k) => k.id));
  const verifiedModels = new Set(tests.filter((t) => t.test_status === "ok" && keyIds.has(t.key_id)).map((t) => t.model_id));
  return pickOwnKeyRoute({
    keys: own.filter((k) => allowedIds.has(k.provider_id)),
    models: (models.data ?? []).map((m) => ({ ...m, test_status: verifiedModels.has(m.id) ? "ok" : "untested" })),
    providerDefaults,
    isRunnable: isRunnableTextGenerationModel,
    isAllowed: (pid, model) => providerAllowedForBusiness(access, pid) && modelAllowedForBusiness(access, model),
  });
}

/**
 * After a key passes its connection test, make sure it can actually generate: when no model has a live
 * successful test on this key yet, run one real tiny test on the provider's default (or first approved) text model,
 * trying at most two. Stops on key, quota or billing errors. Returns the model that passed, or null.
 */
export async function verifyOneOwnModel(db: Db, businessId: string, keyId: string, providerId: string, access: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null): Promise<string | null> {
  if (!providerAllowedForBusiness(access, providerId)) return null;
  const existing = await db.from("ai_model_key_tests").select("model_id").eq("key_id", keyId).eq("business_id", businessId).eq("test_status", "ok").limit(1);
  if (existing.error || (existing.data ?? []).length) return null;
  const [models, provider] = await Promise.all([
    db.from("ai_models").select("id, model_id, status, model_type").eq("provider_id", providerId).eq("status", "enabled").order("model_id").limit(200),
    db.from("ai_providers").select("default_model").eq("id", providerId).maybeSingle(),
  ]);
  if (models.error) return null;
  const preferred = (provider.data as { default_model?: string | null } | null)?.default_model ?? null;
  const candidates = ((models.data ?? []) as { id: string; model_id: string; model_type: string | null }[])
    .filter((m) => isTextGenerationModelType(m.model_type) && modelAllowedForBusiness(access, m.model_id))
    .sort((a, b) => Number(b.model_id === preferred) - Number(a.model_id === preferred));
  const { runModelTest } = await import("./ai-model-test.server");
  for (const m of candidates.slice(0, 2)) {
    const r = await runModelTest(db, m.id, keyId, { businessId, scope: "business" });
    if (r.ok) return r.model;
    if (r.errorKind && ["auth", "quota", "rate", "blocked"].includes(r.errorKind)) return null;
  }
  return null;
}
