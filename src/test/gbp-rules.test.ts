import { describe, expect, it } from "vitest";
import { daysToPeriods, listingMismatches, periodsToDays, profileCompleteness } from "@/lib/gbp-rules";

describe("Google profile rules", () => {
  it("converts hours both ways with all four fields", () => {
    const p = daysToPeriods([{ day: "MONDAY", open: "09:00", close: "18:30" }]);
    expect(p).toEqual([{ openDay: "MONDAY", openTime: { hours: 9 }, closeDay: "MONDAY", closeTime: { hours: 18, minutes: 30 } }]);
    expect(periodsToDays(p)).toEqual([{ day: "MONDAY", open: "09:00", close: "18:30" }]);
  });
  it("rolls late closing to the next day", () => {
    expect(daysToPeriods([{ day: "SATURDAY", open: "18:00", close: "02:00" }])[0]?.closeDay).toBe("SUNDAY");
  });
  it("scores profile completeness", () => {
    expect(profileCompleteness({}).score).toBe(0);
    const full = profileCompleteness({ title: "A", categories: { primaryCategory: { name: "c" }, additionalCategories: [{}] }, phoneNumbers: { primaryPhone: "1" }, websiteUri: "https://a.com",
      regularHours: { periods: [{ openDay: "MONDAY", openTime: {}, closeDay: "MONDAY", closeTime: {} }] }, profile: { description: "x".repeat(260) }, storefrontAddress: { addressLines: ["a"] }, metadata: { hasVoiceOfMerchant: true } });
    expect(full).toEqual({ score: 100, missing: [] });
  });
  it("finds listing mismatches but ignores formatting", () => {
    const master = { name: "Annapurna Family Restaurant", phone: "+91 90000 00000", address: "Main Road, Wanaparthy, Telangana", website: "https://annapurna.in" };
    expect(listingMismatches(master, { name: "annapurna family restaurant", phone: "09000000000", address: "Main Road Wanaparthy", website: "www.annapurna.in" })).toEqual([]);
    expect(listingMismatches(master, { name: "Annapurna Hotel", phone: "9111111111", address: "Station Road, Kurnool", website: "" })).toEqual(["name", "phone", "address"]);
  });
});
