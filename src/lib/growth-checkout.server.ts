// Server-only checkout pricing: plan price from the database, then Master Admin auto-discounts,
// coupon OR platform voucher, referral welcome discount and wallet — each checked here (never trusted from the browser).
// Pending orders reserve coupon uses, voucher balance/uses, and wallet money for 30 minutes.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { applyDiscounts, evaluateVoucher, type DiscountRule } from "./commercial-rules";
import { couponDiscountPaise, couponEligible, normalizeCode, unifiedCheckoutQuote, type Coupon, type Facts, type UnifiedQuote } from "./growth-revenue";
import { asUntypedDb } from "./untyped-db";

type Admin = SupabaseClient<Database>;
const RESERVE_MS = 30 * 60_000;
const MAX_FAILED_CODES_PER_HOUR = 10;

export type CheckoutResult = UnifiedQuote & {
  couponId: string | null;
  couponCode: string | null;
  voucherId: string | null;
  voucherCode: string | null;
  autoDiscountIds: string[];
  autoDiscountNames: string[];
  appliedOfferCode: string | null;
  couponMessage: string | null;
  walletAvailablePaise: number;
};

export async function priceCheckout(
  sa: Admin,
  input: {
    businessId: string;
    userId: string;
    planId: string;
    months: number;
    grossPaise: number;
    couponCode?: string | undefined;
    useWallet?: boolean | undefined;
    recordAttempt?: boolean;
  },
): Promise<CheckoutResult> {
  const since = new Date(Date.now() - RESERVE_MS).toISOString();
  const [
    { data: biz, error: bizErr },
    { count: paidCount, error: paidErr },
    { data: links, error: linksErr },
    { data: settings, error: settingsErr },
    { data: referral, error: referralErr },
    { data: walletRaw, error: walletErr },
    { data: pendingWallet, error: pendingWalletErr },
    { data: discountRows, error: discountErr },
  ] = await Promise.all([
    sa.from("businesses").select("country").eq("id", input.businessId).maybeSingle(),
    sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("business_id", input.businessId).eq("status", "paid"),
    sa.from("business_group_members").select("group_id").eq("business_id", input.businessId).eq("status", "active"),
    sa.from("growth_settings").select("referral_enabled, referee_discount_paise").eq("id", 1).maybeSingle(),
    sa.from("platform_referrals").select("status").eq("referred_business_id", input.businessId).maybeSingle(),
    sa.rpc("promo_wallet_balance", { _business_id: input.businessId }),
    sa.from("subscription_payments").select("wallet_paise").eq("business_id", input.businessId).eq("status", "pending").gt("wallet_paise", 0).gte("created_at", since),
    sa.from("platform_discounts").select("id, name, discount_category, discount_type, discount_value, max_discount_paise, min_order_paise, auto_apply, stackable, priority, eligible_account_types, eligible_plan_ids, status, valid_from, valid_until").eq("status", "active").eq("auto_apply", true).order("priority", { ascending: true }),
  ]);
  if (bizErr) throw new Error(`Couldn't load business details for pricing: ${bizErr.message}`);
  if (paidErr) throw new Error(`Couldn't verify payment history for pricing: ${paidErr.message}`);
  if (linksErr) throw new Error(`Couldn't load organization links for pricing: ${linksErr.message}`);
  if (settingsErr) throw new Error(`Couldn't load discount settings for pricing: ${settingsErr.message}`);
  if (referralErr) throw new Error(`Couldn't verify referral eligibility for pricing: ${referralErr.message}`);
  if (walletErr) throw new Error(`Couldn't load wallet balance for pricing: ${walletErr.message}`);
  if (pendingWalletErr) throw new Error(`Couldn't check pending wallet holds: ${pendingWalletErr.message}`);
  if (discountErr) throw new Error(`Couldn't load active offers for pricing: ${discountErr.message}`);
  const paidPayments = paidCount ?? 0;
  const reservedWallet = (pendingWallet ?? []).reduce((a, r) => a + (r.wallet_paise ?? 0), 0);
  const walletAvailable = Math.max(0, Number(walletRaw ?? 0) - reservedWallet);

  // Automatic Master Admin discounts (including new_user / early_bird offers for unpaid accounts).
  const autoRules = (discountRows ?? []) as DiscountRule[];
  const autoRes = applyDiscounts(input.grossPaise, autoRules, {
    accountType: "business",
    planId: input.planId,
    paidPayments,
  });
  const appliedAutoRows = autoRules.filter((d) => autoRes.appliedIds.includes(d.id));
  const autoDiscountStackable = appliedAutoRows.length > 0 && appliedAutoRows.every((d) => d.stackable);

  let coupon: Coupon | null = null;
  let couponPaise = 0;
  let voucherRow: { id: string; code: string; name: string } | null = null;
  let voucherPaise = 0;
  let couponMessage: string | null = null;
  const code = input.couponCode ? normalizeCode(input.couponCode) : "";
  let codeNotFound = false;
  let rateLimited = false;

  if (code) {
    const { count: failed, error: failedErr } = await sa.from("coupon_attempts").select("id", { count: "exact", head: true })
      .eq("business_id", input.businessId).eq("ok", false).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if (failedErr) throw new Error(`Couldn't verify coupon attempt limit: ${failedErr.message}`);
    if ((failed ?? 0) >= MAX_FAILED_CODES_PER_HOUR) {
      rateLimited = true;
      couponMessage = "Too many wrong codes. Please try again in an hour.";
    }
  }

  if (code && !rateLimited) {
    const { data: row, error: couponErr } = await sa.from("coupons").select("*").ilike("code", code).maybeSingle();
    if (couponErr) throw new Error(`Couldn't check coupon code: ${couponErr.message}`);
    if (row) {
      const c = row as unknown as Coupon;
      const [
        { count: usedTotal, error: usedTotalErr },
        { count: usedMine, error: usedMineErr },
        { count: heldTotal, error: heldTotalErr },
        { count: heldMine, error: heldMineErr },
      ] = await Promise.all([
        sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("status", "applied"),
        sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("business_id", input.businessId).eq("status", "applied"),
        sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("status", "pending").gte("created_at", since),
        sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("business_id", input.businessId).eq("status", "pending").gte("created_at", since),
      ]);
      if (usedTotalErr || usedMineErr || heldTotalErr || heldMineErr) {
        throw new Error(`Couldn't verify coupon usage limits: ${(usedTotalErr ?? usedMineErr ?? heldTotalErr ?? heldMineErr)!.message}`);
      }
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
      if (ok.ok) {
        coupon = c;
        couponPaise = couponDiscountPaise(c, input.grossPaise);
      } else {
        couponMessage = ok.reason;
      }
    } else {
      // Fallback: check Master Admin platform_vouchers so generated vouchers work directly in checkout.
      const { data: vRow, error: voucherErr } = await sa
        .from("platform_vouchers")
        .select("id, code, name, status, discount_type, value_paise, remaining_paise, percent_value, max_uses, used_count, target_business_id, expires_at, created_by")
        .ilike("code", code)
        .maybeSingle();
      if (voucherErr) throw new Error(`Couldn't check voucher code: ${voucherErr.message}`);

      if (!vRow) {
        codeNotFound = true;
        couponMessage = "This code doesn't exist";
      } else if (vRow.created_by && vRow.created_by === input.userId) {
        couponMessage = "You can't use a voucher you created";
      } else {
        const udb = asUntypedDb(sa);
        const { data: pendingVRows, error: pvErr } = await udb
          .from<{ business_id: string; voucher_discount_paise: number }>("subscription_payments")
          .select("business_id, voucher_discount_paise")
          .eq("voucher_id", vRow.id)
          .eq("status", "pending")
          .gte("created_at", since);
        if (pvErr) {
          throw new Error("Voucher checkout is temporarily unavailable until database updates finish.");
        }
        const otherPending = (pendingVRows ?? []).filter((r) => r.business_id !== input.businessId);
        const heldPaise = otherPending.reduce((sum, r) => sum + Number(r.voucher_discount_paise ?? 0), 0);
        const ev = evaluateVoucher(
          {
            status: vRow.status,
            discount_type: vRow.discount_type as "fixed" | "percent",
            value_paise: Number(vRow.value_paise),
            remaining_paise: Math.max(0, Number(vRow.remaining_paise) - heldPaise),
            percent_value: vRow.percent_value == null ? null : Number(vRow.percent_value),
            max_uses: vRow.max_uses,
            used_count: vRow.used_count + otherPending.length,
            target_business_id: vRow.target_business_id,
            expires_at: vRow.expires_at,
          },
          input.grossPaise,
          input.businessId,
        );
        if (ev.valid && ev.discountPaise > 0) {
          voucherRow = { id: vRow.id, code: vRow.code, name: vRow.name };
          voucherPaise = ev.discountPaise;
        } else {
          couponMessage = ev.reason ?? "This voucher cannot be used right now";
        }
      }
    }
    // Only count genuinely non-existent codes as wrong attempts so existing ineligible or
    // creator-owned codes never lock out checkout previews.
    if (input.recordAttempt !== false && (coupon || voucherRow || codeNotFound)) {
      const { error: attemptErr } = await sa.from("coupon_attempts").insert({ business_id: input.businessId, user_id: input.userId, ok: !!(coupon || voucherRow) });
      if (attemptErr) throw new Error(`Couldn't record code attempt: ${attemptErr.message}`);
    }
  }

  const referralPaise = settings?.referral_enabled && referral?.status === "registered" && paidPayments === 0 ? settings.referee_discount_paise : 0;
  const q = unifiedCheckoutQuote({
    grossPaise: input.grossPaise,
    autoDiscountPaise: autoRes.totalDiscountPaise,
    autoDiscountStackable,
    couponPaise,
    voucherPaise,
    referralPaise,
    walletBalancePaise: walletAvailable,
    useWallet: !!input.useWallet,
    codeStackable: !!coupon?.stackable,
  });

  const usedCoupon = coupon && q.couponPaise > 0 ? coupon : null;
  const usedVoucher = voucherRow && q.voucherPaise > 0 ? voucherRow : null;
  const usedAutoRows = q.autoDiscountPaise > 0 ? appliedAutoRows : [];
  if ((coupon || voucherRow) && !usedCoupon && !usedVoucher && !couponMessage) {
    couponMessage = q.autoDiscountPaise > 0
      ? "An active automatic offer gives a larger discount, so it was applied instead"
      : "Your referral welcome discount is larger, so it was used instead";
  }

  return {
    ...q,
    couponId: usedCoupon?.id ?? null,
    couponCode: usedCoupon?.code ?? null,
    voucherId: usedVoucher?.id ?? null,
    voucherCode: usedVoucher?.code ?? null,
    autoDiscountIds: usedAutoRows.map((d) => d.id),
    autoDiscountNames: usedAutoRows.map((d) => d.name),
    appliedOfferCode: usedCoupon?.code ?? usedVoucher?.code ?? null,
    couponMessage,
    walletAvailablePaise: walletAvailable,
  };
}
