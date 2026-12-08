// Pure helpers for business-owned Google Business Profile calls (no network). Tested in src/test/owner-google.test.ts.
import { GOOGLE_LOCATION_RE } from '@/lib/google-reviews';

/** Gateway-style service paths (/<service>/<version>/...) mapped to Google's own API hosts. */
const HOSTS: Record<string, string> = {
  account_management: 'https://mybusinessaccountmanagement.googleapis.com',
  business_information: 'https://mybusinessbusinessinformation.googleapis.com',
  verifications: 'https://mybusinessverifications.googleapis.com',
  my_business: 'https://mybusiness.googleapis.com',
  performance: 'https://businessprofileperformance.googleapis.com',
};

export function googleApiUrl(path: string): string {
  const m = path.match(/^\/([a-z_]+)(\/v\d+\/.*)$/);
  const host = m ? HOSTS[m[1]!] : undefined;
  if (!m || !host || path.includes('..') || path.includes('//')) throw new Error('Unsupported Google Business Profile request.');
  return `${host}${m[2]}`;
}

/** Splits a selected location ("accounts/1/locations/2") into its parts, or null when malformed. */
export function splitLocationRef(ref: string): { account: string; location: string } | null {
  if (!GOOGLE_LOCATION_RE.test(ref)) return null;
  const m = ref.match(/^(accounts\/[^/]+)\/(locations\/[^/]+)$/);
  return m ? { account: m[1]!, location: m[2]! } : null;
}

/** Plain-language explanation for Google errors that are about approval/setup, not the owner's account. */
export function googleAccessHint(status: number, message: string): string | null {
  const m = message.toLowerCase();
  if (status === 429 && /quota/.test(m)) return 'Google has not yet granted Business Profile API quota to the platform\'s Google developer project. Apply for Business Profile API access in Google Cloud; connection works again once Google approves it.';
  if (status === 403 && /(has not been used|is disabled|not enabled|service_disabled)/.test(m)) return 'A required Google Business Profile API is switched off in the platform\'s Google developer project. Master Admin must enable the Business Profile APIs there.';
  if (status === 403 && /(insufficient|scope|permission)/.test(m)) return 'Google did not grant permission to manage this Business Profile. Reconnect and allow "See, edit, create and delete your Google business listings".';
  return null;
}

export type GoogleAccountRow = { name?: unknown; accountName?: unknown };
export type GoogleLocationRow = { name?: unknown; title?: unknown; storefrontAddress?: { addressLines?: unknown; locality?: unknown } };

/** One selectable location per Google location; skips malformed rows and duplicates. */
export function locationAssets(account: GoogleAccountRow, locations: GoogleLocationRow[], seen = new Set<string>()) {
  const out: { id: string; name: string; kind: 'location'; parentId: string }[] = [];
  if (typeof account.name !== 'string') return out;
  for (const l of locations) {
    if (typeof l.name !== 'string') continue;
    const id = `${account.name}/${l.name}`;
    if (!GOOGLE_LOCATION_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    const lines = Array.isArray(l.storefrontAddress?.addressLines) ? (l.storefrontAddress!.addressLines as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const locality = typeof l.storefrontAddress?.locality === 'string' ? l.storefrontAddress.locality : '';
    const title = typeof l.title === 'string' && l.title.trim() ? l.title.trim() : l.name;
    const place = [...lines, locality].filter(Boolean).join(', ');
    out.push({ id, name: (place ? `${title} — ${place}` : title).slice(0, 200), kind: 'location', parentId: account.name });
  }
  return out;
}
