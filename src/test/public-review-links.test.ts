import { describe, expect, it } from "vitest";
import { cleanPhone, isGoogleMapsListing, mapsListingUrl, primaryPhone } from "@/lib/public-review-links";

describe("Suggest an edit link", () => {
  it("prefers the saved listing link", () => {
    expect(mapsListingUrl("https://maps.app.goo.gl/AbC123", "ChIJabcdefghij")).toBe("https://maps.app.goo.gl/AbC123");
  });
  it("builds a listing link from the Place ID when no link is saved", () => {
    expect(mapsListingUrl("", "ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe("https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4");
  });
  it("never uses the generic Maps home page", () => {
    expect(isGoogleMapsListing("https://www.google.com/maps")).toBe(false);
    expect(isGoogleMapsListing("https://maps.google.com/")).toBe(false);
    expect(mapsListingUrl("https://www.google.com/maps", "")).toBeNull();
  });
  it("rejects non-Google and non-https links", () => {
    expect(isGoogleMapsListing("https://evil.example.com/maps/place/x")).toBe(false);
    expect(isGoogleMapsListing("http://maps.app.goo.gl/AbC123")).toBe(false);
  });
  it("hides the feature when nothing valid is configured", () => {
    expect(mapsListingUrl("", "")).toBeNull();
  });
});

describe("primary phone", () => {
  it("accepts Indian mobiles and international numbers", () => {
    expect(cleanPhone("98765 43210")).toBe("9876543210");
    expect(cleanPhone("+91 98765-43210")).toBe("+919876543210");
    expect(cleanPhone("+44 20 7946 0958")).toBe("+442079460958");
  });
  it("rejects invalid numbers", () => {
    expect(cleanPhone("call me")).toBeNull();
    expect(cleanPhone("12345")).toBeNull();
  });
  it("falls back to the next saved business number", () => {
    expect(primaryPhone("", "abc", "+91 90000 00000")).toEqual({ display: "+91 90000 00000", tel: "+919000000000" });
    expect(primaryPhone("", null)).toBeNull();
  });
});
