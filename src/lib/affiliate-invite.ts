import { BRAND } from "./brand";

// The invitation email may only send a new affiliate back to this platform's own affiliate page.
const HOSTS = new Set([
  "reviewgeniepro.in", "www.reviewgeniepro.in", "reviewgeniepro.app", "www.reviewgeniepro.app",
  "rudraads.lovable.app", "id-preview--68430528-a32c-4636-b4e7-56379525caed.lovable.app",
]);

/** Returns the platform's affiliate page on a known address; anything else falls back to the official website. */
export function safeAffiliateRedirect(requested: string): string {
  const fallback = `${BRAND.website.replace(/\/$/, "")}/affiliate`;
  try {
    const u = new URL(requested);
    if (u.protocol !== "https:" || u.username || u.password || u.port || !HOSTS.has(u.hostname.toLowerCase())) return fallback;
    return `${u.origin}/affiliate`;
  } catch { return fallback; }
}
