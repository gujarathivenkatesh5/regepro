// "Fastest model" selection: ranks each scope's working models by measured response time / custom policy,
// and runs frequent speed checks. Business rankings only use that business's own tested keys (no cross-tenant reads).
import { keyMatchesScope } from "./ai-branch-rules";
import { type ModelPoolEntry } from "./ai-features";
import { rankModelsCustom, type CustomSelectionMode, type RankingWeights, type SpeedMetric } from "./ai-custom-policy";
import { rankModels, type RankRow } from "./ai-health";
import { isCircuitOpen, isTextGenerationModelType, keyUsable, modelAllowedForBusiness, providerAllowedForBusiness, todayKey, type BusinessAiAccess } from "./ai-hub-rules";
import { chunkIds } from "./chunk";
import { readAllPages } from "./complete-read";
import type { UntypedDbClient } from "./untyped-db";

type Db = UntypedDbClient;
type ProviderRel = {
  active: boolean;
  catalogue_only: boolean;
  deleted_at: string | null;
  circuit_open_until: string | null;
  business_owned: boolean;
  business_id: string | null;
};
type KeyRel = {
  id?: string;
  active: boolean;
  last_test_ok: boolean | null;
  rotated_at: string | null;
  business_id?: string | null;
  cooldown_until?: string | null;
  daily_limit?: number | null;
  used_day?: string | null;
  used_today?: number | null;
  monthly_limit?: number | null;
  used_month?: string | null;
  used_count?: number | null;
  allowed_models?: string[] | null;
  branch_ids?: string[] | null;
  key_group?: string | null;
};
type TestRow = {
  key_id: string;
  model_id: string;
  scope?: "platform" | "business";
  business_id: string | null;
  key_version: string | null;
  avg_latency_ms: number | null;
  speed_checked_at: string | null;
  test_status: string;
  recent_latencies: number[] | null;
  recent_ttfts: number[] | null;
  recent_outcomes: boolean[] | null;
  consecutive_failures: number | null;
  last_failure_kind: string | null;
  excluded_until: string | null;
  ai_models: {
    provider_id: string;
    model_id: string;
    status: string;
    model_type: string;
    price_in_per_m: number | null;
    price_out_per_m: number | null;
    ai_providers?: ProviderRel | null;
  } | null;
  ai_provider_keys: KeyRel | null;
};

const SELECT =
  "key_id, model_id, scope, business_id, key_version, avg_latency_ms, speed_checked_at, test_status, recent_latencies, recent_ttfts, recent_outcomes, consecutive_failures, last_failure_kind, excluded_until, " +
  "ai_models!inner(provider_id, model_id, status, model_type, price_in_per_m, price_out_per_m, ai_providers!inner(active, catalogue_only, deleted_at, circuit_open_until, business_owned, business_id)), " +
  "ai_provider_keys!inner(active, last_test_ok, rotated_at, business_id, cooldown_until, daily_limit, used_day, used_today, monthly_limit, used_month, used_count, allowed_models, branch_ids, key_group)";

function usable(
  r: TestRow,
  opts: { scope?: "platform" | "business"; businessId?: string | null; branchId?: string | null; keyGroup?: string; enforceBranchScope?: boolean; enforceCooldown?: boolean; nowMs?: number } = {},
): boolean {
  const m = r.ai_models;
  const k = r.ai_provider_keys;
  if (!m || !k?.active || k.last_test_ok !== true) return false;
  if ((r.key_version ?? null) !== (k.rotated_at ?? null)) return false;
  if (m.status !== "enabled" || !isTextGenerationModelType(m.model_type)) return false;
  const p = m.ai_providers;
  if (p) {
    if (p.deleted_at || p.catalogue_only || isCircuitOpen(p.circuit_open_until, opts.nowMs)) return false;
    const effectiveScope = opts.scope ?? (r.business_id ? "business" : "platform");
    const bizId = opts.businessId !== undefined ? opts.businessId : r.business_id;
    if (effectiveScope === "platform") {
      if (p.business_owned || !p.active) return false;
    } else if (p.business_owned && (p.business_id !== bizId || !p.active)) {
      return false;
    }
  }
  const day = todayKey();
  const now = opts.nowMs ?? Date.now();
  if (opts.enforceCooldown !== false && k.cooldown_until && Date.parse(k.cooldown_until) > now) return false;
  const effectiveBiz = opts.scope === "platform" ? null : opts.businessId !== undefined ? opts.businessId : r.business_id;
  if (opts.enforceBranchScope !== false && (opts.branchId !== undefined || (opts.keyGroup ?? "") !== "" || k.branch_ids !== undefined)) {
    if (!keyMatchesScope(
      { business_id: k.business_id !== undefined ? k.business_id : effectiveBiz, ...(k.branch_ids ? { branch_ids: k.branch_ids } : {}), ...(k.key_group ? { key_group: k.key_group } : {}) },
      effectiveBiz ?? null,
      opts.branchId ?? null,
      opts.keyGroup ?? "",
    )) return false;
  }
  if (
    k.daily_limit !== undefined ||
    k.monthly_limit !== undefined ||
    k.allowed_models !== undefined
  ) {
    const okQuota = keyUsable(
      {
        active: k.active,
        last_test_ok: k.last_test_ok,
        daily_limit: k.daily_limit ?? null,
        used_day: k.used_day ?? day,
        used_today: k.used_today ?? 0,
        monthly_limit: k.monthly_limit ?? null,
        used_month: k.used_month ?? day.slice(0, 7),
        used_count: k.used_count ?? 0,
        allowed_models: k.allowed_models ?? [],
      },
      m.model_id,
      day,
    );
    if (!okQuota) return false;
  }
  return true;
}

