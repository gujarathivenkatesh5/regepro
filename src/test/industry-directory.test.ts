import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { applyCategorySettings, baseTypeFor, BUSINESS_MODELS, classificationLabel, INDUSTRY_CATEGORIES, OPERATING_STRUCTURES, searchDirectory } from "@/lib/industry-directory";

describe("business directory", () => {
  it("has all 50 main categories with unique ids, each with sub-categories", () => {
    expect(INDUSTRY_CATEGORIES).toHaveLength(50);
    expect(new Set(INDUSTRY_CATEGORIES.map((c) => c.id)).size).toBe(50);
    for (const c of INDUSTRY_CATEGORIES) expect(c.subcategories.length).toBeGreaterThan(0);
  });
  it("maps every category to an existing business type", () => {
    const ids = new Set<string>(BUSINESS_TYPES.map((t) => t.id));
    for (const c of INDUSTRY_CATEGORIES) expect(ids.has(c.baseType)).toBe(true);
  });
  it("lists 40 business models and 24 operating structures", () => {
    expect(BUSINESS_MODELS).toHaveLength(40);
    expect(OPERATING_STRUCTURES).toHaveLength(24);
  });
  it("keeps the current type when no category is picked", () => {
    expect(baseTypeFor(null, "food_beverage")).toBe("food_beverage");
    expect(baseTypeFor("automotive_vehicles", "custom")).toBe("automotive");
  });
  it("finds a nested type such as used car dealers", () => {
    const hit = searchDirectory("used car dealers")[0];
    expect(hit?.categoryId).toBe("automotive_vehicles");
    expect(hit?.item).toBe("Used Car Dealers");
  });
  it("hides, renames and reorders categories from admin settings", () => {
    const out = applyCategorySettings([
      { category_id: "automotive_vehicles", enabled: false, label: null, position: null },
      { category_id: "other_custom_business_types", enabled: true, label: "Something else", position: 0 },
    ]);
    expect(out.some((c) => c.id === "automotive_vehicles")).toBe(false);
    expect(out[0]?.label).toBe("Something else");
    expect(applyCategorySettings([{ category_id: "automotive_vehicles", enabled: false, label: null, position: null }], { includeHidden: true })).toHaveLength(50);
  });
  it("labels a classification from category to specific type", () => {
    expect(classificationLabel({ industry_category: "automotive_vehicles", industry_subcategory: "car_showrooms", industry_item: "Used Car Dealers" })).toBe("Automotive & Vehicles › Car Showrooms › Used Car Dealers");
  });
});
