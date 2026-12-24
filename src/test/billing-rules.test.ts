import { describe, expect, it } from "vitest";
import { extendPaidUntil, isPayablePlan, orderIsPaid, planAmountPaise, planChargePaise, refundableLeft, PAYABLE_PLANS } from "@/lib/billing-rules";

describe("plan payment amounts", () => {
  it("charges ₹499 for one month of Starter when GST is included", () => {
    expect(planAmountPaise("starter", 1, true)).toBe(49900);
  });
  it("charges 12 × ₹999 for a year of Growth", () => {
    expect(planAmountPaise("growth", 12, true)).toBe(1198800);
  });
  it("adds 18% GST when prices exclude it", () => {
    expect(planAmountPaise("starter", 1, false)).toBe(58882);
  });
  it("Professional maps to the stored pro plan", () => {
    expect(PAYABLE_PLANS.professional).toBe("pro");
    expect(planAmountPaise("professional", 1, true)).toBe(199900);
  });
  it("free, agency and custom plans are not payable online", () => {
    expect(isPayablePlan("free")).toBe(false);
    expect(isPayablePlan("agency")).toBe(false);
    expect(isPayablePlan("enterprise")).toBe(false);
  });
});

describe("payment proof and paid period", () => {
  it("only a paid order with the exact stored amount counts", () => {
    expect(orderIsPaid({ status: "paid", amount: 49900, amount_paid: 49900 }, 49900)).toBe(true);
    expect(orderIsPaid({ status: "attempted", amount: 49900, amount_paid: 0 }, 49900)).toBe(false);
    expect(orderIsPaid({ status: "paid", amount: 100, amount_paid: 100 }, 49900)).toBe(false);
  });
  it("extends from the current end date when still active", () => {
    const now = new Date("2026-11-23T00:00:00Z");
    expect(extendPaidUntil(new Date("2026-12-10T00:00:00Z"), 1, now).toISOString()).toBe("2027-01-10T00:00:00.000Z");
  });
  it("starts from today when the paid period already ended", () => {
    const now = new Date("2026-11-23T00:00:00Z");
    expect(extendPaidUntil(new Date("2026-10-01T00:00:00Z"), 12, now).toISOString()).toBe("2027-11-23T00:00:00.000Z");
  });
});

import { renewalsDue } from "@/lib/billing-rules";
describe("renewals due", () => {
  it("lists businesses ending within the window, soonest first", () => {
    const now = new Date("2026-11-24T00:00:00Z");
    const r = renewalsDue([
      { id: "1", name: "A", paid_until: "2026-12-20T00:00:00Z" },
      { id: "2", name: "B", paid_until: "2026-11-30T00:00:00Z" },
      { id: "3", name: "C", paid_until: null },
      { id: "4", name: "D", paid_until: "2026-11-20T00:00:00Z" },
    ], 15, now);
    expect(r.map((x) => x.id)).toEqual(["4", "2"]);
    expect(r[1]?.daysLeft).toBe(6);
  });
});

describe("razorpay webhook signature", () => {
  it("accepts only the HMAC of the exact body with the secret", async () => {
    const { verifyRazorpaySignature } = await import("@/lib/billing-rules");
    const { createHmac } = await import("node:crypto");
    const body = '{"event":"order.paid"}';
    const sig = createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(await verifyRazorpaySignature(body, sig, "s3cret")).toBe(true);
    expect(await verifyRazorpaySignature(body + " ", sig, "s3cret")).toBe(false);
    expect(await verifyRazorpaySignature(body, sig, "other")).toBe(false);
    expect(await verifyRazorpaySignature(body, "", "s3cret")).toBe(false);
  });
  it("fails closed until a signing secret is configured", async () => {
    const { razorpayWebhookDecision } = await import("@/lib/billing-rules");
    expect(razorpayWebhookDecision(undefined, true)).toBe("missing_secret");
    expect(razorpayWebhookDecision("s3cret", false)).toBe("invalid_signature");
    expect(razorpayWebhookDecision("s3cret", true)).toBe("accept");
  });
});

describe("database plan prices", () => {
  it("Professional ₹1999/month and ₹23988/year from the plan list", () => {
    expect(planChargePaise({ monthly_price: 1999, annual_price: 23988 }, 1)).toBe(199900);
    expect(planChargePaise({ monthly_price: 1999, annual_price: 23988 }, 12)).toBe(2398800);
  });
  it("yearly falls back to 12 × monthly when annual_price is null or 0; archived or free plans can't be paid", () => {
    expect(planChargePaise({ monthly_price: 499, annual_price: null }, 12)).toBe(598800);
    expect(planChargePaise({ monthly_price: 499, annual_price: 0 }, 12)).toBe(598800);
    expect(() => planChargePaise({ monthly_price: 499, annual_price: 5988, status: "archived" }, 1)).toThrow();
    expect(() => planChargePaise({ monthly_price: 0, annual_price: 0 }, 1)).toThrow();
    expect(() => planChargePaise({ monthly_price: 0, annual_price: 0 }, 12)).toThrow();
  });
  it("supports an annual-only plan without allowing a monthly charge", () => {
    expect(planChargePaise({ monthly_price: null, annual_price: 4999 }, 12)).toBe(499900);
    expect(() => planChargePaise({ monthly_price: null, annual_price: 4999 }, 1)).toThrow();
  });
  it("never refunds more than was paid", () => { expect(refundableLeft(49900, 20000)).toBe(29900); expect(refundableLeft(49900, 60000)).toBe(0); });
});
