import { describe, expect, it } from "vitest";
import { geoapifyLocations } from "@/lib/business-location";

describe("worldwide business location mapping", () => {
  it("maps villages, districts and Indian postal codes without inventing a street", () => {
    const result = geoapifyLocations({ features: [{ properties: { formatted: "Orvakal, Andhra Pradesh, India", village: "Orvakal", county: "Kurnool", state: "Andhra Pradesh", country: "India", postcode: "518010", lat: 15.6, lon: 78.1 } }] });
    expect(result[0]).toMatchObject({ city: "Orvakal", district: "Kurnool", country: "India", postalCode: "518010", address: "", latitude: 15.6, longitude: 78.1 });
  });
  it("allows countries without district/state and preserves international postal codes", () => {
    expect(geoapifyLocations({ features: [{ properties: { formatted: "Singapore 238823", city: "Singapore", country: "Singapore", postcode: "238823", lat: 1.3, lon: 103.8 } }] })[0]).toMatchObject({ state: "", district: "", country: "Singapore", postalCode: "238823" });
  });
  it("populates an actual street address only when the provider supplies a street", () => {
    expect(geoapifyLocations({ features: [{ properties: { formatted: "10 Downing Street, London", street: "Downing Street", housenumber: "10", address_line1: "10 Downing Street", city: "London", country: "United Kingdom", postcode: "SW1A 2AA", lat: 51.5, lon: -0.1 } }] })[0]?.address).toBe("10 Downing Street");
  });
  it("rejects invalid coordinates, deduplicates results and caps suggestions", () => {
    expect(geoapifyLocations({ features: [{ properties: { formatted: "Invalid", lat: 91, lon: 0 } }] })).toEqual([]);
    const feature = { properties: { formatted: "Same place", lat: 10, lon: 20 } };
    expect(geoapifyLocations({ features: [feature, feature] })).toHaveLength(1);
    expect(geoapifyLocations({ features: Array.from({ length: 10 }, (_, i) => ({ properties: { formatted: `Place ${i}`, lat: i, lon: i } })) })).toHaveLength(6);
  });
});