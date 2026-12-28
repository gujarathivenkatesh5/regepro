// Pure rules for Google Business Profile management and listing checks (tests: src/test/gbp-rules.test.ts).

export type GTime = { hours?: number; minutes?: number };
export type GPeriod = { openDay: string; openTime: GTime; closeDay: string; closeTime: GTime };
export type GLocation = {
  name?: string; title?: string; phoneNumbers?: { primaryPhone?: string }; websiteUri?: string;
  categories?: { primaryCategory?: { displayName?: string; name?: string }; additionalCategories?: { displayName?: string }[] };
  regularHours?: { periods?: GPeriod[] }; specialHours?: { specialHourPeriods?: { closed?: boolean }[] }; profile?: { description?: string };
  storefrontAddress?: { addressLines?: string[]; locality?: string; administrativeArea?: string; postalCode?: string };
  serviceArea?: { businessType?: string }; metadata?: { mapsUri?: string; newReviewUri?: string; placeId?: string; hasVoiceOfMerchant?: boolean };
};

export const GBP_DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] as const;
export type DayHours = { day: (typeof GBP_DAYS)[number]; open: string; close: string } ;

const hm = (t: GTime | undefined) => `${String(t?.hours ?? 0).padStart(2, "0")}:${String(t?.minutes ?? 0).padStart(2, "0")}`;
const toT = (s: string): GTime => { const [h, m] = s.split(":").map(Number) as [number, number]; return m ? { hours: h, minutes: m } : { hours: h }; };

export function periodsToDays(periods: GPeriod[] | undefined): DayHours[] {
  return (periods ?? []).map((p) => ({ day: p.openDay as DayHours["day"], open: hm(p.openTime), close: p.closeTime?.hours === 24 ? "24:00" : hm(p.closeTime) }));
}
/** Every period carries all four day/time fields, as Google requires. Closing at or before opening rolls to the next day. */
export function daysToPeriods(days: DayHours[]): GPeriod[] {
  return days.filter((d) => /^\d\d:\d\d$/.test(d.open) && /^\d\d:\d\d$/.test(d.close)).map((d) => {
    const overnight = d.close !== "24:00" && d.close <= d.open;
    const i = GBP_DAYS.indexOf(d.day);
    return { openDay: d.day, openTime: toT(d.open), closeDay: overnight ? GBP_DAYS[(i + 1) % 7]! : d.day, closeTime: toT(d.close) };
  });
}

export function profileCompleteness(l: GLocation): { score: number; missing: string[] } {
  const checks: [boolean, string][] = [
    [!!l.title, "Business name"],
    [!!l.categories?.primaryCategory, "Main category"],
    [(l.categories?.additionalCategories?.length ?? 0) > 0, "Extra categories"],
    [!!l.phoneNumbers?.primaryPhone, "Phone number"],
    [!!l.websiteUri, "Website"],
    [(l.regularHours?.periods?.length ?? 0) > 0, "Opening hours"],
    [(l.profile?.description?.length ?? 0) >= 250, "Description (250+ characters)"],
    [!!l.storefrontAddress?.addressLines?.length || !!l.serviceArea, "Address or service area"],
    [!!l.metadata?.hasVoiceOfMerchant, "Verified profile"],
  ];
  const missing = checks.filter(([ok]) => !ok).map(([, n]) => n);
  return { score: Math.round(((checks.length - missing.length) / checks.length) * 100), missing };
}

const digits = (s: string) => s.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 1);

/** Compares your master business details with what a listing shows. Empty listing fields are not counted. */
export function listingMismatches(master: { name: string; phone: string; address: string; website: string }, listed: { name: string; phone: string; address: string; website: string }): string[] {
  const out: string[] = [];
  if (listed.name && words(listed.name).join(" ") !== words(master.name).join(" ")) out.push("name");
  if (listed.phone && master.phone && digits(listed.phone) !== digits(master.phone)) out.push("phone");
  if (listed.address && master.address) {
    const m = new Set(words(master.address)); const l = words(listed.address);
    const overlap = l.filter((w) => m.has(w)).length / Math.max(1, l.length);
    if (overlap < 0.6) out.push("address");
  }
  if (listed.website && master.website) {
    const host = (u: string) => { try { return new URL(/^https?:/.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, ""); } catch { return u; } };
    if (host(listed.website) !== host(master.website)) out.push("website");
  }
  return out;
}
