import { describe, expect, it } from "vitest";
import {
  buildDemoDraftPreview,
  buildWinCardData,
  calculateEditableRoi,
  computeLaunchSteps,
  DEMO_INDUSTRY_PRESETS,
  sanitizeDemoBusinessName,
} from "@/lib/sales-growth-kit";

describe("sales-growth-kit", () => {
  it("provides unique industry presets with tags and realistic defaults", () => {
    const ids = DEMO_INDUSTRY_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DEMO_INDUSTRY_PRESETS.length).toBeGreaterThanOrEqual(8);
    for (const preset of DEMO_INDUSTRY_PRESETS) {
      expect(preset.tags.length).toBeGreaterThanOrEqual(3);
      expect(preset.defaultWalkIns).toBeGreaterThan(0);
    }
  });

  it("builds honest, rating-aware demo drafts using only chosen tags", () => {
    expect(sanitizeDemoBusinessName("   Glow   Studio  ", "Fallback")).toBe("Glow Studio");
    expect(sanitizeDemoBusinessName("   ", "Fallback")).toBe("Fallback");

    const fiveStar = buildDemoDraftPreview({
      businessName: "Glow Studio",
      rating: 5,
      selectedTags: ["Friendly staff", "Clean ambience"],
    });
    expect(fiveStar).toContain("Glow Studio");
    expect(fiveStar).toContain("friendly staff and clean ambience");

    const threeStar = buildDemoDraftPreview({
      businessName: "Glow Studio",
      rating: 3,
      selectedTags: ["Clean ambience"],
    });
    expect(threeStar).toContain("room to make the experience even smoother");

    const lowStar = buildDemoDraftPreview({
      businessName: "Glow Studio",
      rating: 1,
      selectedTags: ["Ignored tag on low rating"],
    });
    expect(lowStar).toContain("honest feedback");
    expect(lowStar).not.toContain("recommend");
  });

  it("calculates editable ROI estimates safely and clamps invalid inputs", () => {
    expect(
      calculateEditableRoi({
        monthlyWalkIns: 200,
        avgBill: 1000,
        repeatLiftPct: 10,
        reviewRatePct: 15,
      }),
    ).toEqual({
      estimatedMonthlyReviews: 30,
      estimatedAnnualReviews: 360,
      estimatedExtraVisits: 20,
      estimatedMonthlyRevenue: 20000,
      estimatedAnnualRevenue: 240000,
    });

    expect(
      calculateEditableRoi({
        monthlyWalkIns: Number.NaN,
        avgBill: -500,
        repeatLiftPct: 999,
        reviewRatePct: -5,
      }),
    ).toEqual({
      estimatedMonthlyReviews: 0,
      estimatedAnnualReviews: 0,
      estimatedExtraVisits: 0,
      estimatedMonthlyRevenue: 0,
      estimatedAnnualRevenue: 0,
    });
  });

  it("formats Win Cards strictly from real non-zero metrics without inventing numbers", () => {
    const empty = buildWinCardData({
      businessName: "New Shop",
      periodLabel: "December 2026",
      totalReviews: 0,
      avgRating: null,
      monthDrafts: 0,
      activeCards: 0,
      totalPraises: 0,
      topStaffName: null,
      showBranding: true,
    });
    expect(empty.metrics).toHaveLength(0);
    expect(empty.footerNote).toContain("ReviewGeniePro");

    const full = buildWinCardData({
      businessName: "Glow Studio",
      periodLabel: "December 2026",
      totalReviews: 120,
      avgRating: 4.86,
      monthDrafts: 28,
      activeCards: 45,
      totalPraises: 19,
      topStaffName: "Priya",
      showBranding: false,
    });
    expect(full.metrics).toHaveLength(4);
    expect(full.metrics[0]).toEqual({ label: "Avg rating", value: "4.9★" });
    expect(full.footerNote).toBe("Glow Studio");
  });

  it("computes 4-step launch progress accurately", () => {
    const start = computeLaunchSteps({
      hasGoogleLink: false,
      profilePercent: 30,
      hasLogo: false,
      totalDraftsOrReviews: 0,
      activeCards: 0,
    });
    expect(start.doneCount).toBe(0);
    expect(start.percent).toBe(0);

    const mid = computeLaunchSteps({
      hasGoogleLink: true,
      profilePercent: 80,
      hasLogo: false,
      totalDraftsOrReviews: 0,
      activeCards: 1,
    });
    expect(mid.doneCount).toBe(3);
    expect(mid.percent).toBe(75);
  });
});
