// Review platform registry + pure helpers for the "Review platforms" screen and CSV import.
// Covered by src/test/review-platforms.test.ts. No platform is auto-connected: every review is
// entered or imported by the business, so the connection label is always honest.
import { parseCsv } from "./crm-rules";

export type PlatformKind = "search" | "social" | "directory" | "food" | "travel" | "health" | "shopping" | "own";
export type PresetPlatform = { key: string; name: string; kind: PlatformKind; categories?: string[] };

export const PRESET_PLATFORMS: PresetPlatform[] = [
  { key: "google", name: "Google", kind: "search" },
  { key: "bing-places", name: "Bing Places", kind: "search" },
  { key: "apple-business-connect", name: "Apple Business Connect", kind: "search" },
  { key: "facebook", name: "Facebook", kind: "social" },
  { key: "facebook-recommendations", name: "Facebook Recommendations", kind: "social" },
  { key: "instagram", name: "Instagram", kind: "social" },
  { key: "yelp", name: "Yelp", kind: "directory" },
  { key: "foursquare", name: "Foursquare", kind: "directory" },
  { key: "justdial", name: "Justdial", kind: "directory" },
  { key: "sulekha", name: "Sulekha", kind: "directory" },
  { key: "indiamart", name: "IndiaMART", kind: "directory", categories: ["manufacturing_industrial", "wholesale_distribution"] },
  { key: "zomato", name: "Zomato", kind: "food", categories: ["food_beverage"] },
  { key: "swiggy", name: "Swiggy", kind: "food", categories: ["food_beverage"] },
  { key: "practo", name: "Practo", kind: "health", categories: ["healthcare_wellness"] },
  { key: "tripadvisor", name: "Tripadvisor", kind: "travel", categories: ["hospitality_travel", "food_beverage"] },
  { key: "booking-com", name: "Booking.com", kind: "travel", categories: ["hospitality_travel"] },
  { key: "makemytrip", name: "MakeMyTrip", kind: "travel", categories: ["hospitality_travel"] },
  { key: "goibibo", name: "Goibibo", kind: "travel", categories: ["hospitality_travel"] },
  { key: "agoda", name: "Agoda", kind: "travel", categories: ["hospitality_travel"] },
  { key: "expedia", name: "Expedia", kind: "travel", categories: ["hospitality_travel"] },
  { key: "hotels-com", name: "Hotels.com", kind: "travel", categories: ["hospitality_travel"] },
  { key: "airbnb", name: "Airbnb", kind: "travel", categories: ["hospitality_travel"] },
  { key: "opentable", name: "OpenTable", kind: "food", categories: ["food_beverage"] },
  { key: "magicpin", name: "Magicpin", kind: "directory" },
  { key: "urban-company", name: "Urban Company", kind: "directory" },
  { key: "g2", name: "G2", kind: "directory" },
  { key: "capterra", name: "Capterra", kind: "directory" },
  { key: "trustradius", name: "TrustRadius", kind: "directory" },
  { key: "product-hunt", name: "Product Hunt", kind: "directory" },
  { key: "weddingwire", name: "WeddingWire", kind: "directory" },
  { key: "zillow", name: "Zillow", kind: "directory" },
  { key: "avvo", name: "Avvo", kind: "health" },
  { key: "healthgrades", name: "Healthgrades", kind: "health" },
  { key: "ratemds", name: "RateMDs", kind: "health" },
  { key: "glassdoor", name: "Glassdoor", kind: "directory" },
  { key: "sitejabber", name: "Sitejabber", kind: "directory" },
  { key: "amazon", name: "Amazon", kind: "shopping", categories: ["retail_ecommerce"] },
  { key: "flipkart", name: "Flipkart", kind: "shopping", categories: ["retail_ecommerce"] },
  { key: "shopify-reviews", name: "Shopify product reviews", kind: "shopping", categories: ["retail_ecommerce"] },
  { key: "woocommerce-reviews", name: "WooCommerce product reviews", kind: "shopping", categories: ["retail_ecommerce"] },
  { key: "etsy", name: "Etsy", kind: "shopping", categories: ["retail_ecommerce"] },
  { key: "trustpilot", name: "Trustpilot", kind: "directory" },
  { key: "website", name: "Own website", kind: "own" },
  { key: "other", name: "Other", kind: "own" },
];
const PRESET_KEYS = new Set(PRESET_PLATFORMS.map((p) => p.key));

