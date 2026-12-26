import { describe, expect, it } from "vitest";
import { computeActiveWalletCounts } from "@/lib/active-wallet-holders";

describe("computeActiveWalletCounts", () => {
  const nowMs = Date.parse("2026-12-26T12:00:00Z");
  const past = "2026-12-01T00:00:00Z";
  const future = "2027-01-31T00:00:00Z";

  it("excludes frozen, revoked, refunded, and expired wallet items", () => {
    const res = computeActiveWalletCounts({
      customers: [
        { id: "c1", name: "Active Card", phone: "9876543210" },
        { id: "c2", name: "Frozen Card", phone: "9876543211" },
        { id: "c3", name: "Revoked Voucher", phone: "9876543212" },
        { id: "c4", name: "Expired Pack", phone: "9876543213" },
        { id: "c5", name: "Orphaned CRM", phone: "9876543214" },
      ],
      cards: [
        { customer_id: "c1", frozen_at: null },
        { customer_id: "c2", frozen_at: "2026-12-20T00:00:00Z" },
      ],
      packs: [{ customer_id: "c4", status: "active", expires_at: past }],
      vouchers: [{ customer_id: "c3", status: "revoked", expires_at: future }],
      accounts: [{ customer_id: "c5", status: "active", frozen_at: "2026-12-21T00:00:00Z" }],
      spinCards: [{ phone_key: "9876543214", frozen: true }],
      challengeCards: [],
      nowMs,
    });

    expect(res.activeWalletHolderCount).toBe(1);
    expect(res.orphanedContactCount).toBe(4);
    expect([...res.activeWalletCustomerIds]).toEqual(["c1"]);
  });

  it("deduplicates spin/challenge phone matches to a single canonical CRM customer", () => {
    const res = computeActiveWalletCounts({
      customers: [
        { id: "dup-1", name: "Venkatesh Gujarathi", phone: "+91 98765 43210" },
        { id: "dup-2", name: "Venkatesh Gujarathi", phone: "9876543210" },
      ],
      cards: [{ customer_id: "dup-2", frozen_at: null }],
      packs: [],
      vouchers: [],
      accounts: [],
      spinCards: [{ phone_key: "919876543210", frozen: false }],
      challengeCards: [],
      nowMs,
    });

    expect(res.activeWalletHolderCount).toBe(1);
    expect(res.orphanedContactCount).toBe(1);
    const byId = new Map(res.customersWithWallet.map((c) => [c.id, c]));
    expect(byId.get("dup-1")?.hasActiveWallet).toBe(false);
    expect(byId.get("dup-2")?.activeWalletCount).toBe(2);
  });
});
