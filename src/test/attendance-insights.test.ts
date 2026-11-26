import { describe, expect, it } from "vitest";
import { attendanceInsights, type AttRow } from "@/lib/attendance-insights";

const row = (p: Partial<AttRow>): AttRow => ({ id: "x", staff_id: "s1", work_date: "2026-11-02", check_in_at: "2026-11-02T03:30:00Z", check_out_at: "2026-11-02T12:30:00Z", in_lat: null, in_lng: null, out_lat: null, out_lng: null, flags: [], ...p });

describe("attendance insights", () => {
  it("flags missing check-outs on past days only", () => {
    const r = attendanceInsights([row({ check_out_at: null }), row({ work_date: "2026-11-24", check_out_at: null })], "2026-11-24");
    expect(r).toEqual([{ staff_id: "s1", kind: "missing_checkout", detail: "1 day(s) checked in but never checked out", dates: ["2026-11-02"] }]);
  });
  it("flags lateness only from three times", () => {
    expect(attendanceInsights([row({ flags: ["late"] }), row({ flags: ["late"] })], "2026-11-24")).toEqual([]);
    expect(attendanceInsights([1, 2, 3].map(() => row({ flags: ["late"] })), "2026-11-24")[0]?.kind).toBe("repeated_late");
  });
  it("flags impossible travel between check-in and check-out", () => {
    const r = attendanceInsights([row({ in_lat: 17.38, in_lng: 78.48, out_lat: 13.08, out_lng: 80.27, check_out_at: "2026-11-02T04:30:00Z" })], "2026-11-24");
    expect(r.map((x) => x.kind)).toContain("impossible_travel");
  });
  it("never flags a normal day", () => {
    expect(attendanceInsights([row({ in_lat: 17.38, in_lng: 78.48, out_lat: 17.381, out_lng: 78.481 })], "2026-11-24")).toEqual([]);
  });
});
