import { describe, expect, it } from "vitest";
import { queryKeysForScope } from "@/lib/config-sync";
import { buildResponsePrompt } from "@/lib/growth-prompts";
import { languageInstruction } from "@/lib/language-script";
import {
  buildSafeReplyTelemetry,
  classifySafeErrorKind,
  resolveEffectiveReplyLanguage,
} from "@/lib/reply-integration";
import { evaluateDraftUniqueness, hasRepetitiveOpeningCliche, pickDiversity } from "@/lib/review-diversity";
import {
  findRelatedAddOnServices,
  resolveDynamicAspects,
  reviewPageUiCopy,
} from "@/lib/review-page-config";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { REVIEW_LANGUAGES, type ServiceItem } from "@/lib/review-rules";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const makeSvc = (id: string, name: string, sub_services: string[] = []): ServiceItem => ({
  id,
  emoji: "",
  name,
  description: "",
  service_type: "one-time",
  service_category: "General",
  sub_services,
});

describe("reply-integration surrounding layer", () => {
  it("resolves 'match' to detected canonical language across all supported scripts", () => {
    const samples: Array<[string, string]> = [
      ["Clear communication and punctual delivery.", "English"],
      ["సేవ చాలా బాగుంది మరియు సమయానికి పూర్తయింది", "Telugu"],
      ["सेवा बहुत अच्छी थी और समय पर काम हुआ", "Hindi"],
      ["சேவை மிகவும் நன்றாக இருந்தது", "Tamil"],
      ["ಸೇವೆ ತುಂಬಾ ಚೆನ್ನಾಗಿತ್ತು", "Kannada"],
      ["സേവനം വളരെ നന്നായിരുന്നു", "Malayalam"],
      ["পরিষেবা খুব ভালো ছিল", "Bengali"],
      ["સેવા ખૂબ સારી હતી", "Gujarati"],
      ["ਸੇਵਾ ਬਹੁਤ ਵਧੀਆ ਸੀ", "Punjabi"],
      ["ସେବା ବହୁତ ଭଲ ଥିଲା", "Odia"],
      ["سروس بہت اچھی تھی", "Urdu"],
    ];
    for (const [text, expected] of samples) {
      expect(resolveEffectiveReplyLanguage("match", text), text).toBe(expected);
    }
    // Explicit selections are preserved untouched.
    expect(resolveEffectiveReplyLanguage("Hinglish (Hindi + English)", "Good service")).toBe(
      "Hinglish (Hindi + English)",
    );
    expect(resolveEffectiveReplyLanguage("Telugu (Roman script)", "సేవ బాగుంది")).toBe(
      "Telugu (Roman script)",
    );
  });

  it("classifies coarse error categories without leaking sensitive text or secrets", () => {
    expect(classifySafeErrorKind(new Error("Request timed out after 30s"))).toBe("timeout");
    expect(classifySafeErrorKind(new Error("Rate limit 429 exceeded"))).toBe("rate_limit");
    expect(classifySafeErrorKind(new Error("Blocked content safety check"))).toBe("safety");
    expect(classifySafeErrorKind(new Error("401 unauthorized token"))).toBe("auth");
    expect(classifySafeErrorKind(new Error("The reply must be between 1 and 4,000 characters"))).toBe("validation");
    expect(classifySafeErrorKind(new Error("AI gateway 503 temporarily unavailable"))).toBe("provider");

    const telemetry = buildSafeReplyTelemetry({
      channel: "reply_stream",
      primaryType: "mixed",
      requestedLanguage: "match",
      resolvedLanguage: "Telugu",
      score: 82,
      warnings: ["reply_opening_cliche"],
      latencyMs: 412.7,
    });
    expect(telemetry).toEqual({
      channel: "reply_stream",
      primaryType: "mixed",
      requestedLanguage: "match",
      resolvedLanguage: "Telugu",
      score: 82,
      warningCount: 1,
      warnings: ["reply_opening_cliche"],
      latencyMs: 413,
    });
    // Ensure telemetry has no unexpected keys that could hold review text or PII.
    expect(Object.keys(telemetry).sort()).toEqual([
      "channel",
      "latencyMs",
      "primaryType",
      "requestedLanguage",
      "resolvedLanguage",
      "score",
      "warningCount",
      "warnings",
    ]);
  });
});