export const CONNECTION_LABEL = "Manual entry / CSV import";

export const KEY_RE = /^[a-z0-9-]{2,40}$/;

export function validateReviewDestinationUrl(value: string): URL | null {
  if (value.trim().length > 500) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

const TRUSTED_REVIEW_HOSTS = ["google.com", "g.page", "goo.gl", "maps.app.goo.gl", "facebook.com", "instagram.com", "yelp.com", "tripadvisor.com", "tripadvisor.in",
  "justdial.com", "practo.com", "zomato.com", "swiggy.com", "booking.com", "airbnb.com", "zillow.com", "avvo.com", "healthgrades.com", "ratemds.com", "glassdoor.com",
  "sitejabber.com", "amazon.com", "amazon.in", "flipkart.com", "etsy.com", "trustpilot.com", "myshopify.com", "linkedin.com", "youtube.com"];

/** Known review platforms, or the business's own saved website, open without a "leaving" prompt. */
export function isTrustedReviewHost(host: string, website = ""): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  const matches = (d: string) => h === d || h.endsWith(`.${d}`);
  if (TRUSTED_REVIEW_HOSTS.some(matches)) return true;
  try {
    const own = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.toLowerCase().replace(/^www\./, "");
    return own.length > 3 && matches(own);
  } catch { return false; }
}

export function reviewDestinationClickSource(destinationId: string, attribution = ""): string {
  const id = destinationId.toLowerCase().replace(/[^a-f0-9]/g, "").slice(0, 12);
  const source = attribution.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 12);
  return [`d${id}`, source].filter(Boolean).join("-").slice(0, 40);
}

export function reviewDestinationClickCount(events: { event: string; source: string }[], destinationId: string): number {
  const prefix = reviewDestinationClickSource(destinationId).split("-")[0] ?? "";
  return events.filter((event) => event.event === "review_destination_click" && event.source.startsWith(prefix)).length;
}

export function reviewDestinationTrackingCounts(events: { event: string; source: string; destination_id?: string }[], destinationId: string): { opens: number; legacyClicks: number } {
  return {
    opens: events.filter(e => e.event === "review_platform_open" && e.destination_id === destinationId).length,
    legacyClicks: reviewDestinationClickCount(events, destinationId),
  };
}

export function reviewPlatformCapability(platformKey: string): "Live sync + public review link" | "Public review link + manual import" {
  return platformKey === "google" ? "Live sync + public review link" : "Public review link + manual import";
}

/** Key for an owner-added platform: "c-" + slug of the name; "" when the name has no letters/digits. */
export function customPlatformKey(name: string): string {
  const slug = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 37).replace(/-+$/, "");
  return slug.length >= 1 ? `c-${slug}` : "";
}

export type PlatformRow = { platform_key: string; name: string; enabled: boolean; is_custom: boolean; profile_url?: string };

/** Platforms the business can pick from: presets not hidden + enabled custom ones, then any key already used. */
export function platformOptions(rows: PlatformRow[], usedKeys: string[] = []): { value: string; label: string }[] {
  const byKey = new Map(rows.map((r) => [r.platform_key, r]));
  const out: { value: string; label: string }[] = [];
  for (const p of PRESET_PLATFORMS) {
    const r = byKey.get(p.key);
    if (!r || r.enabled) out.push({ value: p.key, label: p.name });
  }
  for (const r of rows) if (r.is_custom && r.enabled) out.push({ value: r.platform_key, label: r.name });
  const seen = new Set(out.map((o) => o.value));
  for (const k of usedKeys) if (!seen.has(k)) { seen.add(k); out.push({ value: k, label: platformLabel(k, rows) }); }
  return out;
}

export function platformLabel(key: string, rows: PlatformRow[] = []): string {
  const custom = rows.find((r) => r.platform_key === key);
  if (custom) return custom.name;
  return PRESET_PLATFORMS.find((p) => p.key === key)?.name ?? key;
}

/** Matches a free-text platform name from a CSV to a key (preset or custom name), else "". */
export function matchPlatform(text: string, rows: PlatformRow[] = []): string {
  const t = text.trim().toLowerCase();
  if (!t) return "";
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const n = norm(t);
  if (PRESET_KEYS.has(t) || rows.some((r) => r.platform_key === t)) return t;
  const preset = PRESET_PLATFORMS.find((p) => norm(p.name) === n || norm(p.key) === n);
  if (preset) return preset.key;
  const custom = rows.find((r) => norm(r.name) === n);
  return custom ? custom.platform_key : "";
}

