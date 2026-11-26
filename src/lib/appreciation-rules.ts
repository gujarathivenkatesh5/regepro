// Staff appreciation rules: designations, awards, summaries, filters and award suggestions.
// The database (submit_staff_appreciation) enforces the same entry rules as validateEntries;
// covered by src/test/appreciation-rules.test.ts — change both together.

export const DESIGNATIONS = [
  "Business Owner", "CEO", "Director", "General Manager", "Branch Manager", "Store Manager", "Department Manager",
  "HR Manager", "Sales Manager", "Sales Executive", "Customer Relationship Manager", "Customer Support Executive",
  "Receptionist", "Front Office Executive", "Cashier", "Accountant", "Marketing Executive", "Digital Marketing Manager",
  "Technician", "Service Engineer", "Consultant", "Doctor", "Nurse", "Pharmacist", "Photographer", "Videographer",
  "Designer", "Chef", "Waiter", "Housekeeping Staff", "Delivery Executive", "Security Staff", "Field Executive",
] as const;

export const SUB_SCORES = [
  { key: "helpfulness", label: "Helpfulness", question: "How helpful was {name}?" },
  { key: "service_quality", label: "Service quality", question: "How good was the quality of {name}'s service?" },
  { key: "staff_behavior", label: "Staff behaviour", question: "How was {name}'s behaviour towards you?" },
  { key: "professionalism", label: "Polite & professional", question: "Was {name} polite and professional?" },
  { key: "communication", label: "Communication", question: "Did {name} explain things clearly?" },
  { key: "satisfaction", label: "Satisfaction", question: "How satisfied were you with the service?" },
] as const;
export type SubScore = (typeof SUB_SCORES)[number]["key"];

export const AWARD_TYPES = [
  { id: "employee_of_month", label: "Employee of the Month" },
  { id: "employee_of_quarter", label: "Employee of the Quarter" },
  { id: "employee_of_year", label: "Employee of the Year" },
  { id: "customer_appreciation", label: "Customer Appreciation Award" },
  { id: "service_excellence", label: "Service Excellence Award" },
  { id: "team_recognition", label: "Team Recognition" },
  { id: "other", label: "Other recognition" },
] as const;
export type AwardType = (typeof AWARD_TYPES)[number]["id"];
export const awardLabel = (id: string) => AWARD_TYPES.find((a) => a.id === id)?.label ?? "Recognition";

export const MAX_STAFF_PER_EXPERIENCE = 5;
export const MIN_MESSAGE_LENGTH = 5;
export const CODE_RE = /^[a-f0-9]{12}$/;

export function appreciationLink(origin: string, code: string): string {
  return `${origin.replace(/\/$/, "")}/appreciate/${code}`;
}

export type Entry = {
  code: string;
  rating: number;
  helpfulness?: number | null;
  service_quality?: number | null;
  staff_behavior?: number | null;
  professionalism?: number | null;
  communication?: number | null;
  satisfaction?: number | null;
  message: string;
  service_comment?: string;
};

const okScore = (v: unknown) => v === null || v === undefined || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5);

/** Same checks as the database. Returns a customer-friendly problem, or null when fine. */
export function validateEntries(
  entries: Entry[],
  primaryCode: string,
  opts: { allowMultiple: boolean; phone?: string; email?: string; contactConsent?: boolean },
): string | null {
  if (entries.length === 0) return "Choose a rating first.";
  if (entries.length > MAX_STAFF_PER_EXPERIENCE) return `You can appreciate up to ${MAX_STAFF_PER_EXPERIENCE} people at once.`;
  if (!opts.allowMultiple && entries.length > 1) return "Only one team member can be appreciated here.";
  if (entries[0]!.code !== primaryCode) return "Something went wrong. Please reload the page.";
  if (entries[0]!.message.trim().length < MIN_MESSAGE_LENGTH) return "Please write a few words about your experience.";
  const codes = new Set<string>();
  for (const e of entries) {
    if (!CODE_RE.test(e.code) || codes.has(e.code)) return "Each team member can be chosen only once.";
    codes.add(e.code);
    if (!Number.isInteger(e.rating) || e.rating < 1 || e.rating > 5) return "Please give each person a star rating.";
    if (![e.helpfulness, e.service_quality, e.staff_behavior, e.professionalism, e.communication, e.satisfaction].every(okScore)) return "Ratings must be 1 to 5 stars.";
    if (e.message.length > 2000 || (e.service_comment ?? "").length > 1000) return "Your message is too long.";
  }
  if (((opts.phone ?? "").trim() || (opts.email ?? "").trim()) && !opts.contactConsent) {
    return "Tick the box to let the business contact you, or remove your contact details.";
  }
  return null;
}

export type AppreciationRow = {
  id: string;
  created_at: string;
  staff_id: string | null;
  staff_name: string;
  designation: string;
  branch_id?: string | null;
  branch_name: string;
  department_id?: string | null;
  department_name: string;
  rating: number;
  helpfulness: number | null;
  service_quality: number | null;
  staff_behavior?: number | null;
  professionalism: number | null;
  communication: number | null;
  satisfaction: number | null;
  message: string;
  status?: string;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
function avg(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => typeof x === "number");
  return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null;
}

export function summarize(rows: Pick<AppreciationRow, "rating" | SubScore>[]) {
  return {
    count: rows.length,
    average: avg(rows.map((r) => r.rating)),
    positive: rows.filter((r) => r.rating >= 4).length,
    sub: Object.fromEntries(SUB_SCORES.map((s) => [s.key, avg(rows.map((r) => r[s.key]))])) as Record<SubScore, number | null>,
  };
}

