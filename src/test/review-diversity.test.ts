import { describe, expect, it } from "vitest";
import { shingleSimilarity } from "@/lib/review-diversity";

describe("Unicode-safe review similarity", () => {
  it("normalizes canonically equivalent accents", () => {
    expect(shingleSimilarity("naïve review service", "nai\u0308ve review service", 1)).toBe(1);
  });

  it("preserves Indic combining marks when comparing words", () => {
    expect(shingleSimilarity("कि यह सेवा बहुत अच्छी थी", "के यह सेवा बहुत अच्छी थी", 2)).toBeLessThan(1);
  });
});