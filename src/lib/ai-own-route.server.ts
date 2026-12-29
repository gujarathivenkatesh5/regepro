// Server helper: works out which provider/model a business's own tested keys use when the owner hasn't picked one.
// Rules are pure in ai-features.ts (pickOwnKeyRoute); this only loads the rows. Reads are scoped to one business.
import { modelAllowedForBusiness, providerAllowedForBusiness, isRunnableTextGenerationModel, isTextGenerationModelType, type BusinessAiAccess } from "./ai-hub-rules";
import { pickOwnKeyRoute, verifiedKeyProviders, type OwnKeyRef, type OwnModelRef, type OwnRoute } from "./ai-features";
import { readAllPages } from "./complete-read";
import type { UntypedDbClient } from "./untyped-db";

type Db = UntypedDbClient;

export async function loadOwnKeys(db: Db, businessId: string): Promise<OwnKeyRef[]> {
  return readAllPages<OwnKeyRef>((from, to) =>
    db
      .from<OwnKeyRef>("ai_provider_keys")
      .select("provider_id, priority, active, last_test_ok")
      .eq("business_id", businessId)
      .eq("scope", "business")
      .order("id")
      .range(from, to),
  );
}

export async function resolveOwnKeyRoute(db: Db, businessId: string, access: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null, keys?: OwnKeyRef[]): Promise<OwnRoute | null> {
  const own = keys ?? await loadOwnKeys(db, businessId);
  const providerIds = verifiedKeyProviders(own);
  if (!providerIds.length) return null;
  const [models, providers] = await Promise.all([
    readAllPages<OwnModelRef & { id: string }>((from, to) => db.from<OwnModelRef & { id: string }>("ai_models").select("id,provider_id,model_id,status,test_status,model_type").in("provider_id", providerIds).eq("status", "enabled").order("id").range(from, to)).then((data) => ({ data, error: null })),
    db.from("ai_providers").select("id, default_model, business_owned, business_id").in("id", providerIds).is("deleted_at", null),
  ]);
  if (models.error || providers.error) return null;
  // Never borrow another business's own gateway.
  const provRows = ((providers.data ?? []) as { id: string; default_model: string | null; business_owned: boolean | null; business_id: string | null }[]).filter((p) => !p.business_owned || p.business_id === businessId);
  const providerDefaults: Record<string, string | null> = {};
  for (const p of provRows) providerDefaults[p.id] = p.default_model;
  const allowedIds = new Set(provRows.map((p) => p.id));
  const [tests, activeKeys] = await Promise.all([
    readAllPages<{
      model_id: string;
      key_id: string;
      key_version: string | null;
      test_status: string;
      last_ttft_ms: number | null;
      avg_latency_ms: number | null;
      last_latency_ms: number | null;
    }>((from, to) =>
      db
        .from<{
          model_id: string;
          key_id: string;
          key_version: string | null;
          test_status: string;
          last_ttft_ms: number | null;
          avg_latency_ms: number | null;
          last_latency_ms: number | null;
        }>("ai_model_key_tests")
        .select("model_id,key_id,key_version,test_status,last_ttft_ms,avg_latency_ms,last_latency_ms")
        .eq("business_id", businessId)
        .eq("scope", "business")
        .order("key_id")
        .order("model_id")
        .range(from, to),
    ),
    readAllPages<{ id: string; rotated_at: string | null }>((from, to) =>
      db
        .from<{ id: string; rotated_at: string | null }>("ai_provider_keys")
        .select("id,rotated_at")
        .eq("business_id", businessId)
        .eq("scope", "business")
        .eq("active", true)
        .eq("last_test_ok", true)
        .order("id")
        .range(from, to),
    ),
  ]);
  const keyVersionById = new Map(activeKeys.map((k) => [k.id, k.rotated_at ?? null]));
  const bestSpeedByModel = new Map<string, number>();
  for (const t of tests) {
    if (t.test_status !== "ok" || !keyVersionById.has(t.key_id)) continue;
    if ((t.key_version ?? null) !== keyVersionById.get(t.key_id)) continue;
    const ms = t.last_ttft_ms ?? t.avg_latency_ms ?? t.last_latency_ms ?? Number.MAX_SAFE_INTEGER;
    const prev = bestSpeedByModel.get(t.model_id);
    if (prev === undefined || ms < prev) bestSpeedByModel.set(t.model_id, ms);
  }
  const verifiedModels = new Set(bestSpeedByModel.keys());
  const rankedModels = (models.data ?? [])
    .map((m) => ({ ...m, test_status: verifiedModels.has(m.id) ? "ok" : "untested" }))
    .sort((a, b) => {
      const sa = bestSpeedByModel.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const sb = bestSpeedByModel.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return sa - sb;
    });
  // Prefer fastest measured working model across the business's verified providers, with 2nd fastest as backup.
  const workingFast = rankedModels.filter((m) => verifiedModels.has(m.id) && allowedIds.has(m.provider_id) && providerAllowedForBusiness(access, m.provider_id) && modelAllowedForBusiness(access, m.model_id) && isRunnableTextGenerationModel(m));
  if (workingFast.length > 0) {
    const first = workingFast[0]!;
    const backup = workingFast.find((m) => m.id !== first.id);
    return {
      providerId: first.provider_id,
      model: first.model_id,
      backupProviderId: backup ? backup.provider_id : null,
      backupModel: backup ? backup.model_id : "",
    };
  }
  return pickOwnKeyRoute({
    keys: own.filter((k) => allowedIds.has(k.provider_id)),
    models: rankedModels,
    providerDefaults,
    isRunnable: isRunnableTextGenerationModel,
    isAllowed: (pid, model) => providerAllowedForBusiness(access, pid) && modelAllowedForBusiness(access, model),
  });
}

