import { describe, expect, it } from "vitest";
import { effectiveReferralLimits, overrideProblems, referralConversion, referralOffer, referralSettingsProblems, type LoyaltyOverride, type LoyaltySettings, type ReferralSettings } from "@/lib/loyalty-limits";
import { referralExpired } from "@/lib/loyalty-stamps";

const r: ReferralSettings = { referrals_enabled: true, max_referrer_bonus: 2, max_friend_bonus: 1, max_referrals_per_month: 5, max_referrals_per_customer: 0, referral_valid_days: 30 };
const prog = { referral_enabled: true, referrer_bonus_stamps: 4, friend_bonus_stamps: 3, referral_monthly_limit: 20 };
const now = new Date("2026-12-12T00:00:00Z");

describe("platform referral limits", () => {
  it("a business's bonuses and monthly limit are capped by the platform", () => {
    expect(referralOffer(prog, r)).toEqual({ enabled: true, referrer_bonus: 2, friend_bonus: 1, monthly_limit: 5 });
    expect(referralOffer({ ...prog, referrer_bonus_stamps: 1 }, r).referrer_bonus).toBe(1);
  });
  it("switching referrals off on the platform switches them off for every business", () => {
    expect(referralOffer(prog, { ...r, referrals_enabled: false }).enabled).toBe(false);
  });
  it("a business override can only switch off or lower, never raise", () => {
    expect(effectiveReferralLimits(r, { referrals_enabled: true, max_referrals_per_month: 50, expires_at: null }, now)).toMatchObject({ referrals_enabled: true, max_referrals_per_month: 5 });
    expect(effectiveReferralLimits(r, { referrals_enabled: false, max_referrals_per_month: 2, expires_at: null }, now)).toMatchObject({ referrals_enabled: false, max_referrals_per_month: 2 });
    expect(effectiveReferralLimits({ ...r, referrals_enabled: false }, { referrals_enabled: true, max_referrals_per_month: null, expires_at: null }, now).referrals_enabled).toBe(false);
    expect(effectiveReferralLimits(r, { referrals_enabled: false, max_referrals_per_month: null, expires_at: "2026-12-01T00:00:00Z" }, now).referrals_enabled).toBe(true);
  });
  it("an invitation expires after the platform's validity period", () => {
    const created = "2026-11-01T00:00:00Z";
    expect(referralExpired(created, now.getTime(), 30)).toBe(true);
    expect(referralExpired(created, now.getTime(), 90)).toBe(false);
  });
  it("refuses out-of-range platform values and override monthly limits above the platform", () => {
    expect(referralSettingsProblems(r)).toEqual([]);
    expect(referralSettingsProblems({ ...r, max_referrer_bonus: 11, referral_valid_days: 0 })).toHaveLength(2);
    const s: LoyaltySettings = { stamp_cards_enabled: true, points_enabled: true, max_programs: 10, max_stamps_required: 50, min_cooldown_minutes: 0, max_stamps_per_action: 10, max_points_per_txn: 100000 };
    const o: LoyaltyOverride = { stamp_cards_enabled: null, points_enabled: null, max_programs: null, max_stamps_required: null, max_stamps_per_action: null, max_points_per_txn: null, expires_at: null, max_referrals_per_month: 6 };
    expect(overrideProblems(o, s, "Too many invites", now, 5)).toHaveLength(1);
    expect(overrideProblems({ ...o, max_referrals_per_month: 3 }, s, "Too many invites", now, 5)).toEqual([]);
  });
  it("conversion rate is rewarded / joined", () => {
    expect(referralConversion(3, 12)).toBe(25);
    expect(referralConversion(0, 0)).toBe(0);
  });
});
