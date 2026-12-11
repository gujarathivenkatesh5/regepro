import { describe, expect, it } from "vitest";
import { affiliateLink, affiliateTotals, canRequestPayout, commissionFor } from "@/lib/affiliate-rules";

describe("affiliate rules", () => {
  it("totals commissions by status and computes conversion", () => {
    const t = affiliateTotals(
      [{ amount_paise: 100, status: "pending" }, { amount_paise: 500, status: "approved" }, { amount_paise: 300, status: "paid" }, { amount_paise: 50, status: "rejected" }],
      [{ status: "registered" }, { status: "successful" }], 20,
    );
    expect(t).toMatchObject({ pending: 100, approved: 500, paid: 300, rejected: 50, earned: 900, referrals: 2, converted: 1, conversionRate: 5 });
    expect(affiliateTotals([], [], 0).conversionRate).toBe(0);
  });
  it("payout needs approved account, no open request and the minimum", () => {
    const base = { status: "approved", approvedUnpaidPaise: 60000, minPayoutPaise: 50000, hasOpenRequest: false };
    expect(canRequestPayout(base).ok).toBe(true);
    expect(canRequestPayout({ ...base, status: "suspended" }).ok).toBe(false);
    expect(canRequestPayout({ ...base, hasOpenRequest: true }).ok).toBe(false);
    expect(canRequestPayout({ ...base, approvedUnpaidPaise: 49999 }).ok).toBe(false);
    expect(canRequestPayout({ ...base, approvedUnpaidPaise: 0 }).ok).toBe(false);
  });
  it("commission matches the database formula", () => {
    expect(commissionFor(99900, "percent", 10)).toBe(9990);
    expect(commissionFor(99999, "percent", 15)).toBe(14999);
    expect(commissionFor(99900, "fixed", 250)).toBe(25000);
  });
  it("builds referral links", () => {
    expect(affiliateLink("https://www.reviewgeniepro.in", "AFF-ABCDEFGH")).toBe("https://www.reviewgeniepro.in/?ref=AFF-ABCDEFGH");
  });
});

import { couponPerformance } from "@/lib/affiliate-rules";
describe("couponPerformance", () => {
  it("counts only paid revenue net of refunds and skips reversed redemptions", () => {
    const r = couponPerformance(
      [
        { coupon_id: "c", status: "applied", discount_paise: 1000, payment_id: "p1" },
        { coupon_id: "c", status: "applied", discount_paise: 500, payment_id: "p2" },
        { coupon_id: "c", status: "reversed", discount_paise: 700, payment_id: "p3" },
      ],
      [
        { id: "p1", status: "paid", amount_paise: 10000, refunded_paise: 2000 },
        { id: "p2", status: "failed", amount_paise: 9000, refunded_paise: 0 },
        { id: "p3", status: "paid", amount_paise: 9000, refunded_paise: 0 },
      ],
    );
    expect(r["c"]).toEqual({ redemptions: 2, reversed: 1, discountPaise: 1500, revenuePaise: 8000 });
  });
});