/** Automatic routing pool: healthy, measured models ranked by real recent latency or custom weights. */
export async function fastestModelPool(
  db: Db,
  scope: "platform" | "business",
  businessId: string | null,
  access?: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null,
  rank: {
    selection: Exclude<CustomSelectionMode, "manual">;
    minSuccessRate: number;
    limit?: number;
    speedMetric?: SpeedMetric;
    maxLatencyMs?: number | null;
    weights?: RankingWeights;
    branchId?: string | null;
    keyGroup?: string;
  } = { selection: "fastest", minSuccessRate: 80 },
): Promise<ModelPoolEntry[]> {
  let data: TestRow[];
  try {
    data = await readAllPages<TestRow>((from, to) => {
      let q = db.from<TestRow>("ai_model_key_tests").select(SELECT).eq("scope", scope).eq("test_status", "ok");
      q = scope === "business" ? q.eq("business_id", businessId) : q.is("business_id", null);
      return q.order("key_id").order("model_id").range(from, to);
    });
  } catch {
    return [];
  }
  const nowMs = Date.now();
  const rows: RankRow[] = data
    .filter((r) => usable(r, { scope, businessId, ...(rank.branchId !== undefined ? { branchId: rank.branchId } : {}), ...(rank.keyGroup ? { keyGroup: rank.keyGroup } : {}), nowMs }))
    .filter((r) => scope === "platform" || (providerAllowedForBusiness(access ?? null, r.ai_models!.provider_id) && modelAllowedForBusiness(access ?? null, r.ai_models!.model_id)))
    .map((r) => {
      const pin = r.ai_models!.price_in_per_m; const pout = r.ai_models!.price_out_per_m;
      return { ...r, provider_id: r.ai_models!.provider_id, model_id: r.ai_models!.model_id, cost_per_1k: pin != null || pout != null ? ((pin ?? 0) + (pout ?? 0)) / 1000 : null };
    });
  if (rank.selection === "fastest" && !rank.speedMetric && rank.maxLatencyMs == null && !rank.weights) {
    return rankModels(rows, "fastest", rank.minSuccessRate, rank.limit ?? 5, nowMs);
  }
  return rankModelsCustom(
    rows,
    {
      mode: rank.selection,
      minSuccessRate: rank.minSuccessRate,
      speedMetric: rank.speedMetric ?? "ttft",
      maxLatencyMs: rank.maxLatencyMs ?? null,
      ...(rank.weights ? { weights: rank.weights } : {}),
      limit: rank.limit ?? 5,
    },
    nowMs,
  );
}

