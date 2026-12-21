import { describe, expect, it } from "vitest";
import { CATALOG, catalogBySlug, liveCatalog, locationEligible } from "@/lib/catalog";
import { allIndiaPaths, availabilityNote, INDIA_STATES, resolveIndiaPage } from "@/lib/india-locations";
import { BLOG_POSTS } from "@/lib/blog";

describe("public catalogue", () => {
  it("has unique slugs and related links that exist", () => {
    expect(new Set(CATALOG.map((c) => c.slug)).size).toBe(CATALOG.length);
    for (const c of CATALOG) for (const r of c.related) expect(catalogBySlug(r), `${c.slug} → ${r}`).toBeDefined();
  });
  it("marks built modules as live and unbuilt modules as coming soon", () => {
    for (const slug of ["google-business-profile-management", "website-seo-audit", "erp-inventory-finance"]) {
      expect(catalogBySlug(slug)?.status).toBe("live");
    }
    expect(catalogBySlug("local-seo-rank-tracking")?.status).toBe("coming_soon");
    expect(liveCatalog().some((c) => c.slug === "ai-review-writer")).toBe(true);
  });
  it("creates location pages only for live products", () => {
    expect(locationEligible(catalogBySlug("local-seo-rank-tracking")!)).toBe(false);
    expect(locationEligible(catalogBySlug("erp-inventory-finance")!)).toBe(true);
    expect(locationEligible(catalogBySlug("setup-onboarding")!)).toBe(false);
    expect(resolveIndiaPage("andhra-pradesh", "kurnool", "local-seo-rank-tracking")).toBeNull();
  });
});

describe("India location pages", () => {
  it("lists all 28 states and 8 union territories", () => {
    expect(INDIA_STATES.filter((s) => s.kind === "state")).toHaveLength(28);
    expect(INDIA_STATES.filter((s) => s.kind === "ut")).toHaveLength(8);
  });
  it("never lets a state, city and product share a URL segment", () => {
    const products = new Set(CATALOG.map((c) => c.slug));
    for (const s of INDIA_STATES) {
      expect(products.has(s.slug)).toBe(false);
      expect(new Set(s.cities.map((c) => c.slug)).size).toBe(s.cities.length);
      for (const c of s.cities) expect(products.has(c.slug)).toBe(false);
    }
  });
  it("resolves each URL depth to the right page type", () => {
    expect(resolveIndiaPage("andhra-pradesh")?.type).toBe("state");
    expect(resolveIndiaPage("ai-review-writer")?.type).toBe("india-product");
    expect(resolveIndiaPage("andhra-pradesh", "kurnool")?.type).toBe("city");
    expect(resolveIndiaPage("telangana", "crm-software")?.type).toBe("state-product");
    expect(resolveIndiaPage("telangana", "hyderabad", "hrms-software")?.type).toBe("city-product");
    expect(resolveIndiaPage("telangana", "kurnool")).toBeNull(); // Kurnool is in Andhra Pradesh
    expect(resolveIndiaPage("atlantis")).toBeNull();
  });
  it("every sitemap path resolves and paths are unique", () => {
    const paths = allIndiaPaths();
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) {
      const [, , a, b, c] = p.split("/");
      expect(resolveIndiaPage(a!, b, c), p).not.toBeNull();
    }
  });
  it("never claims a local office outside the registered city", () => {
    expect(availabilityNote("Kurnool")).toContain("do not have a local office");
    expect(availabilityNote("Mumbai")).toContain("registered address is in Mumbai");
  });
});

describe("blog", () => {
  it("has unique slugs and links only to real products", () => {
    expect(new Set(BLOG_POSTS.map((p) => p.slug)).size).toBe(BLOG_POSTS.length);
    for (const p of BLOG_POSTS) for (const r of p.related) expect(catalogBySlug(r)).toBeDefined();
  });
});
