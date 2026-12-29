// "Fastest model" selection: ranks each scope's working models by measured response time, and runs frequent
// speed checks. Business rankings only use that business's own tested keys (no cross-tenant reads).
import { nextLatency, type ModelPoolEntry } from "./ai-features";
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

/** Automatic routing pool: healthy, measured models ranked by real recent latency (see rankModels). */
export async function fastestModelPool(db: Db, scope: "platform" | "business", businessId: string | null,
  access?: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null,
  rank: { selection: "fastest" | "balanced"; minSuccessRate: number; limit?: number } = { selection: "fastest", minSuccessRate: 80 }): Promise<ModelPoolEntry[]> {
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
  return rankModels(rows, rank.selection, rank.minSuccessRate, rank.limit ?? 5);
}

export type SpeedCheckSummary = {
  checked: number;
  ok: number;
  failed: number;
  fastestModel: string | null;
  fastestProvider: string | null;
  fastestMs: number | null;
  checkedAt: string;
};

/**
 * Times a tiny real reply from working model/key pairs (oldest check first, bounded concurrency),
 * and re-checks transient-failed pairs whose pause has expired so recovered fast models re-enter ranking.
 */
export async function runSpeedChecks(
  db: Db,
  opts: { limit?: number; businessId?: string | null; scope?: "platform" | "business" | "all"; concurrency?: number } = {},
): Promise<SpeedCheckSummary> {
  const batchLimit = Math.max(1, Math.min(200, opts.limit ?? 20));
  const concurrency = Math.max(1, Math.min(4, opts.concurrency ?? 3));
  let q = db
    .from("ai_model_key_tests")
    .select(SELECT)
    .in("test_status", ["ok", "failed"])
    .order("speed_checked_at", { ascending: true, nullsFirst: true })
    .order("key_id")
    .order("model_id")
    .limit(Math.max(60, batchLimit * 3));
  if (opts.businessId) q = q.eq("business_id", opts.businessId);
  else if (opts.scope === "platform") q = q.eq("scope", "platform").is("business_id", null);
  else if (opts.scope === "business") q = q.eq("scope", "business");
  const { data, error } = await q;
  if (error) throw new Error("Speed check list could not be loaded.");
  const nowMs = Date.now();
  const rows = ((data ?? []) as TestRow[])
    .filter(usable)
    .filter((r) => {
      if (r.test_status === "ok") return true;
      // Re-check transiently failed models once any cooldown/pause window expires so recovered fast models return.
      const transient = r.last_failure_kind === "rate" || r.last_failure_kind === "timeout" || r.last_failure_kind === "server";
      return transient && !isPaused(r, nowMs);
    })
    .slice(0, batchLimit);

  const { runModelTest } = await import("./ai-model-test.server");
  const checkedAt = new Date().toISOString();
  const out: SpeedCheckSummary = { checked: 0, ok: 0, failed: 0, fastestModel: null, fastestProvider: null, fastestMs: null, checkedAt };

  for (let i = 0; i < rows.length; i += concurrency) {
    const slice = rows.slice(i, i + concurrency);
    await Promise.all(
      slice.map(async (r) => {
        out.checked++;
        const scope = r.business_id ? ("business" as const) : ("platform" as const);
        try {
          const res = await runModelTest(db, r.model_id, r.key_id, { businessId: r.business_id, scope });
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
  return out;
}
