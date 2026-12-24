import { describe, expect, it } from "vitest";
import { checkoutQuote, commissionPaise, couponDiscountPaise, couponEligible, evalRule, normalizeCode, parseCouponCsv, parseRules, referralQualifies, tierFor, unifiedCheckoutQuote, type Coupon, type Facts } from "@/lib/growth-revenue";
import { capturePromoCode, clearPromoCode, storedPromoCode } from "@/lib/promo-capture";

const coupon = (o: Partial<Coupon> = {}): Coupon => ({
  id: "c1", code: "SAVE10", kind: "coupon", benefit: "percent", value: 10, status: "active", max_discount_paise: null, min_purchase_paise: 0,
  plan_ids: [], intervals: [], org_types: ["business"], business_ids: [], group_ids: [], countries: [], starts_at: null, expires_at: null,
  total_limit: null, per_business_limit: 1, customer_scope: "any", recurring: false, stackable: false, rules: null, used_count: 0, ...o,
});
const facts = (o: Partial<Facts> = {}): Facts => ({ businessId: "123456", orgType: "business", groupIds: [], country: "India", planId: "growth", months: 12, amountPaise: 1_200_000, paidPayments: 0, referred: false, renewal: false, usedByBusiness: 0, usedTotal: 0, ...o });
const now = new Date("2026-11-25T10:00:00Z");

describe("coupon discounts", () => {
  it("percent discount with a cap", () => {
    expect(couponDiscountPaise({ benefit: "percent", value: 10, max_discount_paise: null }, 1_200_000)).toBe(120_000);
    expect(couponDiscountPaise({ benefit: "percent", value: 50, max_discount_paise: 100_000 }, 1_200_000)).toBe(100_000);
  });
  it("fixed discount never exceeds the price", () => {
    expect(couponDiscountPaise({ benefit: "fixed", value: 500, max_discount_paise: null }, 1_200_000)).toBe(50_000);
    expect(couponDiscountPaise({ benefit: "fixed", value: 50_000, max_discount_paise: null }, 1_200_000)).toBe(1_200_000);
  });
});

describe("coupon eligibility", () => {
  it("expired, not started, suspended", () => {
    expect(couponEligible(coupon({ expires_at: "2026-11-01T00:00:00Z" }), facts(), true, now)).toEqual({ ok: false, reason: "This code has expired" });
    expect(couponEligible(coupon({ starts_at: "2026-12-01T00:00:00Z" }), facts(), true, now).ok).toBe(false);
    expect(couponEligible(coupon({ status: "suspended" }), facts(), true, now).ok).toBe(false);
  });
  it("usage limits: total and per business", () => {
    expect(couponEligible(coupon({ total_limit: 5 }), facts({ usedTotal: 5 }), true, now)).toEqual({ ok: false, reason: "This code has been fully used" });
    expect(couponEligible(coupon(), facts({ usedByBusiness: 1 }), true, now)).toEqual({ ok: false, reason: "You have already used this code" });
  });
  it("plan, period, minimum purchase and new-customer restrictions", () => {
    expect(couponEligible(coupon({ plan_ids: ["starter"] }), facts(), true, now).ok).toBe(false);
    expect(couponEligible(coupon({ intervals: [1] }), facts(), true, now).ok).toBe(false);
    expect(couponEligible(coupon({ min_purchase_paise: 2_000_000 }), facts(), true, now).ok).toBe(false);
    expect(couponEligible(coupon({ customer_scope: "new" }), facts({ paidPayments: 2 }), true, now).ok).toBe(false);
    expect(couponEligible(coupon({ customer_scope: "existing" }), facts(), true, now).ok).toBe(false);
  });
  it("selected businesses, organization types and countries", () => {
    expect(couponEligible(coupon({ business_ids: ["999999"] }), facts(), true, now).ok).toBe(false);
    expect(couponEligible(coupon({ org_types: ["agency"] }), facts(), true, now).ok).toBe(false);
    expect(couponEligible(coupon({ countries: ["UAE"] }), facts(), true, now).ok).toBe(false);
    expect(couponEligible(coupon({ countries: ["india"] }), facts(), true, now).ok).toBe(true);
  });
  it("benefit codes can't be used at checkout and discount codes can't be redeemed as benefits", () => {
    expect(couponEligible(coupon({ benefit: "free_months", value: 1 }), facts(), true, now).ok).toBe(false);
    expect(couponEligible(coupon(), facts(), false, now).ok).toBe(false);
    expect(couponEligible(coupon({ benefit: "trial_days", value: 7 }), facts({ planId: null, months: null, amountPaise: null }), false, now).ok).toBe(true);
  });
});

