import { describe, expect, it } from "vitest";
import { JOB_CATALOGUE, canPauseJob, describeSchedule, isRunnableJob, nextRun, runsPerDay } from "@/lib/background-jobs";

describe("background job rules", () => {
  it("never allows pausing the clean-up, commission and reminder jobs", () => {
    for (const j of ["purge-expired-ai-logs", "review-qr-purge-expired", "approve-held-affiliate-commissions", "affiliate-coupon-expiry-reminders", "unknown-job"]) expect(canPauseJob(j)).toBe(false);
    for (const j of ["wallet-sync", "google-review-sync", "ai-model-sync", "automations"]) expect(canPauseJob(j)).toBe(true);
  });

  it("uses the owner's requested frequencies: wallet daily, Google reviews daily, AI models weekly, automations every 6 hours", () => {
    expect(runsPerDay(JOB_CATALOGUE["wallet-sync"]!.schedule)).toBe(1);
    expect(runsPerDay(JOB_CATALOGUE["google-review-sync"]!.schedule)).toBe(1);
    expect(runsPerDay(JOB_CATALOGUE["ai-model-sync"]!.schedule)).toBeCloseTo(1 / 7);
    expect(runsPerDay(JOB_CATALOGUE["automations"]!.schedule)).toBe(4);
  });

  it("offers Run now only for the four app jobs", () => {
    expect(["wallet-sync", "google-review-sync", "ai-model-sync", "automations"].every(isRunnableJob)).toBe(true);
    expect(isRunnableJob("purge-expired-ai-logs")).toBe(false);
    expect(isRunnableJob("anything-else")).toBe(false);
  });

  it("counts daily starts: wallet 96→1, Google reviews 48→1, automations 24→4, AI models 24→1 a week", () => {
    expect(runsPerDay("*/15 * * * *")).toBe(96);
    expect(runsPerDay("*/30 * * * *")).toBe(48);
    expect(runsPerDay("0 * * * *")).toBe(24);
    expect(runsPerDay("33 2 * * *")).toBe(1);
    expect(runsPerDay("34 2,8,14,20 * * *")).toBe(4);
    expect(runsPerDay("39 2 * * 0")).toBeCloseTo(1 / 7);
  });

  it("describes schedules in plain words", () => {
    expect(describeSchedule("*/15 * * * *")).toBe("Every 15 minutes");
    expect(describeSchedule("0 * * * *")).toBe("Every hour");
    expect(describeSchedule("33 2 * * *")).toBe("Every day at 02:33 UTC");
    expect(describeSchedule("34 2,8,14,20 * * *")).toBe("4 times a day (02:34 UTC, 08:34 UTC, 14:34 UTC, 20:34 UTC)");
    expect(describeSchedule("39 2 * * 0")).toBe("Every Sunday at 02:39 UTC");
    expect(describeSchedule("not a schedule")).toBe("not a schedule");
  });

  it("finds the next start", () => {
    const from = new Date("2026-12-17T05:00:00Z"); // a Thursday
    expect(nextRun("33 2 * * *", from)?.toISOString()).toBe("2026-12-18T02:33:00.000Z");
    expect(nextRun("34 2,8,14,20 * * *", from)?.toISOString()).toBe("2026-12-17T08:34:00.000Z");
    expect(nextRun("39 2 * * 0", from)?.toISOString()).toBe("2026-12-20T02:39:00.000Z");
    expect(nextRun("bad", from)).toBeNull();
  });
});
