import { describe, expect, it } from "vitest";
import {
  classifyHealth,
  DEFAULT_FASTEST_CHECK_MINUTES,
  eligibleForAuto,
  isFastestOnlyMode,
  median,
  normalizeSpeedCheckMinutes,
  rankModels,
  SPEED_CHECK_INTERVAL_MINUTES,
  speedCheckDueMinutes,
  speedCheckIntervalLabel,
  successRate,
  type RankRow,
} from "@/lib/ai-health";

const ok = (over: Partial<RankRow> = {}): RankRow => ({ provider_id: "p", model_id: "m", test_status: "ok", recent_latencies: [3000], recent_ttfts: [], recent_outcomes: [true], ...over });
const NOW = Date.parse("2026-11-29T06:00:00Z");

describe("model health", () => {
  it("uses the median so one outlier does not distort speed", () => {
    expect(median([500, 600, 90000])).toBe(600);
    expect(median([400, 600])).toBe(500);
    expect(median([])).toBeNull();
  });

  it("computes the recent success rate", () => {
    expect(successRate([true, true, false, true])).toBe(75);
    expect(successRate([])).toBeNull();
  });

  it("classifies fast, slow and degraded models from measurements", () => {
    expect(classifyHealth(ok({ recent_ttfts: [800, 900] }), 80, NOW)).toBe("fast");
    expect(classifyHealth(ok({ recent_latencies: [9000] }), 80, NOW)).toBe("slow");
    expect(classifyHealth(ok({ recent_outcomes: [true, false, false, true] }), 80, NOW)).toBe("degraded");
    expect(classifyHealth(ok({ test_status: "untested" }), 80, NOW)).toBe("not_tested");
    expect(classifyHealth(ok({ test_status: "failed", last_failure_kind: "auth" }), 80, NOW)).toBe("auth_failed");
  });

  it("pauses a model until its exclusion ends", () => {
    const paused = ok({ excluded_until: "2026-11-29T06:05:00Z", last_failure_kind: "rate" });
    expect(classifyHealth(paused, 80, NOW)).toBe("rate_limited");
    expect(eligibleForAuto(paused, 80, NOW)).toBe(false);
    expect(eligibleForAuto(paused, 80, Date.parse("2026-11-29T06:06:00Z"))).toBe(true);
  });
});

describe("automatic ranking", () => {
  it("puts the lowest time to first words first, preferring it over total time", () => {
    const pool = rankModels([
      ok({ model_id: "slow-start", recent_latencies: [1000], recent_ttfts: [900] }),
      ok({ model_id: "quick-start", recent_latencies: [4000], recent_ttfts: [300] }),
    ], "fastest", 80, 5, NOW);
    expect(pool.map((p) => p.model_id)).toEqual(["quick-start", "slow-start"]);
  });

  it("never ranks an unmeasured model ahead of a measured one", () => {
    const pool = rankModels([ok({ model_id: "new", recent_latencies: [], recent_ttfts: [] }), ok({ model_id: "proven", recent_latencies: [7000] })], "fastest", 80, 5, NOW);
    expect(pool.map((p) => p.model_id)).toEqual(["proven", "new"]);
  });

  it("excludes fast but unreliable models", () => {
    const pool = rankModels([ok({ model_id: "flaky", recent_ttfts: [100], recent_outcomes: [true, false, false] }), ok({ model_id: "steady", recent_ttfts: [2000] })], "fastest", 80, 5, NOW);
    expect(pool.map((p) => p.model_id)).toEqual(["steady"]);
  });

  it("balanced mode weighs reliability and price, not only speed", () => {
    const rows = [
      ok({ model_id: "fast-pricey-shaky", recent_ttfts: [1000], recent_outcomes: [true, true, true, true, false], cost_per_1k: 4 }),
      ok({ model_id: "steady-cheap", recent_ttfts: [1500], recent_outcomes: [true, true, true, true, true], cost_per_1k: 1 }),
    ];
    expect(rankModels(rows, "fastest", 80, 5, NOW)[0]?.model_id).toBe("fast-pricey-shaky");
    expect(rankModels(rows, "balanced", 80, 5, NOW)[0]?.model_id).toBe("steady-cheap");
  });

  it("supports strict fastest-only mode and sub-hour speed check intervals", () => {
    expect(DEFAULT_FASTEST_CHECK_MINUTES).toBe(5);
    expect(SPEED_CHECK_INTERVAL_MINUTES).toEqual([1, 2, 5, 10, 15, 30, 60, 180, 360, 720, 1440]);
    expect(isFastestOnlyMode("fastest")).toBe(true);
    expect(isFastestOnlyMode("balanced")).toBe(false);
    expect(isFastestOnlyMode("manual")).toBe(false);
    expect(normalizeSpeedCheckMinutes(1, 1)).toBe(1);
    expect(normalizeSpeedCheckMinutes(2, 1)).toBe(2);
    expect(normalizeSpeedCheckMinutes(5, 1)).toBe(5);
    expect(normalizeSpeedCheckMinutes(15, 1)).toBe(15);
    expect(normalizeSpeedCheckMinutes(999, 3)).toBe(180);
    expect(speedCheckIntervalLabel(1)).toBe("Every 1 min");
    expect(speedCheckIntervalLabel(2)).toBe("Every 2 min");
    expect(speedCheckIntervalLabel(5)).toBe("Every 5 min");
    expect(speedCheckIntervalLabel(10)).toBe("Every 10 min");
    expect(speedCheckIntervalLabel(60)).toBe("Every 1 hour");
    expect(speedCheckIntervalLabel(180)).toBe("Every 3 hours");
    expect(speedCheckDueMinutes(null, 15, NOW)).toBe(true);
    expect(speedCheckDueMinutes(new Date(NOW - 5 * 60_000).toISOString(), 15, NOW)).toBe(false);
    expect(speedCheckDueMinutes(new Date(NOW - 16 * 60_000).toISOString(), 15, NOW)).toBe(true);
    expect(speedCheckDueMinutes(new Date(NOW - 60_000).toISOString(), 1, NOW)).toBe(true);
    expect(speedCheckDueMinutes(new Date(NOW - 10_000).toISOString(), 1, NOW)).toBe(false);
  });
});
