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
