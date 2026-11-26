// Staff performance scorecard helpers (numbers come from the `staff_performance` database function).
// Pure helpers, covered by src/test/staff-performance.test.ts.

export type PerfPeriod = "this_month" | "last_month" | "last_90";
export const PERF_PERIODS: { value: PerfPeriod; label: string }[] = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "last_90", label: "Last 90 days" },
];

function iso(y: number, m: number, d: number) {
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
}
/** Inclusive date range for a period, given today's date ("YYYY-MM-DD") in the business time zone. */
export function perfRange(period: PerfPeriod, today: string): { from: string; to: string } {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  if (period === "last_month") return { from: iso(y, m - 2, 1), to: iso(y, m - 1, 0) };
  if (period === "last_90") return { from: iso(y, m - 1, d - 89), to: today };
  return { from: iso(y, m - 1, 1), to: today };
}

export type PerfRow = {
  staff_id: string; name: string; designation: string; status: string;
  appreciations: number; appreciation_avg: number | null;
  review_drafts: number; review_avg: number | null;
  feedback_count: number; feedback_avg: number | null;
  days_present: number; late_days: number; flagged_days: number;
};

/** Share of attended days that started late, as a whole percentage (null with no attendance). */
export function latePercent(r: Pick<PerfRow, "days_present" | "late_days">): number | null {
  return r.days_present > 0 ? Math.round((r.late_days / r.days_present) * 100) : null;
}

/** Ranking: most appreciations, then higher appreciation rating, then most customer review mentions, then name. */
export function rankStaff<T extends PerfRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    b.appreciations - a.appreciations
    || (b.appreciation_avg ?? 0) - (a.appreciation_avg ?? 0)
    || b.review_drafts - a.review_drafts
    || a.name.localeCompare(b.name));
}

/** Team totals for the summary cards; averages are weighted by count. */
export function teamTotals(rows: PerfRow[]) {
  const sum = (k: keyof PerfRow) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const weighted = (c: "appreciations" | "review_drafts", a: "appreciation_avg" | "review_avg") => {
    const n = sum(c);
    return n ? Math.round((rows.reduce((t, r) => t + (r[a] ?? 0) * r[c], 0) / n) * 10) / 10 : null;
  };
  return {
    appreciations: sum("appreciations"), appreciationAvg: weighted("appreciations", "appreciation_avg"),
    reviewDrafts: sum("review_drafts"), reviewAvg: weighted("review_drafts", "review_avg"),
    feedback: sum("feedback_count"), daysPresent: sum("days_present"), lateDays: sum("late_days"),
  };
}
