import { describe, expect, it } from "vitest";
import { buildBiCsv, evaluateAdminAlerts, pctDelta, scoreBusinessHealth } from "@/lib/admin-bi";

describe("Master Admin BI rules", () => {
  it("scores healthy active business above healthy threshold", () => {
    const res = scoreBusinessHealth({
      accountStatus: "active",
      subscriptionStatus: "active",
      setupCompleted: true,
      hasLocation: true,
      daysSinceActivity: 2,
      failedPayments: 0,
      pendingPayments: 0,
      aiCalls30d: 12,
    });
    expect(res.score).toBe(100);
    expect(res.band).toBe("healthy");
  });

  it("marks suspended business as inactive with score 0", () => {
    const res = scoreBusinessHealth({
      accountStatus: "suspended",
      subscriptionStatus: "active",
      setupCompleted: true,
      hasLocation: true,
      daysSinceActivity: 0,
      failedPayments: 0,
      pendingPayments: 0,
      aiCalls30d: 10,
    });
    expect(res.score).toBe(0);
    expect(res.band).toBe("inactive");
  });

  it("evaluates alerts against configurable thresholds", () => {
    const alerts = evaluateAdminAlerts({
      failedPayments: 2,
      pendingApprovals: 1,
      expiringSubscriptions: 0,
      aiErrorRatePct: 25,
      inactiveBusinesses: 0,
    });
    expect(alerts.map((a) => a.id)).toEqual(["failed-payments", "pending-approvals", "ai-errors"]);
  });

  it("computes percentage deltas and safe CSV", () => {
    expect(pctDelta(150, 100)).toEqual({ pct: 50, direction: "up" });
    expect(pctDelta(50, 100)).toEqual({ pct: -50, direction: "down" });
    expect(buildBiCsv(["Name", "Rev"], [['Cafe "A"', 500]])).toBe('"Name","Rev"\n"Cafe ""A""","500"');
  });
});