/** Seeds untested `(key_id, model_id)` pairs for active verified keys and enabled text models so new keys/models get benchmarked automatically. */
async function seedMissingSpeedTestPairs(
  db: Db,
  opts: { businessId?: string | null; scope?: "platform" | "business" | "all" },
): Promise<void> {
  try {
    type SeedKey = { id: string; provider_id: string; scope: "platform" | "business"; business_id: string | null; rotated_at: string | null; allowed_models: string[] | null };
    type SeedModel = { id: string; provider_id: string; model_id: string; model_type: string };
    const keys = await readAllPages<SeedKey>((from, to) => {
      let q = db
        .from<SeedKey>("ai_provider_keys")
        .select("id, provider_id, scope, business_id, rotated_at, allowed_models")
        .eq("active", true)
        .eq("last_test_ok", true);
      if (opts.businessId) q = q.eq("business_id", opts.businessId);
      else if (opts.scope === "platform") q = q.eq("scope", "platform").is("business_id", null);
      else if (opts.scope === "business") q = q.eq("scope", "business");
      return q.order("id").range(from, to);
    });
    if (!keys.length) return;
    const provIds = [...new Set(keys.map((k) => k.provider_id))];
    const [models, providers] = await Promise.all([
      readAllPages<SeedModel>((from, to) =>
        db.from<SeedModel>("ai_models").select("id, provider_id, model_id, model_type").in("provider_id", provIds).eq("status", "enabled").order("id").range(from, to),
      ),
      readAllPages<ProviderRel & { id: string }>((from, to) =>
        db.from<ProviderRel & { id: string }>("ai_providers").select("id, active, catalogue_only, deleted_at, circuit_open_until, business_owned, business_id").in("id", provIds).is("deleted_at", null).order("id").range(from, to),
      ),
    ]);
    const provMap = new Map(providers.map((p) => [p.id, p]));
    const textModels = models.filter((m) => isTextGenerationModelType(m.model_type));
    if (!textModels.length) return;

    const existing = new Set<string>();
    for (const keyChunk of chunkIds(keys.map((k) => k.id), 40)) {
      const pairs = await readAllPages<{ key_id: string; model_id: string }>((from, to) =>
        db.from<{ key_id: string; model_id: string }>("ai_model_key_tests").select("key_id, model_id").in("key_id", keyChunk).order("key_id").order("model_id").range(from, to),
      );
      for (const pair of pairs) existing.add(`${pair.key_id}:${pair.model_id}`);
    }

    const toInsert: { key_id: string; model_id: string; scope: "platform" | "business"; business_id: string | null; key_version: string | null; test_status: "untested" }[] = [];
    for (const k of keys) {
      const p = provMap.get(k.provider_id);
      if (!p || p.catalogue_only || p.deleted_at) continue;
      if (k.scope === "platform" && (p.business_owned || !p.active)) continue;
      if (k.scope === "business" && p.business_owned && (p.business_id !== k.business_id || !p.active)) continue;
      const allowList = k.allowed_models ?? [];
      for (const m of textModels) {
        if (m.provider_id !== k.provider_id) continue;
        if (allowList.length > 0 && !allowList.includes(m.model_id)) continue;
        if (existing.has(`${k.id}:${m.id}`)) continue;
        toInsert.push({ key_id: k.id, model_id: m.id, scope: k.scope, business_id: k.business_id, key_version: k.rotated_at ?? null, test_status: "untested" });
      }
    }
    for (const batch of chunkIds(toInsert, 100)) {
      await db.from("ai_model_key_tests").upsert(batch, { onConflict: "key_id,model_id", ignoreDuplicates: true });
    }
  } catch (e) {
    console.error("Failed seeding missing AI speed check pairs", e instanceof Error ? e.message : e);
  }
}

export type SpeedCheckSummary = {
  checked: number;
  ok: number;
  failed: number;
  remaining: number;
  partial: boolean;
  fastestModel: string | null;
  fastestProvider: string | null;
  fastestMs: number | null;
  checkedAt: string;
};

/**
 * Times a tiny real reply from working model/key pairs (oldest check first, bounded concurrency),
 * seeding missing active-key/enabled-model pairs and re-checking previously failed/unavailable pairs so recovered
 * models return immediately to fastest-model pools.
 */
