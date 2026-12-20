import { describe, expect, it } from "vitest";
import { canScheduleDowngrade, checkoutIdempotencyKey, isActiveSubscription, purchaseEligibility, upgradeCreditPaise, type PlanInfo, type SubscriptionState } from "@/lib/subscription-eligibility";

const now = new Date("2026-06-01T00:00:00Z");
const day = 86_400_000;
const plans: PlanInfo[] = [
  { id: "trial", position: 0, isCustom: false }, { id: "starter", position: 1, isCustom: false },
  { id: "growth", position: 2, isCustom: false }, { id: "pro", position: 3, isCustom: false },
  { id: "enterprise", position: 4, isCustom: false }, { id: "acme-custom", position: 5, isCustom: true },
];
const plan = (id: string) => plans.find((p) => p.id === id);
const active = (planId: string, daysLeft: number | null): SubscriptionState =>
  ({ planId, status: "active", paidUntil: daysLeft === null ? null : new Date(now.getTime() + daysLeft * day), expiresAt: null });

describe("subscription eligibility", () => {
  it("blocks buying the same active plan", () => {
    const r = purchaseEligibility(active("pro", 20), plan("pro"), plans, { now });
    expect(r).toMatchObject({ ok: false, reason: "current_plan", message: "You are already subscribed to this plan" });
  });
  it("allows renewing the same plan in the last 7 days", () => {
    expect(purchaseEligibility(active("pro", 7), plan("pro"), plans, { now })).toEqual({ ok: true, kind: "renewal" });
  });
  it("blocks the same plan when an admin-given plan has no end date", () => {
    expect(purchaseEligibility(active("pro", null), plan("pro"), plans, { now }).ok).toBe(false);
  });
  it("blocks immediate purchase of a lower plan", () => {
    const r = purchaseEligibility(active("pro", 20), plan("starter"), plans, { now });
    expect(r).toMatchObject({ ok: false, reason: "downgrade", message: "Downgrade Not Available for Immediate Purchase" });
  });
  it("blocks a lower plan even inside the renewal window", () => {
    expect(purchaseEligibility(active("pro", 2), plan("growth"), plans, { now }).ok).toBe(false);
  });
  it("allows a higher plan as an upgrade", () => {
    expect(purchaseEligibility(active("starter", 20), plan("pro"), plans, { now })).toEqual({ ok: true, kind: "upgrade" });
  });
  it("treats an expired plan as not active and allows any plan", () => {
    const expired = active("pro", -1);
    expect(isActiveSubscription(expired, now)).toBe(false);
    expect(purchaseEligibility(expired, plan("starter"), plans, { now })).toEqual({ ok: true, kind: "new" });
    expect(purchaseEligibility(expired, plan("pro"), plans, { now })).toEqual({ ok: true, kind: "new" });
  });
  it("treats the free trial as not a paid plan", () => {
    expect(purchaseEligibility(active("trial", null), plan("starter"), plans, { now })).toEqual({ ok: true, kind: "new" });
  });
  it("sends contract plans to Master Admin", () => {
    expect(purchaseEligibility(active("enterprise", 100), plan("pro"), plans, { now })).toMatchObject({ ok: false, reason: "contract" });
    expect(purchaseEligibility(active("acme-custom", 100), plan("pro"), plans, { now })).toMatchObject({ ok: false, reason: "contract" });
  });
  it("allows eligible upgrades and renewals while a downgrade is scheduled", () => {
    expect(purchaseEligibility(active("pro", 3), plan("pro"), plans, { now, scheduledChangeTo: "starter" })).toEqual({ ok: true, kind: "renewal" });
    expect(purchaseEligibility(active("growth", 20), plan("pro"), plans, { now, scheduledChangeTo: "starter" })).toEqual({ ok: true, kind: "upgrade" });
  });
  it("does not widen the renewal window or allow immediate downgrades when a change is scheduled", () => {
    expect(purchaseEligibility(active("pro", 8), plan("pro"), plans, { now, scheduledChangeTo: "starter" })).toMatchObject({ ok: false, reason: "current_plan" });
    expect(purchaseEligibility(active("pro", 3), plan("starter"), plans, { now, scheduledChangeTo: "starter" })).toMatchObject({ ok: false, reason: "downgrade" });
  });
  it("only schedules real downgrades of an active paid plan", () => {
    expect(canScheduleDowngrade(active("pro", 20), plan("starter"), plans, now)).toBe(true);
    expect(canScheduleDowngrade(active("pro", 20), plan("trial"), plans, now)).toBe(false);
    expect(canScheduleDowngrade(active("starter", 20), plan("pro"), plans, now)).toBe(false);
    expect(canScheduleDowngrade(active("pro", -1), plan("starter"), plans, now)).toBe(false);
  });
  it("credits unused whole days of the paid period", () => {
    const start = new Date(now.getTime() - 10 * day), end = new Date(now.getTime() + 20 * day);
    expect(upgradeCreditPaise({ amountPaise: 30000, periodStart: start, periodEnd: end }, now)).toBe(20000);
    expect(upgradeCreditPaise({ amountPaise: 30000, periodStart: start, periodEnd: new Date(now.getTime() - day) }, now)).toBe(0);
    expect(upgradeCreditPaise(null, now)).toBe(0);
  });
  it("gives the same key for the same purchase", () => {
    const a = { businessId: "123456", planId: "pro", months: 1, amountPaise: 199900, walletPaise: 0, couponId: null, kind: "upgrade" as const };
    expect(checkoutIdempotencyKey(a)).toBe(checkoutIdempotencyKey({ ...a }));
    expect(checkoutIdempotencyKey(a)).not.toBe(checkoutIdempotencyKey({ ...a, months: 12 }));
  });
});
