// Service + place keyword combinations for local SEO. Pure and deterministic: no search volumes are
// invented; every combination is only a candidate until real keyword data confirms demand.
export const LOCATION_TYPES = [
  ["state", "State"], ["district", "District"], ["city", "City"], ["town", "Town"], ["mandal", "Mandal"],
  ["village", "Village"], ["locality", "Locality"], ["pin", "PIN code"], ["service_area", "Service area"],
] as const;
export type LocationType = (typeof LOCATION_TYPES)[number][0] | "near_me";
export type Place = { name: string; type: LocationType };
export type KeywordCombo = { keyword: string; service: string; location: string; location_type: LocationType };

const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
export const keywordKey = (keyword: string, location: string) => `${norm(keyword).toLowerCase()}\u0000${norm(location).toLowerCase()}`;

/** Parses "place" or "place, type" lines; 6-digit numbers are PIN codes. Unknown types fall back to the default. */
export function parsePlaces(text: string, fallback: LocationType = "city"): Place[] {
  const known = new Set<string>(LOCATION_TYPES.map(([k]) => k));
  const out: Place[] = []; const seen = new Set<string>();
  for (const line of text.split(/\n/)) {
    const [rawName, rawType] = line.split(",").map((x) => norm(x ?? ""));
    if (!rawName) continue;
    const t = (rawType ?? "").toLowerCase().replace(/\s+/g, "_");
    const type: LocationType = known.has(t) ? (t as LocationType) : /^\d{6}$/.test(rawName) ? "pin" : fallback;
    const k = rawName.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); out.push({ name: rawName, type });
  }
  return out;
}

/** Every service × place combination ("<service> in <place>", PIN as "<service> <pin>"), plus "<service> near me" when asked. */
export function buildCombinations(services: string[], places: Place[], nearMe: boolean, limit = 500): KeywordCombo[] {
  const out: KeywordCombo[] = []; const seen = new Set<string>();
  const push = (c: KeywordCombo) => { const k = keywordKey(c.keyword, c.location); if (!seen.has(k) && out.length < limit) { seen.add(k); out.push(c); } };
  for (const s0 of services) {
    const s = norm(s0); if (!s) continue;
    for (const p of places) push({ keyword: p.type === "pin" ? `${s} ${p.name}` : `${s} in ${p.name}`, service: s, location: p.name, location_type: p.type });
    if (nearMe) push({ keyword: `${s} near me`, service: s, location: "", location_type: "near_me" });
  }
  return out;
}

/** Drops combinations already saved for the business (same keyword and place, ignoring case and spaces). */
export function withoutExisting(combos: KeywordCombo[], existing: { keyword: string; location: string }[]): KeywordCombo[] {
  const have = new Set(existing.map((e) => keywordKey(e.keyword, e.location)));
  return combos.filter((c) => !have.has(keywordKey(c.keyword, c.location)));
}

/** Bulk import: one keyword per line, optionally "keyword, place". Blank and duplicate lines are skipped. */
export function parseKeywordLines(text: string): { keyword: string; location: string }[] {
  const out: { keyword: string; location: string }[] = []; const seen = new Set<string>();
  for (const line of text.split(/\n/)) {
    const i = line.indexOf(",");
    const keyword = norm(i < 0 ? line : line.slice(0, i)).slice(0, 200);
    const location = i < 0 ? "" : norm(line.slice(i + 1)).slice(0, 120);
    if (!keyword) continue;
    const k = keywordKey(keyword, location);
    if (seen.has(k)) continue;
    seen.add(k); out.push({ keyword, location });
  }
  return out;
}
