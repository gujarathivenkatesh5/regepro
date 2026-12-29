import { describe, expect, it } from "vitest";
import {
  extractPassCodeAndKind,
  filterWalletCards,
  maskWalletIdentifier,
  passRoutePath,
  readRecentWalletAccounts,
  readSavedPasses,
  rememberWalletAccount,
  removeRecentWalletAccount,
  removeSavedPassEntry,
  savePassEntry,
} from "@/lib/wallet-passbook";

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
  };
}

describe("wallet-passbook helpers", () => {
  it("extracts codes and hints from pasted pass URLs or raw codes", () => {
    expect(extractPassCodeAndKind("https://reviewgeniepro.in/visit-pack/7KQ2XWPA")).toEqual({
      code: "7KQ2XWPA",
      hintedKind: "pack",
    });
    expect(extractPassCodeAndKind("/my-voucher/SAVE50NOW?src=sms")).toEqual({
      code: "SAVE50NOW",
      hintedKind: "voucher",
    });
    expect(extractPassCodeAndKind("https://reviewgeniepro.in/loyalty-card/MEM9988AA")).toEqual({
      code: "MEM9988AA",
      hintedKind: "account",
    });
    expect(extractPassCodeAndKind("/wallet?add=stamp123")).toEqual({
      code: "STAMP123",
      hintedKind: "stamp",
    });
    expect(extractPassCodeAndKind("https://reviewgeniepro.in/spin/SPIN1234")).toEqual({
      code: "SPIN1234",
      hintedKind: "spin",
    });
    expect(extractPassCodeAndKind("/challenge/CHAL5678?src=qr")).toEqual({
      code: "CHAL5678",
      hintedKind: "challenge",
    });
    expect(extractPassCodeAndKind("  7kq2-xwpa  ")).toEqual({ code: "7KQ2XWPA" });
    expect(extractPassCodeAndKind("no")).toBeNull();
  });

  it("masks identifiers and remembers/removes recent wallet accounts without secrets", () => {
    const store = memoryStorage();
    expect(maskWalletIdentifier("mobile", "919876543210")).toBe("+91 ••••••3210");
    expect(maskWalletIdentifier("email", "alice@example.com")).toBe("al•••@example.com");

    rememberWalletAccount({ type: "mobile", identifier: "+91 98765 43210", dialCode: "91", countryIso: "IN" }, store);
    rememberWalletAccount({ type: "email", identifier: "ALICE@example.com" }, store);
    const list = readRecentWalletAccounts(store);
    expect(list.map((a) => a.id)).toEqual(["email:alice@example.com", "mobile:919876543210"]);

    const remaining = removeRecentWalletAccount("mobile:919876543210", store);
    expect(remaining.map((a) => a.id)).toEqual(["email:alice@example.com"]);
  });

  it("saves and removes per-user passbook entries cleanly", () => {
    const store = memoryStorage();
    savePassEntry("user-1", { kind: "pack", code: "pack1234", title: "10 Haircuts", businessName: "Studio X", subtitle: "4 left" }, store);
    savePassEntry("user-1", { kind: "voucher", code: "VOUCH50", title: "20% Off", businessName: "Cafe Y", subtitle: "Valid" }, store);
    savePassEntry("user-2", { kind: "account", code: "BAL9999", title: "VIP Wallet", businessName: "Spa Z", subtitle: "₹1,000" }, store);

    expect(readSavedPasses("user-1", store).map((p) => p.code)).toEqual(["VOUCH50", "PACK1234"]);
    expect(readSavedPasses("user-2", store).map((p) => p.code)).toEqual(["BAL9999"]);
    expect(passRoutePath("pack", "pack1234")).toBe("/visit-pack/PACK1234");
    expect(passRoutePath("voucher", "vouch50")).toBe("/my-voucher/VOUCH50");
    expect(passRoutePath("account", "bal9999")).toBe("/loyalty-card/BAL9999");
    expect(passRoutePath("spin", "spin1234")).toBe("/spin/SPIN1234");
    expect(passRoutePath("challenge", "chal5678")).toBe("/challenge/CHAL5678");
    savePassEntry("user-1", { kind: "spin", code: "spin1234", title: "Wheel", businessName: "Cafe Y", subtitle: "2/3 visits" }, store);
    savePassEntry("user-1", { kind: "challenge", code: "chal5678", title: "7-Day", businessName: "Gym Z", subtitle: "3/7 days" }, store);
    expect(readSavedPasses("user-1", store).map((p) => p.kind)).toEqual(["challenge", "spin", "voucher", "pack"]);

    const after = removeSavedPassEntry("user-1", "pack", "PACK1234", store);
    expect(after.map((p) => p.code)).toEqual(["CHAL5678", "SPIN1234", "VOUCH50"]);
  });

  it("filters stamp cards by business, status, and search query", () => {
    const cards = [
      { code: "AAA111", business_name: "Cafe One", program_name: "Coffee", reward: "Free Latte", active: true, frozen: false, rewards_available: 1 },
      { code: "BBB222", business_name: "Salon Two", program_name: "Hair", reward: "Free Blowdry", active: true, frozen: true, rewards_available: 0 },
      { code: "CCC333", business_name: "Cafe One", program_name: "Pastry", reward: "Free Croissant", active: false, frozen: false, rewards_available: 0 },
    ];
    expect(filterWalletCards(cards, { business: "Cafe One" })).toHaveLength(2);
    expect(filterWalletCards(cards, { status: "reward_ready" }).map((c) => c.code)).toEqual(["AAA111"]);
    expect(filterWalletCards(cards, { status: "paused" }).map((c) => c.code)).toEqual(["BBB222", "CCC333"]);
    expect(filterWalletCards(cards, { query: "croissant" }).map((c) => c.code)).toEqual(["CCC333"]);
  });
});