/** Platforms suggested first for a business category. */
export function suggestedFor(businessType: string | null | undefined): string[] {
  const t = businessType ?? "";
  return PRESET_PLATFORMS.filter((p) => p.categories?.includes(t)).map((p) => p.key);
}

export type ImportedReview = { source: string; reviewer_name: string; rating: number; review_text: string; review_date: string };

/** CSV (header row) → reviews. Needs rating 1–5; date YYYY-MM-DD or DD/MM/YYYY (else today); unknown platform → fallback. */
export function csvToReviews(text: string, fallbackPlatform: string, rows: PlatformRow[] = [], today = new Date().toISOString().slice(0, 10)): { reviews: ImportedReview[]; skipped: number; headers: string[] } {
  const allRows = parseCsv(text);
  const first = allRows[0];
  if (!first) return { reviews: [], skipped: 0, headers: [] };
  const h0 = first.map((x) => x.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " "));
  const headerKeywords = ["platform", "source", "site", "name", "reviewer", "customer", "author", "rating", "stars", "star", "score", "review", "text", "comment", "feedback", "date", "posted"];
  const hasHeader = h0.some((cell) => headerKeywords.some((k) => cell === k || (cell.length <= 24 && cell.includes(k))));
  const headers = hasHeader ? first.map((x) => x.trim()) : first.map((_, i) => `Column ${i + 1}`);
  const body = hasHeader ? allRows.slice(1) : allRows;
  const h = hasHeader ? h0 : [];
  const col = (...names: string[]) => h.findIndex((x) => names.some((n) => x === n || x.includes(n)));
  const ci = {
    platform: hasHeader ? col("platform", "source", "site") : -1,
    name: hasHeader ? col("name", "reviewer", "customer", "author") : -1,
    rating: hasHeader ? col("rating", "stars", "star", "score") : -1,
    text: hasHeader ? col("review", "text", "comment", "feedback") : -1,
    date: hasHeader ? col("date", "posted") : -1,
  };
  // Content-based auto-assignment fallback when headers are missing or unfamiliar.
  if (body.length > 0 && (ci.rating < 0 || ci.text < 0)) {
    const sample = body.slice(0, 40);
    const colCount = Math.max(headers.length, ...sample.map((r) => r.length));
    for (let i = 0; i < colCount; i++) {
      const vals = sample.map((r) => (r[i] ?? "").trim()).filter(Boolean);
      if (!vals.length) continue;
      if (ci.rating < 0 && vals.filter((v) => /^[1-5](?:\.\d+)?$/.test(v.replace(/\s*stars?$/i, ""))).length / vals.length >= 0.6) {
        ci.rating = i;
      } else if (ci.date < 0 && vals.filter((v) => parseDate(v) !== null).length / vals.length >= 0.6) {
        ci.date = i;
      } else if (ci.platform < 0 && vals.filter((v) => Boolean(matchPlatform(v, rows))).length / vals.length >= 0.5) {
        ci.platform = i;
      }
    }
    const used = new Set([ci.rating, ci.date, ci.platform].filter((x) => x >= 0));
    if (ci.text < 0) {
      let bestText = -1;
      let bestLen = 0;
      for (let i = 0; i < colCount; i++) {
        if (used.has(i) || i === ci.name) continue;
        const vals = sample.map((r) => (r[i] ?? "").trim()).filter(Boolean);
        const avg = vals.length ? vals.reduce((s, v) => s + v.length, 0) / vals.length : 0;
        if (avg > bestLen) { bestLen = avg; bestText = i; }
      }
      ci.text = bestText;
    }
    if (ci.name < 0) {
      for (let i = 0; i < colCount; i++) {
        if (!used.has(i) && i !== ci.text) { ci.name = i; break; }
      }
    }
  }
  const reviews: ImportedReview[] = [];
  let skipped = 0;
  for (const r of body.slice(0, 5000)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const rating = Math.round(Number(get(ci.rating).replace(/[^\d.]/g, "")));
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) { skipped++; continue; }
    const p = matchPlatform(get(ci.platform), rows) || fallbackPlatform;
    reviews.push({ source: p, reviewer_name: get(ci.name).slice(0, 120), rating, review_text: get(ci.text).slice(0, 5000), review_date: parseDate(get(ci.date)) ?? today });
  }
  return { reviews, skipped, headers };
}

