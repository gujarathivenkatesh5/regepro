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

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // stop spreadsheet formulas
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function placesToCsv(rows: { place_id: string; label: string; address: string; latitude: number | null; longitude: number | null; branch: string; verification_status: string; public_id: string }[]): string {
  return [PLACE_CSV_HEADER.join(","), ...rows.map((r) => PLACE_CSV_HEADER.map((k) => csvCell(r[k])).join(","))].join("\n");
}

function splitCsvLine(line: string): string[] {
  const out: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Parses an import file; rows with an invalid Place ID are reported, never guessed. */
export function parsePlaceCsv(text: string, maxRows = 500): { rows: PlaceCsvRow[]; errors: string[] } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  const errors: string[] = []; const rows: PlaceCsvRow[] = [];
  if (lines.length === 0) return { rows, errors: ["The file is empty"] };
  const header = splitCsvLine(lines[0] ?? "").map((h) => h.toLowerCase());
  const col = (name: string) => header.indexOf(name);
  if (col("place_id") < 0) return { rows, errors: ["The first row must include a place_id column"] };
  for (let i = 1; i < lines.length; i++) {
    if (rows.length >= maxRows) { errors.push(`Only the first ${maxRows} rows were read`); break; }
    const cells = splitCsvLine(lines[i] ?? "");
    const get = (n: string) => { const c = col(n); return c >= 0 ? (cells[c] ?? "").replace(/^'/, "") : ""; };
    const pid = get("place_id");
    if (!isPlausiblePlaceId(pid)) { errors.push(`Row ${i + 1}: "${pid.slice(0, 40)}" is not a valid Place ID`); continue; }
    const lat = get("latitude"); const lng = get("longitude");
    const coords = lat && lng ? parseCoordinates(`${lat},${lng}`) : null;
    if ((lat || lng) && !coords) errors.push(`Row ${i + 1}: coordinates ignored (not valid)`);
    rows.push({ place_id: pid, label: get("label").slice(0, 160), address: get("address").slice(0, 400), latitude: coords?.lat ?? null, longitude: coords?.lng ?? null, branch: get("branch").slice(0, 120) });
  }
  return { rows, errors };
}
