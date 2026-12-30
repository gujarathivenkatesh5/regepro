import { describe, expect, it } from "vitest";
import { JOB_CATALOGUE, canPauseJob, describeSchedule, isRunnableJob, nextRun, runsPerDay } from "@/lib/background-jobs";

describe("background job rules", () => {
  it("never allows pausing the clean-up, commission and reminder jobs", () => {
    for (const j of ["purge-expired-ai-logs", "review-qr-purge-expired", "approve-held-affiliate-commissions", "affiliate-coupon-expiry-reminders", "unknown-job"]) expect(canPauseJob(j)).toBe(false);
    for (const j of ["wallet-sync", "google-review-sync", "ai-model-sync", "automations"]) expect(canPauseJob(j)).toBe(true);
  });

  it("uses uncapped self-hosted VPS frequencies: wallet 5m, Google reviews 5m, AI models 30m, automations 1m", () => {
    expect(JOB_CATALOGUE["wallet-sync"]!.schedule).toBe("*/5 * * * *");
    expect(JOB_CATALOGUE["google-review-sync"]!.schedule).toBe("*/5 * * * *");
    expect(JOB_CATALOGUE["ai-model-sync"]!.schedule).toBe("*/30 * * * *");
    expect(JOB_CATALOGUE["automations"]!.schedule).toBe("* * * * *");
    expect(runsPerDay(JOB_CATALOGUE["wallet-sync"]!.schedule)).toBe(288);
    expect(runsPerDay(JOB_CATALOGUE["google-review-sync"]!.schedule)).toBe(288);
    expect(runsPerDay(JOB_CATALOGUE["ai-model-sync"]!.schedule)).toBe(48);
    expect(runsPerDay(JOB_CATALOGUE["automations"]!.schedule)).toBe(1440);
  });

  it("offers Run now only for the four app jobs", () => {
    expect(["wallet-sync", "google-review-sync", "ai-model-sync", "automations"].every(isRunnableJob)).toBe(true);
    expect(isRunnableJob("purge-expired-ai-logs")).toBe(false);
    expect(isRunnableJob("anything-else")).toBe(false);
  });

  it("counts daily starts across minute, sub-hour, daily, and weekly crons", () => {
    expect(runsPerDay("* * * * *")).toBe(1440);
    expect(runsPerDay("*/5 * * * *")).toBe(288);
    expect(runsPerDay("*/15 * * * *")).toBe(96);
    expect(runsPerDay("*/30 * * * *")).toBe(48);
    expect(runsPerDay("0 * * * *")).toBe(24);
    expect(runsPerDay("33 2 * * *")).toBe(1);
    expect(runsPerDay("34 2,8,14,20 * * *")).toBe(4);
    expect(runsPerDay("39 2 * * 0")).toBeCloseTo(1 / 7);
  });

  it("describes schedules in plain words", () => {
    expect(describeSchedule("* * * * *")).toBe("Every minute");
    expect(describeSchedule("*/5 * * * *")).toBe("Every 5 minutes");
    expect(describeSchedule("*/15 * * * *")).toBe("Every 15 minutes");
    expect(describeSchedule("*/30 * * * *")).toBe("Every 30 minutes");
    expect(describeSchedule("0 * * * *")).toBe("Every hour");
    expect(describeSchedule("33 2 * * *")).toBe("Every day at 02:33 UTC");
    expect(describeSchedule("34 2,8,14,20 * * *")).toBe("4 times a day (02:34 UTC, 08:34 UTC, 14:34 UTC, 20:34 UTC)");
    expect(describeSchedule("39 2 * * 0")).toBe("Every Sunday at 02:39 UTC");
    expect(describeSchedule("not a schedule")).toBe("not a schedule");
  });

  it("finds the next start", () => {
    const from = new Date("2026-12-17T05:00:00Z"); // a Thursday
    expect(nextRun("* * * * *", from)?.toISOString()).toBe("2026-12-17T05:01:00.000Z");
    expect(nextRun("*/5 * * * *", from)?.toISOString()).toBe("2026-12-17T05:05:00.000Z");
    expect(nextRun("33 2 * * *", from)?.toISOString()).toBe("2026-12-18T02:33:00.000Z");
    expect(nextRun("34 2,8,14,20 * * *", from)?.toISOString()).toBe("2026-12-17T08:34:00.000Z");
    expect(nextRun("39 2 * * 0", from)?.toISOString()).toBe("2026-12-20T02:39:00.000Z");
    expect(nextRun("bad", from)).toBeNull();
  });
});
