import { describe, expect, it } from "vitest";
import { nominatimLocations } from "@/lib/business-location";

describe("OpenStreetMap fallback locations", () => {
  it("maps an Indian village with district and state code", () => {
    const [loc] = nominatimLocations([{ lat: "15.6", lon: "78.1", display_name: "Orvakal, Kurnool, Andhra Pradesh, 518010, India", address: { village: "Orvakal", state_district: "Kurnool", state: "Andhra Pradesh", "ISO3166-2-lvl4": "IN-AP", postcode: "518010", country: "India", country_code: "in" } }]);
    expect(loc).toMatchObject({ city: "Orvakal", district: "Kurnool", state: "Andhra Pradesh", stateCode: "AP", postalCode: "518010", countryCode: "IN", latitude: 15.6, longitude: 78.1, timezone: "" });
  });
  it("builds a street address only when there is a road", () => {
    expect(nominatimLocations([{ lat: "51.5", lon: "-0.1", display_name: "10 Downing Street", address: { house_number: "10", road: "Downing Street", city: "London", country: "United Kingdom" } }])[0]?.address).toBe("10 Downing Street");
    expect(nominatimLocations([{ lat: "1.3", lon: "103.8", display_name: "Singapore", address: { country: "Singapore" } }])[0]?.address).toBe("");
  });
  it("drops invalid and duplicate points and keeps at most six", () => {
    expect(nominatimLocations([{ lat: "91", lon: "0", display_name: "Bad" }])).toEqual([]);
    const same = { lat: "1", lon: "1", display_name: "Same" };
    expect(nominatimLocations([same, same])).toHaveLength(1);
    expect(nominatimLocations(Array.from({ length: 10 }, (_, i) => ({ lat: String(i), lon: String(i), display_name: `P${i}` })))).toHaveLength(6);
  });
});
