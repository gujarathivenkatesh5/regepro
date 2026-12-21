/** Navigation only; existing authenticated services and database policies remain the authorization boundary. */
export const GROWTH_SECTIONS = [
  { id: "overview", label: "Overview & analytics", access: "growth" },
  { id: "gifts", label: "Gift credits", access: "commercial" },
  { id: "offers", label: "Vouchers & business coupons", access: "promotions" },
  { id: "coupons", label: "Subscription coupons", access: "growth" },
  { id: "vouchers", label: "Subscription vouchers", access: "growth" },
  { id: "discounts", label: "Discounts & offers", access: "commercial" },
  { id: "campaigns", label: "Marketing campaigns", access: "growth" },
  { id: "marketing", label: "Marketing plans", access: "commercial" },
  { id: "deals", label: "Custom deals", access: "commercial" },
  { id: "plans", label: "Pricing & subscription plans", access: "plans" },
  { id: "referrals", label: "Referrals & loyalty", access: "growth" },
  { id: "wallet", label: "Wallet credits", access: "growth" },
  { id: "affiliates", label: "Affiliates & payouts", access: "growth" },
  { id: "disputes", label: "Referral disputes", access: "growth" },
  { id: "attribution", label: "Attribution", access: "growth" },
  { id: "commission-rules", label: "Commission rules", access: "growth" },
  { id: "affiliate-leads", label: "Affiliate leads", access: "growth" },
  { id: "coupon-report", label: "Coupon report", access: "growth" },
  { id: "fraud", label: "Fraud review", access: "growth" },
] as const;
export type GrowthSection = (typeof GROWTH_SECTIONS)[number]["id"];

export function isGrowthSection(value: unknown): value is GrowthSection {
  return GROWTH_SECTIONS.some((section) => section.id === value);
}

export function growthSectionsFor(permissions: readonly string[]) {
  const growth = permissions.includes("growth.manage");
  const commercial = growth || permissions.includes("payments.manage");
  const promotions = commercial || ["promotions.view", "promotions.manage", "promotions.approve", "promotions.export"].some((key) => permissions.includes(key));
  return GROWTH_SECTIONS.filter((section) => {
    switch (section.access) {
      case "growth": return growth;
      case "commercial": return commercial;
      case "promotions": return promotions;
      case "plans": return commercial && permissions.includes("businesses.view");
    }
  });
}

/** Keep saved addresses alive without keeping duplicate navigation entries. */
export function canonicalGrowthTarget(tab: string | undefined, section?: unknown) {
  if (tab === "commercial") return { tab: "growth", section: isGrowthSection(section) ? section : "gifts" as GrowthSection };
  if (tab === "promotions") return { tab: "growth", section: isGrowthSection(section) ? section : "offers" as GrowthSection };
  return { tab, ...(isGrowthSection(section) ? { section } : {}) };
}