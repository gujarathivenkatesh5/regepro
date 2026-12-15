import { describe, expect, it } from "vitest";
import { revealsPrivateGuidance } from "@/lib/review-safety";
import { isTrustedReviewHost } from "@/lib/review-platforms";

describe("private guidance leak check", () => {
  it("flags six copied words", () => expect(revealsPrivateGuidance("Great food. always mention our weekend family brunch offer here", "Always mention our weekend family brunch offer")).toBe(true));
  it("allows unrelated text", () => expect(revealsPrivateGuidance("Lovely brunch with family", "Always mention our weekend family brunch offer")).toBe(false));
});

describe("review destination hosts", () => {
  it("trusts known platforms and own site", () => {
    expect(isTrustedReviewHost("search.google.com")).toBe(true);
    expect(isTrustedReviewHost("shop.example.in", "https://www.example.in")).toBe(true);
  });
  it("does not trust other sites", () => expect(isTrustedReviewHost("evil-google.com", "example.in")).toBe(false));
});
