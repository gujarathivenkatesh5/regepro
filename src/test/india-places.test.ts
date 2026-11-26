import { describe, expect, it } from "vitest";
import { INDIA_DISTRICTS } from "@/lib/india-districts";
import { INDIA_STATES } from "@/lib/india-locations";
import {
  districtPath, districtsOf, isPlaceSlug, mandalPath, placePath, resolveDistrict, SITEMAP_PAGE, sitemapPages, stateVillages,
  subdistrictUnit, totalDistricts, totalMandals, totalPlaces,
} from "@/lib/india-places";

describe("all-India districts (owner's file + missing India Post places)", () => {
  it("covers every state and union territory", () => {
    for (const s of INDIA_STATES) expect(districtsOf(s.slug).length, s.slug).toBeGreaterThan(0);
  });
  it("only uses known state slugs", () => {
    const known = new Set(INDIA_STATES.map((s) => s.slug));
    for (const k of Object.keys(INDIA_DISTRICTS)) expect(known.has(k), k).toBe(true);
  });
  it("uses the 26 current Andhra Pradesh and 33 Telangana districts", () => {
    expect(districtsOf("andhra-pradesh").filter((d) => d.source === "c")).toHaveLength(26);
    expect(districtsOf("telangana").filter((d) => d.source === "c")).toHaveLength(33);
    expect(resolveDistrict("andhra-pradesh", "nandyal")?.district.name).toBe("Nandyal");
  });
  it("keeps districts the file was missing, from India Post", () => {
    for (const [s, d] of [["maharashtra", "mumbai"], ["west-bengal", "kolkata"], ["tamil-nadu", "chennai"], ["uttarakhand", "almora"]] as const)
      expect(districtsOf(s).find((x) => x.slug === d)?.source, `${s}/${d}`).toBe("p");
  });
  it("has every place from the file plus the missing India Post ones", () => {
    expect(totalDistricts()).toBe(677);
    expect(totalMandals()).toBe(9396);
    expect(totalPlaces()).toBe(707415);
    expect(totalPlaces()).toBeGreaterThan(620489);
  });
  it("rejects unknown places", () => {
    expect(resolveDistrict("andhra-pradesh", "atlantis")).toBeNull();
    expect(resolveDistrict("narnia", "kurnool")).toBeNull();
  });
});

describe("sub-district words", () => {
  it("says mandal in Andhra Pradesh and Telangana", () => {
    expect(subdistrictUnit("andhra-pradesh")).toBe("mandal");
    expect(subdistrictUnit("telangana")).toBe("mandal");
  });
  it("says taluk in Karnataka, tehsil in Uttar Pradesh, block in Bihar", () => {
    expect(subdistrictUnit("karnataka")).toBe("taluk");
    expect(subdistrictUnit("uttar-pradesh")).toBe("tehsil");
    expect(subdistrictUnit("bihar")).toBe("block");
  });
});

describe("place slugs, paths and sitemaps", () => {
  it("accepts clean slugs only", () => {
    expect(isPlaceSlug("old-bus-stand-road")).toBe(true);
    for (const bad of ["", "Kurnool", "../etc", "a--b", "-a", "a b", "x".repeat(121)]) expect(isPlaceSlug(bad), bad).toBe(false);
  });
  it("builds district, mandal and village URLs", () => {
    expect(districtPath("andhra-pradesh", "kurnool")).toBe("/india/andhra-pradesh/district/kurnool");
    expect(mandalPath("andhra-pradesh", "kurnool", "adoni")).toBe("/india/andhra-pradesh/district/kurnool/adoni");
    expect(placePath("andhra-pradesh", "kurnool", "adoni", "pedda-tumbalam")).toBe("/india/andhra-pradesh/district/kurnool/adoni/pedda-tumbalam");
  });
  it("keeps every sitemap file under Google's 50,000-URL limit", () => {
    expect(SITEMAP_PAGE).toBeLessThanOrEqual(50_000);
    const up = stateVillages("uttar-pradesh");
    expect(up).toBeGreaterThan(100_000);
    expect(sitemapPages("uttar-pradesh")).toBe(1 + Math.ceil(up / SITEMAP_PAGE));
    expect(sitemapPages("chandigarh")).toBe(2);
    expect(sitemapPages("narnia")).toBe(0);
  });
});