describe("AND/OR rule engine", () => {
  it("new customer AND annual plan", () => {
    const r = parseRules({ op: "and", items: [{ field: "new_customer", value: true }, { field: "interval", value: 12 }] });
    expect(evalRule(r, facts())).toBe(true);
    expect(evalRule(r, facts({ months: 1 }))).toBe(false);
  });
  it("agency OR (enterprise AND country)", () => {
    const r = parseRules({ op: "or", items: [{ field: "org_type", value: ["agency"] }, { op: "and", items: [{ field: "org_type", value: ["enterprise"] }, { field: "country", value: ["India"] }] }] });
    expect(evalRule(r, facts({ orgType: "agency" }))).toBe(true);
    expect(evalRule(r, facts({ orgType: "enterprise" }))).toBe(true);
    expect(evalRule(r, facts({ orgType: "enterprise", country: "UAE" }))).toBe(false);
    expect(evalRule(r, facts())).toBe(false);
  });
  it("rejects unknown fields", () => {
    expect(() => parseRules({ op: "and", items: [{ field: "anything", value: 1 }] })).toThrow();
  });
});

describe("checkout maths", () => {
  it("coupon + wallet, charge never below ₹1", () => {
    expect(checkoutQuote({ grossPaise: 1_200_000, couponPaise: 120_000, referralPaise: 0, walletBalancePaise: 50_000, useWallet: true, couponStackable: false }))
      .toEqual({ grossPaise: 1_200_000, couponPaise: 120_000, referralPaise: 0, walletPaise: 50_000, netPaise: 1_030_000 });
    expect(checkoutQuote({ grossPaise: 50_000, couponPaise: 50_000, referralPaise: 0, walletBalancePaise: 10_000, useWallet: true, couponStackable: false }).netPaise).toBe(100);
  });
  it("referral welcome discount: larger one wins unless the coupon is stackable", () => {
    expect(checkoutQuote({ grossPaise: 1_200_000, couponPaise: 10_000, referralPaise: 25_000, walletBalancePaise: 0, useWallet: false, couponStackable: false })).toMatchObject({ couponPaise: 0, referralPaise: 25_000 });
    expect(checkoutQuote({ grossPaise: 1_200_000, couponPaise: 10_000, referralPaise: 25_000, walletBalancePaise: 0, useWallet: false, couponStackable: true })).toMatchObject({ couponPaise: 10_000, referralPaise: 25_000, netPaise: 1_165_000 });
  });
  it("wallet is used only when asked", () => {
    expect(checkoutQuote({ grossPaise: 100_000, couponPaise: 0, referralPaise: 0, walletBalancePaise: 50_000, useWallet: false, couponStackable: false }).walletPaise).toBe(0);
  });
});

describe("referrals, commissions and tiers", () => {
  it("₹500 reward example qualifies only on an eligible paid payment", () => {
    expect(referralQualifies({ status: "registered", amountPaise: 1_200_000, months: 12, minPaise: 0, minMonths: 1 })).toBe(true);
    expect(referralQualifies({ status: "rewarded", amountPaise: 1_200_000, months: 12, minPaise: 0, minMonths: 1 })).toBe(false);
    expect(referralQualifies({ status: "registered", amountPaise: 100_000, months: 1, minPaise: 0, minMonths: 12 })).toBe(false);
  });
  it("commission percent is capped at 90% and fixed is in rupees", () => {
    expect(commissionPaise("percent", 10, 1_000_000)).toBe(100_000);
    expect(commissionPaise("percent", 150, 1_000)).toBe(900);
    expect(commissionPaise("fixed", 250, 1_000_000)).toBe(25_000);
  });
  it("tier follows total paid", () => {
    const tiers = [{ name: "Bronze", min_paid_paise: 0, discount_percent: 0 }, { name: "Gold", min_paid_paise: 2_000_000, discount_percent: 5 }];
    expect(tierFor(tiers, 100)?.name).toBe("Bronze");
    expect(tierFor(tiers, 2_000_000)?.name).toBe("Gold");
  });
});

