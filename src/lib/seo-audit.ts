// Pure website-audit rules: read one page's HTML, list problems with plain fixes, and score the site.
// Used by the audit server function and covered by src/test/seo-audit.test.ts.

export type Severity = "high" | "medium" | "low";
export type Finding = { category: string; severity: Severity; title: string; detail: string; fix: string; url?: string };
export type PageFacts = {
  url: string; status: number; title: string; description: string; h1: string[]; canonical: string; robots: string; viewport: boolean; lang: string;
  images: number; imagesNoAlt: number; internalLinks: string[]; externalLinks: number; schemaTypes: string[]; ogTitle: boolean; ogImage: boolean;
  words: number; bytes: number; ms: number;
};

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
function meta(html: string, attr: "name" | "property", key: string): string | null {
  const re = new RegExp(`<meta[^>]+${attr}=["']${key}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  if (!tag) return null;
  return decode(tag.match(/content=["']([^"']*)["']/i)?.[1] ?? "");
}

/** Blocks local and private addresses so the audit can only fetch public websites. */
export function isPublicHttpUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) return false;
  if (u.port && !["80", "443"].includes(u.port)) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h.includes(".") || h === "localhost" || /\.(local|internal|localhost|lan|home|corp)$/.test(h)) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number) as [number, number];
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false;
  }
  if (h.includes(":")) return false; // IPv6 literals are not allowed
  return true;
}

export function analyzeHtml(url: string, html: string, status = 200, ms = 0): PageFacts {
  const base = new URL(url);
  const head = html.slice(0, 200_000);
  const title = decode(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const h1 = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => decode((m[1] ?? "").replace(/<[^>]+>/g, " "))).filter(Boolean);
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const links = [...html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)].map((m) => m[1] ?? "");
  const internal = new Set<string>(); let external = 0;
  for (const l of links) {
    if (/^(mailto|tel|javascript|whatsapp):/i.test(l)) continue;
    try {
      const u = new URL(l, base);
      if (u.hostname === base.hostname) { u.hash = ""; internal.add(u.toString()); } else external++;
    } catch { /* ignore */ }
  }
  const schemaTypes = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((m) => [...(m[1] ?? "").matchAll(/"@type"\s*:\s*"([^"]+)"/g)].map((x) => x[1] ?? "")).filter(Boolean);
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
  return {
    url, status, title, description: meta(head, "name", "description") ?? "", h1,
    canonical: head.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1] ?? "",
    robots: meta(head, "name", "robots") ?? "", viewport: meta(head, "name", "viewport") !== null,
    lang: head.match(/<html[^>]*\blang=["']([^"']+)["']/i)?.[1] ?? "",
    images: imgs.length, imagesNoAlt: imgs.filter((i) => !/\balt=["'][^"']+["']/i.test(i)).length,
    internalLinks: [...internal], externalLinks: external, schemaTypes: [...new Set(schemaTypes)],
    ogTitle: meta(head, "property", "og:title") !== null, ogImage: meta(head, "property", "og:image") !== null,
    words: decode(text).split(" ").filter((w) => w.length > 1).length, bytes: html.length, ms,
  };
}

export function pageFindings(p: PageFacts): Finding[] {
  const f: Finding[] = [];
  const add = (category: string, severity: Severity, title: string, detail: string, fix: string) => f.push({ category, severity, title, detail, fix, url: p.url });
  if (p.status >= 400) add("Technical", "high", `Page returns error ${p.status}`, "Visitors and Google see an error page.", "Fix or redirect this address to a working page.");
  if (!p.title) add("Titles", "high", "Missing page title", "Google shows the title as the blue link in results.", "Add a title of 30–60 characters with your main service and town.");
  else if (p.title.length > 65) add("Titles", "low", "Page title is long", `${p.title.length} characters — Google cuts it after about 60.`, "Shorten the title to under 60 characters.");
  else if (p.title.length < 20) add("Titles", "medium", "Page title is very short", `“${p.title}” says little about the page.`, "Use 30–60 characters: service + town + business name.");
  if (!p.description) add("Descriptions", "medium", "Missing meta description", "Google may pick random text for the snippet.", "Add a 120–155 character description with a call to action.");
  else if (p.description.length > 165) add("Descriptions", "low", "Meta description is long", `${p.description.length} characters.`, "Keep it under 155 characters.");
  if (p.h1.length === 0) add("Headings", "medium", "No main heading (H1)", "Each page should have one clear main heading.", "Add one H1 that says what the page is about.");
  else if (p.h1.length > 1) add("Headings", "low", "More than one main heading", `${p.h1.length} H1 headings found.`, "Keep one H1 and turn the others into H2.");
  if (!p.viewport) add("Mobile", "high", "Not set up for phones", "No mobile viewport tag, so phones show a zoomed-out desktop page.", "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">.");
  if (/noindex/i.test(p.robots)) add("Indexing", "high", "Page is hidden from Google", "The robots tag says noindex.", "Remove noindex if this page should appear in search.");
  if (!p.canonical) add("Indexing", "low", "No canonical address", "Helps Google pick one address when the same page has several.", "Add a canonical link to the page's main address.");
  if (!p.lang) add("Technical", "low", "Page language not set", "Screen readers and search engines guess the language.", "Add lang=\"en\" (or your language) on the <html> tag.");
  if (p.imagesNoAlt > 0) add("Images", p.imagesNoAlt > 5 ? "medium" : "low", `${p.imagesNoAlt} of ${p.images} images have no description (alt text)`, "Google and blind visitors can't tell what the images show.", "Add short alt text to each meaningful image.");
  if (p.schemaTypes.length === 0) add("Structured data", "medium", "No business details for Google (schema)", "Schema tells Google your name, address, hours and services.", "Add LocalBusiness JSON-LD with name, address, phone, hours and URL.");
  if (!p.ogTitle || !p.ogImage) add("Social sharing", "low", "Missing social sharing tags", "Links shared on WhatsApp/Facebook show no proper title or picture.", "Add og:title, og:description and og:image tags.");
  if (p.words < 250 && p.status < 400) add("Content", "medium", "Very little text on the page", `About ${p.words} words.`, "Add helpful text: services, area served, prices or FAQs (only true facts).");
  if (p.bytes > 1_500_000) add("Speed", "medium", "Page is heavy", `${Math.round(p.bytes / 1024)} KB of HTML.`, "Remove unused code and inline data; compress the page.");
  if (p.ms > 3000) add("Speed", "medium", "Page answered slowly", `${(p.ms / 1000).toFixed(1)} s for the first response.`, "Check hosting, caching and heavy plugins.");
  if (!p.url.startsWith("https://")) add("Security", "high", "Page not on HTTPS", "Browsers mark it as not secure.", "Turn on HTTPS and redirect http to https.");
  return f;
}

export function siteFindings(o: { robotsTxt: boolean; sitemap: boolean; duplicateTitles: string[] }): Finding[] {
  const f: Finding[] = [];
  if (!o.robotsTxt) f.push({ category: "Indexing", severity: "low", title: "No robots.txt file", detail: "Search engines look for /robots.txt first.", fix: "Add a robots.txt that allows crawling and links your sitemap." });
  if (!o.sitemap) f.push({ category: "Indexing", severity: "medium", title: "No sitemap found", detail: "A sitemap lists your pages for Google.", fix: "Create /sitemap.xml and submit it in Google Search Console." });
  for (const t of o.duplicateTitles.slice(0, 5)) f.push({ category: "Titles", severity: "medium", title: "Same title on several pages", detail: `“${t}”`, fix: "Give each page its own title." });
  return f;
}

export function auditScore(findings: Finding[]): number {
  const w = { high: 10, medium: 4, low: 1 } as const;
  const pages = new Set(findings.map((f) => f.url ?? "site")).size || 1;
  const penalty = findings.reduce((a, f) => a + w[f.severity], 0) / Math.max(1, Math.sqrt(pages));
  return Math.max(0, Math.min(100, Math.round(100 - penalty)));
}

/** Reads robots.txt rules for all crawlers and says whether a path may be fetched. */
export function robotsAllows(robotsTxt: string, path: string): boolean {
  let applies = false; const disallow: string[] = []; const allow: string[] = [];
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const [k, ...rest] = line.split(":"); const v = rest.join(":").trim();
    if (!k) continue;
    const key = k.toLowerCase();
    if (key === "user-agent") applies = v === "*";
    else if (applies && key === "disallow" && v) disallow.push(v);
    else if (applies && key === "allow" && v) allow.push(v);
  }
  const longest = (list: string[]) => Math.max(-1, ...list.filter((r) => path.startsWith(r)).map((r) => r.length));
  return longest(allow) >= longest(disallow);
}
