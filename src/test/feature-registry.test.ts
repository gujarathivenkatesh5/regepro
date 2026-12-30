import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { INDUSTRY_CATEGORIES, OPERATING_STRUCTURES } from "@/lib/industry-directory";
import { MODULE_CATALOG } from "@/lib/module-catalog";
import { CATEGORY_MODULE_TOOLS, OPTIONAL_TOOLS } from "@/lib/category-features";
import {
  INDUSTRY_CATEGORY_OVERRIDES,
  applicabilityMatrixForBusiness,
  customerWordForContext,
  discoverOperationalModules,
  evaluateFeatureApplicability,
  evaluateSetupReadiness,
  foodOrderNoteTarget,
  isToolVisibleForContext,
  usesFoodDietaryCategory,
} from "@/lib/feature-registry";
import { queryKeysForScope, queryKeysForScopes, type ConfigSyncScope } from "@/lib/config-sync";
import { isContextualModuleAllowed } from "@/lib/feature-registry";

describe("unified feature registry", () => {
  it("evaluates every MODULE_CATALOG entry for all 28 business types without crashing", () => {
    for (const bt of BUSINESS_TYPES) {
      const matrix = applicabilityMatrixForBusiness({ businessType: bt.id });
      expect(matrix.length).toBe(MODULE_CATALOG.length);
      expect(new Set(matrix.map((m) => m.key)).size).toBe(MODULE_CATALOG.length);
    }
  });

  it("evaluates all 50 industry categories and keeps every override key registered", () => {
    const catIds = new Set(INDUSTRY_CATEGORIES.map((c) => c.id));
    const modKeys = new Set(MODULE_CATALOG.map((m) => m.key));
    for (const [catId, rule] of Object.entries(INDUSTRY_CATEGORY_OVERRIDES)) {
      expect(catIds.has(catId), `Unknown industry category override: ${catId}`).toBe(true);
      for (const k of [...(rule.enableByDefault ?? []), ...(rule.disableByDefault ?? [])]) {
        expect(
          modKeys.has(k) || k === "equipment_assets",
          `Unknown module key "${k}" in override for ${catId}`,
        ).toBe(true);
      }
    }
    for (const cat of INDUSTRY_CATEGORIES) {
      const matrix = applicabilityMatrixForBusiness({
        businessType: cat.baseType,
        industryCategory: cat.id,
      });
      expect(matrix.length).toBe(MODULE_CATALOG.length);
    }
  });

  it("covers every OPTIONAL_TOOLS and CATEGORY_MODULE_TOOLS entry in MODULE_CATALOG", () => {
    const modKeys = new Set(MODULE_CATALOG.map((m) => m.key));
    for (const t of [...OPTIONAL_TOOLS, ...CATEGORY_MODULE_TOOLS]) {
      expect(modKeys.has(t.id), `Missing ${t.id} in MODULE_CATALOG`).toBe(true);
    }
  });

  it("fixes coarse baseType mismatches for 50-category industries", () => {
    // Electronics retail has baseType technology_communication, yet should enable catalogue/shop/orders.
    expect(
      evaluateFeatureApplicability("menu", {
        businessType: "technology_communication",
        industryCategory: "electronics_technology_retail",
      }).defaultEnabled,
    ).toBe(true);
    expect(
      evaluateFeatureApplicability("shop", {
        businessType: "technology_communication",
        industryCategory: "electronics_technology_retail",
      }).defaultEnabled,
    ).toBe(true);

    // Wholesale distribution has baseType retail_ecommerce (NO_QUOTES), yet B2B quotes/CRM stay ON.
    expect(
      evaluateFeatureApplicability("quotes", {
        businessType: "retail_ecommerce",
        industryCategory: "wholesale_distribution_supply",
      }).defaultEnabled,
    ).toBe(true);
    expect(
      evaluateFeatureApplicability("quotes", {
        businessType: "retail_ecommerce",
        industryCategory: "retail_general_stores",
      }).defaultEnabled,
    ).toBe(false);

    // Construction needs projects & quotes even though baseType is building_materials_hardware.
    expect(
      evaluateFeatureApplicability("projects", {
        businessType: "building_materials_hardware",
        industryCategory: "construction_building_infrastructure",
      }).defaultEnabled,
    ).toBe(true);
    expect(
      evaluateFeatureApplicability("quotes", {
        businessType: "building_materials_hardware",
        industryCategory: "construction_building_infrastructure",
      }).defaultEnabled,
    ).toBe(true);

    // Marine/shipping is NOT a hotel by default.
    expect(
      evaluateFeatureApplicability("rooms", {
        businessType: "travel_tourism",
        industryCategory: "marine_shipping_aviation",
      }).defaultEnabled,
    ).toBe(false);
    expect(
      evaluateFeatureApplicability("rooms", {
        businessType: "travel_tourism",
        industryCategory: "travel_tourism_hospitality",
      }).defaultEnabled,
    ).toBe(true);

    // Gyms/fitness serve Members, not Patients.
    expect(
      customerWordForContext({
        businessType: "healthcare_wellness",
        industryCategory: "sports_fitness_wellness",
      }).many,
    ).toBe("Members");
    expect(
      customerWordForContext({
        businessType: "healthcare_wellness",
        industryCategory: "healthcare_medical",
      }).many,
    ).toBe("Patients");
  });

  it("strictly enforces food-only locks across non-food industries even with rogue overrides", () => {
    for (const bt of ["photography_videography", "healthcare_wellness", "automotive", "custom"]) {
      const ev = evaluateFeatureApplicability("kds_kot", {
        businessType: bt,
        toolOverrides: { kds_kot: true },
        capabilityOverrides: { food_kot: true },
      });
      expect(ev.applicable, bt).toBe(false);
      expect(ev.accessible, bt).toBe(false);
      expect(ev.visibleInMenu, bt).toBe(false);
    }
    const foodEv = evaluateFeatureApplicability("kds_kot", { businessType: "food_beverage" });
    expect(foodEv.applicable).toBe(true);
    expect(foodEv.accessible).toBe(true);
    expect(foodEv.visibleInMenu).toBe(true);
  });

  it("keeps applicability, entitlement, and user permission strictly separated", () => {
    const ev = evaluateFeatureApplicability("quotes", {
      businessType: "real_estate_construction",
      moduleAccess: { quotes: false },
      hasPermission: () => false,
    });
    expect(ev.applicable).toBe(true);
    expect(ev.defaultEnabled).toBe(true);
    expect(ev.entitled).toBe(false);
    expect(ev.permitted).toBe(false);
    expect(ev.visibleInMenu).toBe(false);
    expect(ev.accessible).toBe(false);
  });

  it("blocks suspended/archived businesses from non-core and core access", () => {
    const ev = evaluateFeatureApplicability("overview", {
      businessType: "food_beverage",
      accountStatus: "suspended",
    });
    expect(ev.applicable).toBe(true);
    expect(ev.entitled).toBe(false);
    expect(ev.accessible).toBe(false);
  });

  it("handles all 24 operating structures cleanly and surfaces structure-driven recommendations", () => {
    for (const s of OPERATING_STRUCTURES) {
      expect(
        evaluateFeatureApplicability("organisation", {
          businessType: "food_beverage",
          operatingStructures: [s],
        }).applicable,
      ).toBe(true);
    }
    expect(
      evaluateFeatureApplicability("shop", {
        businessType: "beauty_personal_care",
        operatingStructures: ["Omnichannel business"],
      }).defaultEnabled,
    ).toBe(true);
    expect(
      evaluateFeatureApplicability("service_jobs", {
        businessType: "home_services_repairs",
        operatingStructures: ["Field-service business"],
      }).defaultEnabled,
    ).toBe(true);
    expect(
      isToolVisibleForContext(
        {
          businessType: "photography_videography",
          operatingStructures: ["Multi-branch business"],
        },
        "organisation",
      ),
    ).toBe(true);
  });

  it("centralizes food dietary / kitchen checks and discovers relevant modules", () => {
    expect(usesFoodDietaryCategory({ businessType: "food_beverage" })).toBe(true);
    expect(usesFoodDietaryCategory({ businessType: "photography_videography" })).toBe(false);
    expect(
      usesFoodDietaryCategory({
        businessType: "travel_tourism",
        services: [{ service_category: "Veg" }],
      }),
    ).toBe(true);
    expect(foodOrderNoteTarget({ businessType: "food_beverage" })).toBe("kitchen");
    expect(foodOrderNoteTarget({ businessType: "retail_ecommerce" })).toBe("shop");

    const photoMods = discoverOperationalModules({ businessType: "photography_videography" }, 8);
    expect(photoMods.some((m) => m.key === "shoots")).toBe(true);
    expect(photoMods.some((m) => m.key === "kds_kot")).toBe(false);

    const foodMods = discoverOperationalModules({ businessType: "food_beverage" }, 8);
    expect(foodMods.some((m) => m.key === "menu" || m.key === "orders")).toBe(true);
  });

  it("computes consistent setup readiness including custom business types", () => {
    const missing = evaluateSetupReadiness({
      name: "Studio",
      location: "City",
      ownerName: "Owner",
      ownerGender: "Male",
      businessType: "custom",
      customBusinessTypeName: "",
      teamCount: 0,
      servicesCount: 2,
    });
    expect(missing.essentialsOk).toBe(false);
    expect(missing.missingEssentials).toContain("custom business type");
    expect(missing.completedSteps).toBe(1);
    expect(missing.percent).toBe(25);
  });
});

