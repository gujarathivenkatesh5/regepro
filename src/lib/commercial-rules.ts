/**
 * Pure commercial, voucher, discount stacking, marketing-plan, and retention rules.
 * Covered by src/test/commercial-rules.test.ts.
 */
import { GST_RATE } from "./billing-rules";

export type BillingCycle = "monthly" | "quarterly" | "half_yearly" | "annual" | "lifetime";

export interface PlanPricingFields {
  monthly_price: number | null;
  quarterly_price?: number | null;
  half_yearly_price?: number | null;
  annual_price: number | null;
  lifetime_price?: number | null;
  setup_fee?: number | null;
  tax_included?: boolean;
}

/** Computes payable amount in paise for any billing cycle, including optional setup fee and GST. */
export function cyclePricePaise(plan: PlanPricingFields, cycle: BillingCycle): number {
  const m = plan.monthly_price != null && Number(plan.monthly_price) > 0 ? Number(plan.monthly_price) : null;
  let baseRupees: number | null = null;
  if (cycle === "monthly") baseRupees = m;
  else if (cycle === "quarterly") baseRupees = plan.quarterly_price != null && Number(plan.quarterly_price) > 0 ? Number(plan.quarterly_price) : m != null ? m * 3 : null;
  else if (cycle === "half_yearly") baseRupees = plan.half_yearly_price != null && Number(plan.half_yearly_price) > 0 ? Number(plan.half_yearly_price) : m != null ? m * 6 : null;
  else if (cycle === "annual") baseRupees = plan.annual_price != null && Number(plan.annual_price) > 0 ? Number(plan.annual_price) : m != null ? m * 12 : null;
  else if (cycle === "lifetime") baseRupees = plan.lifetime_price != null && Number(plan.lifetime_price) > 0 ? Number(plan.lifetime_price) : null;

  if (baseRupees == null || !(baseRupees > 0)) throw new Error(`No price configured for ${cycle} billing`);
  const setup = Math.max(0, Number(plan.setup_fee ?? 0));
  const subtotalPaise = Math.round((baseRupees + setup) * 100);
  return plan.tax_included === false ? Math.round(subtotalPaise * (1 + GST_RATE)) : subtotalPaise;
}

export interface VoucherRecord {
  status: string;
  discount_type: "fixed" | "percent";
  value_paise: number;
  remaining_paise: number;
  percent_value: number | null;
  max_uses: number;
  used_count: number;
  target_business_id: string | null;
  expires_at: string | null;
}

export interface VoucherEvaluation {
  valid: boolean;
  reason?: string;
  discountPaise: number;
  newRemainingPaise: number;
}

/** Validates a voucher against order amount, business scope, expiry, uses, and remaining balance. */
export function evaluateVoucher(
  voucher: VoucherRecord,
  orderPaise: number,
  businessId: string | null,
  now = new Date(),
): VoucherEvaluation {
  if (orderPaise <= 0) return { valid: false, reason: "Order amount must be greater than zero", discountPaise: 0, newRemainingPaise: voucher.remaining_paise };
  if (voucher.status !== "active") return { valid: false, reason: `Voucher is ${voucher.status}`, discountPaise: 0, newRemainingPaise: voucher.remaining_paise };
  if (voucher.expires_at && new Date(voucher.expires_at) <= now) {
    return { valid: false, reason: "Voucher has expired", discountPaise: 0, newRemainingPaise: voucher.remaining_paise };
  }
  if (voucher.used_count >= voucher.max_uses) {
    return { valid: false, reason: "Voucher usage limit reached", discountPaise: 0, newRemainingPaise: voucher.remaining_paise };
  }
  if (voucher.target_business_id && voucher.target_business_id !== businessId) {
    return { valid: false, reason: "Voucher is restricted to another business", discountPaise: 0, newRemainingPaise: voucher.remaining_paise };
  }
  if (voucher.discount_type === "fixed") {
    if (voucher.remaining_paise <= 0) {
      return { valid: false, reason: "Voucher balance is exhausted", discountPaise: 0, newRemainingPaise: 0 };
    }
    const applied = Math.min(orderPaise, voucher.remaining_paise);
    return { valid: true, discountPaise: applied, newRemainingPaise: voucher.remaining_paise - applied };
  }
  const pct = Math.max(0, Math.min(100, Number(voucher.percent_value ?? 0)));
  const applied = Math.min(orderPaise, Math.round((orderPaise * pct) / 100));
  return { valid: true, discountPaise: applied, newRemainingPaise: voucher.remaining_paise };
}

export interface DiscountRule {
  id: string;
  name: string;
  discount_category?: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  max_discount_paise: number | null;
  min_order_paise: number;
  stackable: boolean;
  priority: number;
  eligible_account_types: string[];
  eligible_plan_ids: string[];
  status: string;
  valid_from: string;
  valid_until: string | null;
}

export interface StackedDiscountResult {
  appliedIds: string[];
  totalDiscountPaise: number;
  finalPayablePaise: number;
}

