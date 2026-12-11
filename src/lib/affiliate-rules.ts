// Pure affiliate programme rules shared by the affiliate dashboard and Master Admin (tests: src/test/affiliate-rules.test.ts).
export type AffCommission = { amount_paise: number; status: string };
export type AffReferral = { status: string };

export type AffiliateTotals = {
  pending: number; approved: number; paid: number; rejected: number; earned: number;
  referrals: number; converted: number; clicks: number; conversionRate: number;
};

/** Money totals (paise) by commission status, plus link-visit → paying-business conversion. */
export function affiliateTotals(commissions: AffCommission[], referrals: AffReferral[], clicks: number): AffiliateTotals {
  const sum = (s: string) => commissions.filter((c) => c.status === s).reduce((a, c) => a + c.amount_paise, 0);
  const pending = sum("pending"), approved = sum("approved"), paid = sum("paid"), rejected = sum("rejected");
  const converted = referrals.filter((r) => ["successful", "rewarded", "approved", "paid"].includes(r.status)).length;
  return {
    pending, approved, paid, rejected, earned: pending + approved + paid,
    referrals: referrals.length, converted, clicks: Math.max(0, clicks),
    conversionRate: clicks > 0 ? Math.round((converted / clicks) * 1000) / 10 : 0,
  };
}

export type PayoutCheck = { ok: true } | { ok: false; reason: string };

/** Mirrors request_affiliate_payout: approved account, no open request, approved commission at or above the minimum. */
export function canRequestPayout(o: { status: string; approvedUnpaidPaise: number; minPayoutPaise: number; hasOpenRequest: boolean }): PayoutCheck {
  if (o.status !== "approved") return { ok: false, reason: "Only approved affiliates can request a payout" };
  if (o.hasOpenRequest) return { ok: false, reason: "You already have a payout request waiting for review" };
  if (o.approvedUnpaidPaise <= 0) return { ok: false, reason: "You have no approved commission to withdraw yet" };
  if (o.approvedUnpaidPaise < o.minPayoutPaise) return { ok: false, reason: `The minimum payout is ₹${(o.minPayoutPaise / 100).toLocaleString("en-IN")}` };
  return { ok: true };
}

/** Commission a payment would earn (paise), matching the database rule. */
export function commissionFor(amountPaise: number, type: "percent" | "fixed", value: number): number {
  return Math.max(0, type === "percent" ? Math.floor((amountPaise * value) / 100) : Math.round(value * 100));
}

export const AFFILIATE_STATUS_LABEL: Record<string, string> = {
  pending: "Waiting review", approved: "Approved", rejected: "Not approved", suspended: "Suspended", blocked: "Blocked",
};

export function affiliateLink(origin: string, code: string, path = "/"): string {
  const u = new URL(path, origin); u.searchParams.set("ref", code); return u.toString();
}

export const LEAD_STATUSES = ["new", "contacted", "demo_scheduled", "interested", "registered", "converted", "rejected"] as const;
export const LEAD_STATUS_LABEL: Record<(typeof LEAD_STATUSES)[number], string> = {
  new: "New", contacted: "Contacted", demo_scheduled: "Demo scheduled", interested: "Interested", registered: "Registered", converted: "Converted", rejected: "Rejected",
};

/** Per-coupon totals: applied redemptions, reversed ones, discount given and net paid revenue (paid minus refunded). */
export function couponPerformance(
  redemptions: { coupon_id: string; status: string; discount_paise: number; payment_id: string | null }[],
  payments: { id: string; status: string; amount_paise: number; refunded_paise: number }[],
) {
  const pay = new Map(payments.map((p) => [p.id, p]));
  const out: Record<string, { redemptions: number; reversed: number; discountPaise: number; revenuePaise: number }> = {};
  for (const r of redemptions) {
    const o = (out[r.coupon_id] ??= { redemptions: 0, reversed: 0, discountPaise: 0, revenuePaise: 0 });
    if (r.status === "reversed") { o.reversed++; continue; }
    o.redemptions++; o.discountPaise += r.discount_paise;
    const p = r.payment_id ? pay.get(r.payment_id) : undefined;
    if (p && p.status === "paid") o.revenuePaise += Math.max(0, p.amount_paise - (p.refunded_paise ?? 0));
  }
  return out;
}
