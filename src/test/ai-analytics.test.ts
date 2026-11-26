import { describe, expect, it } from "vitest";
import { isValidAiAnalyticsDateRange, summarizeAiLogs, type AiLog } from "@/lib/ai-analytics";

const now = new Date("2026-11-24T12:00:00Z");
const log = (o: Partial<AiLog>): AiLog => ({ created_at: "2026-11-24T10:00:00Z", provider: "P", model: "m", feature: "review", ok: true, est_cost: 0.01, input_tokens: 10, output_tokens: 5, ...o });

describe("summarizeAiLogs", () => {
  it("counts success rate, tokens and own-key vs backup use", () => {
    const s = summarizeAiLogs([
      log({ source: "byok" }), log({ source: "platform", fallback: true, fallback_reason: "no_key" }), log({ source: "builtin", ok: false, error_kind: "server", error: "boom" }), log({ is_test: true }),
    ], 30, now);
    expect(s.total).toBe(3); expect(s.ok).toBe(2); expect(s.successRate).toBe(67);
    expect(s.ownKey).toBe(1); expect(s.platform).toBe(1); expect(s.builtin).toBe(1); expect(s.fallbackUsed).toBe(1);
    expect(s.tokens).toBe(45); expect(s.byReason[0]?.key).toBe("no_key"); expect(s.recentErrors[0]?.error).toBe("boom");
  });
  it("builds a daily trend for the window", () => {
    const s = summarizeAiLogs([log({}), log({ created_at: "2026-11-20T01:00:00Z", ok: false })], 7, now);
    expect(s.daily).toHaveLength(7);
    expect(s.daily.at(-1)).toEqual({ day: "2026-11-24", calls: 1, failed: 0 });
    expect(s.daily.find((d) => d.day === "2026-11-20")?.failed).toBe(1);
  });
  it("summarizes response time, rate limits, fallback rate, and monthly requests", () => {
    const s = summarizeAiLogs([
      log({ ms: 200, fallback: false }),
      log({ created_at: "2026-11-23T10:00:00Z", ms: 400, fallback: true, error_kind: "rate", ok: false }),
    ], 30, now);
    expect(s.avgResponseMs).toBe(300);
    expect(s.rateLimitEvents).toBe(1);
    expect(s.fallbackUsed).toBe(1);
    expect(s.fallbackRate).toBe(50);
    expect(s.monthly).toEqual([{ month: "2026-11", calls: 2, failed: 1 }]);
  });
  it("accepts valid date ranges up to 366 inclusive dates and rejects malformed or reversed ranges", () => {
    expect(isValidAiAnalyticsDateRange("2026-01-01", "2026-12-31")).toBe(true);
    expect(isValidAiAnalyticsDateRange("2026-01-01", "2027-01-02")).toBe(false);
    expect(isValidAiAnalyticsDateRange("2026-02-31", "2026-03-01")).toBe(false);
    expect(isValidAiAnalyticsDateRange("2026-03-02", "2026-03-01")).toBe(false);
  });
});