describe("universal multilingual language & UI copy coverage (all 27 REVIEW_LANGUAGES)", () => {
  it("provides complete non-empty UI copy and generation instructions for every configured language", () => {
    for (const lang of REVIEW_LANGUAGES) {
      const ui = reviewPageUiCopy(lang);
      expect(ui.writerTitle.trim().length, `${lang}.writerTitle`).toBeGreaterThan(0);
      expect(ui.writerSubtitle.trim().length, `${lang}.writerSubtitle`).toBeGreaterThan(0);
      expect(ui.servicesPrompt.trim().length, `${lang}.servicesPrompt`).toBeGreaterThan(0);
      expect(ui.writeButton.trim().length, `${lang}.writeButton`).toBeGreaterThan(0);
      expect(languageInstruction(lang).length, `${lang}.instruction`).toBeGreaterThan(40);
    }
  });

  it("builds positive, neutral, negative, and mixed reply prompts across all 27 languages", () => {
    const scenarios = [
      { rating: 5, text: "Punctual team, neat finish, and clear updates throughout." },
      { rating: 3, text: "Service was fine overall, though waiting took longer than expected." },
      { rating: 1, text: "Order arrived late and billing took too long with no update." },
      { rating: 4, text: "Friendly staff and good quality, but parking was difficult." },
    ];
    for (const lang of REVIEW_LANGUAGES) {
      for (const s of scenarios) {
        const prompt = buildResponsePrompt({
          businessName: "Unity Services",
          businessCategory: "Professional Services",
          businessType: "professional_services",
          location: "Main Branch",
          services: ["Consultation"],
          reviewerName: "",
          rating: s.rating,
          reviewText: s.text,
          staff: null,
          tone: "professional",
          length: "short",
          language: lang,
          brandVoice: "",
          instructions: "",
          signature: "",
          examples: [],
          action: "generate",
          currentText: "",
          count: 1,
        });
        expect(prompt, `${lang} (${s.rating}★)`).toContain(languageInstruction(lang));
        expect(prompt.toLowerCase(), `${lang} (${s.rating}★) anti-fabrication`).toMatch(/never invent|do not invent/);
      }
    }
  });
});

