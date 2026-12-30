// Server helper: works out which provider/model a business's own tested keys use when the owner hasn't picked one.
// Rules are pure in ai-features.ts (pickOwnKeyRoute); this only loads the rows. Reads are scoped to one business.
import { keyMatchesScope } from "./ai-branch-rules";
import { isCircuitOpen, isRunnableTextGenerationModel, isTextGenerationModelType, keyUsable, modelAllowedForBusiness, providerAllowedForBusiness, todayKey, type BusinessAiAccess } from "./ai-hub-rules";
import { pickOwnKeyRoute, verifiedKeyProviders, type OwnKeyRef, type OwnModelRef, type OwnRoute } from "./ai-features";
import { readAllPages } from "./complete-read";
import type { UntypedDbClient } from "./untyped-db";

type Db = UntypedDbClient;
type ActiveKeyRow = {
  id: string;
  provider_id: string;
  business_id?: string | null;
  branch_ids?: string[];
  key_group?: string;
  rotated_at: string | null;
  cooldown_until: string | null;
  daily_limit: number | null;
  used_day: string;
  used_today: number;
  monthly_limit: number | null;
  used_month: string;
  used_count: number;
  allowed_models: string[];
};

export async function loadOwnKeys(db: Db, businessId: string): Promise<(OwnKeyRef & { business_id?: string | null; branch_ids?: string[]; key_group?: string })[]> {
  return readAllPages<OwnKeyRef & { business_id?: string | null; branch_ids?: string[]; key_group?: string }>((from, to) =>
    db
      .from<OwnKeyRef & { business_id?: string | null; branch_ids?: string[]; key_group?: string }>("ai_provider_keys")
      .select("provider_id, priority, active, last_test_ok, business_id, branch_ids, key_group")
      .eq("business_id", businessId)
      .eq("scope", "business")
      .order("id")
      .range(from, to),
  );
}

/** Verifies whether a business's configured own route currently has at least one usable, live-tested active key. */
export async function isOwnRouteRunnable(
  db: Db,
  businessId: string,
  providerId: string,
  modelId: string,
  access: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null,
  scopeOpts: { branchId?: string | null; keyGroup?: string } = {},
): Promise<boolean> {
  if (!providerId || !modelId) return false;
  if (!providerAllowedForBusiness(access, providerId) || !modelAllowedForBusiness(access, modelId)) return false;
  const [provRes, modelRes, keyRows] = await Promise.all([
    db.from<{ id: string; active: boolean; catalogue_only: boolean; business_owned: boolean; business_id: string | null; circuit_open_until: string | null }>("ai_providers").select("id,active,catalogue_only,business_owned,business_id,circuit_open_until").eq("id", providerId).is("deleted_at", null).maybeSingle(),
    db.from<{ id: string; status: string; model_type: string }>("ai_models").select("id,status,model_type").eq("provider_id", providerId).eq("model_id", modelId).maybeSingle(),
    readAllPages<ActiveKeyRow>((from, to) =>
      db
        .from<ActiveKeyRow>("ai_provider_keys")
        .select("id,provider_id,business_id,branch_ids,key_group,rotated_at,cooldown_until,daily_limit,used_day,used_today,monthly_limit,used_month,used_count,allowed_models")
        .eq("business_id", businessId)
        .eq("scope", "business")
        .eq("provider_id", providerId)
        .eq("active", true)
        .eq("last_test_ok", true)
        .order("id")
        .range(from, to),
    ).catch(() => []),
  ]);
  const p = provRes.data;
  if (provRes.error || !p || p.catalogue_only || isCircuitOpen(p.circuit_open_until)) return false;
  if (p.business_owned && (p.business_id !== businessId || !p.active)) return false;
  const m = modelRes.data;
  if (modelRes.error || !m || m.status !== "enabled" || !isTextGenerationModelType(m.model_type)) return false;
  const day = todayKey();
  const now = Date.now();
  const usableKeys = keyRows.filter((k) =>
    keyMatchesScope(
      { business_id: k.business_id ?? businessId, ...(k.branch_ids ? { branch_ids: k.branch_ids } : {}), ...(k.key_group ? { key_group: k.key_group } : {}) },
      businessId,
      scopeOpts.branchId ?? null,
      scopeOpts.keyGroup ?? "",
    )
    && keyUsable({ ...k, active: true, last_test_ok: true }, modelId, day)
    && (!k.cooldown_until || Date.parse(k.cooldown_until) <= now),
  );
  if (!usableKeys.length) return false;
  const tests = await readAllPages<{ key_id: string; key_version: string | null; test_status: string; excluded_until: string | null }>((from, to) =>
    db
      .from<{ key_id: string; key_version: string | null; test_status: string; excluded_until: string | null }>("ai_model_key_tests")
      .select("key_id,key_version,test_status,excluded_until")
      .eq("business_id", businessId)
      .eq("scope", "business")
      .eq("model_id", m.id)
      .eq("test_status", "ok")
      .order("key_id")
      .range(from, to),
  ).catch(() => []);
  const keyById = new Map(usableKeys.map((k) => [k.id, k.rotated_at ?? null]));
  return tests.some((t) => keyById.has(t.key_id) && (t.key_version ?? null) === keyById.get(t.key_id) && (!t.excluded_until || Date.parse(t.excluded_until) <= now));
}