function speedHintScore(modelId: string): number {
  const m = modelId.toLowerCase();
  if (m.includes("flash-lite") || m.includes("nano")) return 0;
  if (m.includes("flash") || m.includes("mini") || m.includes("haiku") || m.includes("instant")) return 1;
  if (m.includes("pro") || m.includes("opus") || m.includes("thinking")) return 3;
  return 2;
}

/**
 * After a key passes its connection test, make sure it can actually generate: when no model has a live
 * successful test on this key yet, run one real tiny test prioritizing the fastest model (flash-lite/mini/default),
 * trying at most two. Stops on key, quota or billing errors. Returns the model that passed, or null.
 */
export async function verifyOneOwnModel(db: Db, businessId: string, keyId: string, providerId: string, access: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null): Promise<string | null> {
  if (!providerAllowedForBusiness(access, providerId)) return null;
  const [keyRow, existing] = await Promise.all([
    db.from("ai_provider_keys").select("rotated_at").eq("id", keyId).eq("business_id", businessId).maybeSingle(),
    db.from("ai_model_key_tests").select("model_id,key_version").eq("key_id", keyId).eq("business_id", businessId).eq("test_status", "ok").limit(50),
  ]);
  if (keyRow.error || existing.error) return null;
  const currentVersion = ((keyRow.data as { rotated_at?: string | null } | null)?.rotated_at) ?? null;
  const okRows = (existing.data ?? []) as { model_id: string; key_version?: string | null }[];
  if (okRows.some((r) => (r.key_version ?? null) === currentVersion)) return null;
  const [models, provider] = await Promise.all([
    db.from("ai_models").select("id, model_id, status, model_type").eq("provider_id", providerId).in("status", ["enabled", "pending", "discovered"]).order("model_id").limit(200),
    db.from("ai_providers").select("default_model, business_owned").eq("id", providerId).maybeSingle(),
  ]);
  if (models.error) return null;
  const provInfo = provider.data as { default_model?: string | null; business_owned?: boolean | null } | null;
  const preferred = provInfo?.default_model ?? null;
  const isOwnGateway = Boolean(provInfo?.business_owned);
  const candidates = ((models.data ?? []) as { id: string; model_id: string; status: string; model_type: string | null }[])
    .filter((m) => (m.status === "enabled" || isOwnGateway) && isTextGenerationModelType(m.model_type) && modelAllowedForBusiness(access, m.model_id))
    .sort((a, b) => {
      const enabledDiff = Number(b.status === "enabled") - Number(a.status === "enabled");
      if (enabledDiff !== 0) return enabledDiff;
      const sa = speedHintScore(a.model_id);
      const sb = speedHintScore(b.model_id);
      if (sa !== sb) return sa - sb;
      return Number(b.model_id === preferred) - Number(a.model_id === preferred);
    });
  const { runModelTest } = await import("./ai-model-test.server");
  for (const m of candidates.slice(0, 2)) {
    const r = await runModelTest(db, m.id, keyId, { businessId, scope: "business" });
    if (r.ok) return r.model;
    if (r.errorKind && ["auth", "quota", "rate", "blocked"].includes(r.errorKind)) return null;
  }
  return null;
}
