// Business entitlements: the order access is decided in (mirrors the database functions `has_feature` and `business_limit`),
// plan helpers for the admin plan builder, and usage meters. Tested in src/test/entitlements.test.ts.
export const FEATURE_KEYS = [
  { key: "ai", label: "AI tools" }, { key: "reviews", label: "Review management" }, { key: "bookings", label: "Bookings" },
  { key: "quotes", label: "Quotations" }, { key: "crm", label: "Customers & leads (CRM)" }, { key: "landing", label: "Landing pages" },
  { key: "integrations", label: "Integrations & webhooks" }, { key: "staff", label: "Staff management" }, { key: "reports", label: "Reports" },
  { key: "marketing", label: "Marketing tools" }, { key: "finance", label: "Invoices & finance" }, { key: "inventory", label: "Inventory" },
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number]["key"];

export const LIMIT_KEYS = [
  { key: "staff", label: "Staff", column: "max_staff" }, { key: "branches", label: "Branches", column: "max_branches" },
  { key: "departments", label: "Departments", column: "max_departments" }, { key: "ai_drafts_month", label: "AI review drafts / month", column: "max_ai_drafts_month" },
  { key: "ai_requests_month", label: "AI requests / month", column: "max_ai_requests_month" }, { key: "bookings_month", label: "Bookings / month", column: "max_bookings_month" },
  { key: "quotations_month", label: "Quotes / month", column: "max_quotations_month" }, { key: "storage_mb", label: "Storage (MB)", column: "max_storage_mb" },
] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number]["key"];

export type Override = { kind: "limit" | "feature"; key: string; value_int: number | null; unlimited: boolean; enabled: boolean | null; expires_at: string | null };
export type PlanLike = { features: string[] | null } & Partial<Record<(typeof LIMIT_KEYS)[number]["column"], number | null>>;

const active = (o: Override, now: Date) => !o.expires_at || Date.parse(o.expires_at) > now.getTime();

/** Feature access: security block (suspended/archived, or platform switch off) > active override > plan (null = all) > on. */
export function featureAllowed(input: { accountStatus: string; platformSwitch: boolean | null; overrides: Override[]; plan: PlanLike | null; key: string; now?: Date }): boolean {
  const now = input.now ?? new Date();
  if (input.accountStatus === "suspended" || input.accountStatus === "archived") return false;
  if (input.platformSwitch === false) return false;
  const o = input.overrides.find((x) => x.kind === "feature" && x.key === input.key && active(x, now));
  if (o && o.enabled !== null) return o.enabled;
  const f = input.plan?.features ?? null;
  return f === null || f.includes(input.key);
}

/** Effective limit (null = unlimited): active override > plan column. */
export function effectiveLimit(input: { overrides: Override[]; plan: PlanLike | null; key: LimitKey; now?: Date }): number | null {
  const now = input.now ?? new Date();
  const o = input.overrides.find((x) => x.kind === "limit" && x.key === input.key && active(x, now));
  if (o) return o.unlimited ? null : o.value_int;
  const col = LIMIT_KEYS.find((l) => l.key === input.key)?.column;
  if (!input.plan || !col) return null;
  const v = input.plan[col];
  return v === undefined ? null : v;
}

/** Plan in force: an assignment past its end date falls back to the trial plan. */
export function planInForce(assignment: { plan_id: string; expires_at: string | null } | null, now = new Date()): string {
  if (!assignment) return "trial";
  if (assignment.expires_at && Date.parse(assignment.expires_at) <= now.getTime()) return "trial";
  return assignment.plan_id;
}

/** New end date when extending: from the current end if it is still in the future, otherwise from now. */
export function extendUntil(current: string | null, months: number, now = new Date()): string {
  const base = current && Date.parse(current) > now.getTime() ? new Date(current) : new Date(now);
  base.setUTCMonth(base.getUTCMonth() + months);
  return base.toISOString();
}

/** Safe id for a copied or custom plan (fits the 30-character payment check). */
export function newPlanId(base: string, rand = Math.random().toString(36).slice(2, 7)): string {
  const clean = base.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20) || "plan";
  return `${clean}_${rand}`.slice(0, 30);
}

export type Meter = { used: number; limit: number | null; left: number | null; percent: number; label: string; full: boolean };
export function meter(used: number, limit: number | null): Meter {
  if (limit === null) return { used, limit, left: null, percent: 0, label: `${used} used · unlimited`, full: false };
  const left = Math.max(0, limit - used);
  return { used, limit, left, percent: limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100)), label: `${used} of ${limit}`, full: used >= limit };
}
