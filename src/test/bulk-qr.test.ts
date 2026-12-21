import { describe, expect, it } from "vitest";
import { PRIMARY_PRODUCTS, SUPPORT_PHONE, SUPPORT_TEL, destinationPayload, googleReviewUrl, registrationSchema } from "../lib/bulk-qr/rules";
describe("independent bulk QR rules", () => {
  it("has exactly two primary products, never NFC", () => expect(PRIMARY_PRODUCTS).toEqual(["basic", "smart"]));
  it("keeps the official support identity", () => { expect(SUPPORT_PHONE).toBe("8885288817"); expect(SUPPORT_TEL).toBe("tel:+918885288817"); });
  it("outputs Google directly without an intermediate page", () => { const url = "https://search.google.com/local/writereview?placeid=ChIJ123"; expect(destinationPayload({ qrId: "BGOS-A", destination: "google", googleUrl: url }, "https://rudraads.lovable.app")).toBe(url); });
  it("refuses lookalike and non-review URLs", () => { expect(googleReviewUrl("https://search.google.com.evil.test/local/writereview?placeid=x")).toBe(false); expect(googleReviewUrl("https://www.google.com/maps")).toBe(false); expect(googleReviewUrl("https://g.page/r/abc/review")).toBe(true); });
  it("does not let a Basic QR start an AI trial", () => {
    const registration={product:"basic",destination:"webpage",name:"Test Business",category:"other",owner:"Test Owner",mobile:"8885288817",state:"Telangana",district:"Hyderabad",city:"Hyderabad",locality:"Jubilee Hills",address:"Road 10, Jubilee Hills",consent:true};
    expect(registrationSchema.safeParse({...registration,trialConsent:false}).success).toBe(true);
    expect(registrationSchema.safeParse({...registration,trialConsent:true}).success).toBe(false);
  });
  it("allows manual registration without a full street address or a district hierarchy", () => {
    const registration = { product: "basic", destination: "webpage", name: "Test Business", category: "other", owner: "Test Owner", mobile: "8885288817", country: "Singapore", state: "", district: "", city: "Singapore", locality: "", address: "", consent: true };
    const parsed = registrationSchema.safeParse(registration);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.address).toBe("");
  });
  it("rejects invalid confirmed coordinates", () => {
    const registration = { product: "basic", destination: "webpage", name: "Test Business", category: "other", owner: "Test Owner", mobile: "8885288817", state: "", district: "", city: "London", locality: "", address: "", consent: true };
    expect(registrationSchema.safeParse({ ...registration, latitude: 91 }).success).toBe(false);
    expect(registrationSchema.safeParse({ ...registration, longitude: -181 }).success).toBe(false);
  });
  it("accepts international mobile numbers and rejects invalid short strings", () => {
    const base = { product: "basic", destination: "webpage", name: "Global Biz", category: "other", owner: "Alex", state: "", district: "", city: "London", locality: "", address: "", consent: true };
    expect(registrationSchema.safeParse({ ...base, mobile: "+44 7700 900123" }).success).toBe(true);
    expect(registrationSchema.safeParse({ ...base, mobile: "+1 512 555 0100" }).success).toBe(true);
    expect(registrationSchema.safeParse({ ...base, mobile: "+65 9123 4567" }).success).toBe(true);
    expect(registrationSchema.safeParse({ ...base, mobile: "12345" }).success).toBe(false);
  });
});