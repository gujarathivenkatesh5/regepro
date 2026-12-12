import { describe, expect, it } from "vitest";
import { CARD_TYPES, readStampDraft, STAMP_DEFAULTS, STAMP_STEPS, stampStepProblems, stampSummary } from "@/lib/card-wizard";

const filled = { ...STAMP_DEFAULTS, name: "Coffee card", reward: "1 free coffee" };

describe("card wizard", () => {
  it("offers all eight card types and only the stamp card is created by the wizard", () => {
    expect(CARD_TYPES.map((c) => c.id)).toEqual(["stamp", "points", "prepaid", "membership", "visit_pack", "coupon", "gift", "rewards"]);
    expect(CARD_TYPES.filter((c) => c.availability === "ready").map((c) => c.id)).toEqual(["stamp"]);
  });

  it("defaults to 10 stamps, no friend bonus, and is publishable once name and reward are typed", () => {
    expect(STAMP_DEFAULTS.stamps_required).toBe(10);
    expect(stampStepProblems(STAMP_STEPS.length - 1, STAMP_DEFAULTS)).toHaveLength(2);
    expect(stampStepProblems(STAMP_STEPS.length - 1, filled)).toEqual([]);
  });

  it("only checks the current step's fields", () => {
    expect(stampStepProblems(1, STAMP_DEFAULTS)).toEqual([]);
    expect(stampStepProblems(0, { ...filled, stamps_required: 1 })).toEqual([]);
    expect(stampStepProblems(1, { ...filled, stamps_required: 1 })).toHaveLength(1);
  });

  it("respects the platform's stamp and waiting-time limits", () => {
    const l = { max_stamps_required: 12, min_cooldown_minutes: 30, referrals_enabled: true, max_referrer_bonus: 2, max_friend_bonus: 2, max_referrals_per_month: 5 };
    expect(stampStepProblems(1, { ...filled, stamps_required: 13 }, l)[0]).toContain("2 to 12");
    expect(stampStepProblems(1, { ...filled, cooldown_minutes: 10 }, l)[0]).toContain("from 30");
    expect(stampStepProblems(2, { ...filled, referral_enabled: true, referrer_bonus_stamps: 3, referral_monthly_limit: 5 }, l)).toHaveLength(1);
    expect(stampStepProblems(2, { ...filled, referral_enabled: false, referrer_bonus_stamps: 3 }, l)).toEqual([]);
  });

  it("reads back saved drafts, replacing bad values with defaults", () => {
    expect(readStampDraft({ name: "A", stamps_required: "x", color: 5 })).toEqual({ ...STAMP_DEFAULTS, name: "A" });
    expect(readStampDraft(null)).toEqual(STAMP_DEFAULTS);
  });

  it("tells the owner when friend sharing is switched off by the platform", () => {
    const lines = stampSummary({ ...filled, referral_enabled: true }, { max_stamps_required: 50, min_cooldown_minutes: 0, referrals_enabled: false, max_referrer_bonus: 0, max_friend_bonus: 0, max_referrals_per_month: 0 });
    expect(lines.some((x) => x.includes("switched off by ReviewGeniePro"))).toBe(true);
  });
});
