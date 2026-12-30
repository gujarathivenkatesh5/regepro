import { describe, expect, it } from "vitest";
import {
  DEFAULT_ATTENDANCE_POLICY,
  appendBreakNote,
  calculatePunctualityStreak,
  calculateShiftTimerSummary,
  mergeAttendancePolicyTerminology,
  parseAttendancePolicy,
  parseBreakNoteFallback,
} from "@/lib/attendance-policy";

describe("attendance security policy & timers", () => {
  it("defaults to strict scan-only check-in and check-out", () => {
    expect(parseAttendancePolicy(null)).toEqual(DEFAULT_ATTENDANCE_POLICY);
    expect(DEFAULT_ATTENDANCE_POLICY.scanOnlyCheckIn).toBe(true);
    expect(DEFAULT_ATTENDANCE_POLICY.scanOnlyCheckOut).toBe(true);
  });

  it("merges _attendance_policy while preserving unrelated keys like _premises_radius_m", () => {
    const merged = mergeAttendancePolicyTerminology(
      { _premises_radius_m: 120, custom: "keep" },
      { scanOnlyCheckOut: false, maxGpsAccuracyMeters: 400 },
    );
    expect(merged["_premises_radius_m"]).toBe(120);
    expect(merged["custom"]).toBe("keep");
    const parsed = parseAttendancePolicy(merged);
    expect(parsed.scanOnlyCheckIn).toBe(true);
    expect(parsed.scanOnlyCheckOut).toBe(false);
    expect(parsed.maxGpsAccuracyMeters).toBe(250);
  });

  it("calculates live elapsed and net shift durations subtracting breaks", () => {
    const checkIn = "2026-12-30T04:00:00.000Z";
    const nowMs = Date.parse("2026-12-30T06:30:00.000Z"); // 150m elapsed
    const timer = calculateShiftTimerSummary({
      checkInAt: checkIn,
      breaks: [
        { startedAt: "2026-12-30T05:00:00.000Z", endedAt: "2026-12-30T05:20:00.000Z" },
        { startedAt: "2026-12-30T06:20:00.000Z", endedAt: null },
      ],
      nowMs,
    });
    expect(timer.elapsedMinutes).toBe(150);
    expect(timer.breakMinutes).toBe(30);
    expect(timer.netWorkedMinutes).toBe(120);
    expect(timer.activeBreakStartedAt).toBe("2026-12-30T06:20:00.000Z");
    expect(timer.formattedElapsed).toBe("02h 30m 00s");
    expect(timer.formattedNet).toBe("02h 00m 00s");
  });

  it("counts punctuality streak excluding late and rejected entries", () => {
    const records = [
      { work_date: "2026-12-30", flags: [], review_status: "ok", check_in_at: "2026-12-30T04:00:00Z" },
      { work_date: "2026-12-29", flags: [], review_status: "approved", check_in_at: "2026-12-29T04:00:00Z" },
      { work_date: "2026-12-28", flags: ["late"], review_status: "flagged", check_in_at: "2026-12-28T04:30:00Z" },
    ];
    expect(calculatePunctualityStreak(records, "2026-12-30")).toBe(2);
  });

  it("appends break notes safely within 300 chars and parses break markers", () => {
    const longExisting = "A".repeat(290);
    const updated = appendBreakNote(longExisting, "[Break 13:15-13:45]");
    expect(updated.length).toBeLessThanOrEqual(300);

    const parsed = parseBreakNoteFallback(
      "Checked [Break 13:15-13:45] [Break 16:00]",
      "2026-12-30",
      "UTC",
    );
    expect(parsed.breaks.length).toBe(1);
    expect(parsed.activeBreakStartedAt).not.toBeNull();
  });
});
