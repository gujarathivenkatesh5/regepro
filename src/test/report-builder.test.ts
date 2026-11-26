import { describe, expect, it } from "vitest";
import { runReport } from "@/lib/report-builder";

const inv = [
  { status: "paid", issue_date: "2026-01-05", total: 708, customer_name: "A" },
  { status: "paid", issue_date: "2026-02-01", total: 100, customer_name: "B" },
  { status: "issued", issue_date: "2026-02-03", total: 50.5, customer_name: "A" },
];

describe("report builder", () => {
  it("sums money by group, biggest first", () => {
    const r = runReport(inv, { dataset: "invoices", from: "", to: "", groupBy: "status", metric: "total" });
    expect(r.rows).toEqual([{ key: "paid", value: 808 }, { key: "issued", value: 50.5 }]);
    expect(r.total).toBe(858.5);
  });
  it("counts by month in date order", () => {
    const r = runReport(inv, { dataset: "invoices", from: "", to: "", groupBy: "month", metric: "count" });
    expect(r.rows).toEqual([{ key: "2026-01", value: 1 }, { key: "2026-02", value: 2 }]);
  });
  it("averages star ratings and skips blanks", () => {
    const rows = [{ rating: 5, source: "google", review_date: "2026-01-01" }, { rating: 2, source: "google", review_date: "2026-01-02" }, { rating: null, source: "google", review_date: "2026-01-03" }];
    const r = runReport(rows, { dataset: "reviews", from: "", to: "", groupBy: "source", metric: "rating" });
    expect(r.rows).toEqual([{ key: "google", value: 3.5 }]);
    expect(r.total).toBe(3.5);
  });
});
