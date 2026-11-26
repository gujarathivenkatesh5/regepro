import { describe, expect, it } from "vitest";
import { filterRows, ratingDistribution, summarize, validateEntries, visibleRows, type AppreciationRow } from "@/lib/appreciation-rules";

const A = "aaaaaaaaaaaa";
const B = "bbbbbbbbbbbb";
const row = (id: string, staffId: string, rating: number, status = "new"): AppreciationRow => ({
  id, created_at: "2026-11-20T10:00:00Z", staff_id: staffId, staff_name: staffId, designation: "", branch_name: "", department_name: "",
  rating, helpfulness: null, service_quality: null, staff_behavior: null, professionalism: null, communication: null, satisfaction: null, message: "Great", status,
});

describe("staff QR review rules", () => {
  it("the first reviewed person must be the staff member whose QR was scanned", () => {
    expect(validateEntries([{ code: B, rating: 5, message: "Very kind" }], A, { allowMultiple: true })).toBe("Something went wrong. Please reload the page.");
    expect(validateEntries([{ code: A, rating: 5, message: "Very kind" }], A, { allowMultiple: true })).toBeNull();
  });

  it("service quality must be 1 to 5 stars when given", () => {
    expect(validateEntries([{ code: A, rating: 4, service_quality: 6, message: "Very kind" }], A, { allowMultiple: true })).toBe("Ratings must be 1 to 5 stars.");
    expect(validateEntries([{ code: A, rating: 4, service_quality: 5, message: "Very kind" }], A, { allowMultiple: true })).toBeNull();
  });

  it("staff behaviour must be 1 to 5 stars when given, and is averaged per person", () => {
    expect(validateEntries([{ code: A, rating: 4, staff_behavior: 0, message: "Very kind" }], A, { allowMultiple: true })).toBe("Ratings must be 1 to 5 stars.");
    expect(validateEntries([{ code: A, rating: 4, staff_behavior: 4, message: "Very kind" }], A, { allowMultiple: true })).toBeNull();
    const s = summarize([{ ...row("1", "staff-a", 5), staff_behavior: 5 }, { ...row("2", "staff-a", 4), staff_behavior: 4 }]);
    expect(s.sub.staff_behavior).toBe(4.5);
  });

  it("reviews for staff A never appear under staff B", () => {
    const rows = [row("1", "staff-a", 5), row("2", "staff-b", 2)];
    expect(filterRows(rows, { staffId: "staff-a" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterRows(rows, { staffId: "staff-b" }).map((r) => r.id)).toEqual(["2"]);
  });

  it("hidden reviews are not counted in totals or averages", () => {
    const rows = [row("1", "staff-a", 5), row("2", "staff-a", 1, "hidden")];
    const s = summarize(visibleRows(rows));
    expect(s.count).toBe(1);
    expect(s.average).toBe(5);
  });

  it("rating breakdown counts each star level, 5 stars first", () => {
    expect(ratingDistribution([{ rating: 5 }, { rating: 5 }, { rating: 3 }])).toEqual([
      { stars: 5, count: 2 }, { stars: 4, count: 0 }, { stars: 3, count: 1 }, { stars: 2, count: 0 }, { stars: 1, count: 0 },
    ]);
  });
});
