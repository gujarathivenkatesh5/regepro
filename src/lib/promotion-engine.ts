/**
 * Centralized Promotion Engine & Universal Module Eligibility Registry.
 * Pure rules mirrored by SQL (`claim_promotion_offer`, `redeem_promotion_code`, `reverse_promotion_redemption`).
 * Covered by src/test/promotion-engine.test.ts — change both together.
 */

export type PromotionScope = "platform" | "business";
export type PromotionKind = "voucher" | "coupon";
export type DiscountType = "percent" | "fixed" | "free_service" | "bogo" | "cashback" | "wallet_credit" | "upgrade" | "bundle";
export type StackingPolicy = "no_stack" | "stack_loyalty" | "stack_platform";
export type PromotionVisibility = "public" | "private" | "invite_only";
export type PromotionStatus = "draft" | "scheduled" | "active" | "paused" | "expired" | "revoked" | "archived";

export type EligibleModuleConfig = {
  key: string;
  name: string;
  category: "SaaS & Billing" | "Commerce & Ops" | "QR & NFC" | "Growth & Marketing";
  transactionTypes: readonly string[];
  supportedDiscounts: readonly DiscountType[];
  permissionRequired: string;
};

/** Centralized module eligibility registry — add new modules here without rebuilding the engine. */
export const MODULE_PROMOTION_REGISTRY: readonly EligibleModuleConfig[] = [
  { key: "subscriptions", name: "Subscription Plans & Renewals", category: "SaaS & Billing", transactionTypes: ["subscription", "renewal", "upgrade"], supportedDiscounts: ["percent", "fixed", "wallet_credit", "upgrade"], permissionRequired: "payments.manage" },
  { key: "ai_packages", name: "AI Usage Packages", category: "SaaS & Billing", transactionTypes: ["addon", "topup"], supportedDiscounts: ["percent", "fixed", "wallet_credit"], permissionRequired: "ai.manage" },
  { key: "shop", name: "Online Shop & Orders", category: "Commerce & Ops", transactionTypes: ["order"], supportedDiscounts: ["percent", "fixed", "bogo", "free_service", "bundle"], permissionRequired: "shop.manage" },
  { key: "bookings", name: "Appointments & Bookings", category: "Commerce & Ops", transactionTypes: ["booking"], supportedDiscounts: ["percent", "fixed", "free_service", "upgrade"], permissionRequired: "bookings.manage" },
  { key: "invoices", name: "Invoices & Quotations", category: "Commerce & Ops", transactionTypes: ["invoice"], supportedDiscounts: ["percent", "fixed", "cashback"], permissionRequired: "finance.manage" },
  { key: "services", name: "Business Services & Packages", category: "Commerce & Ops", transactionTypes: ["service_order"], supportedDiscounts: ["percent", "fixed", "free_service", "bundle"], permissionRequired: "promotions.redeem" },
  { key: "qr_nfc", name: "QR & NFC Products & Campaigns", category: "QR & NFC", transactionTypes: ["physical_order", "campaign_claim"], supportedDiscounts: ["percent", "fixed", "free_service"], permissionRequired: "smart_connect.manage" },
  { key: "marketing", name: "Digital Marketing & SEO Services", category: "Growth & Marketing", transactionTypes: ["marketing_plan", "campaign"], supportedDiscounts: ["percent", "fixed", "bundle", "upgrade"], permissionRequired: "marketing.manage" },
  { key: "loyalty", name: "Loyalty & Referral Rewards", category: "Growth & Marketing", transactionTypes: ["reward_redemption"], supportedDiscounts: ["percent", "fixed", "cashback", "wallet_credit"], permissionRequired: "loyalty.manage" },
  { key: "onboarding", name: "Business Onboarding & Welcome", category: "Growth & Marketing", transactionTypes: ["signup_offer"], supportedDiscounts: ["percent", "fixed", "free_service", "wallet_credit"], permissionRequired: "promotions.redeem" },
] as const;

export const ALL_MODULE_KEYS: string[] = MODULE_PROMOTION_REGISTRY.map((m) => m.key);

export type PromotionOfferLike = {
  id?: string;
  code: string;
  scope: PromotionScope;
  business_id: string | null;
  kind: PromotionKind;
  discount_type: DiscountType;
  discount_value: number;
  max_discount_paise: number | null;
  min_purchase_paise: number;
  applicable_modules: readonly string[];
  stacking_policy: StackingPolicy;
  visibility: PromotionVisibility;
  max_uses: number | null;
  per_customer_limit: number;
  used_count: number;
  status: PromotionStatus;
  starts_at: string | null;
  expires_at: string | null;
};

export type EvaluateInput = {
  offer: PromotionOfferLike;
  moduleKey: string;
  orderAmountPaise: number;
  businessId?: string | null;
  customerUses?: number;
  hasExistingDiscount?: boolean;
  existingIsLoyalty?: boolean;
  now?: Date;
};

export type EvaluateResult =
  | { ok: true; discountPaise: number; finalAmountPaise: number; message: string }
  | { ok: false; error: string };

