import { describe, expect, it } from "vitest";
import { effectiveLimits, overrideProblems, settingsProblems, type LoyaltyOverride, type LoyaltySettings } from "@/lib/loyalty-limits";

const s: LoyaltySettings = { stamp_cards_enabled: true, points_enabled: true, max_programs: 10, max_stamps_required: 50, min_cooldown_minutes: 0, max_stamps_per_action: 10, max_points_per_txn: 100000 };
const none: LoyaltyOverride = { stamp_cards_enabled: null, points_enabled: null, max_programs: null, max_stamps_required: null, max_stamps_per_action: null, max_points_per_txn: null, expires_at: null };
const now = new Date("2026-12-12T00:00:00Z");

describe("loyalty limits", () => {
  it("a business override can only make limits stricter", () => {
    const e = effectiveLimits(s, { ...none, max_programs: 3, max_points_per_txn: 999999, stamp_cards_enabled: true }, now);
    expect(e.max_programs).toBe(3);
    expect(e.max_points_per_txn).toBe(100000);
    expect(e.stamp_cards_enabled).toBe(true);
  });
  it("a business can't switch on a feature the platform switched off", () => {
    expect(effectiveLimits({ ...s, points_enabled: false }, { ...none, points_enabled: true }, now).points_enabled).toBe(false);
    expect(effectiveLimits(s, { ...none, stamp_cards_enabled: false }, now).stamp_cards_enabled).toBe(false);
  });
  it("an expired override no longer applies", () => {
    expect(effectiveLimits(s, { ...none, max_programs: 1, expires_at: "2026-12-01T00:00:00Z" }, now).max_programs).toBe(10);
    expect(effectiveLimits(s, { ...none, max_programs: 1, expires_at: "2027-01-01T00:00:00Z" }, now).max_programs).toBe(1);
  });
  it("refuses override values above the platform limit, a short reason and a past end date", () => {
    expect(overrideProblems({ ...none, max_programs: 11 }, s, "Too many", now)).toHaveLength(1);
    expect(overrideProblems({ ...none, max_programs: 0 }, s, "Paused for review", now)).toEqual([]);
    expect(overrideProblems(none, s, "no", now)).toHaveLength(1);
    expect(overrideProblems({ ...none, expires_at: "2026-11-01T00:00:00Z" }, s, "Paused for review", now)).toHaveLength(1);
  });
  it("checks platform values are within range", () => {
    expect(settingsProblems(s)).toEqual([]);
    expect(settingsProblems({ ...s, max_stamps_required: 51, max_programs: 0 })).toHaveLength(2);
  });
});
