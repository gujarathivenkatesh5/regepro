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

  it("includes unredeemed unexpired gifts and 6-7 digit spin/challenge phone keys", () => {
    const res = computeActiveWalletCounts({
      customers: [
        { id: "g1", name: "Gift Only", phone: "9876543299" },
        { id: "g2", name: "Redeemed Gift", phone: "9876543288" },
        { id: "s1", name: "Short Phone", phone: "123456" },
      ],
      cards: [],
      packs: [],
      vouchers: [],
      accounts: [],
      spinCards: [{ phone_key: "123456", frozen: false }],
      challengeCards: [],
      gifts: [
        { phone_key: "9876543299", redeemed_at: null, expires_at: future },
        { phone_key: "9876543288", redeemed_at: past, expires_at: future },
      ],
      nowMs,
    });
    expect(res.activeWalletHolderCount).toBe(2);
    expect([...res.activeWalletCustomerIds].sort()).toEqual(["g1", "s1"]);
  });

  it("links unlinked stamp cards, visit packs, and vouchers to the same canonical customer by phone_key", () => {
    const res = computeActiveWalletCounts({
      customers: [
        { id: "u1", name: "Same User", phone: "+91 98765 00001" },
        { id: "u1-dup", name: "Same User Duplicate", phone: "9876500001" },
        { id: "u2", name: "Frozen Only", phone: "9876500002" },
      ],
      cards: [
        { customer_id: null, phone_key: "919876500001", frozen_at: null },
        { customer_id: null, phone_key: "919876500002", frozen_at: past },
      ],
      packs: [{ customer_id: null, phone_key: "9876500001", status: "active", expires_at: future }],
      vouchers: [{ customer_id: null, phone_key: "9876500001", status: "active", expires_at: future }],
      accounts: [{ customer_id: "u1", status: "active", expires_at: future }],
      spinCards: [],
      challengeCards: [],
      nowMs,
    });
    expect(res.activeWalletHolderCount).toBe(1);
    const byId = new Map(res.customersWithWallet.map((c) => [c.id, c]));
    expect(byId.get("u1")?.activeWalletCount).toBe(4);
    expect(byId.get("u1-dup")?.hasActiveWallet).toBe(false);
    expect(byId.get("u2")?.hasActiveWallet).toBe(false);
  });

  it("matches loyalty_gifts by card_code (spin/stamp/birthday) without requiring phone_key", () => {
    const res = computeActiveWalletCounts({
      customers: [
        { id: "a1b2c3d4-0000-0000-0000-000000000001", name: "Birthday User", phone: "9876500010" },
        { id: "f1e2d3c4-0000-0000-0000-000000000002", name: "Spin Winner", phone: "9876500020" },
      ],
      cards: [{ code: "STAMP99", customer_id: "f1e2d3c4-0000-0000-0000-000000000002", frozen_at: null }],
      packs: [],
      vouchers: [],
      accounts: [],
      spinCards: [],
      challengeCards: [],
      gifts: [
        { card_code: "BD-A1B2C3", redeemed_at: null, expires_at: future },
        { card_code: "STAMP99", redeemed_at: null, expires_at: future },
        { card_code: "STAMP99", redeemed_at: past, expires_at: future },
      ],
      nowMs,
    });
    expect(res.activeWalletHolderCount).toBe(2);
    const byId = new Map(res.customersWithWallet.map((c) => [c.id, c]));
    expect(byId.get("a1b2c3d4-0000-0000-0000-000000000001")?.activeWalletCount).toBe(1);
    expect(byId.get("f1e2d3c4-0000-0000-0000-000000000002")?.activeWalletCount).toBe(2);
  });
});
