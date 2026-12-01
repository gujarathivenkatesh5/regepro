import { describe, expect, it } from "vitest";
import { REVIEW_CONDUCT_RULES } from "@/lib/review-safety";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { buildRefinePrompt } from "@/lib/growth-prompts";
import { buildAppreciationPolishPrompt } from "@/lib/appreciation-prompts";

describe("review prompt safety warning", () => {
  it("puts the strict prompt-only safety warning in all customer review prompts", () => {
    const p = buildReviewPrompt({
      businessName: "Test", location: "", businessType: "food_beverage", isGenderSpecific: false, reviewerGender: "" as never,
      rating: 5, serviceName: "", combinedServices: "", serviceType: "", serviceCategory: "", staff: null, experience: "",
      language: "Telugu", tone: "natural", length: "short", random: () => 0,
    });
    expect(p).toContain(REVIEW_CONDUCT_RULES);
    expect(p).toContain("family-friendly");
    expect(p).toContain("double meanings");
    expect(p).toContain("Write the whole text in Telugu using Telugu script only");
    expect(buildRefinePrompt({ businessName: "Test", text: "good food here", action: "improve", language: "English", rating: 5 })).toContain(REVIEW_CONDUCT_RULES);
    expect(buildAppreciationPolishPrompt({ businessName: "Test", staffName: "Ravi", designation: "", text: "very helpful", action: "improve" })).toContain(REVIEW_CONDUCT_RULES);
  });
});
