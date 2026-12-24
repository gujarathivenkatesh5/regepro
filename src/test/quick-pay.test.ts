import { describe, expect, it } from "vitest";
import { isPaymentActionNeeded } from "@/components/billing/QuickPayDialog";

const NOW = Date.parse("2026-12-24T12:00:00Z");

describe("isPaymentActionNeeded", () => {
  it("prioritizes pending Razorpay orders over any other status", () => {
    expect(isPaymentActionNeeded({ subscription_status: "active", paid_until: "2027-01-01T00:00:00Z" }, 1, NOW)).toBe("pending_order");
  });

  it("detects expired free trials and keeps active trials quiet", () => {
    expect(isPaymentActionNeeded({ subscription_status: "demo", demo_end_date: "2026-12-23" }, 0, NOW)).toBe("trial_expired");
    expect(isPaymentActionNeeded({ subscription_status: "demo", demo_end_date: "2026-12-25" }, 0, NOW)).toBeNull();
  });

  it("detects expired paid plans and keeps active paid plans quiet", () => {
    expect(isPaymentActionNeeded({ subscription_status: "active", paid_until: "2026-12-01T00:00:00Z" }, 0, NOW)).toBe("plan_expired");
    expect(isPaymentActionNeeded({ subscription_status: "active", paid_until: "2027-01-01T00:00:00Z" }, 0, NOW)).toBeNull();
  });
});
