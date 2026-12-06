import { geoapifyLocations, type LocationSearchResult } from "./business-location";

/** The one geocoding provider call for the whole app. Short-lived cache so repeated lookups don't spend provider quota. */
type Query = { mode: "search"; query: string } | { mode: "reverse"; latitude: number; longitude: number };
const CACHE = new Map<string, { at: number; value: LocationSearchResult }>();
const TTL = 6 * 60 * 60 * 1000;
const MAX = 500;

function cacheKey(q: Query) {
  return q.mode === "search" ? `s:${q.query.trim().toLowerCase()}` : `r:${q.latitude.toFixed(5)},${q.longitude.toFixed(5)}`;
}

export async function geocode(q: Query): Promise<LocationSearchResult> {
  const key = process.env["GEOAPIFY_API_KEY"];
  if (!key) return { locations: [], status: "not_configured" };
  const k = cacheKey(q);
  const hit = CACHE.get(k);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const url = new URL(q.mode === "search" ? "https://api.geoapify.com/v1/geocode/autocomplete" : "https://api.geoapify.com/v1/geocode/reverse");
  url.searchParams.set("apiKey", key);
  url.searchParams.set("limit", "6");
  if (q.mode === "search") url.searchParams.set("text", q.query);
  else { url.searchParams.set("lat", String(q.latitude)); url.searchParams.set("lon", String(q.longitude)); }
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!response.ok) {
      console.error("geocode failed", response.status);
      return { locations: [], status: response.status === 429 ? "limited" : "unavailable" };
    }
    const value: LocationSearchResult = { locations: geoapifyLocations(await response.json()), status: "ok" };
    if (CACHE.size >= MAX) { const first = CACHE.keys().next().value; if (first !== undefined) CACHE.delete(first); }
    CACHE.set(k, { at: Date.now(), value });
    return value;
  } catch (error) {
    console.error("geocode error", error instanceof Error ? error.message : "unknown");
    return { locations: [], status: "unavailable" };
  }
}
