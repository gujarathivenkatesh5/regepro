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

import { unsafeContentReason, IDENTITY_GRAMMAR_RULES, PROFESSIONAL_CONTENT_RULES } from "@/lib/review-safety";
import { buildResponsePrompt, staffGenderRule } from "@/lib/growth-prompts";

describe("professional language check", () => {
  it("passes normal service praise", () => {
    expect(unsafeContentReason("Beautiful decor, lovely food and the staff were very polite.")).toBeNull();
    expect(unsafeContentReason("Priya madam explained everything patiently. Highly recommended.")).toBeNull();
    expect(unsafeContentReason("సేవ చాలా బాగుంది, సిబ్బంది మర్యాదగా ఉన్నారు.")).toBeNull();
  });
  it("blocks romantic or looks compliments about staff", () => {
    expect(unsafeContentReason("The receptionist was so beautiful and sweet.")).not.toBeNull();
    expect(unsafeContentReason("She is very cute, thanks darling!")).not.toBeNull();
  });
  it("blocks vulgar words in English, transliteration and native scripts", () => {
    expect(unsafeContentReason("what a shit place")).not.toBeNull();
    expect(unsafeContentReason("service tho chutiya type")).not.toBeNull();
    expect(unsafeContentReason("ఈ లంజ")).not.toBeNull();
    expect(unsafeContentReason("एकदम सेक्सी")).not.toBeNull();
  });
});

describe("reply identity and gender", () => {
  it("uses the recorded gender and neutral wording when unknown", () => {
    expect(staffGenderRule({ name: "Priya", role: "Stylist", gender: "Female" })).toContain("she/her");
    expect(staffGenderRule({ name: "Ravi", role: "Chef", gender: "Male" })).toContain("he/him");
    expect(staffGenderRule({ name: "Sam", role: "Staff" })).toContain("never he or she");
  });
  it("puts the shared grammar and professional rules in the reply prompt", () => {
    const p = buildResponsePrompt({
      businessName: "Test", businessCategory: "Salon", location: "", services: [], reviewerName: "", rating: 5, reviewText: "Priya was great",
      staff: { name: "Priya", role: "Stylist", gender: "Female" }, tone: "friendly" as never, length: "short" as never, language: "Hindi",
      brandVoice: "", instructions: "", signature: "", examples: [], action: "generate", currentText: "", count: 1,
    });
    expect(p).toContain(IDENTITY_GRAMMAR_RULES);
    expect(p).toContain(PROFESSIONAL_CONTENT_RULES);
    expect(p).toContain("Priya is female");
  });
});

describe("no false alarms on everyday words", () => {
  it("allows food and Hinglish words that look similar", () => {
    expect(unsafeContentReason("Poori aur sabzi bahut tasty thi, unhone pyaar se boli.")).toBeNull();
  });
});
