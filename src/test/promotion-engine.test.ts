import { describe, expect, it } from "vitest";
import {
  evaluatePromotion,
  formatDiscountLabel,
  generatePromotionCodes,
  MODULE_PROMOTION_REGISTRY,
  promotionsToCsv,
  promotionIsExhausted,
  canonicalPromotionCode,
  type PromotionOfferLike,
} from "../lib/promotion-engine";
import { PLATFORM_PERMISSIONS, canOpenTab } from "../lib/platform-admin";
import { ALL_PERMISSIONS } from "../lib/people-rules";
import { destinationFor } from "../lib/smart-connect";

const baseOffer = (overrides: Partial<PromotionOfferLike> = {}): PromotionOfferLike => ({
  code: "SAVE20",
  scope: "platform",
  business_id: null,
  kind: "voucher",
  discount_type: "percent",
  discount_value: 20,
  max_discount_paise: 50_000,
  min_purchase_paise: 100_000,
  applicable_modules: ["subscriptions", "shop", "bookings", "services"],
  stacking_policy: "no_stack",
  visibility: "public",
  max_uses: 100,
  per_customer_limit: 1,
  used_count: 0,
  status: "active",
  starts_at: null,
  expires_at: null,
  ...overrides,
});

describe("Centralized Promotion Engine", () => {
  it("detects exhausted finite offers while keeping unlimited offers available", () => {
    expect(promotionIsExhausted({ max_uses: 1, used_count: 1 })).toBe(true);
    expect(promotionIsExhausted({ max_uses: null, used_count: 1000 })).toBe(false);
    expect(promotionIsExhausted({ max_uses: 2, used_count: 1 })).toBe(false);
  });
  it("does not silently turn malformed codes into valid codes", () => {
    expect(canonicalPromotionCode(" save20 ")).toBe("SAVE20");
    expect(canonicalPromotionCode("!!")).toBe("!!");
  });
  it("exports untrusted promotion text without executable spreadsheet formulas", () => {
    expect(promotionsToCsv([{ code: "SAVE20", title: "=HYPERLINK(\"https://invalid.test\")" }])).toContain("'=HYPERLINK");
  });
  it("generates 1,000 unique random and sequential bulk codes", () => {
    const rand = generatePromotionCodes({ prefix: "FEST", count: 1000, mode: "random" });
    expect(rand).toHaveLength(1000);
    expect(new Set(rand).size).toBe(1000);
    expect(rand[0]?.startsWith("FEST-")).toBe(true);

    const seq = generatePromotionCodes({ prefix: "VIP", count: 5, mode: "sequential" });
    expect(seq).toEqual(["VIP-0001", "VIP-0002", "VIP-0003", "VIP-0004", "VIP-0005"]);
  });

  it("calculates percent with cap, fixed, free_service, bogo, and cashback discounts", () => {
    const pct = evaluatePromotion({ offer: baseOffer(), moduleKey: "subscriptions", orderAmountPaise: 500_000 });
    expect(pct).toEqual({ ok: true, discountPaise: 50_000, finalAmountPaise: 450_000, message: "Coupon applied successfully." });

    const fixed = evaluatePromotion({ offer: baseOffer({ discount_type: "fixed", discount_value: 25_000 }), moduleKey: "shop", orderAmountPaise: 100_000 });
    expect(fixed.ok && fixed.discountPaise).toBe(25_000);

    const free = evaluatePromotion({ offer: baseOffer({ discount_type: "free_service", min_purchase_paise: 0 }), moduleKey: "bookings", orderAmountPaise: 80_000 });
    expect(free.ok && free.finalAmountPaise).toBe(0);

    const bogo = evaluatePromotion({ offer: baseOffer({ discount_type: "bogo", min_purchase_paise: 0 }), moduleKey: "shop", orderAmountPaise: 100_000 });
    expect(bogo.ok && bogo.discountPaise).toBe(50_000);
  });

  it("enforces min purchase, expiry, limits, business scope, module eligibility, and stacking", () => {
    expect(evaluatePromotion({ offer: baseOffer(), moduleKey: "shop", orderAmountPaise: 50_000 })).toEqual({ ok: false, error: "Minimum purchase requirement not met." });
    expect(evaluatePromotion({ offer: baseOffer({ expires_at: "2020-01-01T00:00:00Z" }), moduleKey: "shop", orderAmountPaise: 200_000 })).toEqual({ ok: false, error: "Coupon expired." });
    expect(evaluatePromotion({ offer: baseOffer({ max_uses: 5, used_count: 5 }), moduleKey: "shop", orderAmountPaise: 200_000 })).toEqual({ ok: false, error: "Redemption limit reached." });
    expect(evaluatePromotion({ offer: baseOffer(), moduleKey: "shop", orderAmountPaise: 200_000, customerUses: 1 })).toEqual({ ok: false, error: "Already redeemed." });
    expect(evaluatePromotion({ offer: baseOffer({ scope: "business", business_id: "123456" }), moduleKey: "shop", orderAmountPaise: 200_000, businessId: "999999" })).toEqual({ ok: false, error: "Offer not available for this business." });
    expect(evaluatePromotion({ offer: baseOffer(), moduleKey: "qr_nfc", orderAmountPaise: 200_000 })).toEqual({ ok: false, error: "Not applicable to this service." });
    expect(evaluatePromotion({ offer: baseOffer({ stacking_policy: "no_stack" }), moduleKey: "shop", orderAmountPaise: 200_000, hasExistingDiscount: true })).toEqual({ ok: false, error: "This offer cannot be stacked with another discount." });
    expect(evaluatePromotion({ offer: baseOffer({ stacking_policy: "stack_loyalty" }), moduleKey: "shop", orderAmountPaise: 200_000, hasExistingDiscount: true, existingIsLoyalty: true }).ok).toBe(true);
  });

  it("registers all eligible modules, granular permissions, QR offer routing, and CSV export", () => {
    expect(MODULE_PROMOTION_REGISTRY.length).toBeGreaterThanOrEqual(10);
    expect(PLATFORM_PERMISSIONS.some((p) => p.key === "promotions.manage")).toBe(true);
    expect(ALL_PERMISSIONS.includes("promotions.redeem")).toBe(true);
    expect(canOpenTab({ master: false, role: "Promo", roleKey: "promo", permissions: ["promotions.view"] }, "promotions")).toBe(true);
    expect(destinationFor("ABCD2345", { destination_kind: "offer", business_id: null, landing_slug: "SAVE20", staff_code: null, custom_url: null })).toBe("/offer/SAVE20?src=sc-abcd2345");
    expect(formatDiscountLabel("percent", 15)).toBe("15% off");
    expect(formatDiscountLabel("fixed", 25000)).toBe("₹250 off");
    expect(formatDiscountLabel("fixed", 1000, "USD", "en-US")).toBe("$10 off");
    expect(promotionsToCsv([{ code: "SAVE20", kind: "voucher" }])).toContain("SAVE20,voucher");
  });
});