export async function runSpeedChecks(
  db: Db,
  opts: {
    limit?: number;
    businessId?: string | null;
    scope?: "platform" | "business" | "all";
    concurrency?: number;
    includeRecovered?: boolean;
    includeUntested?: boolean;
    perModelTimeoutMs?: number;
    maxDurationMs?: number;
  } = {},
): Promise<SpeedCheckSummary> {
  const batchLimit = Math.max(1, Math.min(2000, opts.limit ?? 500));
  const concurrency = Math.max(1, Math.min(25, opts.concurrency ?? 10));
  const includeRecovered = opts.includeRecovered ?? true;
  const includeUntested = opts.includeUntested ?? true;
  const maxDurationMs = opts.maxDurationMs ?? 300_000;
  const startedAt = Date.now();
  if (includeUntested) {
    await seedMissingSpeedTestPairs(db, {
      ...(opts.businessId !== undefined ? { businessId: opts.businessId } : {}),
      ...(opts.scope !== undefined ? { scope: opts.scope } : {}),
    });
  }
  const statuses = ["ok", ...(includeRecovered ? ["failed", "unavailable"] : []), ...(includeUntested ? ["untested"] : [])];
  const rawData = await readAllPages<TestRow>((from, to) => {
    let q = db
      .from<TestRow>("ai_model_key_tests")
      .select(SELECT)
      .in("test_status", statuses)
      .order("speed_checked_at", { ascending: true, nullsFirst: true })
      .order("key_id")
      .order("model_id");
    if (opts.businessId) q = q.eq("business_id", opts.businessId);
    else if (opts.scope === "platform") q = q.eq("scope", "platform").is("business_id", null);
    else if (opts.scope === "business") q = q.eq("scope", "business");
    return q.range(from, to);
  }).catch(() => {
    throw new Error("Speed check list could not be loaded.");
  });
  let bizAccess: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null = null;
  if (opts.businessId) {
    const ba = await db
      .from<{ allowed_provider_ids?: string[] | null; allowed_model_ids?: string[] | null }>("business_ai_access")
      .select("allowed_provider_ids, allowed_model_ids")
      .eq("business_id", opts.businessId)
      .maybeSingle();
    if (!ba.error && ba.data) {
      bizAccess = {
        allowed_provider_ids: ba.data.allowed_provider_ids ?? [],
        allowed_model_ids: ba.data.allowed_model_ids ?? [],
      };
    }
  }
  const nowMs = Date.now();
  const eligible = rawData
    .filter((r) => usable(r, { ...(opts.scope && opts.scope !== "all" ? { scope: opts.scope } : {}), ...(opts.businessId !== undefined ? { businessId: opts.businessId } : {}), enforceBranchScope: false, nowMs }))
    .filter((r) => !bizAccess || !r.business_id || (providerAllowedForBusiness(bizAccess, r.ai_models!.provider_id) && modelAllowedForBusiness(bizAccess, r.ai_models!.model_id)))
    .filter((r) => {
      if (r.test_status === "ok" || (includeUntested && r.test_status === "untested")) return true;
      return includeRecovered && (r.test_status === "failed" || r.test_status === "unavailable");
    });
  const rows = eligible.slice(0, batchLimit);

  const { runModelTest } = await import("./ai-model-test.server");
  const checkedAt = new Date().toISOString();
  const out: SpeedCheckSummary = {
    checked: 0,
    ok: 0,
    failed: 0,
    remaining: Math.max(0, eligible.length - rows.length),
    partial: eligible.length > rows.length,
    fastestModel: null,
    fastestProvider: null,
    fastestMs: null,
    checkedAt,
  };

  for (let i = 0; i < rows.length; i += concurrency) {
    if (i > 0 && Date.now() - startedAt >= maxDurationMs) {
      out.remaining += rows.length - i;
      out.partial = out.remaining > 0;
      break;
    }
    const slice = rows.slice(i, i + concurrency);
    await Promise.all(
      slice.map(async (r) => {
        out.checked++;
        const scope = r.business_id ? ("business" as const) : ("platform" as const);
        try {
          const res = await runModelTest(db, r.model_id, r.key_id, {
            businessId: r.business_id,
            scope,
            ...(opts.perModelTimeoutMs ? { timeoutMs: opts.perModelTimeoutMs } : {}),
          });
          const now = new Date().toISOString();
          if (res.ok) {
            out.ok++;
            const metric = res.ttftMs ?? res.ms;
            if (out.fastestMs === null || metric < out.fastestMs) {
              out.fastestMs = metric;
              out.fastestModel = res.model;
              out.fastestProvider = res.provider;
            }
          } else {
            out.failed++;
            await db.from("ai_model_key_tests").update({ speed_checked_at: now }).eq("key_id", r.key_id).eq("model_id", r.model_id);
          }
        } catch {
          out.failed++;
        }
      }),
    );
  }
  out.checkedAt = new Date().toISOString();
  return out;
}
