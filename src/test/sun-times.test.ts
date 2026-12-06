import { describe, expect, it } from "vitest";
import { formatLocalTime, localDay, sunTimes, utcOffset } from "@/lib/sun-times";
import { geoapifyLocations, validTimeZone } from "@/lib/business-location";

const minutes = (d: Date | null, tz: string) => {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(d!).split(":").map(Number);
  return h! * 60 + m!;
};

describe("sunrise and sunset from the business location", () => {
  it("matches published times for London on the June solstice (04:43 / 21:21 BST)", () => {
    const t = sunTimes("2024-06-21", 51.5074, -0.1278);
    expect(Math.abs(minutes(t.sunrise, "Europe/London") - (4 * 60 + 43))).toBeLessThanOrEqual(3);
    expect(Math.abs(minutes(t.sunset, "Europe/London") - (21 * 60 + 21))).toBeLessThanOrEqual(3);
  });
  it("matches published times for New York on 20 June 2024 (05:25 / 20:31 EDT)", () => {
    const t = sunTimes("2024-06-20", 40.7128, -74.006);
    expect(Math.abs(minutes(t.sunrise, "America/New_York") - (5 * 60 + 25))).toBeLessThanOrEqual(3);
    expect(Math.abs(minutes(t.sunset, "America/New_York") - (20 * 60 + 31))).toBeLessThanOrEqual(3);
  });
  it("reports midnight sun and polar night instead of inventing times", () => {
    expect(sunTimes("2024-06-21", 69.65, 18.96).polar).toBe("day");
    expect(sunTimes("2024-12-21", 69.65, 18.96).polar).toBe("night");
  });
  it("refuses invalid dates or coordinates", () => {
    expect(sunTimes("bad", 0, 0).sunrise).toBeNull();
    expect(sunTimes("2024-01-01", 95, 0).polar).toBeNull();
  });
  it("uses the location's own calendar day and offset, including daylight saving", () => {
    const at = new Date("2024-01-01T20:00:00Z");
    expect(localDay("Asia/Kolkata", at)).toBe("2024-01-02");
    expect(localDay("America/New_York", at)).toBe("2024-01-01");
    expect(utcOffset("Asia/Kolkata", at)).toBe("UTC+05:30");
    expect(utcOffset("America/New_York", new Date("2024-07-01T12:00:00Z"))).toBe("UTC-04:00");
    expect(formatLocalTime(null, "Asia/Kolkata")).toBe("—");
  });
});

describe("location time zone and codes", () => {
  it("keeps the provider's IANA time zone and ISO codes", () => {
    const [loc] = geoapifyLocations({ features: [{ properties: { formatted: "Kurnool", city: "Kurnool", country: "India", country_code: "in", state_code: "ap", timezone: { name: "Asia/Kolkata", offset_STD: "+05:30" }, lat: 15.8, lon: 78.0 } }] });
    expect(loc).toMatchObject({ countryCode: "IN", stateCode: "AP", timezone: "Asia/Kolkata" });
  });
  it("drops unknown time zones so the owner enters one instead", () => {
    expect(validTimeZone("Mars/Olympus")).toBe("");
    expect(validTimeZone("Europe/Paris")).toBe("Europe/Paris");
  });
});

import { shortPlace } from "@/lib/business-location";
describe("one-line place name from a picked location", () => {
  const base = { label: "Full label", address: "", postalCode: "", latitude: 0, longitude: 0, countryCode: "", stateCode: "", timezone: "" };
  it("joins the available parts without repeats", () => {
    expect(shortPlace({ ...base, locality: "", city: "Kurnool", district: "Kurnool", state: "Andhra Pradesh", country: "India" })).toBe("Kurnool, Andhra Pradesh, India");
  });
  it("falls back to the provider label and respects the length limit", () => {
    expect(shortPlace({ ...base, locality: "", city: "", district: "", state: "", country: "" })).toBe("Full label");
    expect(shortPlace({ ...base, locality: "Area", city: "City", district: "", state: "State", country: "Country" }, 12).length).toBeLessThanOrEqual(12);
  });
});
