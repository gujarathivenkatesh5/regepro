import { describe, expect, it } from "vitest";
import { ChefHat, Scissors, Utensils, UtensilsCrossed } from "lucide-react";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { INDUSTRY_CATEGORIES } from "@/lib/industry-directory";
import { CATEGORY_ICONS, INDUSTRY_ICONS, categoryIcon } from "@/components/icons/CategoryIcon";
import { manageItemIcon, workTabIcon } from "@/lib/nav-icons";
import {
  UNIVERSAL_ICONS, detectDuplicateKeys, detectMissingMappings, resolveIcon, sanitizeSvg,
} from "@/lib/icon-registry";

describe("Universal SVG icon registry", () => {
  it("has no duplicate built-in icon keys", () => {
    expect(detectDuplicateKeys(UNIVERSAL_ICONS.map((i) => i.id))).toEqual([]);
  });

  it("resolves industries, food dishes, services, and platforms", () => {
    expect(resolveIcon("food_beverage").id).toBe("ind.food");
    expect(resolveIcon("Hyderabadi Dum Biryani", "food").id).toBe("food.biryani");
    expect(resolveIcon("Masala Dosa", "food").id).toBe("food.south_indian");
    expect(resolveIcon("Google Business Profile", "platform").id).toBe("plat.google");
  });

  it("detects missing mappings for unknown targets", () => {
    expect(detectMissingMappings(["food_beverage", "quantum_teleportation"])).toEqual(["quantum_teleportation"]);
  });

  it("assigns strictly unique icons across all 28 business types and 50 directory categories", () => {
    const bizIds = BUSINESS_TYPES.map((t) => t.id);
    expect(detectMissingMappings(bizIds)).toEqual([]);
    const catIcons = bizIds.map((id) => CATEGORY_ICONS[id]);
    expect(catIcons.every(Boolean)).toBe(true);
    expect(new Set(catIcons).size).toBe(28);

    const indIds = INDUSTRY_CATEGORIES.map((c) => c.id);
    const indIcons = indIds.map((id) => INDUSTRY_ICONS[id]);
    expect(indIcons.every(Boolean)).toBe(true);
    expect(new Set(indIcons).size).toBe(50);

    expect(categoryIcon("beauty_salon_personal_care")).toBe(Scissors);
  });

  it("never shows restaurant utensils/chef icons for salons or other non-food businesses", () => {
    const salonCtx = { businessType: "beauty_personal_care", industryCategory: "beauty_salon_personal_care" };
    expect(manageItemIcon("menu", salonCtx)).toBe(Scissors);
    expect(manageItemIcon("pos_floor", salonCtx)).toBe(Scissors);
    expect(workTabIcon("menu", salonCtx)).toBe(Scissors);

    const foodIcons = new Set<unknown>([Utensils, UtensilsCrossed, ChefHat]);
    for (const bt of BUSINESS_TYPES) {
      if (bt.id === "food_beverage") continue;
      const ctx = { businessType: bt.id, industryCategory: null };
      for (const tabId of ["menu", "pos_floor", "kds_kot", "industry_tools"]) {
        expect(foodIcons.has(manageItemIcon(tabId, ctx)), `${bt.id}:${tabId}`).toBe(false);
        expect(foodIcons.has(workTabIcon(tabId, ctx)), `work:${bt.id}:${tabId}`).toBe(false);
      }
    }
  });

  it("accepts clean SVGs and rejects scripts, event handlers, and external links", () => {
    expect(sanitizeSvg('<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>').ok).toBe(true);
    expect(sanitizeSvg('<svg><script>alert(1)</script></svg>').ok).toBe(false);
    expect(sanitizeSvg('<svg onload="alert(1)"><circle r="5"/></svg>').ok).toBe(false);
    expect(sanitizeSvg('<svg><image href="https://evil.example/x.png"/></svg>').ok).toBe(false);
    expect(sanitizeSvg('<svg><foreignObject><div>hi</div></foreignObject></svg>').ok).toBe(false);
  });
});