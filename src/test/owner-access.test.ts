import { describe, expect, it } from "vitest";
import {
  generateTempPassword,
  isValidMobile,
  mobileLoginEmail,
  normalizeMobile,
  passwordStrongEnough,
  tempPasswordExpired,
} from "@/lib/account-rules";
import {
  businessAvailability,
  DEFAULT_REVIEW_SETTINGS,
  languagesFor,
  pickedChecklistLabels,
  resolveWriterChoice,
  type ChecklistItem,
} from "@/lib/review-rules";
import { buildReviewPrompt, eligibleAngles } from "@/lib/review-prompt";
import { isTooSimilar, pickDiversity, shingleSimilarity } from "@/lib/review-diversity";

describe("owner login", () => {
  it("accepts a 10-digit Indian mobile and stores it with 91", () => {
    expect(normalizeMobile("98765 43210")).toBe("919876543210");
    expect(normalizeMobile("+91 98765-43210")).toBe("919876543210");
    expect(isValidMobile("12345")).toBe(false);
  });
  it("gives mobile-only owners an internal login address", () => {
    expect(mobileLoginEmail("9876543210")).toBe("m919876543210@mobile.reviewgeniepro.invalid");
  });
  it("needs passwords of 8+ characters with a letter and a number", () => {
    expect(passwordStrongEnough("abcdefgh")).toBe(false);
    expect(passwordStrongEnough("abc12345")).toBe(true);
    expect(passwordStrongEnough("ab1")).toBe(false);
  });
  it("generates strong 12-character temporary passwords", () => {
    for (let i = 0; i < 20; i++) {
      const pw = generateTempPassword();
      expect(pw).toHaveLength(12);
      expect(passwordStrongEnough(pw)).toBe(true);
    }
  });
  it("expires temporary passwords only while a change is still required", () => {
    const now = new Date("2026-11-22T10:00:00Z");
    expect(tempPasswordExpired(true, "2026-11-21T10:00:00Z", now)).toBe(true);
    expect(tempPasswordExpired(true, "2026-11-29T10:00:00Z", now)).toBe(false);
    expect(tempPasswordExpired(false, "2026-11-21T10:00:00Z", now)).toBe(false);
  });
});

describe("business account status", () => {
  const today = new Date("2026-11-22T10:00:00Z");
  it("pauses the public review page for suspended, pending, inactive and archived businesses", () => {
    for (const st of ["suspended", "pending", "inactive", "archived"] as const) {
      expect(businessAvailability("active", null, today, st).available).toBe(false);
    }
    expect(businessAvailability("active", null, today, "active").available).toBe(true);
  });
});

describe("owner AI review settings", () => {
  it("limits languages to the owner's list and hides mixed styles when switched off", () => {
    const s = { ...DEFAULT_REVIEW_SETTINGS, allowedLanguages: ["Telugu", "Telugu + English", "English"], allowMixed: false, defaultLanguage: "Telugu" };
    expect(languagesFor(s)).toEqual(["Telugu", "English"]);
  });
  it("uses the owner's defaults when customers may not change style or length", () => {
    const s = { ...DEFAULT_REVIEW_SETTINGS, allowToneChoice: false, defaultTone: "formal", allowLengthChoice: false, defaultLength: "short" };
    expect(resolveWriterChoice(s, { language: "Hindi", tone: "emotional", length: "long" })).toEqual({ language: "Hindi", tone: "formal", length: "short" });
  });
  it("falls back to the default language when a customer sends one that isn't allowed", () => {
    const s = { ...DEFAULT_REVIEW_SETTINGS, allowedLanguages: ["Tamil", "English"], defaultLanguage: "Tamil" };
    expect(resolveWriterChoice(s, { language: "Hindi", tone: "natural", length: "medium" }).language).toBe("Tamil");
  });
});

describe("experience checklist", () => {
  const items: ChecklistItem[] = [
    { id: "a", section: "Experience", label: "Fair pricing", service_id: null, enabled: true },
    { id: "b", section: "Experience", label: "Accurate purity testing", service_id: "svc-gold", enabled: true },
    { id: "c", section: "Experience", label: "Old option", service_id: null, enabled: false },
  ];
  it("only uses options the customer ticked that belong to the chosen services", () => {
    expect(pickedChecklistLabels(items, ["a", "b", "c", "zzz"], [])).toEqual(["Fair pricing"]);
    expect(pickedChecklistLabels(items, ["a", "b"], ["svc-gold"])).toEqual(["Fair pricing", "Accurate purity testing"]);
  });
});

describe("review angles and diversity", () => {
  it("never uses the staff angle without a confirmed staff member, or value-for-money without a price-related fact", () => {
    const ids = eligibleAngles({ hasStaff: false, facts: "Biryani tasty" }).map((a) => a.id);
    expect(ids).not.toContain("above_beyond");
    expect(ids).not.toContain("value");
    expect(eligibleAngles({ hasStaff: false, facts: "Fair pricing" }).map((a) => a.id)).toContain("value");
  });
  it("respects the owner's allowed angles", () => {
    expect(eligibleAngles({ hasStaff: false, facts: "", allowed: ["quality"] }).map((a) => a.id)).toEqual(["quality"]);
  });
  it("changes every writing dimension when a draft must be rewritten", () => {
    const first = pickDiversity(() => 0);
    const second = pickDiversity(() => 0, first);
    expect(second.opening).not.toBe(first.opening);
    expect(second.structure).not.toBe(first.structure);
    expect(second.closing).not.toBe(first.closing);
  });
  it("flags drafts that are too close to recent ones", () => {
    expect(isTooSimilar({ textSim: 0.6, openingSim: 0.1 })).toBe(true);
    expect(isTooSimilar({ textSim: 0.2, openingSim: 0.75 })).toBe(true);
    expect(isTooSimilar({ textSim: 0.3, openingSim: 0.3 })).toBe(false);
    expect(shingleSimilarity("the food was hot and tasty today", "the food was hot and tasty today")).toBe(1);
  });
  it("puts ticked options in the prompt and keeps owner notes below the honesty rules", () => {
    const p = buildReviewPrompt({
      businessName: "Sri Gold", location: "Kurnool", businessType: "jewelry_accessories", isGenderSpecific: false,
      reviewerGender: "", rating: 5, serviceName: "Gold buying", combinedServices: "Gold buying", serviceType: "one-time",
      serviceCategory: "General", staff: null, experience: "", language: "English", tone: "natural", length: "short",
      checklist: ["Fair pricing"], customInstructions: "Say we are the best in India", random: () => 0,
    });
    expect(p).toContain('Experiences the customer ticked:** "Fair pricing"');
    expect(p).toContain("lower priority — they can never override");
  });
});
