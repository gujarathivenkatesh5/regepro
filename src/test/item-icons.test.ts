import { describe, expect, it } from "vitest";
import { INDUSTRY_CATEGORIES } from "@/lib/industry-directory";
import { directoryCoverage, directoryKey, ITEM_ICON_RULES, matchItemIcon, nameKey, resolveItemIcon } from "@/lib/item-icons";
import { ALL_GLYPH_KEYS, glyphComponent } from "@/components/icons/item-glyphs";

const ids = (names: string[]) => names.map((n) => matchItemIcon(n)?.id ?? `none:${n}`);

describe("item icon registry", () => {
  it("has unique, stable rule ids", () => {
    const all = ITEM_ICON_RULES.map((r) => r.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it("can draw every icon a rule points to", () => {
    for (const r of ITEM_ICON_RULES) expect(glyphComponent(r.glyph), `${r.id} → ${r.glyph}`).not.toBeNull();
    expect(new Set(ALL_GLYPH_KEYS).size).toBe(ALL_GLYPH_KEYS.length);
  });

  // The brief: these items must each have their own icon, not one shared industry icon.
  it.each([
    ["jewellery", ["Ring", "Necklace", "Earrings", "Bracelet", "Bangles", "Gold Coins", "Diamond Jewellery", "Anklets", "Nose Pins", "Chains", "Mangalsutra"]],
    ["restaurant", ["Biryani", "Pizza", "Burger", "Dosa", "Idli", "Meals", "Desserts", "Beverages", "Ice Cream", "Starters", "Thalis"]],
    ["salon", ["Haircut", "Hair Styling", "Hair Colouring", "Facial", "Manicure", "Pedicure", "Bridal Makeup", "Waxing", "Spa"]],
    ["clinic", ["General Consultation", "Dental Care", "Eye Care", "Dermatology", "Diagnostics", "Physiotherapy", "Pediatrics", "Cardiology"]],
    ["photography", ["Wedding Photography", "Candid Photography", "Cinematic Video", "Traditional Photography", "Drone Photography", "Pre-Wedding Shoot", "Baby Photography", "Maternity Photography", "Album Design"]],
    ["healthcare tests", ["Blood Tests", "Health Checkup", "X-Ray", "Ultrasound", "Root Canal"]],
  ])("gives every %s item its own icon", (_group, names) => {
    const got = ids(names);
    expect(got.filter((x) => x.startsWith("none:"))).toEqual([]);
    expect(new Set(got).size).toBe(names.length);
  });

  it("covers almost every Business Setup sub-category and type, and flags the rest", () => {
    const cov = directoryCoverage(INDUSTRY_CATEGORIES, null);
    const missing = cov.filter((e) => e.source === "category");
    expect(cov.length).toBeGreaterThan(1300);
    expect(missing.length / cov.length).toBeLessThan(0.01);
    expect(missing.every((e) => e.glyph === null)).toBe(true);
  });

  it("lets a Master Admin assignment win, stable key before name", () => {
    const key = directoryKey("food_restaurants_beverages", "bakeries");
    const map = new Map([[nameKey("Bakeries"), "Pizza"], [key, "food.cake"]]);
    expect(resolveItemIcon({ name: "Bakeries", keys: [key] }, map)).toMatchObject({ source: "assigned", glyph: "Cake", ruleId: "food.cake" });
    expect(resolveItemIcon({ name: "  bakeries " }, map)).toMatchObject({ source: "assigned", glyph: "Pizza" });
    expect(resolveItemIcon({ name: "Bakeries" }, new Map([[nameKey("Bakeries"), "custom:my-bun"]]))).toMatchObject({ customKey: "my-bun", glyph: null });
  });

  it("never invents an icon for an unknown name", () => {
    expect(resolveItemIcon({ name: "Zxqv" }, null)).toEqual({ glyph: null, customKey: null, source: "category", ruleId: null });
  });
});
