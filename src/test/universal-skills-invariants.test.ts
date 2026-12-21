import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES, BUSINESS_TYPE_IDS } from "@/lib/business-types";
import { INDUSTRY_CATEGORIES, OPERATING_STRUCTURES } from "@/lib/industry-directory";
import { clusivityPromptNote, isIndianLanguage, languageInstruction, languageLabel, LANGUAGE_REGISTRY } from "@/lib/language-script";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";
import { assessReviewQuality } from "@/lib/review-quality";
import { OPERATING_STRUCTURE_DELIVERY, resolveReviewSkill, REVIEW_SKILLS } from "@/lib/review-skills";
import { studioLanguage } from "@/lib/studio-prompts";
import { buildResponsePrompt } from "@/lib/growth-prompts";

describe("universal skills, taxonomy & language invariants", () => {
  it("covers all 28 business types and all 24 operating structures exhaustively", () => {
    expect(BUSINESS_TYPE_IDS.length).toBe(BUSINESS_TYPES.length);
    for (const id of BUSINESS_TYPE_IDS) {
      expect(REVIEW_SKILLS[id], `Missing REVIEW_SKILLS entry for ${id}`).toBeDefined();
      expect(REVIEW_SKILLS[id].verbs.length).toBeGreaterThan(5);
      expect(REVIEW_SKILLS[id].qualityLens.length).toBeGreaterThan(10);
      expect(REVIEW_SKILLS[id].replyLens.length).toBeGreaterThan(10);
    }
    for (const structure of OPERATING_STRUCTURES) {
      expect(OPERATING_STRUCTURE_DELIVERY[structure], `Missing OPERATING_STRUCTURE_DELIVERY entry for ${structure}`).toBeDefined();
    }
    // Home-based businesses may ship goods, run studios, or work remotely — never force on-site.
    expect(OPERATING_STRUCTURE_DELIVERY["Home-based business"]).toBe("neutral");
  });

  it("resolves all 50 industry categories cleanly with separated customer vs reply directions", () => {
    expect(INDUSTRY_CATEGORIES.length).toBe(50);
    for (const cat of INDUSTRY_CATEGORIES) {
      const skill = resolveReviewSkill({
        businessType: cat.baseType,
        industryCategory: cat.id,
        industryLabel: cat.label,
        serviceName: "General Service",
        combinedServices: "",
      });
      expect(skill.directionRule.length).toBeGreaterThan(15);
      expect(skill.replyDirectionRule.length).toBeGreaterThan(15);
      // Reply direction rule must speak from the business side, never customer "we booked/hired them".
      expect(skill.replyDirectionRule).not.toMatch(/we booked\/hired them/i);
    }
  });

  it("applies accurate category overrides where baseType alone would be misleading", () => {
    const logistics = resolveReviewSkill({
      businessType: "rentals_leasing",
      industryCategory: "transport_logistics_delivery",
      serviceName: "Parcel Delivery",
      combinedServices: "",
    });
    expect(logistics.effectiveDelivery).toBe("delivery");
    expect(logistics.verbs).toContain("shipped");

    const construction = resolveReviewSkill({
      businessType: "building_materials_hardware",
      industryCategory: "construction_building_infrastructure",
      serviceName: "Building Renovation",
      combinedServices: "",
    });
    expect(construction.effectiveDelivery).toBe("on_site");

    const ecom = resolveReviewSkill({
      businessType: "retail_ecommerce",
      industryCategory: "e_commerce_online_businesses",
      serviceName: "Online Order",
      combinedServices: "",
    });
    expect(ecom.effectiveDelivery).toBe("delivery");
    expect(ecom.verbs).toContain("ordered online");

    const creator = resolveReviewSkill({
      businessType: "media_printing_advertising",
      industryCategory: "online_professionals_creator_economy",
      serviceName: "Coaching Subscription",
      combinedServices: "",
    });
    expect(creator.effectiveDelivery).toBe("remote");
  });

  it("does not leak customer directionRule or review text keywords into business replies", () => {
    const prompt = buildResponsePrompt({
      businessName: "Acme Legal",
      businessCategory: "Legal",
      businessType: "legal_notary_compliance",
      location: "Austin",
      services: ["Contract Review"],
      reviewerName: "Alex",
      rating: 5,
      reviewText: "Great help with our wedding venue lease agreement.",
      staff: null,
      tone: "professional",
      length: "medium",
      language: "English",
      brandVoice: "",
      instructions: "",
      signature: "",
      examples: [],
      action: "generate",
      currentText: "",
      count: 1,
    });
    expect(prompt).not.toContain("we booked/hired them");
    expect(prompt).not.toContain("The business comes to the customer's venue");
    expect(prompt).toContain("Do NOT assume whether the customer visited in person");
  });

  it("supports every REVIEW_LANGUAGES entry across labels, studioLanguage, and instructions", () => {
    for (const lang of REVIEW_LANGUAGES) {
      expect(languageLabel(lang).length).toBeGreaterThan(1);
      expect(studioLanguage(lang)).toBe(lang);
      const instr = languageInstruction(lang);
      expect(instr.length).toBeGreaterThan(40);
      expect(instr).not.toContain("undefined");
      expect(instr).not.toContain("[object Object]");
    }
    expect(isIndianLanguage("Konkani")).toBe(true);
    expect(isIndianLanguage("Sanskrit")).toBe(true);
    expect(isIndianLanguage("Nepali")).toBe(true);
    expect(LANGUAGE_REGISTRY["Telugu"]?.exclusiveWe).toContain("memu");
    expect(LANGUAGE_REGISTRY["Telugu"]?.inclusiveWe).toContain("manam");
    expect(clusivityPromptNote("English")).toBe("");
    expect(clusivityPromptNote("Telugu")).toContain("manam");
  });

  it("allows natural 'memu' + general reader-inclusive 'manam' while flagging personal-action 'manam book chesam'", () => {
    const naturalCombined = assessReviewQuality({
      text: "Memu book chesina event chala baga jarigindi. Manam nammakanga ee team ni select chesukovachu.",
      language: "Telugu (Roman script)",
      length: "very_short",
      expectedItems: [],
    });
    expect(naturalCombined.warnings).not.toContain("mixed_telugu_inclusive_exclusive");

    const personalInclusive = assessReviewQuality({
      text: "Manam book chesina photography chala baga vachindi.",
      language: "Telugu (Roman script)",
      length: "very_short",
      expectedItems: [],
    });
    expect(personalInclusive.warnings).toContain("mixed_telugu_inclusive_exclusive");

    const personalMix = assessReviewQuality({
      text: "Manam vellamu and memu chala happy ga feel ayyamu.",
      language: "Telugu (Roman script)",
      length: "very_short",
      expectedItems: [],
    });
    expect(personalMix.warnings).toContain("mixed_telugu_inclusive_exclusive");
  });
});
