import { describe, expect, it } from "vitest";
import {
  ASPECT_EMPHASIS,
  CLOSING_STYLES,
  OPENING_STYLES,
  OVERUSED_PHRASES,
  PARAGRAPH_STYLES,
  REASON_FRAMES,
  REPLY_PARAGRAPH_STYLES,
  extractClosingPhrases,
  extractOpeningPhrases,
  extractOverusedWords,
  extractRecurringPhrases,
  pickDiversity,
  pickReplyDiversity,
  shingleSimilarity,
  shuffleItems,
} from "@/lib/review-diversity";
import { CATEGORY_SKILL_OVERRIDES, REVIEW_SKILLS } from "@/lib/review-skills";
import { INDUSTRY_INSTRUCTIONS } from "@/lib/industry-instructions";
import { TONE_INSTRUCTIONS } from "@/lib/review-prompt";
import { assessReviewQuality } from "@/lib/review-quality";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { buildResponsePrompt, buildRefinePrompt } from "@/lib/growth-prompts";

describe("Unicode-safe review similarity", () => {
  it("normalizes canonically equivalent accents", () => {
    expect(shingleSimilarity("naïve review service", "nai\u0308ve review service", 1)).toBe(1);
  });

  it("preserves Indic combining marks when comparing words", () => {
    expect(shingleSimilarity("कि यह सेवा बहुत अच्छी थी", "के यह सेवा बहुत अच्छी थी", 2)).toBeLessThan(1);
  });
});

