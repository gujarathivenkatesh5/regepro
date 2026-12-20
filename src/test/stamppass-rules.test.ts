import { describe, expect, it } from "vitest";
import {
  buildChallengeCells,
  calculateStampsEarned,
  guessCsvMapping,
  isBlankPrize,
  isQuietHour,
  parseCsvText,
  parseWholeBalance,
  prizeOddsPercent,
  restDaysRemaining,
  reviewChallengeStreak,
  selectWeightedPrize,
  streakEndsTonight,
  treatReachedForGain,
} from "@/lib/stamppass-rules";

describe("StampPass 1.4.2 native rules", () => {
  it("selects weighted spin prizes and detects blank outcomes", () => {
    const prizes = [
      { title: "Free drink", weight: 10, blank: false },
      { title: "10% off", weight: 40, blank: false },
      { title: "Better luck next time", weight: 50, blank: true },
    ];
    expect(selectWeightedPrize(prizes, 1).prize.title).toBe("Free drink");
    expect(selectWeightedPrize(prizes, 10).prize.title).toBe("Free drink");
    expect(selectWeightedPrize(prizes, 11).prize.title).toBe("10% off");
    expect(selectWeightedPrize(prizes, 51).prize.blank).toBe(true);
    expect(isBlankPrize({ title: "Better luck next time", weight: 50, blank: false })).toBe(true);
    expect(prizeOddsPercent(prizes)).toEqual([10, 40, 50]);
  });

  it("detects intermediate stamp treats on the way", () => {
    expect(
      treatReachedForGain({ beforeBalance: 3, amount: 2, stampsRequired: 10, treatAt: 5, treat: "Free cookie" }),
    ).toBe("Free cookie");
    expect(
      treatReachedForGain({ beforeBalance: 5, amount: 2, stampsRequired: 10, treatAt: 5, treat: "Free cookie" }),
    ).toBeNull();
  });

  it("calculates stamps for visit, item, amount, and double days", () => {
    expect(
      calculateStampsEarned({ earnBy: "visit", quantity: 1, amountPaid: 0, amountPerStamp: 100, stampsPerVisit: 2, doubleDays: [2], weekday: 2 }),
    ).toEqual({ stamps: 4, doubled: true });
    expect(
      calculateStampsEarned({ earnBy: "amount", quantity: 1, amountPaid: 350, amountPerStamp: 100, stampsPerVisit: 1, doubleDays: [], weekday: 1 }),
    ).toEqual({ stamps: 3, doubled: false });
    expect(() =>
      calculateStampsEarned({ earnBy: "amount", quantity: 1, amountPaid: 50, amountPerStamp: 100, stampsPerVisit: 1, doubleDays: [], weekday: 1 }),
    ).toThrow();
  });

  it("handles challenge rest days, closed weekdays, streak resets, and evening alerts", () => {
    const rules = { days: 7, restPer: "week" as const, restDays: 1, closedDays: [0] }; // Sunday closed
    const kept = reviewChallengeStreak({
      rules,
      progress: { start: "2026-12-13", log: { "2026-12-14": "c" } }, // Sun closed, Mon checked in, Tue missed -> rest day
      balance: 1,
      todayStr: "2026-12-16",
    });
    expect(kept.lostStreak).toBe(0);
    expect(kept.progress.log?.["2026-12-15"]).toBe("r");
    expect(restDaysRemaining(rules, kept.progress, "2026-12-16")).toBe(0);
    expect(streakEndsTonight({ rules, progress: kept.progress, balance: 1, todayStr: "2026-12-16" })).toBe(true);

    // Next day missed with 0 rest days left -> streak resets
    const lost = reviewChallengeStreak({
      rules,
      progress: kept.progress,
      balance: 1,
      todayStr: "2026-12-17",
    });
    expect(lost.lostStreak).toBe(1);
    expect(lost.balance).toBe(0);

    const cells = buildChallengeCells({ rules, progress: kept.progress, todayStr: "2026-12-16" });
    expect(cells.slice(0, 4)).toEqual(["x", "c", "r", "t"]);
  });

  it("checks midnight-wrapping quiet hours accurately", () => {
    expect(isQuietHour(22, 21, 8)).toBe(true);
    expect(isQuietHour(7, 21, 8)).toBe(true);
    expect(isQuietHour(12, 21, 8)).toBe(false);
  });

  it("parses CSV files with quotes, auto-maps headings, and cleans old balances", () => {
    const parsed = parseCsvText('\uFEFFFull Name;Mobile Number;Stamps\n"Asha, Rao";+91 9876543210;1,250.00\nRavi;9876501234;7');
    expect(parsed.separator).toBe(";");
    expect(guessCsvMapping(parsed.headings)).toEqual({ name: 0, email: null, phone: 1, birthday: null, balance: 2 });
    expect(parsed.rows[0]?.[0]).toBe("Asha, Rao");
    expect(parseWholeBalance("1,250.00")).toBe(1250);
    expect(parseWholeBalance("1.250")).toBe(1250);
  });
});
