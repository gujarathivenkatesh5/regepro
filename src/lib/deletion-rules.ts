/** Rules for the admin Deleted items & recovery centre (businesses). The database re-checks everything. */

/** Days a deleted business is kept for restore before it is shown as ready for permanent removal. */
export const RETENTION_DAYS = 30;

export type DependencyKey =
  | "owners" | "branches" | "staff" | "customers" | "leads" | "crm_activities" | "quotations" | "invoices" | "appointments" | "orders"
  | "bookings" | "studio_payments" | "payroll_runs" | "platform_payments" | "feedback" | "review_drafts"
  | "landing_pages" | "hr_files" | "qr_codes" | "nfc_chips" | "physical_orders" | "ai_usage" | "ai_keys"
  | "loyalty_programs" | "stamp_cards" | "points_cards" | "prepaid_cards" | "gift_cards" | "membership_cards" | "visit_packs"
  | "vouchers_issued" | "vouchers_active" | "voucher_redemptions" | "loyalty_transactions" | "outstanding_stamps" | "outstanding_points"
  | "outstanding_money" | "referrals" | "google_wallet_passes" | "apple_wallet_passes" | "wallet_pending" | "audit_logs";

export const DEPENDENCY_LABELS: Record<DependencyKey, string> = {
  owners: "Owner logins",
  branches: "Branches",
  staff: "Staff",
  customers: "Customers",
  leads: "Leads",
  crm_activities: "CRM activities",
  quotations: "Quotations",
  invoices: "Invoices",
  appointments: "Appointments",
  orders: "Customer orders",
  bookings: "Bookings & stays",
  studio_payments: "Studio payments",
  payroll_runs: "Payroll runs",
  platform_payments: "Plan payments",
  feedback: "Feedback",
  review_drafts: "Review drafts",
  landing_pages: "Landing pages",
  hr_files: "HR files",
  qr_codes: "Printed QR codes",
  nfc_chips: "NFC chips",
  physical_orders: "Physical product orders",
  ai_usage: "AI usage records",
  ai_keys: "Own AI keys",
  loyalty_programs: "Loyalty programmes",
  stamp_cards: "Stamp cards",
  points_cards: "Points cards",
  prepaid_cards: "Prepaid balance cards",
  gift_cards: "Gift cards",
  membership_cards: "Membership cards",
  visit_packs: "Visit packs",
  vouchers_issued: "Vouchers issued",
  vouchers_active: "Vouchers still active",
  voucher_redemptions: "Voucher redemptions",
  loyalty_transactions: "Loyalty transactions",
  outstanding_stamps: "Unused stamps",
  outstanding_points: "Unused points",
  outstanding_money: "Unused card balances (money)",
  referrals: "Referrals",
  google_wallet_passes: "Google Wallet passes",
  apple_wallet_passes: "Apple Wallet passes",
  wallet_pending: "Pending wallet updates",
  audit_logs: "Audit log entries",
};

/** Customer loyalty records the database refuses to delete; any count above zero blocks permanent deletion. */
export const PROTECTED_KEYS: DependencyKey[] = ["stamp_cards", "points_cards", "prepaid_cards", "gift_cards", "membership_cards", "visit_packs", "vouchers_issued"];

/** Money and tax records the business may need to keep — shown as a warning before permanent removal. */
export const FINANCIAL_KEYS: DependencyKey[] = ["quotations", "invoices", "orders", "studio_payments", "payroll_runs"];
/** Kept by the platform even after permanent removal. */
export const KEPT_KEYS: DependencyKey[] = ["platform_payments", "physical_orders"];
/** Kept as retired records so printed copies never open another business. */
export const RETIRED_KEYS: DependencyKey[] = ["qr_codes", "nfc_chips"];

export function retentionDeadline(deletedAt: string, days = RETENTION_DAYS): Date {
  return new Date(Date.parse(deletedAt) + days * 86_400_000);
}

/** Whole days left before the retention period ends (0 once it has ended). */
export function retentionDaysLeft(deletedAt: string, now: Date, days = RETENTION_DAYS): number {
  const ms = retentionDeadline(deletedAt, days).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / 86_400_000);
}

/** Permanent removal needs the exact business ID typed in. */
export function purgeConfirmed(typed: string, businessId: string): boolean {
  return typed.trim() === businessId;
}

export type DependencyReport = Partial<Record<DependencyKey, number>>;

export function summariseDependencies(report: DependencyReport) {
  const all = (Object.keys(DEPENDENCY_LABELS) as DependencyKey[])
    .map((k) => ({ key: k, label: DEPENDENCY_LABELS[k], count: Number(report[k] ?? 0) }));
  const rows = all.filter((r) => r.count > 0);
  const protectedRows = rows.filter((r) => PROTECTED_KEYS.includes(r.key));
  const financial = rows.filter((r) => FINANCIAL_KEYS.includes(r.key));
  const printed = rows.filter((r) => RETIRED_KEYS.includes(r.key));
  return { all, rows, protectedRows, financial, printed, total: rows.reduce((a, r) => a + r.count, 0) };
}

/**
 * Force delete: the recovery window is a default, never a lock. Only a legal hold (or a missing
 * reason / confirmation) stops an authorised admin. The database re-checks all of this.
 */
/** Exact, case-sensitive text match (spaces at the ends ignored). IDs stay strings: no number conversion. */
export function confirmIdMatches(typed: string, expected: string, alternatives: readonly string[] = []): boolean {
  const t = typed.trim();
  return t.length > 0 && [expected, ...alternatives].some((x) => x.length > 0 && t === x);
}

export function forceDeleteBlockReason(input: { legalHold: boolean; reason: string; typed: string; expected: string }): string | null {
  if (input.legalHold) return "This record is on a legal hold. Release the hold before deleting.";
  if (input.reason.trim().length < 3) return "Give a reason for the permanent deletion.";
  if (!confirmIdMatches(input.typed, input.expected)) return `Type ${input.expected} to confirm.`;
  return null;
}

/** Kept after any permanent deletion: money, refunds, security evidence and AI usage totals. */
export const ALWAYS_KEPT = ["Plan payments", "Finance ledger", "Refunds", "Security audit log", "AI usage totals"] as const;

/** An unsuccessful or missing count is never evidence that deletion succeeded. */
export function deletionVerified(result: { count: number | null; error: unknown }): boolean {
  return !result.error && result.count === 0;
}

/** Only confirmed storage removals belong in the removed-file total. */
export function storageRemovalCounts(requested: number, error: unknown): { removed: number; left: number } {
  return error ? { removed: 0, left: requested } : { removed: requested, left: 0 };
}
