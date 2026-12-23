import { describe, expect, it } from "vitest";
import { supportCta, platformQrLine, showPlatformPromo, BRAND_DEFAULTS, brandNumbers, brandVcard, cleanCampaignCode, displayPhone, isCustomerPage, isMarketingPage, normaliseIndianMobile, resolveBrandDestination, telHref, waHref } from "@/lib/brand-contact";

describe("brand contact", () => {
  it("default official number is 8885288817 with the agreed links", () => {
    const n = brandNumbers(BRAND_DEFAULTS);
    expect(n.call).toBe("8885288817");
    expect(telHref(n.call!)).toBe("tel:+918885288817");
    expect(waHref(n.whatsapp!)).toBe("https://wa.me/918885288817");
  });
  it("normalises +91 and leading zero, rejects bad numbers", () => {
    expect(normaliseIndianMobile("+91 88852 88817")).toBe("8885288817");
    expect(normaliseIndianMobile("08885288817")).toBe("8885288817");
    expect(normaliseIndianMobile("12345")).toBe("");
    expect(displayPhone("8885288817")).toBe("+91 88852 88817");
  });
  it("uses secondary when targeted and enabled, falls back to primary otherwise", () => {
    const s = { ...BRAND_DEFAULTS, secondary_phone: "9000000001", secondary_enabled: true, call_target: "secondary" };
    expect(brandNumbers(s).call).toBe("9000000001");
    expect(brandNumbers({ ...s, secondary_enabled: false }).call).toBe("8885288817");
  });
  it("switching WhatsApp off hides it", () => {
    expect(brandNumbers({ ...BRAND_DEFAULTS, whatsapp_enabled: false }).whatsapp).toBeNull();
  });
  it("never treats customer business pages as our marketing pages", () => {
    for (const p of ["/r/123456", "/card/123456", "/p/123456/offer", "/review/BIZ-ABCDEFGH", "/thanks/1"]) {
      expect(isCustomerPage(p)).toBe(true);
      expect(isMarketingPage(p)).toBe(false);
    }
    expect(isMarketingPage("/")).toBe(true);
    expect(isMarketingPage("/contact")).toBe(true);
  });
  it("vCard carries the official number", () => {
    expect(brandVcard(BRAND_DEFAULTS, "https://x.app")).toContain("TEL;TYPE=WORK,VOICE,PREF:+918885288817");
  });
  it("QR destinations", () => {
    expect(resolveBrandDestination("call", BRAND_DEFAULTS).href).toBe("tel:+918885288817");
    expect(resolveBrandDestination("whatsapp", BRAND_DEFAULTS).href.startsWith("https://wa.me/918885288817?text=")).toBe(true);
    expect(resolveBrandDestination("contact", BRAND_DEFAULTS, "diwali")).toEqual({ kind: "internal", href: "/contact?src=diwali" });
    expect(resolveBrandDestination("register", BRAND_DEFAULTS, "expo")).toEqual({ kind: "internal", href: "/register?src=expo" });
    expect(resolveBrandDestination("register", BRAND_DEFAULTS)).toEqual({ kind: "internal", href: "/register" });
    expect(cleanCampaignCode(" Diwali Offer 2026! ")).toBe("diwali-offer-2026");
  });
  it("business QR prints carry our number as an extra line, switchable off", () => {
    expect(platformQrLine(BRAND_DEFAULTS)).toBe("Powered by ReviewGeniePro · Call 8885288817");
    expect(platformQrLine({ ...BRAND_DEFAULTS, qr_branding_enabled: false })).toBe("");
  });
  it("marketing section shows on business QR pages by default and can be switched off", () => {
    expect(showPlatformPromo(BRAND_DEFAULTS)).toBe(true);
    expect(showPlatformPromo({ ...BRAND_DEFAULTS, show_on_customer_pages: false })).toBe(false);
  });
  it("support CTA uses the official wording and number, separate from business contacts", () => {
    const c = supportCta(BRAND_DEFAULTS)!;
    expect(c.text).toBe("Want smart reviews for your business? Call 8885288817");
    expect(c.href).toBe("tel:+918885288817");
    expect(c.attribution).toBe("Powered by ReviewGeniePro");
  });
  it("support CTA never shows wording without the support number", () => {
    expect(supportCta({ ...BRAND_DEFAULTS, cta_text: "Contact Our Team" })!.text).toBe("Want smart reviews for your business? Call 8885288817");
    expect(supportCta({ ...BRAND_DEFAULTS, show_on_customer_pages: false })).toBeNull();
    expect(supportCta({ ...BRAND_DEFAULTS, cta_show_mobile: false, cta_show_desktop: false })).toBeNull();
  });
});
