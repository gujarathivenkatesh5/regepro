import { describe, expect, it } from "vitest";
import { cleanQrPublicId, dropOffRate, groupQrRows, parseQrContext, parseQrResolved, qrPermanentLink, qrPlace, qrRowState, qrTypeLabel, type QrReportRow } from "@/lib/review-qr";
import { resolveInherited, locationOff, resolveLocationPlatforms, rowsForLocation, parsePublicLocations, type PublicLocations } from "@/lib/review-locations";
import type { PublicPlatformRow } from "@/lib/review-platforms";

const LOC_A = "11111111-1111-4111-8111-111111111111";
const LOC_B = "22222222-2222-4222-8222-222222222222";
const locations: PublicLocations = { allowOther: false, locations: [
  { id: LOC_A, name: "Main Branch", area: "Kurnool", type: "branch", typeLabel: "", isDefault: true, coverage: [], off: [] },
  { id: LOC_B, name: "North Area", area: "", type: "service_area", typeLabel: "", isDefault: false, coverage: [], off: ["zomato", "google"] },
] };

describe("permanent QR link", () => {
  it("uses only the opaque code and never changes shape", () => {
    expect(qrPermanentLink("https://www.reviewgeniepro.in/", "abcdefgh234567")).toBe("https://www.reviewgeniepro.in/qr/abcdefgh234567");
  });
  it("accepts only a 14-character code", () => {
    expect(cleanQrPublicId(" ABCDEFGH234567 ")).toBe("abcdefgh234567");
    expect(cleanQrPublicId("short")).toBe("");
    expect(cleanQrPublicId("abcdefgh23456/")).toBe("");
    expect(cleanQrPublicId(null)).toBe("");
  });
});

describe("what a scanned QR opens", () => {
  it("opens the saved business and source only for a usable QR", () => {
    expect(parseQrResolved({ state: "ok", business: "BIZ-ABCDEFGH", src: "qr-abc", kind: "location" })).toEqual({ state: "ok", business: "BIZ-ABCDEFGH", src: "qr-abc", kind: "location" });
  });
  it("never opens anything for an inactive, replaced or unavailable QR", () => {
    for (const state of ["inactive", "removed", "replaced", "business_unavailable", "location_unavailable", "not_found"]) {
      expect(parseQrResolved({ state, business: "BIZ-ABCDEFGH", src: "qr-abc", kind: "main" })).toEqual({ state });
    }
  });
  it("treats an unexpected answer as an error instead of guessing a destination", () => {
    expect(parseQrResolved(null)).toEqual({ state: "error" });
    expect(parseQrResolved({ state: "ok", business: "", src: "qr-abc", kind: "main" })).toEqual({ state: "error" });
    expect(parseQrResolved({ state: "ok", business: "B", src: "bad src", kind: "main" })).toEqual({ state: "error" });
    expect(parseQrResolved({ state: "moved" })).toEqual({ state: "error" });
  });
});

describe("location chosen by the QR", () => {
  it("a location QR chooses exactly its own location", () => {
    expect(qrPlace(parseQrContext({ kind: "location", locationState: "ok", locationId: LOC_B }), locations)).toEqual({ locked: { kind: "location", id: LOC_B }, blocked: false });
  });
  it("a Main Business or staff QR without a location leaves the choice to the customer", () => {
    expect(qrPlace(parseQrContext({ kind: "main", locationState: "none" }), locations)).toEqual({ locked: null, blocked: false });
    expect(qrPlace(null, locations)).toEqual({ locked: null, blocked: false });
  });
  it("stops instead of offering another location when the QR's location is unavailable", () => {
    expect(qrPlace(parseQrContext({ kind: "location", locationState: "unavailable" }), locations)).toEqual({ locked: null, blocked: true });
    expect(qrPlace(parseQrContext({ kind: "location", locationState: "ok", locationId: "33333333-3333-4333-8333-333333333333" }), locations)).toEqual({ locked: null, blocked: true });
  });
  it("ignores a malformed context", () => {
    expect(parseQrContext({ kind: "location", locationState: "ok" })).toBeNull();
    expect(parseQrContext({ kind: 5, locationState: "none" })).toBeNull();
  });
});

describe("platform switched off for one location", () => {
  const row = (id: string, key: string, loc: string | null): PublicPlatformRow => ({ destination_id: id, platform_key: key, display_name: key, branch_name: "", destination_url: `https://example.com/${id}`, location_id: loc });
  const rows = [row("z-biz", "zomato", null), row("f-biz", "facebook", null)];
  const google = { url: "https://search.google.com/local/writereview?placeid=ChIJbusiness00", kind: "google_review" as const };
  it("does not fall back to the business link at that location", () => {
    expect(rowsForLocation(rows, LOC_B, true, locationOff(locations, LOC_B)).map((r) => r.destination_id)).toEqual(["f-biz"]);
    expect(resolveLocationPlatforms(google, rows, null, LOC_B, true, locationOff(locations, LOC_B)).map((p) => p.key)).toEqual(["facebook"]);
  });
  it("still shows the business links at other locations", () => {
    expect(resolveLocationPlatforms(google, rows, null, LOC_A, true, locationOff(locations, LOC_A)).map((p) => p.key)).toEqual(["google", "zomato", "facebook"]);
  });
  it("reads the switched-off list from the public data and labels it for the owner", () => {
    const parsed = parsePublicLocations({ allowOther: false, locations: [{ id: LOC_B, name: "North", off: ["zomato", 7] }] });
    expect(parsed.locations[0]?.off).toEqual(["zomato"]);
    expect(resolveInherited([{ name: "this location", setting: { mode: "off" } }], "https://example.com/biz")).toEqual({ status: "off", value: "", from: "this location" });
  });
});

describe("QR labels, states and report maths", () => {
  it("names every QR type", () => {
    expect(qrTypeLabel("main")).toBe("Main Business");
    expect(qrTypeLabel("service_area")).toBe("Service area");
    expect(qrTypeLabel("something-new")).toBe("QR");
  });
  it("a replaced QR is shown as replaced even when also deleted or off", () => {
    expect(qrRowState({ active: false, replaced_at: "2026-12-18", deleted_at: "2026-12-19" })).toBe("replaced");
    expect(qrRowState({ active: false })).toBe("inactive");
    expect(qrRowState({ active: true })).toBe("active");
    expect(qrRowState({ active: false, deleted_at: "2026-12-19" })).toBe("deleted");
  });
  it("drop-off is the share of sessions that never opened a platform", () => {
    expect(dropOffRate(8, 2)).toBe(75);
    expect(dropOffRate(0, 0)).toBeNull();
    expect(dropOffRate(2, 5)).toBe(0);
  });
  it("groups QR codes without counting a session twice", () => {
    const base: QrReportRow = { id: "", label: "", kind: "staff", active: true, auto: false, deleted: false, replaced: false, location_id: null, location: "", staff: "", requests: 0, failures: 0, visits: 0, sessions: 0, started: 0, generated: 0, copied: 0, selected: 0, opened: 0, confirmed: 0 };
    const rows = [{ ...base, id: "1", staff: "Ravi", sessions: 3, requests: 5 }, { ...base, id: "2", staff: "Ravi", sessions: 2, requests: 1 }, { ...base, id: "3", kind: "main", sessions: 4 }];
    expect(groupQrRows(rows, "staff")).toEqual([{ key: "Ravi", codes: 2, requests: 6, sessions: 5, generated: 0, opened: 0, confirmed: 0 }]);
    expect(groupQrRows(rows, "kind").map((g) => [g.key, g.sessions])).toEqual([["Staff member", 5], ["Main Business", 4]]);
  });
});
