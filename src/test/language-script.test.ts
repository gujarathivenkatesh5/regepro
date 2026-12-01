import { describe, expect, it } from "vitest";
import { enforceScript, languageLabel, languageMode, transliterateToLatin } from "@/lib/language-script";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";

const NATIVE_CHARS = /[\u0900-\u0D7F]/;

describe("language labels", () => {
  it("shows every language name in English letters", () => {
    for (const id of REVIEW_LANGUAGES) expect(NATIVE_CHARS.test(languageLabel(id))).toBe(false);
  });
  it("names the transliteration modes as the brief asks", () => {
    expect(languageLabel("Telugu (Roman script)")).toBe("Tenglish (Telugu in English Letters)");
    expect(languageLabel("Hindi (Roman script)")).toBe("Hinglish (Hindi in English Letters)");
    expect(languageLabel("Tamil (Roman script)")).toBe("Tanglish (Tamil in English Letters)");
    expect(languageLabel("Kannada (Roman script)")).toBe("Kanglish (Kannada in English Letters)");
    expect(languageLabel("Malayalam (Roman script)")).toBe("Manglish (Malayalam in English Letters)");
    expect(languageLabel("Telugu")).toBe("Telugu");
  });
  it("keeps existing stored IDs", () => {
    for (const id of ["English", "Telugu", "Hinglish (Hindi + English)", "Telugu + English", "Telugu (Roman script)"]) {
      expect(REVIEW_LANGUAGES).toContain(id);
    }
  });
});

describe("script rules", () => {
  it("Roman modes never keep native letters", () => {
    const r = enforceScript("Chala manchi service ఉంది. Staff చాలా friendly ga మాట్లాడారు.", "Telugu (Roman script)");
    expect(NATIVE_CHARS.test(r.text)).toBe(false);
    expect(r.text).toContain("service undi");
    expect(r.problem).toBeNull();
  });
  it("transliterates common words casually", () => {
    expect(transliterateToLatin("చాలా మంచి")).toBe("chala manchi");
    expect(transliterateToLatin("बहुत")).toBe("bahut");
  });
  it("leaves a clean Roman draft untouched", () => {
    const text = "Chala manchi service andi. Definitely recommend chestanu.";
    expect(enforceScript(text, "Telugu (Roman script)")).toEqual({ text, changed: false, problem: null });
  });
  it("native Telugu keeps Telugu script and moves stray Devanagari letters into it", () => {
    const r = enforceScript("సేవ చాలా బాగుంది क", "Telugu");
    expect(/[\u0900-\u097F]/.test(r.text)).toBe(false);
    expect(r.problem).toBeNull();
  });
  it("flags a native-language draft written in English letters", () => {
    expect(enforceScript("Seva chala bagundi", "Telugu").problem).not.toBeNull();
    expect(enforceScript("Service bahut achhi thi", "Hindi").problem).not.toBeNull();
  });
  it("Hindi stays Devanagari", () => {
    expect(enforceScript("सेवा बहुत अच्छी थी", "Hindi").problem).toBeNull();
  });
  it("classifies modes", () => {
    expect(languageMode("Telugu")).toBe("native");
    expect(languageMode("Telugu (Roman script)")).toBe("roman");
    expect(languageMode("Telugu + English")).toBe("mixed");
    expect(languageMode("English")).toBe("english");
  });
});
