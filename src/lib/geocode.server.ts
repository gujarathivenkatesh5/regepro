import { geoapifyLocations, nominatimLocations, type LocationSearchResult } from "./business-location";

/** The one geocoding provider call for the whole app. Short-lived cache so repeated lookups don't spend provider quota. */
type Query = { mode: "search"; query: string } | { mode: "reverse"; latitude: number; longitude: number };
const CACHE = new Map<string, { at: number; value: LocationSearchResult }>();
const TTL = 6 * 60 * 60 * 1000;
const MAX = 500;

function cacheKey(q: Query) {
  return q.mode === "search" ? `s:${q.query.trim().toLowerCase()}` : `r:${q.latitude.toFixed(5)},${q.longitude.toFixed(5)}`;
}

/** Nominatim allows at most one request per second per app; this instance spaces its calls accordingly. */
let lastNominatim = 0;
async function nominatim(q: Query): Promise<LocationSearchResult> {
  const wait = lastNominatim + 1100 - Date.now();
  if (wait > 0) {
    if (wait > 3000) return { locations: [], status: "limited" };
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  lastNominatim = Date.now();
  const url = new URL(q.mode === "search" ? "https://nominatim.openstreetmap.org/search" : "https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  if (q.mode === "search") { url.searchParams.set("q", q.query); url.searchParams.set("limit", "6"); }
  else { url.searchParams.set("lat", String(q.latitude)); url.searchParams.set("lon", String(q.longitude)); }
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "manual", headers: { "User-Agent": "ReviewGeniePro/1.0 (https://reviewgeniepro.in)", "Accept-Language": "en" } });
  if (!response.ok) {
    console.error("geocode fallback failed", response.status);
    return { locations: [], status: response.status === 429 ? "limited" : "unavailable" };
  }
  const body: unknown = await response.json();
  return { locations: nominatimLocations(Array.isArray(body) ? body : [body]), status: "ok" };
}

async function geoapify(q: Query, key: string): Promise<LocationSearchResult> {
  const url = new URL(q.mode === "search" ? "https://api.geoapify.com/v1/geocode/autocomplete" : "https://api.geoapify.com/v1/geocode/reverse");
  url.searchParams.set("apiKey", key);
  url.searchParams.set("limit", "6");
  if (q.mode === "search") url.searchParams.set("text", q.query);
  else { url.searchParams.set("lat", String(q.latitude)); url.searchParams.set("lon", String(q.longitude)); }
  // "manual": the Worker runtime rejects redirect "error"; a redirect is treated as a failure below.
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "manual" });
  if (!response.ok) {
    console.error("geocode failed", response.status);
    return { locations: [], status: response.status === 429 ? "limited" : "unavailable" };
  }
  return { locations: geoapifyLocations(await response.json()), status: "ok" };
}

/** Geoapify first (has time zones); OpenStreetMap Nominatim only when Geoapify is missing or failing. Only successful answers are cached. */
export async function geocode(q: Query): Promise<LocationSearchResult> {
  const k = cacheKey(q);
  const hit = CACHE.get(k);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const key = process.env["GEOAPIFY_API_KEY"];
  let value: LocationSearchResult = { locations: [], status: "not_configured" };
  if (key) {
    try { value = await geoapify(q, key); } catch (error) {
      console.error("geocode error", error instanceof Error ? error.message : "unknown");
      value = { locations: [], status: "unavailable" };
    }
  }
  if (value.status !== "ok") {
    try { const fallback = await nominatim(q); if (fallback.status === "ok" || value.status === "not_configured") value = fallback; } catch (error) {
      console.error("geocode fallback error", error instanceof Error ? error.message : "unknown");
    }
  }
  if (value.status === "ok") {
    if (CACHE.size >= MAX) { const first = CACHE.keys().next().value; if (first !== undefined) CACHE.delete(first); }
    CACHE.set(k, { at: Date.now(), value });
  }
  return value;
}
