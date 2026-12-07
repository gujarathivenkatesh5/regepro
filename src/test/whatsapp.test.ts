import { describe, expect, it } from "vitest";
import { displayWhatsApp, parseWhatsAppNumber, whatsappFieldValue, whatsappHref, whatsappNumberField, WHATSAPP_NUMBER_ERROR } from "@/lib/whatsapp";

const ok = (v: string) => parseWhatsAppNumber(v);

describe("WhatsApp number fields", () => {
  it("accepts a 10-digit Indian mobile and stores +91", () => expect(ok("8885288817")).toEqual({ ok: true, value: "+918885288817" }));
  it("accepts +91 and 91 prefixes", () => {
    expect(ok("+918885288817")).toEqual({ ok: true, value: "+918885288817" });
    expect(ok("918885288817")).toEqual({ ok: true, value: "+918885288817" });
  });
  it("removes spaces, hyphens and brackets", () => expect(ok("+91 (888) 528-8817")).toEqual({ ok: true, value: "+918885288817" }));
  it("rejects a wa.me link typed into the field", () => expect(ok("https://wa.me/918885288817")).toEqual({ ok: false, error: WHATSAPP_NUMBER_ERROR }));
  it("rejects a WhatsApp API link and other websites", () => {
    expect(ok("https://api.whatsapp.com/send?phone=918885288817").ok).toBe(false);
    expect(ok("https://web.whatsapp.com/").ok).toBe(false);
    expect(ok("call me").ok).toBe(false);
  });
  it("rejects wrong lengths", () => {
    expect(ok("88852").ok).toBe(false);
    expect(ok("+91888528881").ok).toBe(false);
    expect(ok("5885288817").ok).toBe(false);
  });
  it("leaves an empty optional number empty", () => expect(ok("  ")).toEqual({ ok: true, value: "" }));
  it("accepts international numbers written with +", () => expect(ok("+44 7911 123456")).toEqual({ ok: true, value: "+447911123456" }));
});

describe("older saved values", () => {
  it("keeps saved plain numbers", () => expect(whatsappFieldValue("8885288817")).toBe("+918885288817"));
  it("reads the number out of an older wa.me or API link", () => {
    expect(whatsappFieldValue("https://wa.me/918885288817")).toBe("+918885288817");
    expect(whatsappFieldValue("https://api.whatsapp.com/send?phone=918885288817&text=hi")).toBe("+918885288817");
  });
  it("leaves group or channel links untouched for the owner to fix", () => {
    const group = "https://chat.whatsapp.com/IiNste4eb30BLu7NjlaSYs";
    expect(whatsappFieldValue(group)).toBe(group);
    expect(whatsappHref(group)).toBe("");
  });
});

describe("generated chat link and display", () => {
  it("builds the chat link from the stored number with safe message text", () => {
    expect(whatsappHref("+918885288817")).toBe("https://wa.me/918885288817");
    expect(whatsappHref("+918885288817", "Hi & hello")).toBe("https://wa.me/918885288817?text=Hi%20%26%20hello");
  });
  it("shows numbers, not links", () => expect(displayWhatsApp("https://wa.me/918885288817")).toBe("+91 88852 88817"));
  it("server field normalises and rejects links", () => {
    expect(whatsappNumberField.parse("98852 88817")).toBe("+919885288817");
    expect(whatsappNumberField.safeParse("https://wa.me/918885288817").success).toBe(false);
  });
});