describe("coupon CSV import", () => {
  it("accepts valid lines and reports bad ones", () => {
    const r = parseCouponCsv("code,benefit,value,expires_at,total_limit\nDIWALI25,percent,25,2026-11-30,100\nb@d!,percent,10\nFREE1,free_months,1\nX1Y2,percent,150");
    expect(r.rows.map((x) => x.code)).toEqual(["DIWALI25", "FREE1"]);
    expect(r.rows[0]?.total_limit).toBe(100);
    expect(r.errors).toHaveLength(2);
  });
});

import { captureReferral, storedReferral } from "@/lib/referral-capture";
describe("referral link capture", () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
  it("keeps a valid code for 30 days only", () => {
    const s = mem();
    expect(captureReferral("?ref=ref-8f3k7p2m", s, 0)).toBe("REF-8F3K7P2M");
    expect(storedReferral(s, 29 * 86_400_000)).toBe("REF-8F3K7P2M");
    expect(storedReferral(s, 31 * 86_400_000)).toBeNull();
  });
  it("ignores junk", () => {
    const s = mem();
    expect(captureReferral("?ref=<script>", s)).toBeNull();
    expect(storedReferral(s)).toBeNull();
  });
});

describe("unified checkout & promo capture (vouchers + auto-discounts + ₹1 PG floor)", () => {
  it("deducts auto-discount, voucher, referral, and wallet before sending net amount to Razorpay", () => {
    expect(
      unifiedCheckoutQuote({
        grossPaise: 99900,
        autoDiscountPaise: 10000,
        autoDiscountStackable: true,
        couponPaise: 0,
        voucherPaise: 25000,
        referralPaise: 5000,
        walletBalancePaise: 10000,
        useWallet: true,
        codeStackable: true,
      }),
    ).toEqual({
      grossPaise: 99900,
      autoDiscountPaise: 10000,
      couponPaise: 0,
      voucherPaise: 25000,
      referralPaise: 5000,
      walletPaise: 10000,
      netPaise: 49900,
      minChargeApplied: false,
    });
  });

  it("picks larger discount when auto-offer and voucher are non-stackable and enforces ₹1 PG minimum", () => {
    expect(
      unifiedCheckoutQuote({
        grossPaise: 49900,
        autoDiscountPaise: 10000,
        autoDiscountStackable: false,
        couponPaise: 0,
        voucherPaise: 20000,
        referralPaise: 0,
        walletBalancePaise: 0,
        useWallet: false,
        codeStackable: false,
      }),
    ).toMatchObject({ autoDiscountPaise: 0, voucherPaise: 20000, netPaise: 29900, minChargeApplied: false });

    expect(
      unifiedCheckoutQuote({
        grossPaise: 49900,
        autoDiscountPaise: 0,
        autoDiscountStackable: false,
        couponPaise: 0,
        voucherPaise: 100000,
        referralPaise: 0,
        walletBalancePaise: 0,
        useWallet: false,
        codeStackable: false,
      }),
    ).toMatchObject({ voucherPaise: 49800, netPaise: 100, minChargeApplied: true });
  });

  it("captures ?code=, ?promo=, ?voucher= for 30 days and clears cleanly", () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    expect(capturePromoCode("?voucher=gift-ab12cd34", s, 0)).toBe("GIFT-AB12CD34");
    expect(storedPromoCode(s, 10 * 86_400_000)).toBe("GIFT-AB12CD34");
    expect(storedPromoCode(s, 31 * 86_400_000)).toBeNull();
    clearPromoCode(s);
    expect(storedPromoCode(s, 0)).toBeNull();
    expect(capturePromoCode("?code=<script>", s)).toBeNull();
    expect(normalizeCode(" \u200Bgift\u2013ab12 cd34\uFEFF ")).toBe("GIFT-AB12CD34");
  });
});
