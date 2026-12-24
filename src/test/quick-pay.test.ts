import { describe, expect, it } from "vitest";
import { filterActionablePendingPayments, isPaymentActionNeeded } from "@/components/billing/QuickPayDialog";

const NOW = Date.parse("2026-12-24T12:00:00Z");

describe("isPaymentActionNeeded", () => {
  it("prioritizes actionable pending Razorpay orders", () => {
    expect(isPaymentActionNeeded({ subscription_status: "active", paid_until: "2027-01-01T00:00:00Z" }, 1, NOW)).toBe("pending_order");
  });

  it("never triggers payment alerts on an active paid plan with no actionable pending orders", () => {
    expect(isPaymentActionNeeded({ subscription_status: "active", paid_until: "2027-01-01T00:00:00Z" }, 0, NOW)).toBeNull();
    expect(isPaymentActionNeeded({ subscription_status: "active", paid_until: null }, 0, NOW)).toBeNull();
  });

  it("detects expired free trials and keeps active trials quiet", () => {
    expect(isPaymentActionNeeded({ subscription_status: "demo", demo_end_date: "2026-12-23" }, 0, NOW)).toBe("trial_expired");
    expect(isPaymentActionNeeded({ subscription_status: "demo", demo_end_date: "2026-12-25" }, 0, NOW)).toBeNull();
  });

  it("detects expired paid plans", () => {
    expect(isPaymentActionNeeded({ subscription_status: "active", paid_until: "2026-12-01T00:00:00Z" }, 0, NOW)).toBe("plan_expired");
  });
});

describe("filterActionablePendingPayments", () => {
  const recent = "2026-12-24T11:00:00Z";
  const stale = "2026-12-20T11:00:00Z";

  it("hides abandoned orders older than 24h and orders superseded by a paid payment", () => {
    const out = filterActionablePendingPayments(
      { subscription_status: "demo", paid_until: null },
      [
        { id: "old", plan_id: "starter", months: 1, amount_paise: 49900, status: "pending", change_kind: "new", created_at: stale },
        { id: "superseded", plan_id: "growth", months: 1, amount_paise: 99900, status: "pending", change_kind: "new", created_at: "2026-12-24T09:00:00Z" },
      ],
      Date.parse("2026-12-24T10:00:00Z"),
      NOW,
    );
    expect(out).toEqual([]);
  });

  it("suppresses new-plan pending alerts on active paid plans but keeps recent upgrades", () => {
    const out = filterActionablePendingPayments(
      { subscription_status: "active", paid_until: "2027-01-24T00:00:00Z" },
      [
        { id: "dup-new", plan_id: "starter", months: 1, amount_paise: 49900, status: "pending", change_kind: "new", created_at: recent },
        { id: "renewal-early", plan_id: "starter", months: 1, amount_paise: 49900, status: "pending", change_kind: "renewal", created_at: recent },
        { id: "real-upgrade", plan_id: "growth", months: 1, amount_paise: 50000, status: "pending", change_kind: "upgrade", created_at: recent },
      ],
      null,
      NOW,
    );
    expect(out.map((r) => r.id)).toEqual(["real-upgrade"]);
  });

  it("shows recent renewal pending orders inside the 7-day window", () => {
    const out = filterActionablePendingPayments(
      { subscription_status: "active", paid_until: "2026-12-28T00:00:00Z" },
      [
        { id: "renewal-due", plan_id: "starter", months: 1, amount_paise: 49900, status: "pending", change_kind: "renewal", created_at: recent },
      ],
      null,
      NOW,
    );
    expect(out.map((r) => r.id)).toEqual(["renewal-due"]);
  });
});
