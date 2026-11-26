// All-India districts, mandals/tehsils and villages/towns: the owner's location file (main list, current districts for
// Andhra Pradesh and Telangana, census-era elsewhere) merged with every India Post locality it was missing (PIN codes kept).
// Districts are bundled (src/lib/india-districts.ts); mandals and places live in india_mandals / india_places.
// Covered by src/test/india-places.test.ts.
import { INDIA_DISTRICTS } from "@/lib/india-districts";
import { stateBySlug, type IndiaState } from "@/lib/india-locations";

/** Whether district, mandal and village pages may be listed by search engines (sitemap + robots meta). */
export const INDEX_LOCALITY_PAGES = true;

/** c = current districts, s = census-era districts with modern names, p = India Post only (missing from the file). */
export type DistrictSource = "c" | "s" | "p";
export interface District { slug: string; name: string; mandals: number; villages: number; source: DistrictSource }
export interface Mandal { slug: string; name: string; villages: number }
export interface Place { slug: string; name: string; pincode: string | null }

/** Mandal that collects India Post places with no taluk/mandal of their own. */
export const OTHER_MANDAL = "other-places";

export function districtsOf(stateSlug: string): District[] {
  return (INDIA_DISTRICTS[stateSlug] ?? []).map(([slug, name, mandals, villages, source]) => ({ slug, name, mandals, villages, source }));
}
export function districtBySlug(stateSlug: string, slug: string): District | undefined {
  return districtsOf(stateSlug).find((d) => d.slug === slug);
}
export function resolveDistrict(stateSlug: string, districtSlug: string): { state: IndiaState; district: District } | null {
  const state = stateBySlug(stateSlug);
  const district = state && districtBySlug(state.slug, districtSlug);
  return state && district ? { state, district } : null;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Only well-formed slugs reach the database. */
export function isPlaceSlug(s: string): boolean { return s.length > 0 && s.length <= 120 && SLUG.test(s); }

export function districtPath(stateSlug: string, districtSlug: string) { return `/india/${stateSlug}/district/${districtSlug}`; }
export function mandalPath(stateSlug: string, districtSlug: string, mandalSlug: string) { return `${districtPath(stateSlug, districtSlug)}/${mandalSlug}`; }
export function placePath(stateSlug: string, districtSlug: string, mandalSlug: string, slug: string) { return `${mandalPath(stateSlug, districtSlug, mandalSlug)}/${slug}`; }

export type SubdistrictUnit = "mandal" | "taluk" | "tehsil" | "block";
const TALUK = new Set(["karnataka", "tamil-nadu", "kerala", "goa", "maharashtra", "gujarat"]);
const BLOCK = new Set(["west-bengal", "bihar", "jharkhand"]);
/** The local word for a sub-district in a state. */
export function subdistrictUnit(stateSlug: string): SubdistrictUnit {
  if (stateSlug === "andhra-pradesh" || stateSlug === "telangana") return "mandal";
  if (TALUK.has(stateSlug)) return "taluk";
  return BLOCK.has(stateSlug) ? "block" : "tehsil";
}

/** Villages per sitemap file (Google's limit is 50,000 URLs). Page 0 of a state holds its district and mandal pages. */
export const SITEMAP_PAGE = 45_000;
export function stateVillages(stateSlug: string): number { return districtsOf(stateSlug).reduce((n, d) => n + d.villages, 0); }
export function sitemapPages(stateSlug: string): number {
  const v = stateVillages(stateSlug);
  return districtsOf(stateSlug).length ? 1 + Math.ceil(v / SITEMAP_PAGE) : 0;
}

const all = () => Object.values(INDIA_DISTRICTS).flat();
export function totalDistricts(): number { return all().length; }
export function totalMandals(): number { return all().reduce((n, d) => n + d[2], 0); }
export function totalPlaces(): number { return all().reduce((n, d) => n + d[3], 0); }