export function parseDate(s: string): string | null {
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]!; mo = +m[2]!; d = +m[3]!; }
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) { d = +m[1]!; mo = +m[2]!; y = +m[3]!; }
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

export type PlatformStat = { key: string; count: number; average: number; unanswered: number; lastDate: string | null };
/** Per-platform numbers, most reviews first. Average rounded to 1 decimal. */
export function platformStats(reviews: { source: string; rating: number; reply_status: string; review_date: string }[]): PlatformStat[] {
  const m = new Map<string, { n: number; sum: number; un: number; last: string | null }>();
  for (const r of reviews) {
    const s = m.get(r.source) ?? { n: 0, sum: 0, un: 0, last: null };
    s.n++; s.sum += r.rating;
    if (r.reply_status === "unanswered") s.un++;
    if (!s.last || r.review_date > s.last) s.last = r.review_date;
    m.set(r.source, s);
  }
  return [...m.entries()].map(([key, s]) => ({ key, count: s.n, average: Math.round((s.sum / s.n) * 10) / 10, unanswered: s.un, lastDate: s.last })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Master Admin's fallback, used only when a business has no usable review link of its own. */
export type DefaultReviewPlatform = { enabled: boolean; name: string; note: string };
export const BUILT_IN_DEFAULT_PLATFORM: DefaultReviewPlatform = { enabled: true, name: "Google", note: "" };
export const DEFAULT_PLATFORM_NOTE = "This business hasn't linked its own review page yet, so this opens a Google Maps search for it.";

export type PublicPlatformRow = { destination_id: string; platform_key: string; display_name: string; branch_name: string; destination_url: string; is_default?: boolean | null; location_id?: string | null };
export type SharePlatform = { id: string; key: string; name: string; branch: string; url: string; host: string; origin: "owner" | "default"; note: string };

/**
 * Where a customer may post, in order. Owner links win: the Google link from Business Setup plus every enabled
 * platform with a valid https link, and nothing else. Only when there is none does the Master Admin default
 * apply, and it always resolves to this business (a Google Maps search for its own name and place), never a
 * shared address. An empty list means "no destination" and the page says so instead of showing a dead button.
 */
export function resolveSharePlatforms(
  google: { url: string; kind: "google_review" | "manual" | "maps_search" },
  rows: PublicPlatformRow[],
  fallback: DefaultReviewPlatform | null,
): SharePlatform[] {
  const out: SharePlatform[] = [];
  const seen = new Set<string>();
  const add = (p: Omit<SharePlatform, "host">, first = false) => {
    const url = validateReviewDestinationUrl(p.url);
    if (!url || seen.has(url.href)) return;
    seen.add(url.href);
    const item = { ...p, url: url.href, host: url.hostname.toLowerCase().replace(/^www\./, "") };
    if (first) out.unshift(item); else out.push(item);
  };
  const setupGoogle = google.kind !== "maps_search";
  if (setupGoogle) add({ id: "google", key: "google", name: "Google", branch: "", url: google.url, origin: "owner", note: "" });
  let promoted = false;
  for (const r of rows) {
    // The Setup link is the business's Google page; a second, branch-less Google row would only repeat it.
    if (r.platform_key === "google" && setupGoogle && !r.branch_name.trim()) continue;
    const first = r.is_default === true && !promoted;
    const before = out.length;
    add({ id: r.destination_id, key: r.platform_key, name: r.display_name.trim() || platformLabel(r.platform_key), branch: r.branch_name.trim(), url: r.destination_url ?? "", origin: "owner", note: "" }, first);
    if (first && out.length > before) promoted = true;
  }
  if (out.length) return out;
  if (!fallback?.enabled || !google.url) return [];
  add({ id: "default", key: "google", name: fallback.name.trim() || "Google", branch: "", url: google.url, origin: "default", note: fallback.note.trim() || DEFAULT_PLATFORM_NOTE });
  return out;
}

/** Button text for one destination; the owner's own Google wording is kept for Google. */
export function sharePlatformLabel(p: SharePlatform, googleLabel = ""): string {
  if (p.key === "google" && googleLabel.trim()) return googleLabel.trim();
  if (p.origin === "default") return `Find us on ${p.name}`;
  return `Review on ${p.name}${p.branch ? ` (${p.branch})` : ""}`;
}
