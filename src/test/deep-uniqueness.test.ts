import { describe, expect, it } from "vitest";
import {
  eligibleWritingApproaches,
  evaluateDraftUniqueness,
  hasRepetitiveOpeningCliche,
  pickDiversity,
  pickDynamicAspects,
  STARTER_PATTERNS,
  VOICE_PERSPECTIVES,
} from "@/lib/review-diversity";
import { assessReviewQuality } from "@/lib/review-quality";
import { buildReviewPrompt } from "@/lib/review-prompt";

/** Deterministic seeded PRNG (Mulberry32) so 50-run diversity tests are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("deep review uniqueness & creative diversity engine", () => {
  it("generates 50 completely unique 12-axis plans from identical inputs with zero consecutive repeats", () => {
    const rng = mulberry32(42);
    const ctx = { hasStaff: true, isMultiService: true, hasIssue: false };
    const plans = [];
    let prev = undefined;
    for (let i = 0; i < 50; i++) {
      const next = pickDiversity(rng, prev, ctx);
      if (prev) {
        expect(next.approach.id).not.toBe(prev.approach.id);
        expect(next.opening).not.toBe(prev.opening);
        expect(next.blend).not.toBe(prev.blend);
        expect(next.structure).not.toBe(prev.structure);
        expect(next.closing).not.toBe(prev.closing);
        expect(next.starter).not.toBe(prev.starter);
        expect(next.transition).not.toBe(prev.transition);
      }
      plans.push(next);
      prev = next;
    }

    const fingerprints = new Set(
      plans.map((p) =>
        [
          p.approach.id,
          p.opening,
          p.reason,
          p.aspect,
          p.voice.id,
          p.structure,
          p.blend,
          p.closing,
          p.rhythm,
          p.transition,
          p.register,
          p.starter,
        ].join("|"),
      ),
    );
    expect(fingerprints.size).toBe(50);
    // Broad coverage across creative writing approaches, openings, blends, and closings.
    expect(new Set(plans.map((p) => p.approach.id)).size).toBeGreaterThanOrEqual(10);
    expect(new Set(plans.map((p) => p.opening)).size).toBeGreaterThanOrEqual(14);
    expect(new Set(plans.map((p) => p.blend)).size).toBeGreaterThanOrEqual(7);
    expect(new Set(plans.map((p) => p.closing)).size).toBeGreaterThanOrEqual(12);
  });

  it("gates writing approaches strictly by available factual context", () => {
    const minimal = eligibleWritingApproaches({ hasStaff: false, isMultiService: false, hasIssue: false }).map((a) => a.id);
    expect(minimal).not.toContain("staff_interaction");
    expect(minimal).not.toContain("multi_service");
    expect(minimal).not.toContain("problem_resolution");

    const full = eligibleWritingApproaches({ hasStaff: true, isMultiService: true, hasIssue: true }).map((a) => a.id);
    expect(full).toEqual(expect.arrayContaining(["staff_interaction", "multi_service", "problem_resolution"]));
  });

  it("rotates dynamic aspect subsets without inventing unmentioned attributes", () => {
    const rng = mulberry32(99);
    const ticked = ["Fresh food", "Fast service", "Clean tables", "Polite staff", "Fair portions"];
    const first = pickDynamicAspects(ticked, rng);
    const second = pickDynamicAspects(ticked, rng, first);
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(first.every((x) => ticked.includes(x))).toBe(true);
    expect(second.every((x) => ticked.includes(x))).toBe(true);
    expect(second).not.toEqual(first);
    // Previously unhighlighted items appear first in the next generation.
    const unseen = ticked.filter((x) => !first.includes(x));
    expect(second.some((x) => unseen.includes(x))).toBe(true);
  });

  it("validates semantic/opening/closing/structure uniqueness deterministically", () => {
    const recent = [
      "Recently I visited the clinic for aligners and Dr. Kiran explained the steps clearly. The whole consultation felt calm and organized. I would recommend them to anyone needing orthodontic care.",
    ];
    const copied = evaluateDraftUniqueness(
      "Recently I visited the clinic for aligners and Dr. Kiran explained the steps clearly. The visit felt calm and organized overall. I would recommend them to anyone needing orthodontic care.",
      recent,
    );
    expect(copied.unique).toBe(false);
    expect(copied.reasons).toEqual(expect.arrayContaining(["high_text_similarity", "similar_opening", "similar_closing"]));
    expect(copied.uniquenessScore).toBeLessThan(50);

    const fresh = evaluateDraftUniqueness(
      "Braces planning turned out far easier than I feared. Dr. Kiran walked through every stage without rushing, answering small questions along the way. Dependable orthodontic care.",
      recent,
    );
    expect(fresh.unique).toBe(true);
    expect(fresh.uniquenessScore).toBeGreaterThan(70);
  });

  it("injects writing approach and dynamic aspect spotlight into buildReviewPrompt", () => {
    const prompt = buildReviewPrompt({
      businessName: "Urban Bites",
      location: "Austin",
      businessType: "food_beverage",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Dinner",
      combinedServices: "Pasta, Bruschetta",
      selectedGroups: [{ service: "Dinner", items: ["Pasta", "Bruschetta"], serviceType: "repeat" }],
      serviceType: "repeat",
      serviceCategory: "Veg",
      staff: { name: "Maya", gender: "Female", role: "Server" },
      checklist: ["Fresh ingredients", "Quick service", "Warm atmosphere", "Clean seating"],
      experience: "",
      language: "English",
      tone: "natural",
      length: "medium",
      random: mulberry32(7),
    });
    expect(prompt).toContain("Writing approach:");
    expect(prompt).toContain("prioritize these customer-ticked details in this draft:");
    expect(prompt).toContain("Do **NOT** automatically begin sentence 1 with");
    expect(prompt).not.toContain("from the first word to the last");
  });

  it("eliminates forced My/Our/I opening patterns and flags tired pronoun opening clichés", () => {
    // None of the 10 starter patterns should tell the AI to open with a personal pronoun.
    for (const s of STARTER_PATTERNS) {
      expect(s).not.toMatch(/start sentence 1 directly with the first-person/i);
    }
    expect(VOICE_PERSPECTIVES.map((v) => v.id)).toContain("impersonal_direct");

    const tiredOpeners = [
      "My recent visit to the clinic was smooth and helpful.",
      "My overall experience here turned out well.",
      "Our visit to the showroom went smoothly.",
      "I had a great experience with the team.",
      "I recently visited for braces consultation.",
      "I would like to thank the staff for their care.",
      "I highly recommend this clinic for dental work.",
    ];
    for (const line of tiredOpeners) {
      expect(hasRepetitiveOpeningCliche(line), `Should flag: ${line}`).toBe(true);
      const q = assessReviewQuality({ text: line, language: "English", length: "very_short", expectedItems: [] });
      expect(q.warnings).toContain("pronoun_opening_cliche");
    }

    const naturalDirect = [
      "Braces planning turned out far easier than expected.",
      "Clear communication from Dr. Kiran made every step calm.",
      "Quick valet handover and patient trim explanations stood out.",
    ];
    for (const line of naturalDirect) {
      expect(hasRepetitiveOpeningCliche(line), `Should allow: ${line}`).toBe(false);
    }

    // Repeated bare pronoun opening against recent history should also be flagged.
    const recent = [
      "Nenu braces kosam consult chesanu.",
      "Memu showroom ki vellamu.",
    ];
    const repeatedPronoun = evaluateDraftUniqueness("I picked up the order on time and packaging was neat.", recent);
    expect(repeatedPronoun.reasons).toContain("repeated_pronoun_opening");
    expect(repeatedPronoun.unique).toBe(false);
  });

  it("flags repetitive Indic template openers just like English pronoun clichés", () => {
    const badIndic = [
      "Wedding photography kosam ee team ni book chesamu.",
      "Event photography kosam ee team chala baga handle chesaru.",
      "Service bahut achhi thi aur staff friendly tha.",
      "Service romba nalla irundhuchu.",
      "Service tumba chennagittu.",
    ];
    for (const line of badIndic) {
      expect(hasRepetitiveOpeningCliche(line), `Should flag: ${line}`).toBe(true);
    }
    expect(hasRepetitiveOpeningCliche("Punctual ga vachi anni details chala calm ga manage chesaru.")).toBe(false);
    expect(hasRepetitiveOpeningCliche("Time par kaam complete hua, bilkul tension nahi hui.")).toBe(false);
  });
});
