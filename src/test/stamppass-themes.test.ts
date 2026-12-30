import { describe, expect, it } from "vitest";
import {
  HERO_ASPECT,
  STAMPPASS_ICONS,
  STAMPPASS_STARTER_DESIGNS,
  STRIP_ASPECT,
  inkOn,
  loyaltyDefaultsForBusiness,
  normalizePattern,
  patternBackgroundCss,
  resolveCardTheme,
  stampGridSlots,
} from "@/lib/stamppass-themes";

describe("StampPass 1.4.2 themes & designs", () => {
  it("ships all 10 original starter designs plus 5 bonus themes with valid 6-digit hex colors", () => {
    expect(STAMPPASS_STARTER_DESIGNS).toHaveLength(15);
    expect(STAMPPASS_ICONS).toHaveLength(16);
    const hex = /^#[0-9a-f]{6}$/i;
    for (const d of STAMPPASS_STARTER_DESIGNS) {
      expect(d.palette.background_color).toMatch(hex);
      expect(d.palette.text_color).toMatch(hex);
      expect(d.palette.label_color).toMatch(hex);
      expect(d.palette.strip_color).toMatch(hex);
      expect(d.palette.stamp_color).toMatch(hex);
      expect(d.palette.empty_color).toMatch(hex);
    }
  });

  it("matches CardDesign::inkOn() contrast rules", () => {
    expect(inkOn("#ffffff")).toBe("#171717");
    expect(inkOn("#ffd84d")).toBe("#171717");
    expect(inkOn("#23352d")).toBe("#ffffff");
    expect(inkOn("#111111")).toBe("#ffffff");
  });

  it("computes exact StampGridLayout slots within image bounds for 1..20 stamps", () => {
    for (const aspect of [STRIP_ASPECT, HERO_ASPECT]) {
      for (const n of [1, 5, 6, 8, 10, 12, 16, 20]) {
        const res = stampGridSlots(n, aspect);
        expect(res.slots).toHaveLength(n);
        expect(res.diameterPct).toBeGreaterThan(2);
        for (const s of res.slots) {
          expect(s.x).toBeGreaterThan(0);
          expect(s.x).toBeLessThan(100);
          expect(s.y).toBeGreaterThan(0);
          expect(s.y).toBeLessThan(100);
        }
      }
    }
  });

  it("resolves exact starter palettes and synthesizes clean palettes for arbitrary hexes", () => {
    expect(resolveCardTheme("#23352d").strip_color).toBe("#f3ead9");
    expect(resolveCardTheme("#141a2b").stamp_color).toBe("#f2b84b");
    const customDark = resolveCardTheme("#0f172a");
    expect(customDark.text_color).toBe("#ffffff");
    const customLight = resolveCardTheme("#fef08a");
    expect(customLight.text_color).toBe("#171717");
  });

  it("maps legacy BgPattern values to StampArt patterns with crisp CSS backgrounds", () => {
    expect(normalizePattern("none")).toBe("plain");
    expect(normalizePattern("dots")).toBe("halftone");
    expect(normalizePattern("stripes")).toBe("pinstripe");
    expect(normalizePattern("waves")).toBe("contours");
    expect(patternBackgroundCss("rings", "#f3ead9").backgroundImage).toContain("repeating-radial-gradient");
    expect(patternBackgroundCss("contours", "#ffffff").backgroundImage).toContain("data:image/svg+xml");
    expect(patternBackgroundCss("none", "#ffffff")).toEqual({});
  });

  it("provides industry-tailored card icons and examples instead of coffee defaults for salons and clinics", () => {
    const salon = loyaltyDefaultsForBusiness({ businessType: "beauty_personal_care" });
    expect(salon.defaultIcon).toBe("scissors");
    expect(salon.cardNamePlaceholder).not.toMatch(/coffee/i);
    expect(salon.rewardPlaceholder).not.toMatch(/coffee/i);

    const clinic = loyaltyDefaultsForBusiness({ businessType: "healthcare_wellness" });
    expect(clinic.defaultIcon).toBe("heart");

    const food = loyaltyDefaultsForBusiness({ businessType: "food_beverage" });
    expect(food.defaultIcon).toBe("coffee");
  });
});
