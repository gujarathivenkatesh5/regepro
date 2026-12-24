/**
 * Pure aggregation helpers mirroring Postgres `growth_overview`, `affiliate_click_counts`,
 * and `generate_coupon_batch` so Growth & Revenue works identically without relying on
 * revoked database RPC EXECUTE grants.
 */
import type { GrowthOverview } from "./growth-admin.functions";

export type OverviewCoupon = {
  id: string;
  campaign_id: string | null;
  status: string;
  expires_at: string | null;
  total_limit: number | null;
  used_count: number;
};

export type OverviewRedemption = {
  id: string;
  coupon_id: string;
  payment_id: string | null;
  status: string;
  discount_paise: number;
  created_at: string;
};

export type OverviewPayment = {
  id: string;
  business_id: string;
  status: string;
  coupon_id: string | null;
  voucher_id?: string | null;
  auto_discount_paise?: number | null;
  gross_paise: number | null;
  amount_paise: number;
  refunded_paise: number;
  discount_paise: number;
  referral_discount_paise: number;
  paid_at: string | null;
  created_at: string;
};

export type OverviewWalletEntry = {
  entry_type: string;
  credit_type: string;
  amount_paise: number;
  created_at: string;
};

export type OverviewReferral = {
  code_id: string;
  referred_business_id: string;
  status: string;
  created_at: string;
};

export type OverviewCommission = {
  amount_paise: number;
  status: string;
  created_at: string;
};

export type OverviewCampaign = { id: string; name: string; code: string };
export type OverviewCode = {
  id: string;
  code: string;
  business_id: string | null;
  group_id: string | null;
  affiliate_id: string | null;
};

export function inTimeWindow(ts: string | null | undefined, fromMs: number | null, toMs: number | null): boolean {
  if (!ts) return fromMs === null && toMs === null;
  const ms = Date.parse(ts);
  if (!Number.isFinite(ms)) return false;
  if (fromMs !== null && ms < fromMs) return false;
  if (toMs !== null && ms > toMs) return false;
  return true;
}