describe("universal business category relevance & isolation", () => {
  it("handles photography with and without albums across wedding and non-wedding shoots", () => {
    const withAlbum = [
      makeSvc("w1", "Wedding Photography", ["Candid Photography"]),
      makeSvc("b1", "Birthday Photography", ["Event Coverage"]),
      makeSvc("a1", "Album Design & Printing"),
    ];
    expect(findRelatedAddOnServices(withAlbum, ["w1"]).map((s) => s.name)).toContain("Album Design & Printing");
    expect(findRelatedAddOnServices(withAlbum, ["b1"]).map((s) => s.name)).toContain("Album Design & Printing");

    const withoutAlbum = [
      makeSvc("w1", "Wedding Photography"),
      makeSvc("p1", "Portrait Shoot"),
    ];
    expect(findRelatedAddOnServices(withoutAlbum, ["w1"]).some((s) => /album/i.test(s.name))).toBe(false);
    expect(findRelatedAddOnServices(withoutAlbum, ["p1"]).some((s) => /album/i.test(s.name))).toBe(false);
  });

  it("keeps dynamic aspects industry-relevant across core categories with zero unrelated leaks", () => {
    const cases: Array<{ businessType: string; serviceName: string; mustMatch: RegExp; mustNotMatch: RegExp }> = [
      { businessType: "food_beverage", serviceName: "Cafe & Bakery", mustMatch: /taste|fresh|food|clean|ambience/i, mustNotMatch: /album|orthodont|diagnosis/i },
      { businessType: "healthcare_wellness", serviceName: "Dental Clinic", mustMatch: /explanation|appointment|clean|wait|care/i, mustNotMatch: /album|biryani|diagnosis|prescription/i },
      { businessType: "retail_ecommerce", serviceName: "Jewellery Showroom", mustMatch: /quality|selection|pricing|staff|billing|delivery/i, mustNotMatch: /album|prescription/i },
      { businessType: "education_training", serviceName: "Coaching Institute", mustMatch: /teach|faculty|support|communicat|learning/i, mustNotMatch: /album|room service/i },
      { businessType: "hospitality_travel", serviceName: "Boutique Hotel", mustMatch: /room|clean|check-in|hospitality|service/i, mustNotMatch: /album|prescription/i },
      { businessType: "beauty_personal_care", serviceName: "Hair Salon", mustMatch: /hygiene|stylist|result|service|clean|appointment/i, mustNotMatch: /album|diagnosis/i },
      { businessType: "automotive", serviceName: "Car Service Center", mustMatch: /repair|delivery|timely|communicat|service|quality|work/i, mustNotMatch: /album|prescription/i },
      { businessType: "professional_services", serviceName: "CA & Tax Advisory", mustMatch: /communicat|timely|transparent|support|clarity|professional/i, mustNotMatch: /album|dish/i },
    ];
    for (const c of cases) {
      const aspects = resolveDynamicAspects({
        businessType: c.businessType,
        selectedServices: [makeSvc("s", c.serviceName)],
      });
      const combined = aspects.map((a) => a.label).join(" | ");
      expect(combined, c.businessType).toMatch(c.mustMatch);
      expect(combined, `${c.businessType} must not leak`).not.toMatch(c.mustNotMatch);
    }
  });

  it("ensures all business prompts stay free of unrelated category terms", () => {
    const foodPrompt = buildReviewPrompt({
      businessName: "Corner Cafe",
      location: "City Center",
      businessType: "food_beverage",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Dine-In",
      combinedServices: "Filter Coffee, Masala Dosa",
      serviceType: "repeat",
      serviceCategory: "Veg",
      staff: null,
      experience: "Freshly made and quick table service.",
      language: "English",
      tone: "natural",
      length: "short",
      random: mulberry32(42),
    });
    expect(foodPrompt).toContain("Filter Coffee, Masala Dosa");
    expect(foodPrompt).not.toMatch(/wedding album|orthodont/i);
  });
});

describe("50-run review diversity & config synchronization invariants", () => {
  it("produces 50 distinct composition plans with zero consecutive repeats on identical input", () => {
    const rng = mulberry32(2026);
    const signatures = new Set<string>();
    let prev = undefined;
    for (let i = 0; i < 50; i++) {
      const plan = pickDiversity(rng, prev, { hasStaff: false, isMultiService: true, hasIssue: false });
      if (prev) {
        expect(plan.opening).not.toBe(prev.opening);
        expect(plan.starter).not.toBe(prev.starter);
        expect(plan.closing).not.toBe(prev.closing);
      }
      signatures.add(`${plan.approach.id}|${plan.opening}|${plan.starter}|${plan.blend}|${plan.closing}`);
      prev = plan;
    }
    expect(signatures.size).toBe(50);

    // Flags repetitive pronoun openers deterministically.
    const clicheDraft = "My experience with the team was very smooth and clear from start to finish.";
    expect(hasRepetitiveOpeningCliche(clicheDraft)).toBe(true);
    const report = evaluateDraftUniqueness(
      clicheDraft,
      ["Service felt organized and every update arrived on schedule."],
    );
    expect(report.reasons.length).toBeGreaterThan(0);
  });

  it("invalidates public-review-config across every Review-Page-relevant mutation scope", () => {
    const scopes = [
      "setup",
      "profile",
      "services",
      "team",
      "locations",
      "checklist",
      "journey",
      "platforms",
      "ai_settings",
      "settings",
      "all",
    ] as const;
    for (const scope of scopes) {
      const keys = queryKeysForScope("BIZ-TEST", scope).map((k) => JSON.stringify(k));
      expect(keys, scope).toContain(JSON.stringify(["public-review-config", "BIZ-TEST"]));
    }
  });
});
