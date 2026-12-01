import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { REVIEW_LANGUAGES, isMixedLanguage } from "@/lib/review-rules";
import { fill, isTranslatedLang, langFromPath, langPath, placeholders, SITE_LANGS, siteSource, TRANSLATED_LANGS, type SiteBundle } from "@/lib/site-i18n";

const DIR = "src/content/site-i18n";
const src = siteSource();

describe("page languages", () => {
  it("every website language is also an AI review language", () => {
    const native: string[] = REVIEW_LANGUAGES.filter((l) => !isMixedLanguage(l) && l !== "Indian English");
    for (const l of SITE_LANGS) expect(native).toContain(l.name);
  });
  it("prefixes only non-English paths", () => {
    expect(langPath("en", "/products")).toBe("/products");
    expect(langPath("te", "/india/andhra-pradesh")).toBe("/te/india/andhra-pradesh");
    expect(isTranslatedLang("en")).toBe(false);
    expect(isTranslatedLang("xx")).toBe(false);
    expect(langFromPath("/hi/products")).toBe("hi");
    expect(langFromPath("/india/delhi")).toBe("en");
  });
  it("fills placeholders", () => { expect(fill("{name} in {place}", { name: "CRM", place: "Kurnool" })).toBe("CRM in Kurnool"); });
  it("keeps Telugu suffixes readable after a virama", () => {
    expect(fill("{place}లో", { place: "ఆంధ్రప్రదేశ్" })).toBe("ఆంధ్రప్రదేశ్\u200Cలో");
    expect(fill("{place}లో", { place: "కర్నూలు" })).toBe("కర్నూలులో");
  });
});

describe.each(TRANSLATED_LANGS)("%s translation", (code) => {
  const file = `${DIR}/${code}.json`;
  const exists = readdirSync(DIR).includes(`${code}.json`);
  it("exists", () => { expect(exists).toBe(true); });
  if (!exists) return;
  const b = JSON.parse(readFileSync(file, "utf8")) as SiteBundle;
  it("has every page text with the same placeholders", () => {
    for (const [k, v] of Object.entries(src.ui)) {
      const tr = (b.ui as Record<string, string>)[k];
      expect(tr, k).toBeTruthy();
      expect(placeholders(tr!), k).toEqual(placeholders(v));
    }
  });
  it("has every product with the same number of points", () => {
    for (const [slug, c] of Object.entries(src.catalog)) {
      const t = b.catalog[slug];
      expect(t, slug).toBeTruthy();
      expect(t!.features.length, slug).toBe(c.features.length);
      expect(t!.faqs.length, slug).toBe(c.faqs.length);
    }
  });
  it("names every state and city", () => {
    for (const k of Object.keys(src.places)) expect(b.places[k], k).toBeTruthy();
  });
});
