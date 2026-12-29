// Public, rate-limited preview of an offer, coupon, or voucher code for signup (/register).
// Returns only validity and safe display summary — never exposes business IDs, owner data, or usage totals.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { evaluateVoucher } from "./commercial-rules";
import { COUPON_CODE_RE, normalizeCode } from "./growth-revenue";
import { formatInr } from "./billing-rules";
import { visitorHash } from "./visitor.server";

const BUCKET_WINDOW_MS = 10 * 60_000;
const BUCKET_MAX = 25;
const buckets = new Map<string, { count: number; resetAt: number }>();

function allowLookup(key: string): boolean {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    }
    buckets.set(key, { count: 1, resetAt: now + BUCKET_WINDOW_MS });
    return true;
  }
  if (entry.count >= BUCKET_MAX) return false;
  entry.count += 1;
  return true;
}

export type PublicPromoPreview = {
  valid: boolean;
  code: string;
  kind?: "coupon" | "voucher";
  benefit?: string;
  label?: string;
  appliesAt?: "signup_trial" | "checkout";
  worksWithTrial?: boolean;
  newCustomersOnly?: boolean;
  reason?: string;
};

export const previewPromoCode = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().min(2).max(40) }).parse(d))
  .handler(async ({ data }): Promise<PublicPromoPreview> => {
    const code = normalizeCode(data.code);
    if (!COUPON_CODE_RE.test(code)) {
      return { valid: false, code, reason: "Code must be 4–40 letters, numbers, or dashes." };
    }
    const visitor = await visitorHash("promo_preview");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const gate = await sa.rpc("bulk_qr_allow", {
      _visitor: visitor,
      _action: "promo_preview",
      _limit: BUCKET_MAX,
      _minutes: 10,
    });
    if (gate.error) {
      if (!allowLookup(visitor)) {
        return { valid: false, code, reason: "Too many code checks right now. Please try again in a few minutes." };
      }
    } else if (gate.data !== true) {
      return { valid: false, code, reason: "Too many code checks right now. Please try again in a few minutes." };
    }
    const now = new Date();

    const { data: coupon, error: couponErr } = await sa
      .from("coupons")
      .select("code, kind, benefit, value, status, max_discount_paise, starts_at, expires_at, total_limit, used_count, customer_scope, business_ids, group_ids")
      .ilike("code", code)
      .maybeSingle();
    if (couponErr) return { valid: false, code, reason: "Couldn't verify code right now. Please try again." };

    if (coupon) {
      if (coupon.status !== "active") return { valid: false, code, reason: "This code is not active." };
      if (coupon.starts_at && Date.parse(coupon.starts_at) > now.getTime()) return { valid: false, code, reason: "This code is not active yet." };
      if (coupon.expires_at && Date.parse(coupon.expires_at) <= now.getTime()) return { valid: false, code, reason: "This code has expired." };
      if (coupon.total_limit !== null && coupon.used_count >= coupon.total_limit) return { valid: false, code, reason: "This code has been fully used." };
      if (coupon.customer_scope === "existing") return { valid: false, code, reason: "This code is for existing paying customers only." };
      if ((coupon.business_ids ?? []).length > 0 || (coupon.group_ids ?? []).length > 0) {
        return { valid: false, code, reason: "This code is restricted to selected accounts." };
      }
      const val = Number(coupon.value ?? 0);
      const isCheckout = coupon.benefit === "percent" || coupon.benefit === "fixed";
      let label = "Offer code applied";
      if (coupon.benefit === "percent") {
        const cap = coupon.max_discount_paise ? ` (up to ${formatInr(coupon.max_discount_paise)})` : "";
        label = `${val}% off plan payment${cap}`;
      } else if (coupon.benefit === "fixed") {
        label = `${formatInr(Math.round(val * 100))} off plan payment`;
      } else if (coupon.benefit === "trial_days") {
        label = `+${Math.floor(val)} extra free trial days`;
      } else if (coupon.benefit === "free_months") {
        label = `${Math.floor(val)} free month${Math.floor(val) === 1 ? "" : "s"}`;
      } else if (coupon.benefit === "wallet_credit") {
        label = `${formatInr(Math.round(val * 100))} wallet credit`;
      } else if (coupon.benefit === "ai_credits") {
        label = `+${Math.floor(val)} extra AI requests`;
      }
      return {
        valid: true,
        code: coupon.code,
        kind: coupon.kind === "voucher" || coupon.kind === "gift" ? "voucher" : "coupon",
        benefit: coupon.benefit,
        label,
        appliesAt: isCheckout ? "checkout" : "signup_trial",
        worksWithTrial: true,
        newCustomersOnly: coupon.customer_scope === "new",
      };
    }

    const { data: voucher, error: voucherErr } = await sa
      .from("platform_vouchers")
      .select("code, name, discount_type, value_paise, remaining_paise, percent_value, max_uses, used_count, target_business_id, status, expires_at")
      .ilike("code", code)
      .maybeSingle();
    if (voucherErr) return { valid: false, code, reason: "Couldn't verify voucher right now. Please try again." };

    if (voucher) {
      if (voucher.target_business_id) {
        return { valid: false, code, reason: "This voucher is assigned to a specific business account." };
      }
      const ev = evaluateVoucher(
        {
          status: voucher.status,
          discount_type: voucher.discount_type as "fixed" | "percent",
          value_paise: Number(voucher.value_paise),
          remaining_paise: Number(voucher.remaining_paise),
          percent_value: voucher.percent_value == null ? null : Number(voucher.percent_value),
          max_uses: voucher.max_uses,
          used_count: voucher.used_count,
          target_business_id: null,
          expires_at: voucher.expires_at,
        },
        100_000,
        null,
        now,
      );
      if (!ev.valid) return { valid: false, code, reason: ev.reason ?? "This voucher cannot be used." };
      const label =
        voucher.discount_type === "percent"
          ? `${Number(voucher.percent_value ?? 0)}% off plan payment`
          : `${formatInr(Number(voucher.remaining_paise))} voucher discount`;
      return {
        valid: true,
        code: voucher.code,
        kind: "voucher",
        benefit: voucher.discount_type,
        label,
        appliesAt: "checkout",
        worksWithTrial: true,
      };
    }

    const { data: promoOffer, error: promoOfferErr } = await sa
      .from("promotion_offers")
      .select("code, scope, kind, discount_type, discount_value, max_discount_paise, applicable_modules, status, visibility, starts_at, expires_at, max_uses, used_count, deleted_at")
      .ilike("code", code)
      .is("deleted_at", null)
      .maybeSingle();
    if (promoOfferErr) return { valid: false, code, reason: "Couldn't verify code right now. Please try again." };

    if (promoOffer) {
      if (promoOffer.scope === "business") {
        return {
          valid: false,
          code: promoOffer.code,
          reason: "This is an in-store business promotion code — claim or redeem it directly with the business instead of at signup.",
        };
      }
      if (promoOffer.visibility !== "public" || promoOffer.status !== "active") {
        return { valid: false, code: promoOffer.code, reason: "This code is not active." };
      }
      if (promoOffer.starts_at && Date.parse(promoOffer.starts_at) > now.getTime()) {
        return { valid: false, code: promoOffer.code, reason: "This code is not active yet." };
      }
      if (promoOffer.expires_at && Date.parse(promoOffer.expires_at) <= now.getTime()) {
        return { valid: false, code: promoOffer.code, reason: "This code has expired." };
      }
      if (promoOffer.max_uses !== null && promoOffer.used_count >= promoOffer.max_uses) {
        return { valid: false, code: promoOffer.code, reason: "This code has been fully used." };
      }
      const mods = Array.isArray(promoOffer.applicable_modules) ? promoOffer.applicable_modules : [];
      if (mods.length > 0 && !mods.includes("subscriptions") && !mods.includes("onboarding")) {
        return { valid: false, code: promoOffer.code, reason: "This promotion does not apply to plan signup." };
      }
      const { formatDiscountLabel } = await import("./promotion-engine");
      return {
        valid: true,
        code: promoOffer.code,
        kind: promoOffer.kind === "voucher" ? "voucher" : "coupon",
        benefit: promoOffer.discount_type,
        label: formatDiscountLabel(promoOffer.discount_type as import("./promotion-engine").DiscountType, Number(promoOffer.discount_value)),
        appliesAt: "checkout",
        worksWithTrial: true,
      };
    }

    return { valid: false, code, reason: "This code doesn't exist." };
  });