export function buildGrowthOverview(input: {
  from?: string | null;
  to?: string | null;
  now?: Date;
  coupons: readonly OverviewCoupon[];
  redemptions: readonly OverviewRedemption[];
  payments: readonly OverviewPayment[];
  wallet: readonly OverviewWalletEntry[];
  referrals: readonly OverviewReferral[];
  commissions: readonly OverviewCommission[];
  fraudOpen: number;
  campaigns: readonly OverviewCampaign[];
  codes: readonly OverviewCode[];
  businessNames: ReadonlyMap<string, string>;
  groupNames: ReadonlyMap<string, string>;
  affiliateNames: ReadonlyMap<string, string>;
}): GrowthOverview {
  const fromMs = input.from ? Date.parse(input.from) : null;
  const toMs = input.to ? Date.parse(input.to) : null;
  const nowMs = (input.now ?? new Date()).getTime();

  const couponsActive = input.coupons.filter(
    (c) =>
      c.status === "active" &&
      (!c.expires_at || Date.parse(c.expires_at) > nowMs) &&
      (c.total_limit === null || c.used_count < c.total_limit),
  ).length;
  const couponsExpired = input.coupons.filter((c) => c.expires_at && Date.parse(c.expires_at) <= nowMs).length;

  const appliedRedemptions = input.redemptions.filter(
    (r) => r.status === "applied" && inTimeWindow(r.created_at, fromMs, toMs),
  );
  const pendingPaymentsWithCoupon = input.payments.filter(
    (p) => p.status === "pending" && p.coupon_id !== null && inTimeWindow(p.created_at, fromMs, toMs),
  ).length;

  const paidInWindow = input.payments.filter(
    (p) => p.status === "paid" && inTimeWindow(p.paid_at, fromMs, toMs),
  );
  const referredBusinesses = new Set(input.referrals.map((r) => r.referred_business_id));

  let discountPaise = 0;
  let grossSalesPaise = 0;
  let collectedPaise = 0;
  let refundedPaise = 0;
  let referralRevenuePaise = 0;
  let promoRevenuePaise = 0;
  const paidById = new Map<string, OverviewPayment>();
  for (const p of input.payments) {
    if (p.status === "paid") paidById.set(p.id, p);
  }
  for (const p of paidInWindow) {
    const net = Number(p.amount_paise ?? 0) - Number(p.refunded_paise ?? 0);
    discountPaise += Number(p.discount_paise ?? 0) + Number(p.referral_discount_paise ?? 0);
    grossSalesPaise += Number(p.gross_paise ?? p.amount_paise ?? 0);
    collectedPaise += Number(p.amount_paise ?? 0);
    refundedPaise += Number(p.refunded_paise ?? 0);
    if (referredBusinesses.has(p.business_id)) referralRevenuePaise += net;
    if (p.coupon_id !== null || Boolean(p.voucher_id) || Number(p.auto_discount_paise ?? 0) > 0) promoRevenuePaise += net;
  }

  let creditsIssuedPaise = 0;
  let creditsUsedPaise = 0;
  let referralRewardsPaise = 0;
  for (const w of input.wallet) {
    if (!inTimeWindow(w.created_at, fromMs, toMs)) continue;
    const amt = Number(w.amount_paise ?? 0);
    if (w.entry_type === "credit" && w.credit_type !== "ai") creditsIssuedPaise += amt;
    if (w.entry_type === "debit") creditsUsedPaise += -amt;
    if (w.credit_type === "referral") referralRewardsPaise += amt;
  }

  let referralsRegistered = 0;
  let referralsSuccessful = 0;
  for (const r of input.referrals) {
    if (!inTimeWindow(r.created_at, fromMs, toMs)) continue;
    referralsRegistered += 1;
    if (r.status === "rewarded") referralsSuccessful += 1;
  }

  let affiliateConversions = 0;
  let commissionsPendingPaise = 0;
  let commissionsApprovedPaise = 0;
  for (const c of input.commissions) {
    const amt = Number(c.amount_paise ?? 0);
    if (inTimeWindow(c.created_at, fromMs, toMs)) affiliateConversions += 1;
    if (c.status === "pending") commissionsPendingPaise += amt;
    if (c.status === "approved") commissionsApprovedPaise += amt;
  }

  const campaignById = new Map(input.campaigns.map((g) => [g.id, g]));
  const couponCampaign = new Map<string, string>();
  for (const c of input.coupons) {
    if (c.campaign_id) couponCampaign.set(c.id, c.campaign_id);
  }
  const campaignStats = new Map<string, { name: string; code: string; redemptions: number; discount_paise: number; revenue_paise: number }>();
  for (const r of appliedRedemptions) {
    const campId = couponCampaign.get(r.coupon_id);
    if (!campId) continue;
    const g = campaignById.get(campId);
    if (!g) continue;
    const cur = campaignStats.get(campId) ?? { name: g.name, code: g.code, redemptions: 0, discount_paise: 0, revenue_paise: 0 };
    cur.redemptions += 1;
    cur.discount_paise += Number(r.discount_paise ?? 0);
    if (r.payment_id) {
      const sp = paidById.get(r.payment_id);
      if (sp) cur.revenue_paise += Number(sp.amount_paise ?? 0) - Number(sp.refunded_paise ?? 0);
    }
    campaignStats.set(campId, cur);
  }
  const topCampaigns = [...campaignStats.values()].sort((a, b) => b.redemptions - a.redemptions).slice(0, 5);

  const codeById = new Map(input.codes.map((c) => [c.id, c]));
  const leaderStats = new Map<string, { name: string | null; code: string; successful: number; total: number }>();
  for (const r of input.referrals) {
    const c = codeById.get(r.code_id);
    if (!c) continue;
    const resolvedName =
      (c.business_id ? input.businessNames.get(c.business_id) : undefined) ??
      (c.group_id ? input.groupNames.get(c.group_id) : undefined) ??
      (c.affiliate_id ? input.affiliateNames.get(c.affiliate_id) : undefined) ??
      null;
    const cur = leaderStats.get(c.id) ?? { name: resolvedName, code: c.code, successful: 0, total: 0 };
    cur.total += 1;
    if (r.status === "rewarded") cur.successful += 1;
    leaderStats.set(c.id, cur);
  }
  const referralLeaders = [...leaderStats.values()]
    .sort((a, b) => b.successful - a.successful || b.total - a.total)
    .slice(0, 10);

  return {
    coupons_total: input.coupons.length,
    coupons_active: couponsActive,
    coupons_expired: couponsExpired,
    redemptions: appliedRedemptions.length,
    pending_payments_with_coupon: pendingPaymentsWithCoupon,
    discount_paise: discountPaise,
    credits_issued_paise: creditsIssuedPaise,
    credits_used_paise: creditsUsedPaise,
    referrals_registered: referralsRegistered,
    referrals_successful: referralsSuccessful,
    referral_rewards_paise: referralRewardsPaise,
    affiliate_conversions: affiliateConversions,
    commissions_pending_paise: commissionsPendingPaise,
    commissions_approved_paise: commissionsApprovedPaise,
    gross_sales_paise: grossSalesPaise,
    collected_paise: collectedPaise,
    refunded_paise: refundedPaise,
    referral_revenue_paise: referralRevenuePaise,
    promo_revenue_paise: promoRevenuePaise,
    fraud_open: input.fraudOpen,
    top_campaigns: topCampaigns,
    referral_leaders: referralLeaders,
  };
}

export function buildAffiliateClickCounts(
  clicks: readonly { affiliate_id: string; created_at: string }[],
  now = new Date(),
): { affiliate_id: string; total: number; last30: number }[] {
  const cutoffMs = now.getTime() - 30 * 86_400_000;
  const map = new Map<string, { affiliate_id: string; total: number; last30: number }>();
  for (const c of clicks) {
    const cur = map.get(c.affiliate_id) ?? { affiliate_id: c.affiliate_id, total: 0, last30: 0 };
    cur.total += 1;
    const ms = Date.parse(c.created_at);
    if (Number.isFinite(ms) && ms >= cutoffMs) cur.last30 += 1;
    map.set(c.affiliate_id, cur);
  }
  return [...map.values()];
}

const BATCH_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateBatchCouponCode(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 12);
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => BATCH_ALPHABET[b % BATCH_ALPHABET.length] ?? "A").join("");
  return cleanPrefix ? `${cleanPrefix}-${suffix}` : suffix;
}
