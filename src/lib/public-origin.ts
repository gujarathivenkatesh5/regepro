// Customer-facing links and QR codes (review pages, staff QR, bookings, offers…) must open without any login.
// The editor preview address is private (it asks for a Lovable login), so links made while working in the
// preview point to the live site instead. On the live site or a custom domain the current address is used.
export const PUBLISHED_ORIGIN = "https://reviewgeniepro.in";

const PRIVATE_HOST = /(^|\.)(id-preview--|preview--)|lovableproject\.com$|^localhost$|^127\.0\.0\.1$/;

/** Address for public links, given the browser's current origin. */
export function publicOriginFor(currentOrigin: string): string {
  try {
    const host = new URL(currentOrigin).hostname;
    return PRIVATE_HOST.test(host) || host.startsWith("id-preview--") || host.startsWith("preview--") || ["rudraads.lovable.app", "new-good.lovable.app", "www.reviewgeniepro.in"].includes(host) ? PUBLISHED_ORIGIN : currentOrigin.replace(/\/$/, "");
  } catch {
    return PUBLISHED_ORIGIN;
  }
}

/** Address for public links in the browser (live site when used from the private preview). */
export function publicOrigin(): string {
  return typeof window === "undefined" ? PUBLISHED_ORIGIN : publicOriginFor(window.location.origin);
}

/**
 * Address for Bulk QR activation & management links.
 * Preserves local origin (`localhost` / `127.0.0.1`) so links created on a local server
 * hit the local database that owns those tokens instead of returning "Invitation unavailable"
 * on the live production domain.
 */
export function invitationOrigin(): string {
  if (typeof window === "undefined") return PUBLISHED_ORIGIN;
  try {
    const host = new URL(window.location.origin).hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return window.location.origin.replace(/\/$/, "");
    }
  } catch {
    // fall through
  }
  return publicOriginFor(window.location.origin);
}
