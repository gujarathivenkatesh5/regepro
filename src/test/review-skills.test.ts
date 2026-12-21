import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { REVIEW_SKILLS, resolveReviewSkill } from "@/lib/review-skills";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { buildResponsePrompt } from "@/lib/growth-prompts";

describe("universal review writing skills", () => {
  it("defines a complete skill profile for every single business type", () => {
    for (const bt of BUSINESS_TYPES) {
      const skill = REVIEW_SKILLS[bt.id];
      expect(skill, `missing review skill for ${bt.id}`).toBeDefined();
      expect(skill!.verbs.length).toBeGreaterThan(5);
      expect(skill!.qualityLens.length).toBeGreaterThan(10);
      expect(skill!.avoidMistakes.length).toBeGreaterThan(10);
      expect(skill!.recommendStyle.length).toBeGreaterThan(5);
      expect(skill!.replyLens.length).toBeGreaterThan(10);
    }
  });

  it("overrides delivery mode based on explicit location or service cues", () => {
    expect(
      resolveReviewSkill({
        businessType: "healthcare_wellness",
        serviceName: "Teleconsultation",
        combinedServices: "Online Consultation",
      }).effectiveDelivery,
    ).toBe("remote");
    expect(
      resolveReviewSkill({
        businessType: "photography_videography",
        serviceName: "Studio Portrait",
        combinedServices: "Passport Photo",
      }).effectiveDelivery,
    ).toBe("physical");
    expect(
      resolveReviewSkill({
        businessType: "food_beverage",
        serviceName: "Meals",
        combinedServices: "Home Delivery",
      }).effectiveDelivery,
    ).toBe("delivery");
    expect(
      resolveReviewSkill({
        businessType: "home_services_repairs",
        serviceName: "AC Service",
        combinedServices: "AC Cleaning",
      }).effectiveDelivery,
    ).toBe("on_site");
  });

  it("switches input depth strategy cleanly for thin vs rich customer input", () => {
    expect(
      resolveReviewSkill({ businessType: "retail_ecommerce", serviceName: "Shoes", combinedServices: "Running Shoes", experience: "", checklistCount: 0 }).richnessHint,
    ).toContain("Minimal input");
    expect(
      resolveReviewSkill({
        businessType: "retail_ecommerce",
        serviceName: "Shoes",
        combinedServices: "Running Shoes",
        experience: "The staff helped me find the right size quickly and the checkout was easy.",
        checklistCount: 2,
      }).richnessHint,
    ).toContain("Rich customer input");
  });

  it("injects industry specialization and custom business type into the review prompt", () => {
    const prompt = buildReviewPrompt({
      businessName: "BrightSmile",
      location: "Austin",
      businessType: "custom",
      customBusinessType: "Solar Rooftop Installer",
      industryLabel: "Real Estate & Construction › Solar",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Panel Installation",
      combinedServices: "Panel Installation and Inverter Setup",
      serviceType: "one-time",
      serviceCategory: "General",
      staff: null,
      experience: "",
      language: "English",
      tone: "professional",
      length: "medium",
      random: () => 0,
    });
    expect(prompt).toContain("Solar Rooftop Installer");
    expect(prompt).toContain("Real Estate & Construction › Solar");
    expect(prompt).toContain("Business Writing Skill");
    expect(prompt).toContain("ONE combined order/booking");
  });

  it("uses why-they-chose opening and per-item experience walkthrough for multi-item selections", () => {
    const prompt = buildReviewPrompt({
      businessName: "Spice Garden",
      location: "Austin",
      businessType: "food_beverage",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Starters",
      combinedServices: "Paneer Tikka, Chilli Chicken and Mutton Biryani",
      selectedGroups: [
        { service: "Starters", items: ["Paneer Tikka", "Chilli Chicken"], serviceType: "repeat" },
        { service: "Main Course", items: ["Mutton Biryani"], serviceType: "repeat" },
      ],
      serviceType: "repeat",
      serviceCategory: "General",
      staff: null,
      experience: "",
      language: "English",
      tone: "natural",
      length: "long",
      random: () => 0,
    });
    expect(prompt).toContain("DO NOT list them all in the opening sentence");
    expect(prompt).toContain('Context / Purpose / Occasion: "Starters"');
    expect(prompt).toContain('Context / Purpose / Occasion: "Main Course"');
    expect(prompt).toContain("Paneer Tikka");
    expect(prompt).toContain("Chilli Chicken");
    expect(prompt).toContain("Mutton Biryani");
    expect(prompt).toContain("UNIVERSAL NARRATIVE FLOW");
    expect(prompt).toContain("Beat 1 — Why they chose");
    expect(prompt).toContain("Beat 2 — Weave the selected sub-services / sub-menu naturally");
  });

  it("tailors review replies with business reply skill, delivery direction, and privacy rules", () => {
    const prompt = buildResponsePrompt({
      businessName: "Apex Frames",
      businessCategory: "Photography & Videography",
      businessType: "photography_videography",
      location: "Austin",
      services: ["Wedding Film", "Candid"],
      reviewerName: "Alex",
      rating: 5,
      reviewText: "They covered our wedding film and candid moments with patience.",
      staff: null,
      tone: "warm",
      length: "short",
      language: "English",
      brandVoice: "",
      instructions: "",
      signature: "",
      examples: [],
      action: "generate",
      currentText: "",
      count: 1,
    });
    expect(prompt).toContain("Business reply skill");
    expect(prompt).toContain("never 'visiting our store'");
    expect(prompt).toContain("exclusive business voice");
  });

  it("uses operating_structures universally for any business type including custom", () => {
    expect(
      resolveReviewSkill({
        businessType: "custom",
        operatingStructures: ["Online-only business"],
        serviceName: "Coaching Plan",
        combinedServices: "Coaching Plan",
      }).effectiveDelivery,
    ).toBe("remote");
    expect(
      resolveReviewSkill({
        businessType: "custom",
        operatingStructures: ["Service-area business"],
        serviceName: "Maintenance",
        combinedServices: "Maintenance",
      }).effectiveDelivery,
    ).toBe("on_site");
    expect(
      resolveReviewSkill({
        businessType: "custom",
        operatingStructures: ["Service-area business"],
        serviceName: "Maintenance",
        combinedServices: "Maintenance",
        experienceLocation: { name: "Main Office", area: "", type: "office", typeLabel: "", coverage: [] },
      }).effectiveDelivery,
    ).toBe("on_site");
  });
});
