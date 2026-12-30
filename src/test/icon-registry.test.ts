import { describe, expect, it } from "vitest";
import { ChefHat, Crown, Scissors, Utensils, UtensilsCrossed } from "lucide-react";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { INDUSTRY_CATEGORIES } from "@/lib/industry-directory";
import {
  formatIndustryCustomFieldBadges,
  getIndustryFieldCopy,
  INDUSTRY_MODULES,
} from "@/lib/ops-suite-rules";
import { CATEGORY_ICONS, INDUSTRY_ICONS, categoryIcon } from "@/components/icons/CategoryIcon";
import { industryModuleIcon, manageItemIcon, workTabIcon } from "@/lib/nav-icons";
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
    expect(manageItemIcon("projects", salonCtx)).toBe(Crown);
    expect(workTabIcon("menu", salonCtx)).toBe(Scissors);

    // Every one of the 10 INDUSTRY_MODULES tabs has its own strictly unique icon.
    const moduleIcons = INDUSTRY_MODULES.map((m) => industryModuleIcon(m.key));
    expect(new Set(moduleIcons).size).toBe(INDUSTRY_MODULES.length);

    // Salons and other non-medical businesses never see doctor/patient/OT field placeholders.
    const salonCopy = getIndustryFieldCopy("salon");
    expect(`${salonCopy.staffLabel} ${salonCopy.customerLabel} ${salonCopy.locationPlaceholder}`).not.toMatch(/doctor|patient|\bOT\b/i);
    // Every industry has its own distinct custom fields, placeholders, and badge formatting.
    const seenTitlePlaceholders = new Set<string>();
    const seenExtraTagPlaceholders = new Set<string>();
    for (const m of INDUSTRY_MODULES) {
      const copy = getIndustryFieldCopy(m.key);
      expect(copy.extraFields.length, m.key).toBeGreaterThanOrEqual(2);
      seenTitlePlaceholders.add(copy.titlePlaceholder);
      seenExtraTagPlaceholders.add(copy.extraTagPlaceholder);
    }
    expect(seenTitlePlaceholders.size).toBe(INDUSTRY_MODULES.length);
    expect(seenExtraTagPlaceholders.size).toBe(INDUSTRY_MODULES.length);

    const autoBadges = formatIndustryCustomFieldBadges("automobile", {
      custom_fields: { odometer_km: "42500", fuel_level: "1/2 Tank" },
    });
    expect(autoBadges).toEqual([
      { label: "Odometer (km)", value: "42500" },
      { label: "Fuel level", value: "1/2 Tank" },
    ]);
    const clinicCopyCheck = getIndustryFieldCopy("clinic");
    expect(clinicCopyCheck.staffLabel).toMatch(/Doctor/);
    expect(clinicCopyCheck.customerLabel).toBe("Patient");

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