describe("config-sync scope propagation", () => {
  const scopes: ConfigSyncScope[] = [
    "setup",
    "profile",
    "services",
    "team",
    "locations",
    "tools",
    "capabilities",
    "settings",
    "customisation",
    "checklist",
    "journey",
    "platforms",
    "ai_settings",
    "all",
  ];

  it("always invalidates the primary manage query for every scope", () => {
    for (const scope of scopes) {
      const keys = queryKeysForScope("BIZ1", scope);
      expect(keys.some((k) => k[0] === "manage" && k[1] === "BIZ1"), scope).toBe(true);
    }
  });

  it("propagates setup changes to locale, locations, custom links, and capabilities", () => {
    const keys = queryKeysForScope("BIZ1", "setup").map((k) => k[0]);
    for (const required of [
      "manage",
      "locations",
      "review-qr-panel",
      "qr-codes",
      "business-custom-links",
      "business-locale",
      "currency",
      "global-settings",
      "business-capabilities",
      "module-access",
      "ops-suite",
      "customisation-state",
      "public-review-config",
    ]) {
      expect(keys, required).toContain(required);
    }
  });

  it("deduplicates combined scopes cleanly", () => {
    const combined = queryKeysForScopes("BIZ1", [
      "setup",
      "locations",
      "tools",
      "checklist",
      "journey",
      "platforms",
      "ai_settings",
      "all",
    ]);
    const sigs = combined.map((k) => JSON.stringify(k));
    expect(new Set(sigs).size).toBe(sigs.length);
  });

  it("propagates review-page configuration tabs to public-review-config", () => {
    for (const s of ["checklist", "journey", "platforms", "ai_settings"] as const) {
      const keys = queryKeysForScope("BIZ1", s).map((k) => k[0]);
      expect(keys, s).toContain("public-review-config");
    }
  });

  it("blocks food-only, hotel rooms/housekeeping, and dispatch_board from unrelated industries via isContextualModuleAllowed", () => {
    const salon = {
      businessType: "beauty_personal_care",
      industryCategory: "salon_spa",
      operatingStructures: ["appointments_slots"],
    };
    expect(isContextualModuleAllowed("rooms", salon)).toBe(false);
    expect(isContextualModuleAllowed("housekeeping", salon)).toBe(false);
    expect(isContextualModuleAllowed("dispatch_board", salon)).toBe(false);
    expect(isContextualModuleAllowed("kds_kot", salon)).toBe(false);
    expect(isContextualModuleAllowed("appointments", salon)).toBe(true);

    const clinic = {
      businessType: "healthcare_wellness",
      operatingStructures: ["appointments_slots"],
    };
    expect(isContextualModuleAllowed("rooms", clinic)).toBe(false);
    expect(isContextualModuleAllowed("housekeeping", clinic)).toBe(false);
    expect(isContextualModuleAllowed("dispatch_board", clinic)).toBe(false);

    const hotel = {
      businessType: "travel_tourism",
      industryCategory: "hospitality_tourism",
      operatingStructures: ["hotel_rooms"],
    };
    expect(isContextualModuleAllowed("rooms", hotel)).toBe(true);
    expect(isContextualModuleAllowed("housekeeping", hotel)).toBe(true);

    const restaurant = {
      businessType: "food_beverage",
      operatingStructures: ["food_dine_in", "local_delivery"],
    };
    expect(isContextualModuleAllowed("kds_kot", restaurant)).toBe(true);
    expect(isContextualModuleAllowed("dispatch_board", restaurant)).toBe(true);
    expect(isContextualModuleAllowed("rooms", restaurant)).toBe(false);
    expect(isContextualModuleAllowed("housekeeping", restaurant)).toBe(false);
  });
});
