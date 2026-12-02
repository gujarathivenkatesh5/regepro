// Server-only checkout pricing: plan price from the database, then coupon, referral welcome discount and wallet,
// each checked here (never trusted from the browser). Pending orders reserve coupon uses and wallet money for 30 minutes.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { checkoutQuote, couponDiscountPaise, couponEligible, normalizeCode, type Coupon, type Facts, type Quote } from "./growth-revenue";

type Admin = SupabaseClient<Database>;
const RESERVE_MS = 30 * 60_000;
const MAX_FAILED_CODES_PER_HOUR = 10;

export type CheckoutResult = Quote & { couponId: string | null; couponCode: string | null; couponMessage: string | null; walletAvailablePaise: number };

export async function priceCheckout(sa: Admin, input: { businessId: string; userId: string; planId: string; months: number; grossPaise: number; couponCode?: string | undefined; useWallet?: boolean | undefined; recordAttempt?: boolean }): Promise<CheckoutResult> {
  const since = new Date(Date.now() - RESERVE_MS).toISOString();
  const [{ data: biz }, { count: paidCount }, { data: links }, { data: settings }, { data: referral }, { data: walletRaw }, { data: pendingWallet }] = await Promise.all([
    sa.from("businesses").select("country").eq("id", input.businessId).maybeSingle(),
    sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("business_id", input.businessId).eq("status", "paid"),
    sa.from("business_group_members").select("group_id").eq("business_id", input.businessId).eq("status", "active"),
    sa.from("growth_settings").select("referral_enabled, referee_discount_paise").eq("id", 1).maybeSingle(),
    sa.from("platform_referrals").select("status").eq("referred_business_id", input.businessId).maybeSingle(),
    sa.rpc("promo_wallet_balance", { _business_id: input.businessId }),
    sa.from("subscription_payments").select("wallet_paise").eq("business_id", input.businessId).eq("status", "pending").gt("wallet_paise", 0).gte("created_at", since),
  ]);
  const paidPayments = paidCount ?? 0;
  const reservedWallet = (pendingWallet ?? []).reduce((a, r) => a + (r.wallet_paise ?? 0), 0);
  const walletAvailable = Math.max(0, Number(walletRaw ?? 0) - reservedWallet);

  let coupon: Coupon | null = null; let couponPaise = 0; let couponMessage: string | null = null;
  const code = input.couponCode ? normalizeCode(input.couponCode) : "";
  if (code) {
    const { count: failed } = await sa.from("coupon_attempts").select("id", { count: "exact", head: true })
      .eq("business_id", input.businessId).eq("ok", false).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((failed ?? 0) >= MAX_FAILED_CODES_PER_HOUR) throw new Error("Too many wrong codes. Please try again in an hour.");
    const { data: row } = await sa.from("coupons").select("*").ilike("code", code).maybeSingle();
    if (!row) couponMessage = "This code doesn't exist";
    else {
      const c = row as unknown as Coupon;
      const [{ count: usedTotal }, { count: usedMine }, { count: heldTotal }, { count: heldMine }] = await Promise.all([
        sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("status", "applied"),
        sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("business_id", input.businessId).eq("status", "applied"),
        sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("status", "pending").gte("created_at", since),
        sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("business_id", input.businessId).eq("status", "pending").gte("created_at", since),
      ]);
      // This business's own pending order for the same code doesn't block a retry.
      const facts: Facts = {
        businessId: input.businessId, orgType: "business", groupIds: (links ?? []).map((l) => l.group_id), country: biz?.country ?? "India",
        planId: input.planId, months: input.months, amountPaise: input.grossPaise, paidPayments, referred: !!referral, renewal: paidPayments > 0,
        usedByBusiness: usedMine ?? 0, usedTotal: (usedTotal ?? 0) + Math.max(0, (heldTotal ?? 0) - (heldMine ?? 0)),
      };
      const creator = (row as { created_by?: string | null }).created_by ?? null;
      const ok = creator && creator === input.userId
        ? { ok: false as const, reason: "You can't use a code you created" }
        : couponEligible(c, facts, true);
      if (ok.ok) { coupon = c; couponPaise = couponDiscountPaise(c, input.grossPaise); }
      else couponMessage = ok.reason;
    }
    if (input.recordAttempt !== false) await sa.from("coupon_attempts").insert({ business_id: input.businessId, user_id: input.userId, ok: !!coupon });
  }

  const referralPaise = settings?.referral_enabled && referral?.status === "registered" && paidPayments === 0 ? settings.referee_discount_paise : 0;
  const q = checkoutQuote({ grossPaise: input.grossPaise, couponPaise, referralPaise, walletBalancePaise: walletAvailable, useWallet: !!input.useWallet, couponStackable: !!coupon?.stackable });
  const usedCoupon = coupon && q.couponPaise > 0 ? coupon : null;
  if (coupon && !usedCoupon && !couponMessage) couponMessage = "Your referral welcome discount is larger, so it was used instead";
  return { ...q, couponId: usedCoupon?.id ?? null, couponCode: usedCoupon?.code ?? null, couponMessage, walletAvailablePaise: walletAvailable };
}