export function evaluatePromotion(input: EvaluateInput): EvaluateResult {
  const { offer, moduleKey, orderAmountPaise, businessId = null, customerUses = 0, hasExistingDiscount = false, existingIsLoyalty = false } = input;
  const now = input.now ?? new Date();
  if (orderAmountPaise < 0 || !Number.isFinite(orderAmountPaise)) return { ok: false, error: "Invalid order amount." };
  if (offer.status !== "active") return { ok: false, error: "Offer temporarily unavailable." };
  if (offer.starts_at && new Date(offer.starts_at) > now) return { ok: false, error: "Offer has not started yet." };
  if (offer.expires_at && new Date(offer.expires_at) <= now) return { ok: false, error: "Coupon expired." };
  if (offer.scope === "business" && offer.business_id !== businessId) return { ok: false, error: "Offer not available for this business." };
  if (offer.applicable_modules.length > 0 && !offer.applicable_modules.includes(moduleKey)) {
    return { ok: false, error: "Not applicable to this service." };
  }
  if (orderAmountPaise < offer.min_purchase_paise) return { ok: false, error: "Minimum purchase requirement not met." };
  if (offer.max_uses !== null && offer.used_count >= offer.max_uses) return { ok: false, error: "Redemption limit reached." };
  if (customerUses >= offer.per_customer_limit) return { ok: false, error: "Already redeemed." };
  if (hasExistingDiscount) {
    if (offer.stacking_policy === "no_stack") return { ok: false, error: "This offer cannot be stacked with another discount." };
    if (offer.stacking_policy === "stack_loyalty" && !existingIsLoyalty) {
      return { ok: false, error: "This offer only stacks with loyalty rewards." };
    }
  }

  let discount = 0;
  switch (offer.discount_type) {
    case "percent": {
      const pct = Math.min(100, Math.max(0, offer.discount_value));
      discount = Math.floor((orderAmountPaise * pct) / 100);
      if (offer.max_discount_paise !== null) discount = Math.min(discount, offer.max_discount_paise);
      break;
    }
    case "fixed":
    case "cashback":
    case "wallet_credit":
    case "bundle":
    case "upgrade":
      discount = Math.min(orderAmountPaise, Math.max(0, offer.discount_value));
      break;
    case "free_service":
      discount = orderAmountPaise;
      break;
    case "bogo":
      discount = Math.floor(orderAmountPaise / 2);
      break;
  }

  discount = Math.max(0, Math.min(orderAmountPaise, discount));
  return {
    ok: true,
    discountPaise: discount,
    finalAmountPaise: Math.max(0, orderAmountPaise - discount),
    message: "Coupon applied successfully.",
  };
}

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function canonicalPromotionCode(value: string): string {
  return value.trim().toUpperCase();
}

export function promotionIsExhausted(offer: { max_uses: number | null; used_count: number }): boolean {
  return offer.max_uses !== null && offer.used_count >= offer.max_uses;
}

/** Generates unique random or sequential promotion codes (up to 1,000 per batch). */
/** Collision-resistant random suffix from an unambiguous alphabet (crypto RNG). */
export function randomCodeSuffix(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length] ?? "A").join("");
}

export function generatePromotionCodes(opts: {
  prefix: string;
  count: number;
  mode: "random" | "sequential";
  length?: number;
}): string[] {
  const prefix = opts.prefix.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 14) || "PROMO";
  const count = Math.max(1, Math.min(1000, Math.floor(opts.count)));
  if (opts.mode === "sequential") {
    const pad = Math.max(4, String(count).length);
    return Array.from({ length: count }, (_, i) => `${prefix}-${String(i + 1).padStart(pad, "0")}`);
  }
  const len = Math.max(6, Math.min(12, opts.length ?? 8));
  const out = new Set<string>();
  let guard = 0;
  while (out.size < count && guard < count * 10) {
    guard++;
    const suffix = randomCodeSuffix(len);
    out.add(`${prefix}-${suffix}`);
  }
  return [...out];
}

export function formatDiscountLabel(type: DiscountType, value: number, currency?: string, locale?: string): string {
  if (type === "percent") return `${value}% off`;
  if (type === "free_service") return "Free service";
  if (type === "bogo") return "Buy 1 Get 1";
  const cur = (currency || "INR").trim().toUpperCase();
  const loc = (locale || "en-IN").trim() || "en-IN";
  const formatted = new Intl.NumberFormat(loc, { style: "currency", currency: cur, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value / 100);
  if (type === "cashback") return `${formatted} cashback`;
  if (type === "wallet_credit") return `${formatted} wallet credit`;
  if (type === "upgrade") return `${formatted} upgrade credit`;
  if (type === "bundle") return `${formatted} bundle off`;
  return `${formatted} off`;
}

export function promotionsToCsv(rows: readonly Record<string, unknown>[]): string {
  const headers = ["code", "kind", "scope", "title", "campaign_name", "discount_type", "discount_value", "status", "claimed_count", "used_count", "max_uses", "expires_at"];
  const esc = (v: unknown) => {
    const raw = v == null ? "" : String(v);
    const s = /^[=+@\-\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
}