describe("review & reply anti-repetition randomization", () => {
  it("rotates every single dimension across all 13 axes (including paragraph layout and item blending)", () => {
    const first = pickDiversity(() => 0);
    const second = pickDiversity(() => 0, first);
    expect(second.opening).not.toBe(first.opening);
    expect(second.reason).not.toBe(first.reason);
    expect(second.aspect).not.toBe(first.aspect);
    expect(second.voice.id).not.toBe(first.voice.id);
    expect(second.structure).not.toBe(first.structure);
    expect(second.blend).not.toBe(first.blend);
    expect(second.paragraph).not.toBe(first.paragraph);
    expect(second.closing).not.toBe(first.closing);
    expect(second.rhythm).not.toBe(first.rhythm);
    expect(second.transition).not.toBe(first.transition);
    expect(second.register).not.toBe(first.register);
    expect(second.starter).not.toBe(first.starter);

    const r1 = pickReplyDiversity(() => 0);
    const r2 = pickReplyDiversity(() => 0, r1);
    expect(r2.paragraph).not.toBe(r1.paragraph);
    for (const style of [...PARAGRAPH_STYLES, ...REPLY_PARAGRAPH_STYLES]) {
      expect(style).not.toMatch(/single (?:continuous|compact)|two (?:short|balanced|brief)|three brief|no blank lines|\b1,\s*2,\s*or\s*3\b/i);
      expect(style).toMatch(/never lock|zero fixed count|never force|never follow|instead of forcing/i);
    }
  });

  it("extracts unique closings and recurring multi-draft 3-word phrases", () => {
    const drafts = [
      "Quick service and fair billing. Always dependable every time.",
      "Clean setup and polite team. Always dependable every time.",
      "Great care with the order. Happy to recommend them.",
    ];
    expect(extractClosingPhrases(drafts)).toEqual([
      "Always dependable every time",
      "Happy to recommend them",
    ]);
    expect(extractRecurringPhrases(drafts)).toContain("Always dependable every");
    expect(
      extractOverusedWords(drafts, 10, ["Clean", "setup"]),
    ).toContain("dependable");
    expect(
      extractOverusedWords(
        [
          "Annapurna served tasty biryani with courteous staff.",
          "Annapurna delivered hot biryani and courteous support.",
        ],
        10,
        ["Annapurna", "biryani"],
      ),
    ).toEqual(["courteous"]);
  });

  it("removes 'dependable', 'reliable', and 'from start to finish' echoes from all prompt seeds and skills", () => {
    const seeds = [
      ...OPENING_STYLES,
      ...REASON_FRAMES,
      ...ASPECT_EMPHASIS,
      ...CLOSING_STYLES,
      ...Object.values(TONE_INSTRUCTIONS),
      ...Object.values(INDUSTRY_INSTRUCTIONS),
      ...Object.values(REVIEW_SKILLS).flatMap((s) => [s.recommendStyle, s.qualityLens, s.replyLens]),
      ...Object.values(CATEGORY_SKILL_OVERRIDES).flatMap((s) => [s.recommendStyle ?? "", s.qualityLens ?? "", s.replyLens ?? ""]),
    ];
    for (const s of seeds) {
      expect(s).not.toMatch(/\b(dependable|dependability|reliable|reliability|from start to finish)\b/i);
    }
    expect(OVERUSED_PHRASES).toEqual(expect.arrayContaining(["dependable", "reliable", "hassle-free", "peace of mind"]));
  });

  it("extracts unique, sanitized short opening phrases without duplicates", () => {
    const openings = extractOpeningPhrases([
      "Memu book chesina photography chala bagundi.",
      "memu book chesina event coverage super.",
      '"Recently, I visited the store for shoes."',
      "   ",
    ]);
    expect(openings).toEqual([
      "Memu book chesina photography",
      "Recently, I visited the",
    ]);
  });

  it("shuffles items without losing or duplicating elements", () => {
    const original = ["A", "B", "C", "D", "E"];
    const shuffled = shuffleItems(original, () => 0.25);
    expect([...shuffled].sort()).toEqual([...original].sort());
    expect(shuffled).not.toEqual(original);
  });

  it("injects randomized reason/aspect/voice and avoidOpenings into review & reply prompts", () => {
    const prompt = buildReviewPrompt({
      businessName: "Glow Spa",
      location: "Austin",
      businessType: "beauty_personal_care",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Facial",
      combinedServices: "Facial and Head Massage",
      serviceType: "repeat",
      serviceCategory: "General",
      staff: null,
      experience: "",
      language: "English",
      tone: "natural",
      length: "medium",
      avoidOpenings: ["Recently I visited Glow", "I had a relaxing"],
      avoidClosings: ["would come back again"],
      avoidPhrases: ["from start to finish"],
      avoidWords: ["dependable", "attentive"],
      random: () => 0,
    });
    expect(prompt).toContain("Sentence-1 shape:");
    expect(prompt).toContain("Why-they-chose frame:");
    expect(prompt).toContain("Aspect spotlight:");
    expect(prompt).toContain("Human register:");
    expect(prompt).toContain("First-person voice:");
    expect(prompt).toContain("Item blending style:");
    expect(prompt).toContain("Paragraph layout:");
    expect(prompt).toContain("Transitions:");
    expect(prompt).toContain('"Recently I visited Glow"');
    expect(prompt).toContain('"I had a relaxing"');
    expect(prompt).toContain('"would come back again"');
    expect(prompt).toContain('"from start to finish"');
    expect(prompt).toContain('"dependable"');
    expect(prompt).not.toContain("\n16. ");

    const reply = buildResponsePrompt({
      businessName: "Glow Spa",
      businessCategory: "Beauty & Personal Care",
      location: "Austin",
      services: ["Facial"],
      reviewerName: "Sam",
      rating: 5,
      reviewText: "Great facial and calm atmosphere.",
      staff: null,
      tone: "warm",
      length: "short",
      language: "English",
      brandVoice: "",
      instructions: "",
      signature: "",
      examples: [],
      avoidOpenings: ["Thank you so much"],
      avoidClosings: ["see you again soon"],
      replyPlan: pickReplyDiversity(() => 0),
      action: "generate",
      currentText: "",
      count: 1,
    });
    expect(reply).toContain("Reply variety plan");
    expect(reply).toContain("Paragraph layout (randomized");
    expect(reply).toContain("Transitions:");
    expect(buildRefinePrompt({ businessName: "Glow Spa", text: "Nice facial.", action: "detailed", language: "English", rating: 5 })).toContain("fixed paragraph count");
    expect(reply).toContain('"Thank you so much"');
    expect(reply).toContain('"see you again soon"');
  });

  it("scores human naturalness and flags AI clichés, uniform cadence, repeated starters, and em-dash chains", () => {
    const robotic = assessReviewQuality({
      text: "I really enjoyed the seamless service — it was truly remarkable — and impeccable. I felt the team went above and beyond — every single detail mattered. I noticed the care felt consistent across the whole session today. I would say that it truly exceeded my expectations very much.",
      language: "English",
      length: "short",
      expectedItems: [],
    });
    expect(robotic.warnings).toEqual(
      expect.arrayContaining(["ai_cliche_phrase", "repetitive_sentence_starter", "em_dash_overuse"]),
    );
    expect(robotic.humanScore).toBeLessThan(65);
  });
});
