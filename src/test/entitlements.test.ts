import { describe, expect, it } from "vitest";
import { effectiveLimit, extendUntil, featureAllowed, meter, newPlanId, planInForce, type Override } from "@/lib/entitlements";

const now = new Date("2026-11-24T00:00:00Z");
const plan = { features: ["ai", "reviews"], max_staff: 5, max_bookings_month: null };
const ov = (o: Partial<Override>): Override => ({ kind: "limit", key: "staff", value_int: 10, unlimited: false, enabled: null, expires_at: null, ...o });

describe("order access is decided in", () => {
  it("suspended businesses lose every feature, even with an override", () => {
    expect(featureAllowed({ accountStatus: "suspended", platformSwitch: true, overrides: [ov({ kind: "feature", key: "ai", enabled: true })], plan, key: "ai", now })).toBe(false);
  });
  it("platform switch off beats overrides", () => {
    expect(featureAllowed({ accountStatus: "active", platformSwitch: false, overrides: [ov({ kind: "feature", key: "ai", enabled: true })], plan, key: "ai", now })).toBe(false);
  });
  it("admin override beats the plan, until it expires", () => {
    expect(featureAllowed({ accountStatus: "active", platformSwitch: null, overrides: [ov({ kind: "feature", key: "quotes", enabled: true })], plan, key: "quotes", now })).toBe(true);
    expect(featureAllowed({ accountStatus: "active", platformSwitch: null, overrides: [ov({ kind: "feature", key: "quotes", enabled: true, expires_at: "2026-11-01T00:00:00Z" })], plan, key: "quotes", now })).toBe(false);
  });
  it("plan features decide next; a plan without a list includes everything", () => {
    expect(featureAllowed({ accountStatus: "active", platformSwitch: null, overrides: [], plan, key: "ai", now })).toBe(true);
    expect(featureAllowed({ accountStatus: "active", platformSwitch: null, overrides: [], plan: { features: null }, key: "crm", now })).toBe(true);
  });
  it("limits: override (or unlimited) > plan; null means unlimited", () => {
    expect(effectiveLimit({ overrides: [], plan, key: "staff", now })).toBe(5);
    expect(effectiveLimit({ overrides: [ov({})], plan, key: "staff", now })).toBe(10);
    expect(effectiveLimit({ overrides: [ov({ unlimited: true })], plan, key: "staff", now })).toBeNull();
    expect(effectiveLimit({ overrides: [ov({ expires_at: "2026-01-01T00:00:00Z" })], plan, key: "staff", now })).toBe(5);
    expect(effectiveLimit({ overrides: [], plan, key: "bookings_month", now })).toBeNull();
  });
  it("expired plans fall back to trial", () => {
    expect(planInForce({ plan_id: "pro", expires_at: "2026-11-01T00:00:00Z" }, now)).toBe("trial");
    expect(planInForce({ plan_id: "pro", expires_at: null }, now)).toBe("pro");
  });
});

describe("plan helpers", () => {
  it("extends from the current end when it is in the future", () => {
    expect(extendUntil("2026-12-24T00:00:00.000Z", 1, now)).toBe("2027-01-24T00:00:00.000Z");
    expect(extendUntil("2026-01-01T00:00:00.000Z", 12, now)).toBe("2027-11-24T00:00:00.000Z");
  });
  it("plan ids are safe and short", () => { const id = newPlanId("Custom: Raj Sweets Gold!!", "ab12c"); expect(id).toBe("custom_raj_sweets_go_ab12c"); expect(id.length).toBeLessThanOrEqual(30); });
  it("meters", () => { expect(meter(3, 5)).toMatchObject({ left: 2, percent: 60, full: false }); expect(meter(5, 5).full).toBe(true); expect(meter(9, null).limit).toBeNull(); });
});
