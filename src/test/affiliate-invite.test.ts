import { describe, expect, it } from "vitest";
import { safeAffiliateRedirect } from "@/lib/affiliate-invite";

describe("affiliate invitation return address", () => {
  it("keeps the platform's own addresses and always lands on the affiliate page", () => {
    expect(safeAffiliateRedirect("https://www.reviewgeniepro.in/affiliate")).toBe("https://www.reviewgeniepro.in/affiliate");
    expect(safeAffiliateRedirect("https://reviewgeniepro.in/anything?x=1")).toBe("https://reviewgeniepro.in/affiliate");
  });
  it("never sends an invitee to another website or removed legacy domain", () => {
    for (const bad of ["https://evil.example/affiliate", "https://reviewgeniepro.in.evil.example/", "http://reviewgeniepro.in/affiliate", "https://user@reviewgeniepro.in/", "https://other.lovable.app/affiliate", "https://reviewgeniepro.app/affiliate", "https://www.reviewgeniepro.app/affiliate", "not a url"]) {
      expect(safeAffiliateRedirect(bad)).toMatch(/^https:\/\/(www\.)?reviewgeniepro\.in\/affiliate$/);
    }
  });
});
