import { describe, expect, it } from "vitest";
import { pointsSourceRules, prepaidSourceRules, sourceCredit, sourceRulesFor, sourceScale } from "@/lib/loyalty-source";
const points = { points_per_unit: 3, rewards: [{ title: "Tea", points: 100 }] };
const prepaid = { min_top_up_minor: 1000, bonus_percent: 10 };
describe("StampPass rules on existing accounts", () => {
 it("uses integer points per whole currency unit, rounding down", () => expect(sourceCredit("points", points, 450, "INR")).toBe(13));
 it("handles zero-decimal and three-decimal currencies", () => {
  expect(sourceScale("JPY")).toBe(1);
  expect(sourceCredit("points", points, 450, "JPY")).toBe(1350);
  for (const cur of ["KWD", "BHD", "OMR", "JOD", "TND", "kwd"]) {
   expect(sourceScale(cur)).toBe(1000);
  }
  expect(sourceCredit("points", points, 1500, "KWD")).toBe(4);
 });
 it("adds the prepaid bonus in integer minor units", () => expect(sourceCredit("prepaid", prepaid, 1009, "INR")).toBe(11.09));
 it("refuses top-ups below the configured minimum", () => expect(() => sourceCredit("prepaid", prepaid, 999, "INR")).toThrow("minimum"));
 it("supports zero bonus without changing the loaded amount", () => expect(sourceCredit("prepaid", { ...prepaid, bonus_percent: 0 }, 1000, "INR")).toBe(10));
 it("requires unique point costs for the reward catalogue", () => expect(pointsSourceRules.safeParse({ ...points, rewards: [points.rewards[0], { title: "Coffee", points: 100 }] }).success).toBe(false));
 it("does not allow fractional points, empty rewards or unknown settings", () => { expect(pointsSourceRules.safeParse({ ...points, points_per_unit: 0.5 }).success).toBe(false); expect(pointsSourceRules.safeParse({ ...points, rewards: [] }).success).toBe(false); expect(prepaidSourceRules.safeParse({ ...prepaid, invented: true }).success).toBe(false); });
 it("rejects invalid and out-of-bounds source amounts", () => { for (const minor of [0, -1, 1.5, 100_000_001]) expect(() => sourceCredit("points", points, minor, "INR")).toThrow(); });
 it("preserves legacy programmes when source rules are not enabled", () => { expect(sourceRulesFor("points", null)).toBeNull(); expect(sourceRulesFor("membership", prepaid)).toBeNull(); });
});
