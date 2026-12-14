import { describe, expect, it } from "vitest";
import { applyAdjustment, correctionReasonProblem, pointsCorrectionProblem } from "@/lib/loyalty-corrections";
describe("owner loyalty corrections", () => {
  it("removes an accidental extra stamp without changing earned rewards", () => {
    expect(applyAdjustment({ stamps: 3, rewardsAvailable: 1, stampsRequired: 8 }, -1, 0)).toEqual({ ok: true, stamps: 2, rewardsAvailable: 1, rewardsFromStamps: 0 });
  });
  it("restores a reward used by mistake", () => {
    expect(applyAdjustment({ stamps: 2, rewardsAvailable: 0, stampsRequired: 8 }, 0, 1)).toMatchObject({ ok: true, rewardsAvailable: 1 });
  });
  it("does not allow stamp or points corrections below zero", () => {
    expect(applyAdjustment({ stamps: 0, rewardsAvailable: 0, stampsRequired: 8 }, -1, 0).ok).toBe(false);
    expect(pointsCorrectionProblem(2, -3, 1000)).not.toBeNull();
  });
  it("requires a correction reason", () => { expect(correctionReasonProblem(" ")).not.toBeNull(); expect(correctionReasonProblem("Extra stamp by mistake")).toBeNull(); });
  it("respects the business points limit", () => { expect(pointsCorrectionProblem(0, 1001, 1000)).not.toBeNull(); expect(pointsCorrectionProblem(2, -2, 1000)).toBeNull(); });
});