export type Period = "month" | "quarter" | "year";
/** Period key in the business's calendar, from an ISO timestamp: 2026-11, 2026-Q4, 2026. */
export function periodKey(iso: string, period: Period, timeZone = "Asia/Kolkata"): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(new Date(iso));
  const y = parts.find((p) => p.type === "year")!.value;
  const m = Number(parts.find((p) => p.type === "month")!.value);
  if (period === "year") return y;
  if (period === "quarter") return `${y}-Q${Math.ceil(m / 3)}`;
  return `${y}-${String(m).padStart(2, "0")}`;
}

export function trend(rows: Pick<AppreciationRow, "created_at" | "rating">[], period: Period, timeZone?: string) {
  const map = new Map<string, number[]>();
  for (const r of rows) {
    const k = periodKey(r.created_at, period, timeZone);
    map.set(k, [...(map.get(k) ?? []), r.rating]);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, ratings]) => ({ key, count: ratings.length, average: avg(ratings)! }));
}

export type Dimension = "employee" | "designation" | "department" | "branch";
function dimKey(r: AppreciationRow, d: Dimension): { key: string; label: string } {
  if (d === "employee") return { key: r.staff_id ?? `name:${r.staff_name}`, label: r.staff_name || "Former employee" };
  if (d === "designation") return { key: r.designation || "—", label: r.designation || "No designation" };
  if (d === "department") return { key: r.department_name || "—", label: r.department_name || "No department" };
  return { key: r.branch_name || "—", label: r.branch_name || "Whole business" };
}

export function groupBy(rows: AppreciationRow[], d: Dimension) {
  const map = new Map<string, { key: string; label: string; rows: AppreciationRow[] }>();
  for (const r of rows) {
    const k = dimKey(r, d);
    const g = map.get(k.key) ?? { ...k, rows: [] };
    g.rows.push(r);
    map.set(k.key, g);
  }
  return [...map.values()]
    .map((g) => ({ key: g.key, label: g.label, ...summarize(g.rows) }))
    .sort((a, b) => b.count - a.count || (b.average ?? 0) - (a.average ?? 0));
}

/** Highest appreciated: needs at least `minCount` reviews; sorted by average, then by count. */
export function topAppreciated(rows: AppreciationRow[], minCount = 3, limit = 5) {
  return groupBy(rows, "employee")
    .filter((g) => g.count >= minCount)
    .sort((a, b) => (b.average ?? 0) - (a.average ?? 0) || b.count - a.count)
    .slice(0, limit);
}

/** Areas needing improvement: an employee's quality score averaging below `threshold` over at least `minCount` answers. */
export function needsAttention(rows: AppreciationRow[], minCount = 3, threshold = 3.5) {
  const out: { key: string; label: string; area: string; average: number; answers: number }[] = [];
  for (const g of groupBy(rows, "employee")) {
    const mine = rows.filter((r) => dimKey(r, "employee").key === g.key);
    const overall = mine.map((r) => r.rating);
    if (overall.length >= minCount && avg(overall)! < threshold) out.push({ key: g.key, label: g.label, area: "Overall experience", average: avg(overall)!, answers: overall.length });
    for (const s of SUB_SCORES) {
      const v = mine.map((r) => r[s.key]).filter((x): x is number => typeof x === "number");
      if (v.length >= minCount && avg(v)! < threshold) out.push({ key: g.key, label: g.label, area: s.label, average: avg(v)!, answers: v.length });
    }
  }
  return out.sort((a, b) => a.average - b.average);
}

/**
 * Transparent award suggestions for one period: at least `minCount` reviews in that period, ranked by
 * average rating, then review count. Suggestions only — a person decides, and review count is never the only measure.
 */
export function awardCandidates(rows: AppreciationRow[], period: Period, key: string, minCount = 3, timeZone?: string) {
  const inPeriod = rows.filter((r) => periodKey(r.created_at, period, timeZone) === key && r.staff_id);
  return topAppreciated(inPeriod, minCount, 3).map((g) => ({
    ...g,
    why: `${g.count} appreciation${g.count === 1 ? "" : "s"} in ${key}, average ${g.average}★`,
  }));
}

export function pointsByStaff(awards: { staff_id: string; staff_name: string; points: number }[]) {
  const map = new Map<string, { staff_id: string; name: string; points: number; awards: number }>();
  for (const a of awards) {
    const g = map.get(a.staff_id) ?? { staff_id: a.staff_id, name: a.staff_name, points: 0, awards: 0 };
    g.points += a.points;
    g.awards += 1;
    map.set(a.staff_id, g);
  }
  return [...map.values()].sort((a, b) => b.points - a.points || b.awards - a.awards);
}

export type Filters = { staffId?: string; designation?: string; departmentId?: string; branchId?: string; from?: string; to?: string };
export function filterRows<T extends AppreciationRow>(rows: T[], f: Filters): T[] {
  return rows.filter((r) =>
    (!f.staffId || r.staff_id === f.staffId) &&
    (!f.designation || r.designation === f.designation) &&
    (!f.departmentId || r.department_id === f.departmentId) &&
    (!f.branchId || r.branch_id === f.branchId) &&
    (!f.from || r.created_at.slice(0, 10) >= f.from) &&
    (!f.to || r.created_at.slice(0, 10) <= f.to));
}

/** Reviews hidden by a manager (inappropriate content) are kept but never counted or shown to the employee. */
export function visibleRows<T extends { status?: string | null }>(rows: T[]): T[] {
  return rows.filter((r) => r.status !== "hidden");
}

/** Count of reviews per star, 5 stars first. */
export function ratingDistribution(rows: { rating: number }[]): { stars: number; count: number }[] {
  return [5, 4, 3, 2, 1].map((stars) => ({ stars, count: rows.filter((r) => r.rating === stars).length }));
}

export const MIN_HIDE_REASON = 3;