/**
 * Evaluates eligible discounts by priority (lowest priority number first).
 * Non-stackable discounts stop further stacking; final payable never drops below zero.
 */
export function applyDiscounts(
  orderPaise: number,
  discounts: DiscountRule[],
  ctx: { accountType: string; planId?: string | null; paidPayments?: number; now?: Date },
): StackedDiscountResult {
  if (orderPaise <= 0) return { appliedIds: [], totalDiscountPaise: 0, finalPayablePaise: 0 };
  const now = ctx.now ?? new Date();
  const eligible = discounts
    .filter((d) => {
      if (d.status !== "active") return false;
      if (new Date(d.valid_from) > now) return false;
      if (d.valid_until && new Date(d.valid_until) <= now) return false;
      if (orderPaise < d.min_order_paise) return false;
      if (d.discount_category === "new_user" && (ctx.paidPayments ?? 0) > 0) return false;
      if (d.discount_category === "early_bird" && (ctx.paidPayments ?? 0) > 0) return false;
      if (d.discount_category === "renewal" && (ctx.paidPayments ?? 0) === 0) return false;
      if (d.eligible_account_types.length > 0 && !d.eligible_account_types.includes(ctx.accountType)) return false;
      if (d.eligible_plan_ids.length > 0 && (!ctx.planId || !d.eligible_plan_ids.includes(ctx.planId))) return false;
      return true;
    })
    .sort((a, b) => a.priority - b.priority);

  let remaining = orderPaise;
  const appliedIds: string[] = [];

  for (const d of eligible) {
    if (remaining <= 0) break;
    if (appliedIds.length > 0 && !d.stackable) continue;
    let cut = d.discount_type === "percent"
      ? Math.round((remaining * Math.min(100, Math.max(0, d.discount_value))) / 100)
      : Math.round(Math.max(0, d.discount_value) * 100);
    if (d.max_discount_paise != null) cut = Math.min(cut, d.max_discount_paise);
    cut = Math.min(remaining, cut);
    if (cut > 0) {
      remaining -= cut;
      appliedIds.push(d.id);
      if (!d.stackable) break;
    }
  }

  return { appliedIds, totalDiscountPaise: orderPaise - remaining, finalPayablePaise: remaining };
}

export interface RetentionPolicyRow {
  module_key: string;
  label: string;
  deleted_retention_days: number;
  archive_retention_days: number;
  auto_expire: boolean;
  protect_financial: boolean;
}

export const DEFAULT_RETENTION_POLICIES: RetentionPolicyRow[] = [
  { module_key: "default", label: "Platform Default", deleted_retention_days: 30, archive_retention_days: 365, auto_expire: false, protect_financial: true },
  { module_key: "business", label: "Businesses", deleted_retention_days: 60, archive_retention_days: 730, auto_expire: false, protect_financial: true },
  { module_key: "agency", label: "Agencies", deleted_retention_days: 60, archive_retention_days: 730, auto_expire: false, protect_financial: true },
  { module_key: "enterprise", label: "Enterprises", deleted_retention_days: 90, archive_retention_days: 1095, auto_expire: false, protect_financial: true },
  { module_key: "branch", label: "Branches & Locations", deleted_retention_days: 30, archive_retention_days: 365, auto_expire: false, protect_financial: true },
  { module_key: "employee", label: "Staff & Employees", deleted_retention_days: 30, archive_retention_days: 365, auto_expire: false, protect_financial: true },
  { module_key: "landing_page", label: "Landing Pages", deleted_retention_days: 30, archive_retention_days: 180, auto_expire: false, protect_financial: false },
  { module_key: "review_qr", label: "Review QR Codes", deleted_retention_days: 30, archive_retention_days: 365, auto_expire: false, protect_financial: false },
  { module_key: "smart_code", label: "Smart Connect QR/NFC", deleted_retention_days: 60, archive_retention_days: 365, auto_expire: false, protect_financial: false },
  { module_key: "feedback", label: "Reviews & Feedback", deleted_retention_days: 90, archive_retention_days: 730, auto_expire: false, protect_financial: true },
];

/** Prevents silently restoring a child record while its parent business is still deleted or archived. */
export function checkParentBeforeRestore(
  entityType: string,
  parentState: { deleted_at: string | null; account_status: string | null } | null,
): { allowed: boolean; reason?: string } {
  const needsBusinessParent = ["branch", "employee", "landing_page", "review_qr", "smart_code", "feedback"].includes(entityType);
  if (!needsBusinessParent) return { allowed: true };
  if (!parentState) return { allowed: false, reason: "Parent business no longer exists. Restore or reassign the parent business first." };
  if (parentState.deleted_at) return { allowed: false, reason: "Parent business is currently deleted. Restore the parent business before restoring this record." };
  if (parentState.account_status === "archived") return { allowed: false, reason: "Parent business is archived. Restore the parent business first." };
  return { allowed: true };
}