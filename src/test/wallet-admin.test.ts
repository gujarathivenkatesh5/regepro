import { describe, expect, it } from "vitest";
import { applyAdjustment, maskPhone, reasonProblem, walletAdminMessage } from "@/lib/wallet-admin";

const card = { stamps: 7, rewardsAvailable: 1, stampsRequired: 10 };

describe("wallet corrections", () => {
  it("adds stamps and turns a full card into a reward", () => {
    expect(applyAdjustment(card, 5, 0)).toEqual({ ok: true, stamps: 2, rewardsAvailable: 2, rewardsFromStamps: 1 });
  });
  it("removes stamps and rewards but never below zero", () => {
    expect(applyAdjustment(card, -7, -1)).toEqual({ ok: true, stamps: 0, rewardsAvailable: 0, rewardsFromStamps: 0 });
    expect(applyAdjustment(card, -8, 0).ok).toBe(false);
    expect(applyAdjustment(card, 0, -2).ok).toBe(false);
  });
  it("refuses empty or oversized corrections", () => {
    expect(applyAdjustment(card, 0, 0).ok).toBe(false);
    expect(applyAdjustment(card, 51, 0).ok).toBe(false);
    expect(applyAdjustment(card, 0, 11).ok).toBe(false);
  });
  it("allows Master Admin larger corrections", () => {
    expect(applyAdjustment(card, 500, 50, true)).toEqual({
      ok: true,
      stamps: 7,
      rewardsAvailable: 101,
      rewardsFromStamps: 50,
    });
    expect(applyAdjustment(card, 10001, 0, true).ok).toBe(false);
  });
  it("needs a real reason", () => {
    expect(reasonProblem("  ok ")).not.toBeNull();
    expect(reasonProblem("Customer complaint")).toBeNull();
  });
  it("masks phone numbers and explains database refusals", () => {
    expect(maskPhone("+91 98765 43210")).toBe("••••••3210");
    expect(walletAdminMessage({ message: "wallet_adjust_negative" })).toBe("That would take the card below zero.");
    expect(walletAdminMessage({ message: "loyalty_platform_hold" })).toContain("Master Admin");
  });
});
