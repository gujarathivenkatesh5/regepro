// Public review page: Google Maps listing link for "Suggest an edit" and the primary phone.

const MAPS_HOSTS = /^(www\.)?google\.[a-z.]+$|^maps\.google\.[a-z.]+$|^maps\.app\.goo\.gl$|^goo\.gl$|^g\.page$|^g\.co$/i;

/** True for an https link that opens a Google Maps place (not the bare Maps home page). */
export function isGoogleMapsListing(value: string): boolean {
  let url: URL;
  try { url = new URL(value.trim()); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || !MAPS_HOSTS.test(url.hostname)) return false;
  const host = url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/+$/, "");
  if (host === "maps.app.goo.gl" || host === "g.page" || host === "g.co") return path.length > 1;
  if (host === "goo.gl") return path.startsWith("/maps/") && path.length > 6;
  // google.* or maps.google.*: must point at a place, search or coordinates, never the home page.
  const onMaps = host.startsWith("maps.") || path.startsWith("/maps");
  if (!onMaps) return false;
  const rest = host.startsWith("maps.") ? path : path.slice(5);
  return rest.length > 1 || url.searchParams.has("q") || url.searchParams.has("cid") || url.searchParams.has("query") || url.searchParams.has("query_place_id");
}

const PLACE_ID = /^[A-Za-z0-9_-]{10,200}$/;

/** The business's own Maps listing: the saved listing link first, else one built from the Place ID; null hides the feature. */
export function mapsListingUrl(listingLink: string | null | undefined, placeId: string | null | undefined): string | null {
  const link = (listingLink ?? "").trim();
  if (link && isGoogleMapsListing(link)) return link;
  const id = (placeId ?? "").trim();
  if (PLACE_ID.test(id)) return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(id)}`;
  return null;
}

/** Digits with an optional leading +, 8–15 digits long (Indian mobiles and international numbers). */
export function cleanPhone(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw || !/^\+?[\d\s().-]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return (raw.startsWith("+") ? "+" : "") + digits;
}

/** The primary number, falling back to the other saved business numbers; null when none is valid. */
export function primaryPhone(...numbers: (string | null | undefined)[]): { display: string; tel: string } | null {
  for (const n of numbers) {
    const tel = cleanPhone(n);
    if (tel) return { display: (n ?? "").trim(), tel };
  }
  return null;
}
