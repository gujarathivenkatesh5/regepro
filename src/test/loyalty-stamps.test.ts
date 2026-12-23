import { describe, expect, it } from "vitest";
import { cardCodeFrom, cooldownMinutesLeft, loyaltyErrorMessage, phoneKey, stampResult } from "@/lib/loyalty-stamps";

describe("stamp maths", () => {
  it("completing the card gives one reward and starts again", () => {
    expect(stampResult(7, 1, 8)).toEqual({ stamps: 0, gained: 1 });
  });
  it("partial progress stays on the card", () => {
    expect(stampResult(2, 3, 8)).toEqual({ stamps: 5, gained: 0 });
  });
  it("extra stamps carry over to the next card", () => {
    expect(stampResult(6, 4, 8)).toEqual({ stamps: 2, gained: 1 });
    expect(stampResult(0, 10, 5)).toEqual({ stamps: 0, gained: 2 });
  });
});

describe("waiting time between stamps", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  it("blocks a second stamp inside the waiting time", () => {
    expect(cooldownMinutesLeft("2026-12-12T11:30:00Z", 60, now)).toBe(30);
  });
  it("allows stamping once the waiting time has passed or when there is none", () => {
    expect(cooldownMinutesLeft("2026-12-12T10:59:00Z", 60, now)).toBe(0);
    expect(cooldownMinutesLeft("2026-12-12T11:59:00Z", 0, now)).toBe(0);
    expect(cooldownMinutesLeft(null, 60, now)).toBe(0);
  });
});

describe("customer matching and card codes", () => {
  it("matches a customer by the last 10 digits of the mobile", () => {
    expect(phoneKey("+91 98765 43210")).toBe("9876543210");
    expect(phoneKey("98765")).toBeNull();
  });
  it("reads the code from a scanned card link or a typed code", () => {
    expect(cardCodeFrom("https://reviewgeniepro.in/stamp-card/ab12CD34")).toBe("AB12CD34");
    expect(cardCodeFrom(" ab12cd34 ")).toBe("AB12CD34");
    expect(cardCodeFrom("https://example.com/other")).toBeNull();
  });
  it("turns database refusals into plain messages", () => {
    expect(loyaltyErrorMessage({ message: "too_soon" })).toMatch(/wait/);
  });
});

import { cleanRefCode, referralDecision, referralExpired, referralJoinUrl, stampGridLayout, stampRowSizes } from "@/lib/loyalty-stamps";

describe("share with a friend", () => {
  it("never counts the same mobile number, respects the monthly cap and the on/off switch", () => {
    expect(referralDecision({ enabled: true, sameNumber: false, recentCount: 0, monthlyLimit: 10 })).toBe("pending");
    expect(referralDecision({ enabled: true, sameNumber: true, recentCount: 0, monthlyLimit: 10 })).toBe("same_number");
    expect(referralDecision({ enabled: true, sameNumber: false, recentCount: 10, monthlyLimit: 10 })).toBe("monthly_limit");
    expect(referralDecision({ enabled: false, sameNumber: false, recentCount: 0, monthlyLimit: 10 })).toBe("off");
  });
  it("expires an unrewarded invite after 90 days", () => {
    const now = Date.parse("2026-12-12T00:00:00Z");
    expect(referralExpired("2026-09-12T00:00:00Z", now)).toBe(true);
    expect(referralExpired("2026-11-12T00:00:00Z", now)).toBe(false);
  });
  it("accepts only clean share codes and builds the join link", () => {
    expect(cleanRefCode(" ab12cd3 ")).toBe("AB12CD3");
    expect(cleanRefCode("REF-ABCDEFGH")).toBeUndefined();
    expect(referralJoinUrl("https://reviewgeniepro.in", "p1", "AB12CD3")).toBe("https://reviewgeniepro.in/join/p1?ref=AB12CD3");
  });
});

describe("stamp grid alignment", () => {
  it("aligns exact symmetric rows for common counts and avoids orphan rows", () => {
    expect(stampRowSizes(2)).toEqual([2]);
    expect(stampRowSizes(3)).toEqual([3]);
    expect(stampRowSizes(5)).toEqual([5]);
    expect(stampRowSizes(6)).toEqual([3, 3]);
    expect(stampRowSizes(7)).toEqual([4, 3]);
    expect(stampRowSizes(8)).toEqual([4, 4]);
    expect(stampRowSizes(9)).toEqual([3, 3, 3]);
    expect(stampRowSizes(10)).toEqual([5, 5]);
    expect(stampRowSizes(12)).toEqual([6, 6]);
    expect(stampRowSizes(13)).toEqual([5, 4, 4]);
    expect(stampRowSizes(16)).toEqual([4, 4, 4, 4]);
    expect(stampRowSizes(50)).toEqual([8, 7, 7, 7, 7, 7, 7]);
  });

  it("sums to exact stamp count and keeps row widths balanced for every count 1..50", () => {
    for (let n = 1; n <= 50; n++) {
      const rows = stampRowSizes(n);
      const { columns } = stampGridLayout(n);
      expect(rows.reduce((a, b) => a + b, 0)).toBe(n);
      expect(Math.max(...rows)).toBeLessThanOrEqual(columns);
      expect(Math.max(...rows) - Math.min(...rows)).toBeLessThanOrEqual(1);
    }
  });
});