export async function resolveOwnKeyRoute(
  db: Db,
  businessId: string,
  access: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null,
  keys?: (OwnKeyRef & { business_id?: string | null; branch_ids?: string[]; key_group?: string })[],
  scopeOpts: { branchId?: string | null; keyGroup?: string } = {},
): Promise<OwnRoute | null> {
  const allOwn = keys ?? await loadOwnKeys(db, businessId);
  const own = allOwn.filter((k) =>
    k.branch_ids !== undefined || k.key_group !== undefined || scopeOpts.branchId || scopeOpts.keyGroup
      ? keyMatchesScope(
          { business_id: k.business_id ?? businessId, ...(k.branch_ids ? { branch_ids: k.branch_ids } : {}), ...(k.key_group ? { key_group: k.key_group } : {}) },
          businessId,
          scopeOpts.branchId ?? null,
          scopeOpts.keyGroup ?? "",
        )
      : true,
  );
  const providerIds = verifiedKeyProviders(own);
  if (!providerIds.length) return null;
  const [models, providers, tests, activeKeys] = await Promise.all([
    readAllPages<OwnModelRef & { id: string }>((from, to) => db.from<OwnModelRef & { id: string }>("ai_models").select("id,provider_id,model_id,status,test_status,model_type").in("provider_id", providerIds).eq("status", "enabled").order("id").range(from, to)).then((data) => ({ data, error: null })),
    db.from("ai_providers").select("id, default_model, active, catalogue_only, business_owned, business_id, circuit_open_until").in("id", providerIds).is("deleted_at", null),
    readAllPages<{
      model_id: string;
      key_id: string;
      key_version: string | null;
      test_status: string;
      excluded_until: string | null;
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
          excluded_until: string | null;
          last_ttft_ms: number | null;
          avg_latency_ms: number | null;
          last_latency_ms: number | null;
        }>("ai_model_key_tests")
        .select("model_id,key_id,key_version,test_status,excluded_until,last_ttft_ms,avg_latency_ms,last_latency_ms")
        .eq("business_id", businessId)
        .eq("scope", "business")
        .order("key_id")
        .order("model_id")
        .range(from, to),
    ),
    readAllPages<ActiveKeyRow>((from, to) =>
      db
        .from<ActiveKeyRow>("ai_provider_keys")
        .select("id,provider_id,business_id,branch_ids,key_group,rotated_at,cooldown_until,daily_limit,used_day,used_today,monthly_limit,used_month,used_count,allowed_models")
        .eq("business_id", businessId)
        .eq("scope", "business")
        .eq("active", true)
        .eq("last_test_ok", true)
        .order("id")
        .range(from, to),
    ),
  ]);
  if (models.error || providers.error) return null;
  // Never borrow another business's own gateway, disabled gateway, or open-circuit provider.
  const provRows = ((providers.data ?? []) as { id: string; default_model: string | null; active: boolean; catalogue_only: boolean; business_owned: boolean | null; business_id: string | null; circuit_open_until: string | null }[])
    .filter((p) => !p.catalogue_only && !isCircuitOpen(p.circuit_open_until) && (!p.business_owned || (p.business_id === businessId && p.active)));
  const providerDefaults: Record<string, string | null> = {};
  for (const p of provRows) providerDefaults[p.id] = p.default_model;
  const allowedIds = new Set(provRows.map((p) => p.id));
  const now = Date.now();
  const day = todayKey();
  const modelById = new Map((models.data ?? []).map((m) => [m.id, m]));
  const scopedActiveKeys = activeKeys.filter((k) =>
    keyMatchesScope(
      { business_id: k.business_id ?? businessId, ...(k.branch_ids ? { branch_ids: k.branch_ids } : {}), ...(k.key_group ? { key_group: k.key_group } : {}) },
      businessId,
      scopeOpts.branchId ?? null,
      scopeOpts.keyGroup ?? "",
    ),
  );
  const activeKeyMap = new Map(scopedActiveKeys.map((k) => [k.id, k]));
  const bestSpeedByModel = new Map<string, number>();
  for (const t of tests) {
    if (t.test_status !== "ok") continue;
    const keyRow = activeKeyMap.get(t.key_id);
    if (!keyRow || (t.key_version ?? null) !== (keyRow.rotated_at ?? null)) continue;
    if (t.excluded_until && Date.parse(t.excluded_until) > now) continue;
    if (keyRow.cooldown_until && Date.parse(keyRow.cooldown_until) > now) continue;
    const modelRow = modelById.get(t.model_id);
    if (!modelRow || !keyUsable({ ...keyRow, active: true, last_test_ok: true }, modelRow.model_id, day)) continue;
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
  // Prefer fastest measured working model across the business's verified providers, with a cross-provider or 2nd fastest backup.
  const workingFast = rankedModels.filter((m) => verifiedModels.has(m.id) && allowedIds.has(m.provider_id) && providerAllowedForBusiness(access, m.provider_id) && modelAllowedForBusiness(access, m.model_id) && isRunnableTextGenerationModel(m));
  if (workingFast.length > 0) {
    const first = workingFast[0]!;
    const backup = workingFast.find((m) => m.provider_id !== first.provider_id && m.id !== first.id) ?? workingFast.find((m) => m.id !== first.id);
    return {
      providerId: first.provider_id,
      model: first.model_id,
      backupProviderId: backup ? backup.provider_id : null,
      backupModel: backup ? backup.model_id : "",
      pool: workingFast.slice(0, 5).map((m) => ({ provider_id: m.provider_id, model_id: m.model_id })),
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
  const [allModels, provider] = await Promise.all([
    readAllPages<{ id: string; model_id: string; status: string; model_type: string | null }>((from, to) =>
      db
        .from<{ id: string; model_id: string; status: string; model_type: string | null }>("ai_models")
        .select("id, model_id, status, model_type")
        .eq("provider_id", providerId)
        .in("status", ["enabled", "pending", "discovered"])
        .order("model_id")
        .order("id")
        .range(from, to),
    ).catch(() => null),
    db.from("ai_providers").select("default_model, business_owned").eq("id", providerId).maybeSingle(),
  ]);
  if (!allModels) return null;
  const provInfo = provider.data as { default_model?: string | null; business_owned?: boolean | null } | null;
  const preferred = provInfo?.default_model ?? null;
  const isOwnGateway = Boolean(provInfo?.business_owned);
  const candidates = allModels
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
