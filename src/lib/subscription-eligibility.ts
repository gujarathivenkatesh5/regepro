// One place that decides whether a plan can be bought right now. Used by the checkout server function
// (enforcement), the billing screen (labels) and mirrored by the `subscription_purchase_guard` database trigger.
export const RENEWAL_WINDOW_DAYS = 7;
const DAY = 86_400_000;

export type PlanInfo = { id: string; position: number; isCustom: boolean };
export type SubscriptionState = {
  planId: string;            // business_plans.plan_id ("trial" when none)
  status: string | null;     // businesses.subscription_status
  paidUntil: Date | null;    // businesses.paid_until
  expiresAt: Date | null;    // business_plans.expires_at (admin-set end)
};
export type PurchaseKind = "new" | "renewal" | "upgrade";
export type Eligibility =
  | { ok: true; kind: PurchaseKind }
  | { ok: false; reason: "current_plan" | "downgrade" | "contract" | "scheduled_change" | "unknown_plan"; message: string };

export function isContractPlan(p: PlanInfo | undefined): boolean {
  return !!p && (p.isCustom || p.id === "enterprise");
}

/** Active = a paid plan (not the free trial) whose period has not ended. Expired plans are never active. */
export function isActiveSubscription(s: SubscriptionState, now = new Date()): boolean {
  if (s.status !== "active" || s.planId === "trial") return false;
  if (s.paidUntil && s.paidUntil.getTime() <= now.getTime()) return false;
  if (s.expiresAt && s.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}

/** Same-plan renewal is allowed only in the last RENEWAL_WINDOW_DAYS of a paid period (or once it has ended). */
export function inRenewalWindow(s: SubscriptionState, now = new Date()): boolean {
  if (!s.paidUntil) return false;
  return s.paidUntil.getTime() - now.getTime() <= RENEWAL_WINDOW_DAYS * DAY;
}

export function purchaseEligibility(
  s: SubscriptionState, target: PlanInfo | undefined, plans: PlanInfo[], opts: { scheduledChangeTo?: string | null; now?: Date } = {},
): Eligibility {
  const now = opts.now ?? new Date();
  if (!target) return { ok: false, reason: "unknown_plan", message: "This plan can't be bought online" };
  if (!isActiveSubscription(s, now)) return { ok: true, kind: "new" };
  const current = plans.find((p) => p.id === s.planId);
  if (isContractPlan(current)) return { ok: false, reason: "contract", message: "Your plan is under a contract. Plan changes need Master Admin approval — please contact us." };
  if (target.id === s.planId) {
    if (!inRenewalWindow(s, now)) return { ok: false, reason: "current_plan", message: "You are already subscribed to this plan" };
    // A pending downgrade does not block purchase; verified payment resolves it atomically in the database.
    return { ok: true, kind: "renewal" };
  }
  if (target.position <= (current?.position ?? 0)) return { ok: false, reason: "downgrade", message: "Downgrade Not Available for Immediate Purchase" };
  return { ok: true, kind: "upgrade" };
}

/** Whether a downgrade to `target` can be scheduled for the end of the current period. */
export function canScheduleDowngrade(s: SubscriptionState, target: PlanInfo | undefined, plans: PlanInfo[], now = new Date()): boolean {
  if (!target || target.id === "trial" || !isActiveSubscription(s, now) || !s.paidUntil) return false;
  const current = plans.find((p) => p.id === s.planId);
  if (!current || isContractPlan(current) || target.isCustom) return false;
  return target.position < current.position;
}

/** Credit for unused whole days of the current paid period, from what was actually paid for it. */
export function upgradeCreditPaise(lastPaid: { amountPaise: number; periodStart: Date; periodEnd: Date } | null, now = new Date()): number {
  if (!lastPaid) return 0;
  const total = lastPaid.periodEnd.getTime() - lastPaid.periodStart.getTime();
  const left = Math.floor((lastPaid.periodEnd.getTime() - Math.max(now.getTime(), lastPaid.periodStart.getTime())) / DAY) * DAY;
  if (total <= 0 || left <= 0) return 0;
  return Math.min(lastPaid.amountPaise, Math.floor((lastPaid.amountPaise * left) / total));
}

/** Stable key so repeated clicks / tabs reuse one pending order instead of creating another. */
export function checkoutIdempotencyKey(p: {
  businessId: string;
  planId: string;
  months: number;
  amountPaise: number;
  walletPaise: number;
  couponId: string | null;
  kind: PurchaseKind;
  voucherId?: string | null;
  autoDiscountPaise?: number;
}): string {
  const parts = [p.businessId, p.planId, p.months, p.amountPaise, p.walletPaise, p.couponId ?? "-", p.kind];
  if (p.voucherId || (p.autoDiscountPaise ?? 0) > 0) {
    parts.push(p.voucherId ?? "-", p.autoDiscountPaise ?? 0);
  }
  return parts.join(":");
}
