import { describe, expect, it } from "vitest";
import { applePassJson, cardStatus, googleLoyaltyObject, googleObjectId, hexColor, textOn, type WalletCard } from "@/lib/wallet-pass";

const card: WalletCard = { id: "11111111-2222-3333-4444-555555555555", code: "ABC123XY", first_name: "Ravi", stamps: 3, stamps_required: 8, rewards_available: 0, rewards_redeemed: 1,
  program_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", program_name: "Coffee card", reward: "Free coffee", color: "#5574ff", business_name: "Lassi Bar", frozen: false, active: true };

describe("wallet passes", () => {
  it("shows stamps left, rewards ready, and hold states", () => {
    expect(cardStatus(card)).toBe("5 more stamps to your reward");
    expect(cardStatus({ ...card, rewards_available: 2 })).toMatch(/^2 rewards ready/);
    expect(cardStatus({ ...card, frozen: true })).toMatch(/On hold/);
    expect(cardStatus({ ...card, active: false })).toMatch(/paused/);
  });
  it("Google object is inactive while on hold and carries the card code as barcode", () => {
    const o = googleLoyaltyObject({ ...card, frozen: true }, { issuerId: "3388", cardUrl: "https://x/stamp-card/ABC123XY" });
    expect(o.state).toBe("INACTIVE");
    expect(o.barcode.value).toBe("ABC123XY");
    expect(o.id).toBe(googleObjectId("3388", card.id));
    expect(o.id).toMatch(/^3388\.[A-Za-z0-9._-]+$/);
  });
  it("Apple pass shows stamps, first name only and the QR code", () => {
    const p = applePassJson(card, { passTypeId: "pass.x", teamId: "T", serial: "s1", authToken: "t".repeat(32), webServiceURL: "https://x/api/public/passkit", cardUrl: "https://x" });
    expect(p.storeCard.headerFields[0]!.value).toBe("3/8");
    expect(p.storeCard.secondaryFields[0]!.value).toBe("Ravi");
    expect(p.barcodes[0]!.message).toBe("ABC123XY");
  });
  it("colours fall back safely and text stays readable", () => {
    expect(hexColor("not a colour")).toBe("#5574FF");
    expect(textOn("#FFFFFF")).toBe("#101827");
    expect(textOn("#101827")).toBe("#FFFFFF");
  });
});

import { googleLoyaltyClass, googlePackClass, googlePackObject, googlePackObjectId, googlePackState, googleVoucherClass, googleVoucherObject, packStatusText, walletPackState, type WalletPack, type WalletVoucher } from "@/lib/wallet-pass";

const pack: WalletPack = { id: "99999999-2222-3333-4444-555555555555", code: "PACK1234", first_name: "Asha", visits_total: 10, visits_used: 3, status: "active",
  expires_at: null, program_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", program_name: "Haircut pack", service: "Haircut", color: "#26D9E8", business_name: "Style Studio" };
const NOW = Date.parse("2026-12-14T12:00:00Z");

describe("visit pack wallet passes", () => {
  it("shows visits left on an active pack", () => {
    const o = googlePackObject(pack, { issuerId: "3388", packUrl: "https://x/visit-pack/PACK1234", now: NOW });
    expect(o.state).toBe("ACTIVE");
    expect(o.loyaltyPoints.balance.string).toBe("7/10");
    expect(o.barcode.value).toBe("PACK1234");
    expect(o.id).toBe(googlePackObjectId("3388", pack.id));
    expect(o.id).toMatch(/^3388\.[A-Za-z0-9._-]+$/);
    expect(packStatusText(pack, NOW)).toBe("7 visits left — show this pass at the counter");
  });
  it("a used-up pack is completed, a refunded pack is switched off, an expired pack is expired", () => {
    expect(googlePackState({ ...pack, visits_used: 10 }, NOW)).toBe("COMPLETED");
    expect(googlePackState({ ...pack, status: "refunded" }, NOW)).toBe("INACTIVE");
    expect(googlePackState({ ...pack, expires_at: "2026-12-14T11:59:59Z" }, NOW)).toBe("EXPIRED");
    // Refund wins over expiry and used-up.
    expect(walletPackState({ ...pack, status: "refunded", visits_used: 10, expires_at: "2020-01-01T00:00:00Z" }, NOW)).toBe("refunded");
  });
  it("an expiry date is sent so Google expires the pass even without another change", () => {
    const o = googlePackObject({ ...pack, expires_at: "2027-01-31T00:00:00Z" }, { issuerId: "3388", packUrl: "https://x", now: NOW });
    expect("validTimeInterval" in o && o.validTimeInterval.end.date).toBe("2027-01-31T00:00:00.000Z");
    const none = googlePackObject(pack, { issuerId: "3388", packUrl: "https://x", now: NOW });
    expect("validTimeInterval" in none).toBe(false);
  });
  it("uses business country, locale, and currency without hardcoding INR/IN", () => {
    expect(googleLoyaltyClass({ ...card, countryCode: "US" }, { issuerId: "3388", issuerName: "Co", logoUrl: "https://x/l.png" }).countryCode).toBe("US");
    expect(googlePackClass({ ...pack, countryCode: "AE" }, { issuerId: "3388", issuerName: "Co", logoUrl: "https://x/l.png" }).countryCode).toBe("AE");
    const v: WalletVoucher = {
      id: "22222222-3333-4444-5555-666666666666", code: "VCH12345", first_name: "Sam", title: "Welcome", offer: "$10 off",
      min_order: 50, used_count: 0, max_uses: 1, status: "active", valid_from: "2027-01-01T00:00:00Z", expires_at: null,
      business_id: "biz1", business_name: "Cafe", countryCode: "US", locale: "en-US", currency: "USD",
    };
    expect(googleVoucherClass(v, { issuerId: "3388", issuerName: "Cafe", logoUrl: "https://x/l.png" }).countryCode).toBe("US");
    const vo = googleVoucherObject(v, { issuerId: "3388", voucherUrl: "https://x/my-voucher/VCH12345", now: NOW });
    expect("validTimeInterval" in vo && vo.validTimeInterval.start?.date).toBe("2027-01-01T00:00:00.000Z");
    expect(vo.textModulesData.find((m) => m.id === "min")?.body).toBe("$50.00");
    const pastNoExpiry = googleVoucherObject({ ...v, valid_from: "2026-01-01T00:00:00Z" }, { issuerId: "3388", voucherUrl: "https://x", now: NOW });
    expect("validTimeInterval" in pastNoExpiry).toBe(false);
  });
});
