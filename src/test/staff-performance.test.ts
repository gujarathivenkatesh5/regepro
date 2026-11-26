import { describe, expect, it } from "vitest";
import { latePercent, perfRange, rankStaff, teamTotals, type PerfRow } from "@/lib/staff-performance";

const row = (p: Partial<PerfRow>): PerfRow => ({
  staff_id: p.name ?? "x", name: "x", designation: "", status: "active", appreciations: 0, appreciation_avg: null,
  review_drafts: 0, review_avg: null, feedback_count: 0, feedback_avg: null, days_present: 0, late_days: 0, flagged_days: 0, ...p,
});

describe("staff performance", () => {
  it("period ranges", () => {
    expect(perfRange("this_month", "2026-11-23")).toEqual({ from: "2026-11-01", to: "2026-11-23" });
    expect(perfRange("last_month", "2026-01-10")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(perfRange("last_90", "2026-11-23")).toEqual({ from: "2026-08-26", to: "2026-11-23" });
  });
  it("ranks by appreciations, then rating, then review mentions", () => {
    const r = rankStaff([
      row({ name: "A", appreciations: 3, appreciation_avg: 4 }),
      row({ name: "B", appreciations: 5, appreciation_avg: 3 }),
      row({ name: "C", appreciations: 3, appreciation_avg: 5 }),
    ]);
    expect(r.map((x) => x.name)).toEqual(["B", "C", "A"]);
  });
  it("late percentage", () => {
    expect(latePercent({ days_present: 20, late_days: 3 })).toBe(15);
    expect(latePercent({ days_present: 0, late_days: 0 })).toBeNull();
  });
  it("team averages are weighted by count", () => {
    const t = teamTotals([row({ appreciations: 1, appreciation_avg: 5 }), row({ appreciations: 3, appreciation_avg: 3 })]);
    expect(t.appreciations).toBe(4);
    expect(t.appreciationAvg).toBe(3.5);
  });
});
