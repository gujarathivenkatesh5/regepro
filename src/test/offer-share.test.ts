import { describe, expect, it } from "vitest";
import {
  buildOfferMailtoUrl,
  buildOfferShareLink,
  buildOfferShareMessage,
  buildOfferWhatsAppUrl,
  offerKindLabel,
} from "@/lib/offer-share";

describe("offer sharing helpers", () => {
  it("builds auto-apply signup links and clean WhatsApp/mailto URLs", () => {
    const link = buildOfferShareLink("https://reviewgeniepro.in/", "gift-ab12");
    expect(link).toBe("https://reviewgeniepro.in/register?code=GIFT-AB12");
    expect(offerKindLabel("gift")).toBe("Gift Card");
    expect(offerKindLabel("voucher")).toBe("Voucher");
    expect(offerKindLabel("coupon")).toBe("Coupon");

    const msg = buildOfferShareMessage(
      { code: "GIFT-AB12", title: "Holiday Gift", valueLabel: "₹500 off", kind: "gift", recipientName: "Rajesh" },
      link,
    );
    expect(msg).toContain("Hi Rajesh,");
    expect(msg).toContain("Gift Card");
    expect(msg).toContain("Code: GIFT-AB12");
    expect(msg).toContain(link);

    expect(buildOfferWhatsAppUrl(msg, "9876543210")).toContain("https://wa.me/919876543210?text=");
    expect(buildOfferWhatsAppUrl(msg)).toContain("https://wa.me/?text=");
    expect(buildOfferMailtoUrl("owner@example.com", "Gift Card", msg)).toContain("mailto:owner%40example.com?");
  });
});
