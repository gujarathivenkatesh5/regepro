// Pure Place ID helpers: format checks, Google Maps link parsing, coordinates and CSV import/export.
// Nothing here can mark a Place ID as verified — only a server-side Google Places check does that.

export const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,400}$/;

export function isPlausiblePlaceId(value: unknown): boolean {
  return typeof value === "string" && PLACE_ID_RE.test(value.trim());
}

export type Coordinates = { lat: number; lng: number };

export function parseCoordinates(value: string): Coordinates | null {
  const m = value.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]); const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export type MapsLinkInfo = { placeId: string | null; coords: Coordinates | null; query: string | null };

/** Reads what a Google Maps link reveals: a place_id parameter, "@lat,lng" coordinates or a search text. */
export function parseMapsUrl(raw: string): MapsLinkInfo | null {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  const host = url.hostname.toLowerCase();
  const isGoogle = /(^|\.)google\.[a-z.]+$/.test(host) || host === "maps.app.goo.gl" || host === "goo.gl";
  if (!isGoogle || url.protocol !== "https:") return null;
  let placeId: string | null = null;
  for (const key of ["place_id", "query_place_id", "placeid"]) {
    const v = url.searchParams.get(key);
    if (v && isPlausiblePlaceId(v)) { placeId = v; break; }
  }
  const q = url.searchParams.get("q") ?? url.searchParams.get("query");
  if (!placeId && q?.startsWith("place_id:") && isPlausiblePlaceId(q.slice(9))) placeId = q.slice(9);
  const at = url.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  const coords = at ? parseCoordinates(`${at[1]},${at[2]}`) : null;
  const placeName = url.pathname.match(/\/place\/([^/]+)/);
  const query = q && !q.startsWith("place_id:") ? q : placeName?.[1] ? decodeURIComponent(placeName[1].replace(/\+/g, " ")) : null;
  return { placeId, coords, query };
}

export function mapsUrlForPlace(placeId: string, label = ""): string {
  const query = encodeURIComponent(label || "place");
  return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(placeId)}`;
}

export type PlaceCsvRow = { place_id: string; label: string; address: string; latitude: number | null; longitude: number | null; branch: string };
export const PLACE_CSV_HEADER = ["place_id", "label", "address", "latitude", "longitude", "branch", "verification_status", "public_id"] as const;

import { parseCsvRows, safeCsvCell } from "./csv-tools";

function csvCell(v: unknown): string {
  return safeCsvCell(v);
}

export function placesToCsv(rows: { place_id: string; label: string; address: string; latitude: number | null; longitude: number | null; branch: string; verification_status: string; public_id: string }[]): string {
  return [PLACE_CSV_HEADER.join(","), ...rows.map((r) => PLACE_CSV_HEADER.map((k) => csvCell(r[k])).join(","))].join("\r\n");
}

/** Parses an import file (CSV/TSV/semicolon); rows with an invalid Place ID are reported, never guessed. */
export function parsePlaceCsv(text: string, maxRows = 5000): { rows: PlaceCsvRow[]; errors: string[]; headers: string[] } {
  const { rows: rawRows } = parseCsvRows(text);
  const errors: string[] = []; const rows: PlaceCsvRow[] = [];
  if (rawRows.length === 0) return { rows, errors: ["The file is empty"], headers: [] };
  const headers = (rawRows[0] ?? []).map((h) => h.trim());
  const header = headers.map((h) => h.toLowerCase().replace(/[\s-]+/g, "_"));
  const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
  let pidIdx = col("place_id", "placeid", "google_place_id", "id");
  let startRow = 1;
  // Content-based fallback: detect a column whose values are Google Place IDs (ChIJ... / valid Place ID regex), even without a header.
  if (pidIdx < 0) {
    const sample = rawRows.slice(0, 40);
    const colCount = Math.max(headers.length, ...sample.map((r) => r.length));
    for (let c = 0; c < colCount; c++) {
      const vals = sample.map((r) => (r[c] ?? "").trim().replace(/^'/, "")).filter(Boolean);
      if (vals.length && vals.filter((v) => /^ChIJ[A-Za-z0-9_-]{10,}$/.test(v) || isPlausiblePlaceId(v)).length / vals.length >= 0.6) {
        pidIdx = c;
        if (isPlausiblePlaceId((rawRows[0]?.[c] ?? "").trim().replace(/^'/, ""))) startRow = 0;
        break;
      }
    }
  }
  if (pidIdx < 0) return { rows, errors: [`The first row must include a place_id column. Found: ${headers.slice(0, 8).join(", ") || "none"}`], headers };
  const labelIdx = startRow === 1 ? col("label", "name", "business", "business_name", "location") : -1;
  const addrIdx = startRow === 1 ? col("address", "formatted_address", "location_address") : -1;
  const latIdx = startRow === 1 ? col("latitude", "lat") : -1;
  const lngIdx = startRow === 1 ? col("longitude", "lng", "lon", "long") : -1;
  const branchIdx = startRow === 1 ? col("branch", "branch_name", "outlet") : -1;
  for (let i = startRow; i < rawRows.length; i++) {
    if (rows.length >= maxRows) { errors.push(`Only the first ${maxRows} rows were read`); break; }
    const cells = rawRows[i] ?? [];
    const get = (c: number) => (c >= 0 ? (cells[c] ?? "").trim().replace(/^'/, "") : "");
    const pid = get(pidIdx);
    if (!isPlausiblePlaceId(pid)) { errors.push(`Row ${i + 1}: "${pid.slice(0, 40)}" is not a valid Place ID`); continue; }
    const lat = get(latIdx); const lng = get(lngIdx);
    const coords = lat && lng ? parseCoordinates(`${lat},${lng}`) : null;
    if ((lat || lng) && !coords) errors.push(`Row ${i + 1}: coordinates ignored (not valid)`);
    rows.push({ place_id: pid, label: get(labelIdx).slice(0, 160), address: get(addrIdx).slice(0, 400), latitude: coords?.lat ?? null, longitude: coords?.lng ?? null, branch: get(branchIdx).slice(0, 120) });
  }
  return { rows, errors, headers };
}
