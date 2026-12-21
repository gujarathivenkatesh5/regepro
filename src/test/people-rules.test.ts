import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS, can, canAssignRole, checkInFlags, distanceMeters, leaveDays, leaveDaysInMonth, monthSummary, rangesOverlap, ROLE_PRESETS, workedHours,
} from "@/lib/people-rules";

describe("permissions", () => {
  it("owners and managers can do everything", () => {
    expect(can({ all: true, perms: [] }, "leave.approve")).toBe(true);
  });
  it("staff only get what their role lists", () => {
    const hr = { all: false, perms: ["staff.view", "leave.approve"] };
    expect(can(hr, "leave.approve")).toBe(true);
    expect(can(hr, "shifts.manage")).toBe(false);
  });
  it("non-owners cannot hand out roles with permissions they do not hold", () => {
    const branchMgr = { all: false, perms: ["staff.view", "staff.manage"] };
    expect(canAssignRole(branchMgr, ["staff.view"])).toBe(true);
    expect(canAssignRole(branchMgr, ["staff.view", "leave.approve"])).toBe(false);
    expect(canAssignRole({ all: true, perms: [] }, ["leave.approve"])).toBe(true);
  });
  it("all operational role presets reference valid permissions and unique keys", () => {
    const keys = ROLE_PRESETS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const preset of ROLE_PRESETS) {
      expect(preset.permissions.length).toBeGreaterThan(0);
      for (const perm of preset.permissions) {
        expect(ALL_PERMISSIONS).toContain(perm);
      }
    }
  });
});

describe("attendance check-in flags", () => {
  const branch = { lat: 16.3619, lng: 78.0617, radius: 200 };
  const shift = { start: "09:00", graceMinutes: 10, weekdays: [1, 2, 3, 4, 5, 6] };
  it("measures distance in metres", () => {
    expect(Math.round(distanceMeters(16.3619, 78.0617, 16.3628, 78.0617))).toBe(100);
  });
  it("is clean when inside the branch area and on time", () => {
    expect(checkInFlags({ lat: 16.3628, lng: 78.0617, accuracy: 20 }, branch, shift, 9 * 60 + 10, 1)).toEqual([]);
  });
  it("flags check-in more than 200 m away from the branch", () => {
    expect(checkInFlags({ lat: 16.3649, lng: 78.0617, accuracy: 20 }, branch, null, 0, 1)).toEqual(["outside_area"]);
  });
  it("flags late after start time plus grace minutes, only on shift days", () => {
    expect(checkInFlags({ lat: 16.3619, lng: 78.0617, accuracy: 10 }, branch, shift, 9 * 60 + 11, 1)).toEqual(["late"]);
    expect(checkInFlags({ lat: 16.3619, lng: 78.0617, accuracy: 10 }, branch, shift, 9 * 60 + 11, 0)).toEqual([]);
  });
  it("flags missing or imprecise location instead of refusing", () => {
    expect(checkInFlags(null, branch, null, 0, 1)).toEqual(["no_location"]);
    expect(checkInFlags({ lat: 16.3619, lng: 78.0617, accuracy: 400 }, branch, null, 0, 1)).toEqual(["low_accuracy"]);
  });
  it("does not check distance when the branch has no location set", () => {
    expect(checkInFlags({ lat: 0, lng: 0, accuracy: 10 }, { lat: null, lng: null, radius: 200 }, null, 0, 1)).toEqual([]);
  });
});

describe("leave", () => {
  it("counts calendar days inclusive and half days as 0.5", () => {
    expect(leaveDays("2026-11-10", "2026-11-12", false)).toBe(3);
    expect(leaveDays("2026-11-10", "2026-11-10", true)).toBe(0.5);
    expect(leaveDays("2026-11-12", "2026-11-10", false)).toBe(0);
  });
  it("detects overlapping requests", () => {
    expect(rangesOverlap("2026-11-10", "2026-11-12", "2026-11-12", "2026-11-14")).toBe(true);
    expect(rangesOverlap("2026-11-10", "2026-11-12", "2026-11-13", "2026-11-14")).toBe(false);
  });
  it("splits leave across months", () => {
    expect(leaveDaysInMonth("2026-11-29", "2026-12-02", false, "2026-11")).toBe(2);
    expect(leaveDaysInMonth("2026-11-29", "2026-12-02", false, "2026-12")).toBe(2);
  });
});

describe("monthly attendance summary", () => {
  it("counts present, late, flagged, hours and approved leave only", () => {
    const records = [
      { staff_id: "a", work_date: "2026-11-02", check_in_at: "2026-11-02T03:30:00Z", check_out_at: "2026-11-02T12:30:00Z", flags: [], review_status: "ok" },
      { staff_id: "a", work_date: "2026-11-03", check_in_at: "2026-11-03T04:00:00Z", check_out_at: null, flags: ["late"], review_status: "flagged" },
      { staff_id: "a", work_date: "2026-11-04", check_in_at: "2026-11-04T04:00:00Z", check_out_at: null, flags: ["outside_area"], review_status: "rejected" },
    ];
    const leaves = [
      { staff_id: "a", start_date: "2026-11-10", end_date: "2026-11-11", half_day: false, status: "approved" },
      { staff_id: "a", start_date: "2026-11-20", end_date: "2026-11-20", half_day: false, status: "pending" },
    ];
    expect(monthSummary(["a"], records, leaves, "2026-11")["a"]).toEqual({ present: 2, late: 1, flagged: 1, rejected: 1, leaveDays: 2, hours: 9 });
  });
  it("hours stay 0 while still checked in", () => {
    expect(workedHours("2026-11-02T03:30:00Z", null)).toBe(0);
  });
});
