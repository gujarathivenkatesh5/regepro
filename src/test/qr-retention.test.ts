import { describe, expect, it } from "vitest";
import { canRestore, daysLeft, purgeEligible, recoveryEndsAt } from "@/lib/qr-retention";

const deleted = "2026-01-01T00:00:00Z";
describe("deleted review QR retention", () => {
  it("defaults to a 90-day recovery period", () => {
    expect(recoveryEndsAt(deleted, null).toISOString()).toBe("2026-04-01T00:00:00.000Z");
  });
  it("is not eligible for permanent deletion during the 90 days", () => {
    expect(purgeEligible(deleted, null, new Date("2026-03-31T23:59:00Z"))).toBe(false);
  });
  it("becomes eligible once the 90 days end", () => {
    expect(purgeEligible(deleted, null, new Date("2026-04-01T00:00:00Z"))).toBe(true);
  });
  it("uses the saved recovery date when present", () => {
    expect(purgeEligible(deleted, "2026-01-10T00:00:00Z", new Date("2026-01-11T00:00:00Z"))).toBe(true);
  });
  it("lets owners restore only during the recovery period, the main admin always", () => {
    const after = new Date("2026-05-01T00:00:00Z");
    expect(canRestore(deleted, null, false, after)).toBe(false);
    expect(canRestore(deleted, null, true, after)).toBe(true);
    expect(canRestore(deleted, null, false, new Date("2026-02-01T00:00:00Z"))).toBe(true);
  });
  it("counts days left", () => {
    expect(daysLeft(deleted, null, new Date("2026-03-30T00:00:00Z"))).toBe(2);
  });
});
