import { describe, expect, it } from "vitest";
import { analyzeHtml, auditScore, isPublicHttpUrl, pageFindings, robotsAllows, siteFindings } from "@/lib/seo-audit";

const good = `<!doctype html><html lang="en"><head><title>Best Biryani in Wanaparthy | Annapurna Restaurant</title>
<meta name="description" content="Family restaurant in Wanaparthy serving fresh biryani, meals and tiffins. Open daily from 7 am. Call to book a table today.">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="canonical" href="https://example.com/">
<meta property="og:title" content="x"><meta property="og:image" content="https://example.com/a.jpg">
<script type="application/ld+json">{"@type":"Restaurant","name":"A"}</script></head>
<body><h1>Annapurna</h1><img src="a.jpg" alt="Biryani"><a href="/menu">Menu</a><a href="https://other.com">x</a>${"<p>word </p>".repeat(300)}</body></html>`;

describe("website audit", () => {
  it("blocks private and local addresses", () => {
    expect(isPublicHttpUrl("https://example.com")).toBe(true);
    expect(isPublicHttpUrl("http://localhost:3000")).toBe(false);
    expect(isPublicHttpUrl("http://192.168.1.5")).toBe(false);
    expect(isPublicHttpUrl("http://10.0.0.1/x")).toBe(false);
    expect(isPublicHttpUrl("http://169.254.169.254/latest")).toBe(false);
    expect(isPublicHttpUrl("ftp://example.com")).toBe(false);
    expect(isPublicHttpUrl("https://example.com:8443")).toBe(false);
  });
  it("finds nothing serious on a well-built page", () => {
    const p = analyzeHtml("https://example.com/", good);
    expect(p.internalLinks).toEqual(["https://example.com/menu"]);
    expect(p.schemaTypes).toEqual(["Restaurant"]);
    expect(pageFindings(p).filter((f) => f.severity === "high")).toEqual([]);
  });
  it("flags a missing title, phone setup and schema", () => {
    const p = analyzeHtml("http://example.com/", "<html><body><img src=x></body></html>");
    const titles = pageFindings(p).map((f) => f.title);
    expect(titles).toContain("Missing page title");
    expect(titles).toContain("Not set up for phones");
    expect(titles).toContain("Page not on HTTPS");
    expect(titles).toContain("No business details for Google (schema)");
  });
  it("scores 100 with no problems and lower with high problems", () => {
    expect(auditScore([])).toBe(100);
    expect(auditScore(siteFindings({ robotsTxt: false, sitemap: false, duplicateTitles: [] }))).toBe(95);
  });
  it("respects robots.txt", () => {
    const r = "User-agent: *\nDisallow: /admin\nAllow: /admin/public";
    expect(robotsAllows(r, "/admin/x")).toBe(false);
    expect(robotsAllows(r, "/admin/public/a")).toBe(true);
    expect(robotsAllows(r, "/menu")).toBe(true);
  });
});
