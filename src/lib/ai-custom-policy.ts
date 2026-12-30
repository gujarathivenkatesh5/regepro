// Pure customizable AI model-selection, frequent check cadence, and per-feature override rules.
// Shared by Master Admin, business owners, runtime routing (ai.server.ts), and background speed checks.
import { z } from "zod";
import { AI_FEATURE_IDS, type AiFeature, type ModelPoolEntry } from "./ai-features";
import { eligibleForAuto, median, successRate, type HealthRow, type RankRow } from "./ai-health";

export const CUSTOM_SELECTION_MODES = [
  "manual",
  "fastest",
  "balanced",
  "cheapest",
  "most_reliable",
  "custom_weighted",
] as const;
export type CustomSelectionMode = (typeof CUSTOM_SELECTION_MODES)[number];

export const CUSTOM_SELECTION_META: readonly { id: CustomSelectionMode; label: string; hint: string }[] = [
  { id: "fastest", label: "Fastest response", hint: "Picks the lowest measured latency model." },
  { id: "balanced", label: "Balanced", hint: "Balances speed, reliability, and price." },
  { id: "cheapest", label: "Lowest cost", hint: "Prefers free or lowest-cost healthy models, breaking ties by speed." },
  { id: "most_reliable", label: "Most reliable", hint: "Prefers the highest recent success rate, breaking ties by speed." },
  { id: "custom_weighted", label: "Custom weights", hint: "Scores models with your own Speed / Reliability / Cost weights." },
  { id: "manual", label: "Manual preferred", hint: "Uses the models picked per task and provider routes." },
];

export const SPEED_METRICS = ["ttft", "total", "hybrid"] as const;
export type SpeedMetric = (typeof SPEED_METRICS)[number];

export const SPEED_METRIC_META: readonly { id: SpeedMetric; label: string; hint: string }[] = [
  { id: "ttft", label: "First words (TTFT)", hint: "Best for streaming chat & instant reviews." },
  { id: "total", label: "Full reply time", hint: "Best for complete non-streaming drafts." },
  { id: "hybrid", label: "Hybrid (60% TTFT / 40% total)", hint: "Balances fast start with quick finish." },
];

export const QUICK_CHECK_MINUTES = [1, 2, 5, 10, 15, 30, 60, 180, 360, 720, 1440] as const;

export const weightsSchema = z.object({
  speed: z.number().int().min(0).max(100),
  reliability: z.number().int().min(0).max(100),
  cost: z.number().int().min(0).max(100),
});
export type RankingWeights = z.infer<typeof weightsSchema>;

export const featureOverrideSchema = z.object({
  selectionMode: z.enum(CUSTOM_SELECTION_MODES).optional(),
  strictSingleModel: z.boolean().optional(),
  maxLatencyMs: z.number().int().min(500).max(120_000).nullable().optional(),
  minSuccessRate: z.number().int().min(0).max(100).optional(),
});
export type FeaturePolicyOverride = z.infer<typeof featureOverrideSchema>;

const featureOverridesRecordSchema = z
  .record(z.enum(AI_FEATURE_IDS), featureOverrideSchema)
  .default({});

export const customAiPolicySchema = z.object({
  selectionMode: z.enum(CUSTOM_SELECTION_MODES).default("fastest"),
  strictSingleModel: z.boolean().default(true),
  maxPoolSize: z.number().int().min(1).max(50).default(5),
  checkEnabled: z.boolean().default(true),
  checkIntervalMinutes: z.number().int().min(1).max(1440).default(5),
  checkLimitPerRun: z.number().int().min(1).max(1000).default(500),
  checkConcurrency: z.number().int().min(1).max(25).default(10),
  checkIncludeRecovered: z.boolean().default(true),
  checkIncludeUntested: z.boolean().default(true),
  minSuccessRate: z.number().int().min(0).max(100).default(80),
  maxLatencyMs: z.number().int().min(500).max(120_000).nullable().default(null),
  requestTimeoutMs: z.number().int().min(2000).max(180_000).nullable().default(null),
  speedMetric: z.enum(SPEED_METRICS).default("ttft"),
  weights: weightsSchema.default({ speed: 60, reliability: 30, cost: 10 }),
  fallbackOrder: z.enum(["own_first", "managed_first"]).default("own_first"),
  allowBusinessCustomPolicy: z.boolean().default(true),
  allowBuiltinFallback: z.boolean().default(true),
  featureOverrides: featureOverridesRecordSchema,
  updatedAt: z.string().nullable().default(null),
  updatedBy: z.string().nullable().default(null),
});
export type CustomAiPolicy = z.infer<typeof customAiPolicySchema>;

