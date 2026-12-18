import { describe, expect, it } from "vitest";
import { cardHolderMessage, holdState, holderProblem, holdersCsvRows, reasonProblem, referralActions, searchTerm, takeBack } from "@/lib/card-holders";

describe("owner control of card holders", () => {
  it("lets the business lift only its own hold", () => {
    expect(holdState({ frozen_at: null })).toBe("active");
    expect(holdState({ frozen_at: "2026-12-18T10:00:00Z", frozen_scope: "owner" })).toBe("owner_hold");
    expect(holdState({ frozen_at: "2026-12-18T10:00:00Z", frozen_scope: null })).toBe("platform_hold");
    expect(cardHolderMessage({ message: "loyalty_platform_hold" })).toMatch(/only ReviewGeniePro can release/);
  });
  it("requires a reason and valid details for every correction", () => {
    expect(reasonProblem("ok")).not.toBeNull();
    expect(reasonProblem("Typed the wrong name")).toBeNull();
    expect(reasonProblem("x".repeat(301))).not.toBeNull();
    expect(holderProblem("", "9876543210")).not.toBeNull();
    expect(holderProblem("Asha", "12345")).not.toBeNull();
    expect(holderProblem("Asha", "+91 98765 43210")).toBeNull();
  });
  it("offers decline, undo-decline and reverse only in the matching referral state", () => {
    expect(referralActions("pending", null)).toEqual(["reject"]);
    expect(referralActions("rewarded", null)).toEqual(["reverse"]);
    expect(referralActions("rejected", "owner_declined")).toEqual(["reopen"]);
    expect(referralActions("rejected", "same_number")).toEqual([]);
    expect(referralActions("rejected", "owner_reversed")).toEqual([]);
    expect(referralActions("expired", null)).toEqual([]);
  });
  it("takes bonus stamps back without going below zero, breaking a ready reward when needed", () => {
    expect(takeBack({ stamps: 3, rewards: 0 }, 2, 8)).toEqual({ stamps: 1, rewards: 0, taken: 2 });
    expect(takeBack({ stamps: 0, rewards: 1 }, 1, 8)).toEqual({ stamps: 7, rewards: 0, taken: 1 });
    expect(takeBack({ stamps: 1, rewards: 0 }, 3, 8)).toEqual({ stamps: 0, rewards: 0, taken: 1 });
    expect(takeBack({ stamps: 0, rewards: 0 }, 2, 8)).toEqual({ stamps: 0, rewards: 0, taken: 0 });
  });
  it("keeps search text safe for the database filter", () => {
    expect(searchTerm("  Asha,phone.eq.1) ")).toBe("Asha phone eq 1");
    expect(searchTerm("%_*")).toBe("");
    expect(searchTerm("+91-98765")).toBe("+91-98765");
  });
  it("exports one line per card with its status", () => {
    const rows = holdersCsvRows([{ name: "Asha", phone: "9876543210", code: "ABCD1234", program_id: "p", stamps: 2, total_stamps: 10, rewards_available: 1, rewards_redeemed: 0, last_stamp_at: null, created_at: "2026-12-01", frozen_at: "2026-12-02", frozen_scope: "owner" }], () => "Coffee card");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual(["Asha", "9876543210", "ABCD1234", "Coffee card", 2, 10, 1, 0, "On hold", "", "2026-12-01"]);
  });
});
