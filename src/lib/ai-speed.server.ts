// "Fastest model" selection: ranks each scope's working models by measured response time / custom policy,
// and runs frequent speed checks. Business rankings only use that business's own tested keys (no cross-tenant reads).
import { nextLatency, type ModelPoolEntry } from "./ai-features";
import { rankModelsCustom, type CustomSelectionMode, type RankingWeights, type SpeedMetric } from "./ai-custom-policy";
import { isPaused, rankModels, type RankRow } from "./ai-health";
import { isTextGenerationModelType, modelAllowedForBusiness, providerAllowedForBusiness, type BusinessAiAccess } from "./ai-hub-rules";
import { readAllPages } from "./complete-read";
import type { UntypedDbClient } from "./untyped-db";

type Db = UntypedDbClient;
type TestRow = { key_id: string; model_id: string; business_id: string | null; key_version: string | null; avg_latency_ms: number | null; speed_checked_at: string | null;
  test_status: string; recent_latencies: number[] | null; recent_ttfts: number[] | null; recent_outcomes: boolean[] | null; consecutive_failures: number | null; last_failure_kind: string | null; excluded_until: string | null;
  ai_models: { provider_id: string; model_id: string; status: string; model_type: string; price_in_per_m: number | null; price_out_per_m: number | null } | null;
  ai_provider_keys: { active: boolean; last_test_ok: boolean | null; rotated_at: string | null } | null };

const SELECT = "key_id, model_id, business_id, key_version, avg_latency_ms, speed_checked_at, test_status, recent_latencies, recent_ttfts, recent_outcomes, consecutive_failures, last_failure_kind, excluded_until, ai_models!inner(provider_id, model_id, status, model_type, price_in_per_m, price_out_per_m), ai_provider_keys!inner(active, last_test_ok, rotated_at)";

function usable(r: TestRow): boolean {
  return !!r.ai_models && !!r.ai_provider_keys?.active && r.ai_provider_keys.last_test_ok === true
    && (r.key_version ?? null) === (r.ai_provider_keys.rotated_at ?? null)
    && r.ai_models.status === "enabled" && isTextGenerationModelType(r.ai_models.model_type);
}

/** Automatic routing pool: healthy, measured models ranked by real recent latency or custom weights. */
export async function fastestModelPool(db: Db, scope: "platform" | "business", businessId: string | null,
  access?: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null,
  rank: {
    selection: Exclude<CustomSelectionMode, "manual">;
    minSuccessRate: number;
    limit?: number;
    speedMetric?: SpeedMetric;
    maxLatencyMs?: number | null;
    weights?: RankingWeights;
  } = { selection: "fastest", minSuccessRate: 80 }): Promise<ModelPoolEntry[]> {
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
  const rows: RankRow[] = data.filter(usable)
    .filter((r) => scope === "platform" || (providerAllowedForBusiness(access ?? null, r.ai_models!.provider_id) && modelAllowedForBusiness(access ?? null, r.ai_models!.model_id)))
    .map((r) => {
      const pin = r.ai_models!.price_in_per_m; const pout = r.ai_models!.price_out_per_m;
      return { ...r, provider_id: r.ai_models!.provider_id, model_id: r.ai_models!.model_id, cost_per_1k: pin != null || pout != null ? ((pin ?? 0) + (pout ?? 0)) / 1000 : null };
    });
  if (rank.selection === "fastest" && !rank.speedMetric && rank.maxLatencyMs == null && !rank.weights) {
    return rankModels(rows, "fastest", rank.minSuccessRate, rank.limit ?? 5);
  }
  return rankModelsCustom(rows, {
    mode: rank.selection,
    minSuccessRate: rank.minSuccessRate,
    speedMetric: rank.speedMetric ?? "ttft",
    maxLatencyMs: rank.maxLatencyMs ?? null,
    ...(rank.weights ? { weights: rank.weights } : {}),
    limit: rank.limit ?? 5,
  });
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
 * optionally re-checking recovered transient failures and newly enabled untested models.
 * Stops cleanly before `maxDurationMs` so interactive button clicks never hit a 504 gateway timeout.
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
  const statuses = ["ok", ...(includeRecovered ? ["failed"] : []), ...(includeUntested ? ["untested"] : [])];
  let q = db
    .from("ai_model_key_tests")
    .select(SELECT)
    .in("test_status", statuses)
    .order("speed_checked_at", { ascending: true, nullsFirst: true })
    .order("key_id")
    .order("model_id")
    .limit(Math.max(500, batchLimit * 2));
  if (opts.businessId) q = q.eq("business_id", opts.businessId);
  else if (opts.scope === "platform") q = q.eq("scope", "platform").is("business_id", null);
  else if (opts.scope === "business") q = q.eq("scope", "business");
  const { data, error } = await q;
  if (error) throw new Error("Speed check list could not be loaded.");
  const nowMs = Date.now();
  const rows = ((data ?? []) as TestRow[])
    .filter(usable)
    .filter((r) => {
      if (r.test_status === "ok" || (includeUntested && r.test_status === "untested")) return true;
      if (!includeRecovered) return false;
      const transient = r.last_failure_kind === "rate" || r.last_failure_kind === "timeout" || r.last_failure_kind === "server";
      return transient && !isPaused(r, nowMs);
    })
    .slice(0, batchLimit);

  const { runModelTest } = await import("./ai-model-test.server");
  const checkedAt = new Date().toISOString();
  const out: SpeedCheckSummary = {
    checked: 0,
    ok: 0,
    failed: 0,
    remaining: 0,
    partial: false,
    fastestModel: null,
    fastestProvider: null,
    fastestMs: null,
    checkedAt,
  };

  for (let i = 0; i < rows.length; i += concurrency) {
    if (i > 0 && Date.now() - startedAt >= maxDurationMs) {
      out.remaining = rows.length - i;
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
            await db
              .from("ai_model_key_tests")
              .update({ avg_latency_ms: nextLatency(r.avg_latency_ms, res.ms), last_latency_ms: res.ms, speed_checked_at: now })
              .eq("key_id", r.key_id)
              .eq("model_id", r.model_id);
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
