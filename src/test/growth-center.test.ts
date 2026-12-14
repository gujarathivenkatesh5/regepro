import { describe, expect, it } from "vitest";
import { canonicalGrowthTarget, growthSectionsFor } from "@/lib/growth-center";
import { visibleAdminTabs, type PlatformAccess } from "@/lib/platform-admin";

const access = (permissions: string[]): PlatformAccess => ({ master: false, role: null, roleKey: null, permissions });

describe("unified Growth & Revenue navigation", () => {
  it("keeps one management entry for all three legacy permission sets", () => {
    for (const permissions of [["growth.manage"], ["payments.manage"], ["promotions.view"]]) {
      const tabs = visibleAdminTabs(access(permissions));
      expect(tabs).toContain("growth");
      expect(tabs).not.toContain("commercial");
      expect(tabs).not.toContain("promotions");
    }
  });
  it("preserves legacy gift-credit and promotion destinations", () => {
    expect(canonicalGrowthTarget("commercial")).toEqual({ tab: "growth", section: "gifts" });
    expect(canonicalGrowthTarget("promotions")).toEqual({ tab: "growth", section: "offers" });
    expect(canonicalGrowthTarget("commercial", "deals")).toEqual({ tab: "growth", section: "deals" });
  });
  it("does not give promotion-only staff access to credit, pricing or revenue tools", () => {
    expect(growthSectionsFor(["promotions.view"]).map((item) => item.id)).toEqual(["offers"]);
    expect(growthSectionsFor([])).toEqual([]);
  });
  it("makes implemented affiliate configuration and reports reachable", () => {
    const sections = growthSectionsFor(["growth.manage"]).map((s) => s.id);
    expect(sections).toEqual(expect.arrayContaining(["disputes", "attribution", "commission-rules", "affiliate-leads", "coupon-report"]));
  });
  it("retains referrals, payouts and fraud tools and keeps SaaS pricing separate", () => {
    const sections = growthSectionsFor(["growth.manage", "businesses.view"]).map((item) => item.id);
    expect(sections).toEqual(expect.arrayContaining(["gifts", "offers", "coupons", "discounts", "marketing", "deals", "plans", "referrals", "affiliates", "fraud"]));
    expect(growthSectionsFor(["payments.manage"]).map((item) => item.id)).not.toContain("plans");
  });
});