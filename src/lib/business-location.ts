import { z } from "zod";

export const locationSchema = z.object({
  label: z.string().max(500), country: z.string().max(100).default(""), state: z.string().max(100).default(""),
  district: z.string().max(100).default(""), city: z.string().max(100).default(""), locality: z.string().max(100).default(""),
  postalCode: z.string().max(30).default(""), address: z.string().max(300).default(""),
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
  countryCode: z.string().max(2).default(""), stateCode: z.string().max(10).default(""),
  timezone: z.string().max(64).default(""),
});
export type BusinessLocation = z.infer<typeof locationSchema>;
export type LocationSearchResult = { locations: BusinessLocation[]; status: "ok" | "not_configured" | "limited" | "unavailable" };

const propertySchema = z.object({
  formatted: z.string().optional(), country: z.string().optional(), state: z.string().optional(), county: z.string().optional(),
  city: z.string().optional(), town: z.string().optional(), village: z.string().optional(), suburb: z.string().optional(),
  district: z.string().optional(), postcode: z.string().optional(), address_line1: z.string().optional(),
  street: z.string().optional(), housenumber: z.string().optional(), lat: z.number(), lon: z.number(),
  country_code: z.string().optional(), state_code: z.string().optional(),
  timezone: z.object({ name: z.string().optional() }).passthrough().optional(),
});
/** Only real IANA zone names the runtime understands are kept; anything else stays blank for manual entry. */
export function validTimeZone(value: string | undefined): string {
  if (!value || value.length > 64) return "";
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return value; } catch { return ""; }
}
export function geoapifyLocations(value: unknown): BusinessLocation[] {
  const parsed = z.object({ features: z.array(z.object({ properties: propertySchema })) }).safeParse(value);
  if (!parsed.success) return [];
  const seen = new Set<string>();
  return parsed.data.features.slice(0, 6).flatMap(({ properties: p }) => {
    const key = `${p.lat}:${p.lon}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const location = locationSchema.safeParse({
      label: (p.formatted ?? [p.city, p.state, p.country].filter(Boolean).join(", ")).slice(0, 500),
      country: (p.country ?? "").slice(0, 100), state: (p.state ?? "").slice(0, 100), district: (p.county ?? "").slice(0, 100),
      city: (p.city ?? p.town ?? p.village ?? "").slice(0, 100), locality: (p.suburb ?? p.district ?? "").slice(0, 100),
      postalCode: (p.postcode ?? "").slice(0, 30),
      // A city or country suggestion is not a street address.
      address: (p.street ? p.address_line1 ?? [p.housenumber, p.street].filter(Boolean).join(" ") : "").slice(0, 300),
      latitude: p.lat, longitude: p.lon,
      countryCode: /^[a-z]{2}$/i.test(p.country_code ?? "") ? (p.country_code ?? "").toUpperCase() : "",
      stateCode: (p.state_code ?? "").slice(0, 10).toUpperCase(),
      timezone: validTimeZone(p.timezone?.name),
    });
    return location.success && location.data.label ? [location.data] : [];
  });
}
const nominatimSchema = z.object({
  lat: z.coerce.number(), lon: z.coerce.number(), display_name: z.string().optional(),
  address: z.record(z.string(), z.string()).optional(),
});
/** Same shape as geoapifyLocations, for the OpenStreetMap Nominatim fallback (no time zone available). */
export function nominatimLocations(value: unknown[]): BusinessLocation[] {
  const seen = new Set<string>();
  return value.slice(0, 6).flatMap((item) => {
    const parsed = nominatimSchema.safeParse(item);
    if (!parsed.success) return [];
    const { lat, lon, display_name, address: a = {} } = parsed.data;
    const key = `${lat}:${lon}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const iso = a["ISO3166-2-lvl4"] ?? a["ISO3166-2-lvl3"] ?? "";
    const road = a["road"] ?? "";
    const location = locationSchema.safeParse({
      label: (display_name ?? [a["city"], a["state"], a["country"]].filter(Boolean).join(", ")).slice(0, 500),
      country: (a["country"] ?? "").slice(0, 100), state: (a["state"] ?? "").slice(0, 100),
      district: (a["state_district"] ?? a["county"] ?? "").slice(0, 100),
      city: (a["city"] ?? a["town"] ?? a["village"] ?? a["municipality"] ?? "").slice(0, 100),
      locality: (a["suburb"] ?? a["neighbourhood"] ?? a["hamlet"] ?? "").slice(0, 100),
      postalCode: (a["postcode"] ?? "").slice(0, 30),
      address: (road ? [a["house_number"], road].filter(Boolean).join(" ") : "").slice(0, 300),
      latitude: lat, longitude: lon,
      countryCode: /^[a-z]{2}$/i.test(a["country_code"] ?? "") ? (a["country_code"] ?? "").toUpperCase() : "",
      stateCode: iso.includes("-") ? (iso.split("-")[1] ?? "").slice(0, 10).toUpperCase() : "",
      timezone: "",
    });
    return location.success && location.data.label ? [location.data] : [];
  });
}
/** Short place name for one-line location fields, e.g. "Kurnool, Andhra Pradesh, India". */
export function shortPlace(l: BusinessLocation, max = 120): string {
  const parts = [l.locality, l.city, l.district, l.state, l.country].filter((v, i, a) => v && a.indexOf(v) === i);
  const text = parts.join(", ") || l.label;
  return text.length <= max ? text : text.slice(0, max).replace(/,?\s*[^,]*$/, "") || text.slice(0, max);
}
