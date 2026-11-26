// Payroll preparation rules. The database computes the same numbers (prepare_payroll_run + payroll_items_guard);
// these pure versions drive the screens and are covered by src/test/payroll-rules.test.ts — change both together.
// Preparation only: nothing here sends money.

export type PayType = "monthly" | "daily" | "hourly";
export const PAY_TYPES: { value: PayType; label: string }[] = [
  { value: "monthly", label: "Fixed monthly salary" },
  { value: "daily", label: "Per day present" },
  { value: "hourly", label: "Per hour worked" },
];
export type PayLine = { label: string; amount: number };
export const MAX_PAY_LINES = 20;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Basic pay for a month: fixed, per day present or per hour worked. */
export function basicPay(type: PayType, base: number, daysPresent: number, hours: number): number {
  if (type === "daily") return r2(base * daysPresent);
  if (type === "hourly") return r2(base * hours);
  return r2(base);
}

/** Overtime = hours beyond the standard day, counted day by day. */
export function overtimeHours(dailyHours: number[], standardHours: number): number {
  return r2(dailyHours.reduce((s, h) => s + Math.max(0, h - standardHours), 0));
}

/** Keeps only `{label, amount >= 0}` lines (max 20). */
export function parsePayLines(raw: unknown): PayLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l): l is { label: unknown; amount: unknown } => !!l && typeof l === "object")
    .map((l) => ({ label: String(l.label ?? "").trim().slice(0, 60), amount: Number(l.amount) }))
    .filter((l) => l.label && Number.isFinite(l.amount) && l.amount >= 0)
    .slice(0, MAX_PAY_LINES);
}

export const sumLines = (lines: PayLine[]) => r2(lines.reduce((s, l) => s + l.amount, 0));

export type PayslipParts = {
  basic: number; allowances: PayLine[]; incentives: number; commission: number;
  overtimePay: number; reimbursements: number; deductions: PayLine[];
};

/** Gross earnings, total deductions and net pay. */
export function payslipTotals(p: PayslipParts): { gross: number; totalDeductions: number; net: number } {
  const gross = r2(p.basic + sumLines(p.allowances) + p.incentives + p.commission + p.overtimePay + p.reimbursements);
  const totalDeductions = sumLines(p.deductions);
  return { gross, totalDeductions, net: r2(gross - totalDeductions) };
}

/** "2026-11" → "2026-11-01" (first day of the month), null when invalid. */
export function periodStart(month: string): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const mm = Number(m[2]);
  return mm >= 1 && mm <= 12 ? `${m[1]}-${m[2]}-01` : null;
}

export function periodLabel(period: string): string {
  const d = new Date(`${period.slice(0, 10)}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}
