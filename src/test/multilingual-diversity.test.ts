import { describe, expect, it } from "vitest";
import { detectInputLanguage, languageInstruction } from "@/lib/language-script";
import { buildResponsePrompt } from "@/lib/growth-prompts";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { hasRepetitiveReplyOpeningCliche, pickDiversity, REPLY_OPENINGS } from "@/lib/review-diversity";
import { assessReplyQuality } from "@/lib/review-quality";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("multilingual script detection & mixed-language preservation", () => {
  it("detects dominant scripts and mixed-script inputs deterministically", () => {
    expect(detectInputLanguage("Very smooth service and clear updates.").script).toBe("latin");
    expect(detectInputLanguage("సేవ చాలా బాగుంది").script).toBe("telugu");
    expect(detectInputLanguage("सेवा बहुत अच्छी थी").script).toBe("devanagari");
    expect(detectInputLanguage("சேவை மிகவும் நன்றாக இருந்தது").script).toBe("tamil");
    expect(detectInputLanguage("ಸೇವೆ ತುಂಬಾ ಚೆನ್ನಾಗಿತ್ತು").script).toBe("kannada");
    expect(detectInputLanguage("സേവനം വളരെ നന്നായിരുന്നു").script).toBe("malayalam");
    expect(detectInputLanguage("পরিষেবা খুব ভালো ছিল").script).toBe("bengali");
    expect(detectInputLanguage("સેવા ખૂબ સારી હતી").script).toBe("gujarati");
    expect(detectInputLanguage("ਸੇਵਾ ਬਹੁਤ ਵਧੀਆ ਸੀ").script).toBe("gurmukhi");
    expect(detectInputLanguage("ସେବା ବହୁତ ଭଲ ଥିଲା").script).toBe("odia");
    expect(detectInputLanguage("سروس بہت اچھی تھی").script).toBe("arabic");

    const mixed = detectInputLanguage("సేవ చాలా బాగుంది and delivery fast");
    expect(mixed.script).toBe("telugu");
    expect(mixed.isMixedScript).toBe(true);
    expect(mixed.label).toContain("mixed with English");
  });

  it("injects detected review script into match-language reply prompts", () => {
    const prompt = buildResponsePrompt({
      businessName: "City Diagnostics",
      businessCategory: "Healthcare",
      businessType: "healthcare_wellness",
      location: "Hyderabad",
      services: ["Blood Test"],
      reviewerName: "",
      rating: 5,
      reviewText: "సేవ చాలా బాగుంది and reports on time",
      staff: null,
      tone: "professional",
      length: "short",
      language: "match",
      brandVoice: "",
      instructions: "",
      signature: "",
      examples: [],
      action: "generate",
      currentText: "",
      count: 1,
    });
    expect(prompt).toContain("Telugu script mixed with English words");
    expect(prompt).toContain("preserve that mixed style naturally");
    expect(prompt).toContain("never switch to English");
  });
});

describe("non-template reply openings & validation", () => {
  it("flags tired generic Thank-you reply openers while passing direct human replies", () => {
    const badOpeners = [
      "Thank you for your valuable feedback!",
      "Thank you so much for sharing your experience with us.",
      "We are delighted to hear this!",
      "We appreciate your support and kind words.",
      "We sincerely apologise for any inconvenience caused.",
    ];
    for (const line of badOpeners) {
      expect(hasRepetitiveReplyOpeningCliche(line), `Should flag: ${line}`).toBe(true);
      const q = assessReplyQuality({ reply: line, rating: 5, hasCriticism: false });
      expect(q.warnings).toContain("reply_opening_cliche");
    }
    const direct = "Glad the orthodontics consultation felt calm and clear from the start. Reaching back anytime you have questions about aligners works best.";
    expect(hasRepetitiveReplyOpeningCliche(direct)).toBe(false);
    expect(REPLY_OPENINGS.some((o) => /^open with (?:warm )?thank/i.test(o))).toBe(false);
  });
});

describe("universal multilingual 50-run diversity verification", () => {
  const sampleLanguages = ["English", "Telugu (Roman script)", "Hindi"] as const;

  it("produces valid language-aware instructions across every configured REVIEW_LANGUAGES entry", () => {
    for (const lang of REVIEW_LANGUAGES) {
      const instr = languageInstruction(lang);
      expect(instr.length).toBeGreaterThan(40);
      const prompt = buildReviewPrompt({
        businessName: "Global Care",
        location: "Main Branch",
        businessType: "healthcare_wellness",
        isGenderSpecific: false,
        reviewerGender: "",
        rating: 4,
        serviceName: "Consultation",
        combinedServices: "General Checkup",
        serviceType: "repeat",
        serviceCategory: "General",
        staff: null,
        experience: "Clear explanation and calm waiting room.",
        language: lang,
        tone: "natural",
        length: "medium",
        random: mulberry32(12),
      });
      expect(prompt).toContain(lang);
      expect(prompt).toContain("Do **NOT** automatically begin sentence 1 with");
    }
  });

  it("runs 50 unique generations per representative language with zero consecutive plan repeats", () => {
    for (const [idx, lang] of sampleLanguages.entries()) {
      const rng = mulberry32(100 + idx * 31);
      const seen = new Set<string>();
      let prev = undefined;
      for (let i = 0; i < 50; i++) {
        const plan = pickDiversity(rng, prev, { hasStaff: true, isMultiService: true, hasIssue: i % 5 === 0 });
        if (prev) {
          expect(plan.approach.id).not.toBe(prev.approach.id);
          expect(plan.opening).not.toBe(prev.opening);
          expect(plan.starter).not.toBe(prev.starter);
          expect(plan.closing).not.toBe(prev.closing);
          expect(plan.blend).not.toBe(prev.blend);
        }
        seen.add(`${plan.approach.id}|${plan.opening}|${plan.starter}|${plan.blend}|${plan.closing}|${plan.voice.id}`);
        prev = plan;
      }
      expect(seen.size, `Expected 50 unique plans for ${lang}`).toBe(50);
    }
  });
});
