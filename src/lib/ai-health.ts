// Model health and automatic ranking rules (pure; tested in src/test/ai-health.test.ts).
// Every number here comes from real measured attempts stored on ai_model_key_tests; nothing is estimated.
// The rolling windows and the temporary pause are written atomically by the record_ai_model_outcome database function.
import type { ModelPoolEntry } from "./ai-features";

export type ModelSelection = "manual" | "fastest" | "balanced";
export const MODEL_SELECTIONS: readonly { id: ModelSelection; label: string; hint: string }[] = [
  { id: "manual", label: "Preferred models (I pick)", hint: "Requests use the models chosen per task, then their backups." },
  { id: "fastest", label: "Fastest tested model (strict single model)", hint: "Automatically picks the single fastest healthy model and routes all requests to that model only — no slower backups." },
  { id: "balanced", label: "Balanced", hint: "Weighs measured speed, success rate and price together." },
];
export function parseModelSelection(v: unknown): ModelSelection {
  return v === "fastest" || v === "balanced" ? v : "manual";
}

export const SPEED_CHECK_INTERVAL_MINUTES = [1, 2, 5, 10, 15, 30, 60, 180, 360, 720, 1440] as const;
export type SpeedCheckIntervalMinutes = (typeof SPEED_CHECK_INTERVAL_MINUTES)[number];
export const DEFAULT_FASTEST_CHECK_MINUTES: SpeedCheckIntervalMinutes = 5;
export const SPEED_CHECK_REDIS_KEY = "rgp:ai:speed_check_minutes";

export function isFastestOnlyMode(selection: string | null | undefined): boolean {
  return selection === "fastest";
}

export function normalizeSpeedCheckMinutes(value: unknown, fallbackHours = 1): SpeedCheckIntervalMinutes {
  const num = Number(value);
  if ((SPEED_CHECK_INTERVAL_MINUTES as readonly number[]).includes(num)) {
    return num as SpeedCheckIntervalMinutes;
  }
  const fromHours = Math.max(1, Number(fallbackHours) || 1) * 60;
  if ((SPEED_CHECK_INTERVAL_MINUTES as readonly number[]).includes(fromHours)) {
    return fromHours as SpeedCheckIntervalMinutes;
  }
  return DEFAULT_FASTEST_CHECK_MINUTES;
}

export function speedCheckIntervalLabel(minutes: number): string {
  if (minutes < 60) return `Every ${minutes} min`;
  const hrs = minutes / 60;
  return hrs === 1 ? "Every 1 hour" : `Every ${hrs} hours`;
}

export function speedCheckDueMinutes(last: string | null | undefined, minutes: number, now = Date.now()): boolean {
  if (!last) return true;
  const ts = new Date(last).getTime();
  if (!Number.isFinite(ts)) return true;
  return now - ts >= Math.max(1, minutes) * 60_000 - 30_000;
}

export const FAST_MS = 2500;
export const SLOW_MS = 8000;
export const MIN_SAMPLES = 1;

export type HealthStatus = "not_tested" | "fast" | "healthy" | "slow" | "degraded" | "rate_limited" | "paused" | "auth_failed" | "invalid_model" | "unavailable";
export const HEALTH_LABEL: Record<HealthStatus, string> = {
  not_tested: "Not tested", fast: "Fast", healthy: "Healthy", slow: "Slow", degraded: "Degraded", rate_limited: "Rate limited",
  paused: "Temporarily paused", auth_failed: "Key rejected", invalid_model: "Invalid model ID", unavailable: "Unavailable",
};

export type HealthRow = {
  test_status: string;
  recent_latencies?: number[] | null;
  recent_ttfts?: number[] | null;
  recent_outcomes?: boolean[] | null;
  consecutive_failures?: number | null;
  last_failure_kind?: string | null;
  excluded_until?: string | null;
};

export function median(values: readonly number[] | null | undefined): number | null {
  const v = (values ?? []).filter((n) => Number.isFinite(n)).slice().sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : Math.round((v[mid - 1]! + v[mid]!) / 2);
}

/** Share of recent attempts that succeeded, 0–100, or null with no attempts yet. */
export function successRate(outcomes: readonly boolean[] | null | undefined): number | null {
  const o = outcomes ?? [];
  if (!o.length) return null;
  return Math.round((o.filter(Boolean).length / o.length) * 100);
}

/** The latency used for ranking: median time to first words when measured, otherwise median total time. */
export function rankingLatency(r: HealthRow): number | null {
  return median(r.recent_ttfts) ?? median(r.recent_latencies);
}

export function isPaused(r: HealthRow, now = Date.now()): boolean {
  return !!r.excluded_until && new Date(r.excluded_until).getTime() > now;
}

export function classifyHealth(r: HealthRow, minSuccessRate: number, now = Date.now()): HealthStatus {
  if (r.test_status === "untested" || r.test_status === "testing") return "not_tested";
  if (r.test_status === "unsupported") return "invalid_model";
  if (r.test_status === "unavailable") return "unavailable";
  if (r.test_status === "failed") return r.last_failure_kind === "auth" ? "auth_failed" : r.last_failure_kind === "model" ? "invalid_model" : "unavailable";
  if (isPaused(r, now)) return r.last_failure_kind === "rate" ? "rate_limited" : "paused";
  const rate = successRate(r.recent_outcomes);
  if (rate !== null && rate < minSuccessRate) return "degraded";
  const ms = rankingLatency(r);
  if (ms === null) return "healthy";
  if (ms <= FAST_MS) return "fast";
  if (ms >= SLOW_MS) return "slow";
  return "healthy";
}

/** Only verified, unpaused models that meet the success threshold may be picked automatically. */
export function eligibleForAuto(r: HealthRow, minSuccessRate: number, now = Date.now()): boolean {
  const h = classifyHealth(r, minSuccessRate, now);
  return h === "fast" || h === "healthy" || h === "slow";
}

export type RankRow = HealthRow & { provider_id: string; model_id: string; cost_per_1k?: number | null };

/**
 * Orders eligible models for automatic routing. Measured models always come before unmeasured ones
 * (an untested model is never ranked ahead of a proven one). "balanced" scales latency by unreliability and price.
 */
export function rankModels(rows: readonly RankRow[], selection: Exclude<ModelSelection, "manual">, minSuccessRate: number, limit = 5, now = Date.now()): ModelPoolEntry[] {
  const costs = rows.map((r) => r.cost_per_1k).filter((c): c is number => typeof c === "number" && c > 0);
  const cheapest = costs.length ? Math.min(...costs) : null;
  const score = (r: RankRow): number => {
    const ms = rankingLatency(r);
    if (ms === null) return Infinity;
    if (selection === "fastest") return ms;
    const rate = (successRate(r.recent_outcomes) ?? 100) / 100;
    const costFactor = cheapest && r.cost_per_1k && r.cost_per_1k > 0 ? 1 + Math.min(2, Math.log2(r.cost_per_1k / cheapest)) * 0.25 : 1;
    return ms * (1 + (1 - rate) * 3) * costFactor;
  };
  const seen = new Set<string>();
  return rows
    .filter((r) => eligibleForAuto(r, minSuccessRate, now))
    .map((r) => ({ r, s: score(r) }))
    .sort((a, b) => a.s - b.s || a.r.model_id.localeCompare(b.r.model_id))
    .filter(({ r }) => { const k = `${r.provider_id}|${r.model_id}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit)
    .map(({ r }) => ({ provider_id: r.provider_id, model_id: r.model_id, ...(r.cost_per_1k != null ? { cost_per_1k: r.cost_per_1k } : {}) }));
}
