import { describe, expect, it } from "vitest";
import { ENTITY_TYPES, ENTITY_TYPE_IDS, ID_ALPHABET, entityTypeForCollection, entityTypeOf, formatPublicId, generatePublicId, isValidPublicId, legacyKindOf, looksLikeId, normalisePublicId } from "@/lib/public-ids";
import { BUSINESS_SECTIONS, businessSectionPath, isBusinessSection, recordPath, workspaceTarget } from "@/lib/route-builder";
import { isPlausiblePlaceId, parseCoordinates, parseMapsUrl, parsePlaceCsv, placesToCsv } from "@/lib/place-ids";
import { credentialHealth, isOfficialShortcutUrl, maskSecret } from "@/lib/dev-shortcuts";

describe("public ID engine", () => {
  it("generates exactly 10 characters by default, prefix included", () => {
    const id = generatePublicId("business");
    expect(id).toHaveLength(10);
    expect(id.startsWith("BUS")).toBe(true);
    expect(isValidPublicId(id, 10)).toBe(true);
  });
  it("generates exactly 8 characters when configured", () => {
    const id = generatePublicId("agency", 8);
    expect(id).toHaveLength(8);
    expect(id.startsWith("AGY")).toBe(true);
    expect(isValidPublicId(id, 8)).toBe(true);
  });
  it("never uses the confusing characters O, 0, I or 1 in the random part", () => {
    expect(ID_ALPHABET).not.toMatch(/[O0I1]/);
    for (let i = 0; i < 200; i++) expect(generatePublicId("customer").slice(3)).not.toMatch(/[O0I1]/);
  });
  it("gives every entity type a unique 3-letter prefix", () => {
    const prefixes = ENTITY_TYPE_IDS.map((t) => ENTITY_TYPES[t].prefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const p of prefixes) expect(p).toMatch(/^[A-Z]{3}$/);
  });
  it("rejects wrong lengths, unknown prefixes and confusing characters", () => {
    expect(isValidPublicId("BUS7K92M8")).toBe(false); // 9 characters
    expect(isValidPublicId("BUS7K92M8XYZ")).toBe(false); // 12 characters
    expect(isValidPublicId("ZZZ7K92M8X")).toBe(false); // unknown prefix
    expect(isValidPublicId("BUS7K92M0X")).toBe(false); // contains 0
  });
  it("detects the entity type from the prefix and accepts dashes/lowercase", () => {
    expect(entityTypeOf("bus-7k92m8xa")).toBe(null); // 11 chars
    expect(normalisePublicId(" bus-7k92-m8x ")).toBe("BUS7K92M8X");
    expect(entityTypeOf("bus-7k92-m8x")).toBe("business");
    expect(entityTypeOf("LOC9T3BH7")).toBe(null);
    expect(entityTypeOf("LOC9T3B6H7".replace("6", "8"))).toBe("location");
    expect(formatPublicId("BUS7K92M8X")).toBe("BUS-7K92M8X");
  });
  it("recognises legacy BIZ codes, old organization codes and six-digit business numbers", () => {
    expect(legacyKindOf("BIZ-TFSH4RGK")).toBe("bid");
    expect(legacyKindOf("AGY-8P3L6Q5R")).toBe("org");
    expect(legacyKindOf("123456")).toBe("number");
    expect(looksLikeId("hello")).toBe(false);
  });
});

describe("route builder", () => {
  it("builds lowercase canonical record URLs", () => {
    expect(recordPath("business", "bus7k92m8x")).toBe("/dashboard/businesses/BUS7K92M8X");
    expect(recordPath("qr_code", "QRC6B9T4P8")).toBe("/dashboard/qr-codes/QRC6B9T4P8");
    expect(recordPath("api_config", "API9M42K7W")).toBe("/dashboard/api-settings/API9M42K7W");
    expect(businessSectionPath("BUS7K92M8X", "review-platforms")).toBe("/dashboard/businesses/BUS7K92M8X/review-platforms");
  });
  it("maps every collection back to exactly one entity type", () => {
    for (const t of ENTITY_TYPE_IDS) expect(entityTypeForCollection(ENTITY_TYPES[t].collection)).toBe(t);
  });
  it("covers the business sections from the brief", () => {
    for (const s of ["overview", "reviews", "review-platforms", "campaigns", "qr-codes", "social", "locations", "integrations", "api-settings", "analytics", "reports", "settings"]) expect(isBusinessSection(s)).toBe(true);
    expect(BUSINESS_SECTIONS["api-settings"]).toBe("aiconfig");
    expect(isBusinessSection("toString")).toBe(false);
  });
  it("sends records to their working screen", () => {
    expect(workspaceTarget({ entity_type: "business", entity_key: "123456", business_id: "123456", group_id: null })).toEqual({ to: "/manage/$businessId", params: { businessId: "123456" }, search: {} });
    expect(workspaceTarget({ entity_type: "customer", entity_key: "x", business_id: "123456", group_id: null })).toEqual({ to: "/manage/$businessId", params: { businessId: "123456" }, search: { tab: "customers" } });
    expect(workspaceTarget({ entity_type: "location", entity_key: "x", business_id: "123456", group_id: null })).toEqual({ to: "/api-center", search: { tab: "places", business: "123456" } });
  });
});