export const businessCustomPolicyPatchSchema = z.object({
  useCustom: z.boolean().default(true),
  selectionMode: z.enum(CUSTOM_SELECTION_MODES).optional(),
  strictSingleModel: z.boolean().optional(),
  maxPoolSize: z.number().int().min(1).max(50).optional(),
  minSuccessRate: z.number().int().min(0).max(100).optional(),
  maxLatencyMs: z.number().int().min(500).max(120_000).nullable().optional(),
  requestTimeoutMs: z.number().int().min(2000).max(180_000).nullable().optional(),
  speedMetric: z.enum(SPEED_METRICS).optional(),
  weights: weightsSchema.optional(),
  fallbackOrder: z.enum(["own_first", "managed_first"]).optional(),
  allowBuiltinFallback: z.boolean().optional(),
  featureOverrides: featureOverridesRecordSchema.optional(),
  updatedAt: z.string().nullable().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type BusinessCustomPolicyPatch = z.infer<typeof businessCustomPolicyPatchSchema>;

export const DEFAULT_CUSTOM_AI_POLICY: CustomAiPolicy = {
  selectionMode: "fastest",
  strictSingleModel: true,
  maxPoolSize: 5,
  checkEnabled: true,
  checkIntervalMinutes: 5,
  checkLimitPerRun: 500,
  checkConcurrency: 10,
  checkIncludeRecovered: true,
  checkIncludeUntested: true,
  minSuccessRate: 80,
  maxLatencyMs: null,
  requestTimeoutMs: null,
  speedMetric: "ttft",
  weights: { speed: 60, reliability: 30, cost: 10 },
  fallbackOrder: "own_first",
  allowBusinessCustomPolicy: true,
  allowBuiltinFallback: true,
  featureOverrides: {},
  updatedAt: null,
  updatedBy: null,
};

/** Redis keys for persisting custom policies cleanly without altering existing DB schemas. */
export const PLATFORM_POLICY_REDIS_KEY = "rgp:ai:custom_policy:platform";
export const businessPolicyRedisKey = (businessId: string) => `rgp:ai:custom_policy:biz:${businessId}`;

/** Maps custom modes back onto the legacy `ai_platform_settings.model_selection` column. */
export function toLegacyModelSelection(mode: CustomSelectionMode): "manual" | "fastest" | "balanced" {
  if (mode === "manual") return "manual";
  if (mode === "fastest") return "fastest";
  return "balanced";
}

export function fromLegacyModelSelection(
  raw: string | null | undefined,
  hours?: number | null,
  minSuccessRate?: number | null,
): CustomAiPolicy {
  const mode: CustomSelectionMode =
    raw === "manual" ? "manual" : raw === "balanced" ? "balanced" : "fastest";
  const hrs = Math.max(1, Number(hours) || 1);
  return {
    ...DEFAULT_CUSTOM_AI_POLICY,
    selectionMode: mode,
    strictSingleModel: mode === "fastest",
    checkIntervalMinutes: mode === "fastest" && hrs <= 1 ? 5 : Math.min(1440, Math.max(1, hrs * 60)),
    minSuccessRate: typeof minSuccessRate === "number" ? Math.min(100, Math.max(0, minSuccessRate)) : 80,
  };
}

export function normalizeWeights(w: RankingWeights): { speed: number; reliability: number; cost: number } {
  const sum = w.speed + w.reliability + w.cost;
  if (sum <= 0) return { speed: 1, reliability: 0, cost: 0 };
  return { speed: w.speed / sum, reliability: w.reliability / sum, cost: w.cost / sum };
}

/** Measures latency using the policy's chosen speed metric. */
export function metricLatency(r: HealthRow, metric: SpeedMetric): number | null {
  const ttft = median(r.recent_ttfts);
  const total = median(r.recent_latencies);
  if (metric === "total") return total ?? ttft;
  if (metric === "hybrid") {
    if (ttft !== null && total !== null) return Math.round(ttft * 0.6 + total * 0.4);
    return ttft ?? total;
  }
  return ttft ?? total;
}

/** Resolves effective policy across Platform → Business override (if permitted) → Feature override. */
export function resolveEffectivePolicy(input: {
  platform: CustomAiPolicy;
  business: BusinessCustomPolicyPatch | null;
  feature: string;
}): {
  selectionMode: CustomSelectionMode;
  strictSingleModel: boolean;
  maxPoolSize: number;
  minSuccessRate: number;
  maxLatencyMs: number | null;
  requestTimeoutMs: number | null;
  speedMetric: SpeedMetric;
  weights: RankingWeights;
  fallbackOrder: "own_first" | "managed_first";
  allowBuiltinFallback: boolean;
  source: "platform" | "business" | "feature";
} {
  const p = input.platform;
  const bizAllowed = p.allowBusinessCustomPolicy && input.business?.useCustom;
  const b = bizAllowed ? input.business! : null;
  const featKey = (AI_FEATURE_IDS as readonly string[]).includes(input.feature) ? (input.feature as AiFeature) : null;
  const pFeat = featKey ? p.featureOverrides[featKey] : undefined;
  const bFeat = featKey && b?.featureOverrides ? b.featureOverrides[featKey] : undefined;

  const baseSelection = b?.selectionMode ?? p.selectionMode;
  const baseStrict = b?.strictSingleModel ?? p.strictSingleModel;
  const baseMaxLat = b && b.maxLatencyMs !== undefined ? b.maxLatencyMs : p.maxLatencyMs;
  const baseMinRate = b?.minSuccessRate ?? p.minSuccessRate;

  const selectionMode = bFeat?.selectionMode ?? pFeat?.selectionMode ?? baseSelection;
  const rawStrict = bFeat?.strictSingleModel ?? pFeat?.strictSingleModel ?? baseStrict;
  const strictSingleModel = selectionMode === "manual" ? false : rawStrict;
  const maxLatencyMs =
    bFeat && bFeat.maxLatencyMs !== undefined
      ? bFeat.maxLatencyMs
      : pFeat && pFeat.maxLatencyMs !== undefined
        ? pFeat.maxLatencyMs
        : baseMaxLat;
  const minSuccessRate = bFeat?.minSuccessRate ?? pFeat?.minSuccessRate ?? baseMinRate;

  const source: "platform" | "business" | "feature" = bFeat || pFeat ? "feature" : b ? "business" : "platform";

  return {
    selectionMode,
    strictSingleModel,
    maxPoolSize: strictSingleModel ? 1 : Math.max(1, Math.min(50, b?.maxPoolSize ?? p.maxPoolSize)),
    minSuccessRate,
    maxLatencyMs,
    requestTimeoutMs: b && b.requestTimeoutMs !== undefined ? b.requestTimeoutMs : p.requestTimeoutMs,
    speedMetric: b?.speedMetric ?? p.speedMetric,
    weights: b?.weights ?? p.weights,
    fallbackOrder: b?.fallbackOrder ?? p.fallbackOrder,
    allowBuiltinFallback: strictSingleModel
      ? false
      : b?.allowBuiltinFallback !== undefined
        ? p.allowBuiltinFallback && b.allowBuiltinFallback
        : p.allowBuiltinFallback,
    source,
  };
}

/**
 * Custom ranking engine supporting fastest, balanced, cheapest, most_reliable, and custom_weighted modes.
 * Honors `minSuccessRate`, `speedMetric`, optional `maxLatencyMs` ceiling, and `limit`.
 */
export function rankModelsCustom(
  rows: readonly RankRow[],
  opts: {
    mode: Exclude<CustomSelectionMode, "manual">;
    minSuccessRate: number;
    speedMetric: SpeedMetric;
    maxLatencyMs?: number | null;
    weights?: RankingWeights;
    limit?: number;
  },
  now = Date.now(),
): ModelPoolEntry[] {
  const limit = Math.max(1, Math.min(50, opts.limit ?? 5));
  const eligible = rows.filter((r) => eligibleForAuto(r, opts.minSuccessRate, now));
  const withinCap =
    opts.maxLatencyMs != null
      ? eligible.filter((r) => {
          const ms = metricLatency(r, opts.speedMetric);
          return ms !== null && ms <= opts.maxLatencyMs!;
        })
      : eligible;
  // Never brick routing if every healthy model slightly exceeds the ceiling; prefer capped rows whenever at least one matches.
  const candidates = withinCap.length ? withinCap : eligible;
  if (!candidates.length) return [];

  const latencies = candidates
    .map((r) => metricLatency(r, opts.speedMetric))
    .filter((ms): ms is number => ms !== null && ms > 0);
  const minMs = latencies.length ? Math.min(...latencies) : 1;
  const maxMs = latencies.length ? Math.max(...latencies) : minMs;
  const costs = candidates
    .map((r) => r.cost_per_1k)
    .filter((c): c is number => typeof c === "number" && c >= 0);
  const maxCost = costs.length ? Math.max(...costs, 0.0001) : 1;
  const nw = normalizeWeights(opts.weights ?? DEFAULT_CUSTOM_AI_POLICY.weights);

  const score = (r: RankRow): number => {
    const ms = metricLatency(r, opts.speedMetric);
    if (ms === null) return Infinity;
    const rate = (successRate(r.recent_outcomes) ?? 100) / 100;
    const cost = r.cost_per_1k;
    if (opts.mode === "fastest") return ms;
    if (opts.mode === "cheapest") {
      const c = cost == null ? maxCost * 1.5 : cost;
      return c * 100_000 + ms;
    }
    if (opts.mode === "most_reliable") {
      return (1 - rate) * 1_000_000 + ms;
    }
    if (opts.mode === "custom_weighted") {
      const speedNorm = maxMs > minMs ? (ms - minMs) / (maxMs - minMs) : 0;
      const relNorm = 1 - rate;
      const costNorm = cost == null ? 0.5 : Math.min(1, Math.max(0, cost / maxCost));
      return speedNorm * nw.speed + relNorm * nw.reliability + costNorm * nw.cost;
    }
    // balanced
    const cheapestPos = costs.filter((c) => c > 0);
    const minPos = cheapestPos.length ? Math.min(...cheapestPos) : null;
    const costFactor = minPos && cost && cost > 0 ? 1 + Math.min(2, Math.log2(cost / minPos)) * 0.25 : 1;
    return ms * (1 + (1 - rate) * 3) * costFactor;
  };

  const seen = new Set<string>();
  return candidates
    .map((r) => ({ r, s: score(r), ms: metricLatency(r, opts.speedMetric) ?? Infinity }))
    .sort((a, b) => a.s - b.s || a.ms - b.ms || a.r.model_id.localeCompare(b.r.model_id))
    .filter(({ r }) => {
      const k = `${r.provider_id}|${r.model_id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit)
    .map(({ r }) => ({
      provider_id: r.provider_id,
      model_id: r.model_id,
      ...(r.cost_per_1k != null ? { cost_per_1k: r.cost_per_1k } : {}),
    }));
}
