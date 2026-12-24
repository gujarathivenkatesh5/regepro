import { describe, expect, it } from "vitest";
import { canonical, faqLd, industryBySlug, industryList, industrySlug, jsonLdScript, organizationLd } from "@/lib/seo";

describe("seo helpers", () => {
  it("canonical uses the public origin without trailing slash", () => {
    expect(canonical("/features/").href).toBe("https://reviewgeniepro.in/features");
    expect(canonical("/").href).toBe("https://reviewgeniepro.in/");
  });
  it("industry slugs round-trip and exclude the catch-all type", () => {
    expect(industrySlug("food_beverage")).toBe("food-beverage");
    expect(industryBySlug("food-beverage")?.id).toBe("food_beverage");
    expect(industryBySlug("other")).toBeUndefined();
    expect(industryList().every((t) => (t.id as string) !== "other")).toBe(true);
  });
  it("organisation schema carries the official company number", () => {
    expect(organizationLd().telephone).toBe("+918885288817");
  });
  it("JSON-LD cannot break out of its script tag", () => {
    expect(jsonLdScript({ a: "</script>" }).children).not.toContain("</script>");
    expect(faqLd([{ q: "Q", a: "A" }]).mainEntity).toHaveLength(1);
  });
});

import { PUBLIC_PLANS, planPriceLabel } from "@/lib/pricing";
describe("public pricing", () => {
  it("shows the owner's prices", () => {
    const label = (id: string) => planPriceLabel(PUBLIC_PLANS.find((p) => p.id === id)!);
    expect(label("free")).toBe("₹0");
    expect(label("starter")).toBe("₹499/month");
    expect(label("growth")).toBe("₹999/month");
    expect(label("professional")).toBe("₹1,999/month");
    expect(label("agency")).toBe("₹4,999/month");
    expect(label("enterprise")).toBe("Custom pricing");
    expect(label("white_label")).toBe("Custom pricing");
  });
});

import { mergePlanPrices } from "@/lib/pricing";
describe("pricing page uses the admin's live plan prices", () => {
  it("overrides Professional with the 'pro' row and shows the yearly price", () => {
    const m = mergePlanPrices(PUBLIC_PLANS, [{ id: "pro", monthly_price: 2199, annual_price: 23988, trial_days: 7, status: "active" }]);
    const pro = m.find((p) => p.id === "professional");
    expect(pro?.price).toBe(2199); expect(pro?.annual).toBe(23988); expect(pro?.trialDays).toBe(7);
    expect(m.find((p) => p.id === "enterprise")?.price).toBeNull();
  });
  it("keeps annual-only plans available without inventing a monthly price", () => {
    const annual = mergePlanPrices(PUBLIC_PLANS, [{ id: "starter", monthly_price: null, annual_price: 4999, trial_days: 0, status: "active" }]).find((p) => p.id === "starter");
    expect(annual?.price).toBeNull();
    expect(annual?.annual).toBe(4999);
    expect(annual?.active).toBe(true);
  });
  it("falls back to 12 × monthly when annual_price is 0 in the database", () => {
    const growth = mergePlanPrices(PUBLIC_PLANS, [{ id: "growth", monthly_price: 999, annual_price: 0, trial_days: 7, status: "active" }]).find((p) => p.id === "growth");
    expect(growth?.price).toBe(999);
    expect(growth?.annual).toBe(11988);
    const free = mergePlanPrices(PUBLIC_PLANS, [{ id: "trial", monthly_price: 0, annual_price: 0, trial_days: 7, status: "active" }]).find((p) => p.id === "free");
    expect(free?.price).toBe(0);
    expect(free?.annual).toBeNull();
  });
  it("keeps the listed price when the plan isn't in the database", () => {
    expect(mergePlanPrices(PUBLIC_PLANS, []).find((p) => p.id === "agency")?.price).toBe(4999);
  });
  it("uses Master Admin custom tagline and bullet list instead of auto-generated numeric limits", () => {
    const m = mergePlanPrices(PUBLIC_PLANS, [
      {
        id: "starter",
        name: "Starter Plus",
        description: "Updated plan description for clinics\n- QR posters & digital card\n- Staff review tracking\n- Priority onboarding",
        monthly_price: 599,
        annual_price: 5990,
        trial_days: 14,
        status: "active",
        is_public: true,
        support_level: "priority",
        features: null,
        max_staff: 200,
        max_departments: 100,
        max_ai_drafts_month: 1000,
      },
    ]);
    const starter = m.find((p) => p.id === "starter")!;
    expect(starter.name).toBe("Starter Plus");
    expect(starter.tagline).toBe("Updated plan description for clinics");
    expect(starter.features).toEqual([
      "QR posters & digital card",
      "Staff review tracking",
      "Priority onboarding",
    ]);
    expect(starter.features.some((f) => f.includes("200 staff"))).toBe(false);
    expect(starter.features.some((f) => f.includes("Includes every feature module"))).toBe(false);
  });
  it("hides hardcoded default bullets and auto-generated limits when DB row exists without custom bullets", () => {
    const m = mergePlanPrices(PUBLIC_PLANS, [
      {
        id: "pro",
        description: "Simple custom tagline only",
        monthly_price: 1999,
        annual_price: 23988,
        trial_days: 7,
        status: "active",
        features: null,
        max_staff: 200,
        max_departments: 100,
        max_ai_drafts_month: 1000,
      },
    ]);
    const pro = m.find((p) => p.id === "professional")!;
    expect(pro.tagline).toBe("Simple custom tagline only");
    expect(pro.features).toEqual([]);
  });
  it("syncs brand-new active public standard plans from Admin and hides non-public ones", () => {
    const m = mergePlanPrices(PUBLIC_PLANS, [
      { id: "starter", monthly_price: 499, annual_price: 4999, trial_days: 7, status: "active", is_public: false, position: 1 },
      { id: "vip_clinic", name: "VIP Clinic", description: "For multi-doctor clinics\n- Priority onboarding\n- Dedicated setup", monthly_price: 3499, annual_price: 34990, trial_days: 14, status: "active", is_public: true, position: 0 },
    ]);
    expect(m[0]?.id).toBe("vip_clinic");
    expect(m[0]?.name).toBe("VIP Clinic");
    expect(m[0]?.features).toEqual(["Priority onboarding", "Dedicated setup"]);
    expect(m.find((p) => p.id === "starter")?.isPublic).toBe(false);
    expect(m.find((p) => p.id === "starter")?.active).toBe(false);
  });
});
