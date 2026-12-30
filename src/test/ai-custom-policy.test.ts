import { describe, expect, it } from "vitest";
import {
  customAiPolicySchema,
  DEFAULT_CUSTOM_AI_POLICY,
  fromLegacyModelSelection,
  metricLatency,
  normalizeWeights,
  QUICK_CHECK_MINUTES,
  rankModelsCustom,
  resolveEffectivePolicy,
  toLegacyModelSelection,
} from "@/lib/ai-custom-policy";
import type { RankRow } from "@/lib/ai-health";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const mk = (over: Partial<RankRow>): RankRow => ({
  provider_id: "p1",
  model_id: "m1",
  test_status: "ok",
  recent_latencies: [2000],
  recent_ttfts: [1000],
  recent_outcomes: [true, true, true, true, true],
  cost_per_1k: 1,
  ...over,
});

describe("ai-custom-policy", () => {
  it("maps custom modes safely to legacy DB enum values and back", () => {
    expect(toLegacyModelSelection("manual")).toBe("manual");
    expect(toLegacyModelSelection("fastest")).toBe("fastest");
    expect(toLegacyModelSelection("cheapest")).toBe("balanced");
    expect(toLegacyModelSelection("most_reliable")).toBe("balanced");
    expect(toLegacyModelSelection("custom_weighted")).toBe("balanced");

    const back = fromLegacyModelSelection("fastest", 1, 85);
    expect(back.selectionMode).toBe("fastest");
    expect(back.strictSingleModel).toBe(true);
    expect(back.checkIntervalMinutes).toBe(5);
    expect(back.minSuccessRate).toBe(85);
  });

  it("supports uncapped VPS limits and defaults in schema and effective resolution", () => {
    expect(QUICK_CHECK_MINUTES).toContain(1);
    expect(QUICK_CHECK_MINUTES).toContain(2);
    expect(DEFAULT_CUSTOM_AI_POLICY.checkIntervalMinutes).toBe(5);
    expect(DEFAULT_CUSTOM_AI_POLICY.checkLimitPerRun).toBe(500);
    expect(DEFAULT_CUSTOM_AI_POLICY.checkConcurrency).toBe(10);
    expect(DEFAULT_CUSTOM_AI_POLICY.maxPoolSize).toBe(5);

    const parsed = customAiPolicySchema.parse({
      checkIntervalMinutes: 1,
      checkLimitPerRun: 1000,
      checkConcurrency: 25,
      maxPoolSize: 50,
      requestTimeoutMs: 180_000,
      strictSingleModel: false,
    });
    expect(parsed.checkIntervalMinutes).toBe(1);
    expect(parsed.checkLimitPerRun).toBe(1000);
    expect(parsed.checkConcurrency).toBe(25);
    expect(parsed.maxPoolSize).toBe(50);
    expect(parsed.requestTimeoutMs).toBe(180_000);
    expect(customAiPolicySchema.parse({ requestTimeoutMs: 2000 }).requestTimeoutMs).toBe(2000);

    expect(
      resolveEffectivePolicy({
        platform: parsed,
        business: null,
        feature: "review",
      }).maxPoolSize,
    ).toBe(50);
  });

  it("computes ttft, total, and hybrid latency metrics cleanly", () => {
    const row = mk({ recent_ttfts: [500], recent_latencies: [2000] });
    expect(metricLatency(row, "ttft")).toBe(500);
    expect(metricLatency(row, "total")).toBe(2000);
    expect(metricLatency(row, "hybrid")).toBe(1100);
  });

  it("normalizes custom weights even when zero", () => {
    expect(normalizeWeights({ speed: 0, reliability: 0, cost: 0 })).toEqual({ speed: 1, reliability: 0, cost: 0 });
    expect(normalizeWeights({ speed: 50, reliability: 50, cost: 0 })).toEqual({ speed: 0.5, reliability: 0.5, cost: 0 });
  });

  it("ranks models according to fastest, cheapest, most_reliable, custom_weighted, and maxLatencyMs cap", () => {
    const rows = [
      mk({ model_id: "speedy", recent_ttfts: [400], recent_latencies: [1500], recent_outcomes: [true, true, true, true, false], cost_per_1k: 5 }),
      mk({ model_id: "cheap", recent_ttfts: [2500], recent_latencies: [5000], recent_outcomes: [true, true, true, true, true], cost_per_1k: 0 }),
      mk({ model_id: "steady", recent_ttfts: [1200], recent_latencies: [2000], recent_outcomes: [true, true, true, true, true], cost_per_1k: 2 }),
    ];
    expect(rankModelsCustom(rows, { mode: "fastest", minSuccessRate: 80, speedMetric: "ttft", limit: 1 }, NOW).map((r) => r.model_id)).toEqual(["speedy"]);
    expect(rankModelsCustom(rows, { mode: "cheapest", minSuccessRate: 80, speedMetric: "ttft", limit: 1 }, NOW).map((r) => r.model_id)).toEqual(["cheap"]);
    expect(rankModelsCustom(rows, { mode: "most_reliable", minSuccessRate: 80, speedMetric: "ttft", limit: 1 }, NOW).map((r) => r.model_id)).toEqual(["steady"]);
    expect(
      rankModelsCustom(
        rows,
        { mode: "fastest", minSuccessRate: 80, speedMetric: "ttft", maxLatencyMs: 2000, limit: 5 },
        NOW,
      ).map((r) => r.model_id),
    ).toEqual(["speedy", "steady"]);
    expect(
      rankModelsCustom(
        rows,
        { mode: "custom_weighted", minSuccessRate: 80, speedMetric: "ttft", weights: { speed: 0, reliability: 0, cost: 100 }, limit: 1 },
        NOW,
      ).map((r) => r.model_id),
    ).toEqual(["cheap"]);
  });

  it("resolves Platform → Business (only if allowed) → Feature overrides", () => {
    const platform = {
      ...DEFAULT_CUSTOM_AI_POLICY,
      allowBusinessCustomPolicy: true,
      featureOverrides: { crm: { selectionMode: "cheapest" as const, strictSingleModel: false } },
    };
    const business = {
      useCustom: true,
      selectionMode: "most_reliable" as const,
      strictSingleModel: false,
      maxPoolSize: 4,
      featureOverrides: { review: { selectionMode: "fastest" as const, strictSingleModel: true } },
    };
    expect(resolveEffectivePolicy({ platform, business, feature: "review" })).toMatchObject({
      selectionMode: "fastest",
      strictSingleModel: true,
      source: "feature",
    });
    expect(resolveEffectivePolicy({ platform, business, feature: "studio" })).toMatchObject({
      selectionMode: "most_reliable",
      strictSingleModel: false,
      maxPoolSize: 4,
      source: "business",
    });
    expect(resolveEffectivePolicy({ platform, business, feature: "crm" })).toMatchObject({
      selectionMode: "cheapest",
      strictSingleModel: false,
      source: "feature",
    });
    // Master Admin lock blocks business overrides cleanly
    const locked = { ...platform, allowBusinessCustomPolicy: false };
    expect(resolveEffectivePolicy({ platform: locked, business, feature: "studio" })).toMatchObject({
      selectionMode: "fastest",
      strictSingleModel: true,
      source: "platform",
    });
    // Manual override never inherits strictSingleModel=true to kill built-in fallback
    const manualOverride = resolveEffectivePolicy({
      platform: {
        ...DEFAULT_CUSTOM_AI_POLICY,
        selectionMode: "fastest",
        strictSingleModel: true,
        allowBuiltinFallback: true,
        featureOverrides: { growth: { selectionMode: "manual" } },
      },
      business: null,
      feature: "growth",
    });
    expect(manualOverride).toMatchObject({
      selectionMode: "manual",
      strictSingleModel: false,
      allowBuiltinFallback: true,
    });
  });
});