describe("Place ID helpers", () => {
  it("validates Place ID format", () => {
    expect(isPlausiblePlaceId("ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe(true);
    expect(isPlausiblePlaceId("short")).toBe(false);
    expect(isPlausiblePlaceId("ChIJ bad id with spaces")).toBe(false);
  });
  it("parses coordinates within range only", () => {
    expect(parseCoordinates("17.385, 78.4867")).toEqual({ lat: 17.385, lng: 78.4867 });
    expect(parseCoordinates("97.1, 10")).toBeNull();
  });
  it("reads place IDs and coordinates from Google Maps links, and rejects other sites", () => {
    expect(parseMapsUrl("https://www.google.com/maps/search/?api=1&query=x&query_place_id=ChIJN1t_tDeuEmsRUsoyG83frY4")?.placeId).toBe("ChIJN1t_tDeuEmsRUsoyG83frY4");
    expect(parseMapsUrl("https://www.google.com/maps/place/Cafe+One/@17.38,78.48,17z")?.coords).toEqual({ lat: 17.38, lng: 78.48 });
    expect(parseMapsUrl("https://evil.example.com/maps?place_id=ChIJN1t_tDeuEmsRUsoyG83frY4")).toBeNull();
  });
  it("round-trips CSV and neutralises spreadsheet formulas", () => {
    const csv = placesToCsv([{ place_id: "ChIJN1t_tDeuEmsRUsoyG83frY4", label: "=HYPERLINK(1)", address: "Road, City", latitude: 1, longitude: 2, branch: "", verification_status: "unverified", public_id: "LOC9T3B8H7" }]);
    expect(csv).toContain("'=HYPERLINK(1)");
    const parsed = parsePlaceCsv(csv);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.address).toBe("Road, City");
    expect(parsePlaceCsv("place_id\nnot valid!").errors[0]).toContain("not a valid Place ID");
  });
});

describe("shortcuts and credentials", () => {
  it("accepts only https links on official provider domains", () => {
    expect(isOfficialShortcutUrl("https://console.cloud.google.com/apis/credentials")).toBe(true);
    expect(isOfficialShortcutUrl("https://dashboard.razorpay.com/")).toBe(true);
    expect(isOfficialShortcutUrl("http://console.cloud.google.com/")).toBe(false);
    expect(isOfficialShortcutUrl("https://google.com.evil.io/")).toBe(false);
    expect(isOfficialShortcutUrl("javascript:alert(1)")).toBe(false);
  });
  it("only ever shows the last four characters of a secret", () => {
    expect(maskSecret("abcd")).toBe("•••• abcd");
    expect(maskSecret(null)).toBe("—");
  });
  it("never reports an untested credential as connected", () => {
    const now = new Date("2026-11-25T00:00:00Z");
    expect(credentialHealth({ status: "untested", token_expires_at: null, revoked_at: null }, now)).toBe("untested");
    expect(credentialHealth({ status: "ok", token_expires_at: "2026-11-24T00:00:00Z", revoked_at: null }, now)).toBe("expired");
    expect(credentialHealth({ status: "ok", token_expires_at: "2026-11-27T00:00:00Z", revoked_at: null }, now)).toBe("expiring");
    expect(credentialHealth({ status: "ok", token_expires_at: null, revoked_at: "2026-11-01T00:00:00Z" }, now)).toBe("revoked");
  });
});
