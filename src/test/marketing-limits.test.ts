import { describe, expect, it } from "vitest";
import { marketingLimitReached, marketingLimitsSchema } from "../lib/marketing-limits";

describe("marketing issuance limits", () => {
  it("zero disables new issuance", () => expect(marketingLimitReached(0, 0)).toBe(true));
  it("blocks at the configured quantity", () => {
    expect(marketingLimitReached(3, 2)).toBe(false);
    expect(marketingLimitReached(3, 3)).toBe(true);
  });
  it("preserves uncapped legacy plans", () => expect(marketingLimitReached(null, 1000)).toBe(false));
  it("refuses negative quantities", () => expect(marketingLimitsSchema.safeParse({ voucher: -1, coupon: null, campaign: null, qr: null, reach: null }).success).toBe(false));
});