// Country-aware currency and locale rules (ISO 3166 / ISO 4217). Pure; safe in browser and server.
type Entry = { iso: string; names: string[]; currency: string; locale: string };
const COUNTRIES: Entry[] = [
  { iso: "IN", names: ["india", "bharat"], currency: "INR", locale: "en-IN" },
  { iso: "US", names: ["united states", "usa", "united states of america"], currency: "USD", locale: "en-US" },
  { iso: "GB", names: ["united kingdom", "uk", "great britain", "england"], currency: "GBP", locale: "en-GB" },
  { iso: "AE", names: ["united arab emirates", "uae"], currency: "AED", locale: "en-AE" },
  { iso: "SA", names: ["saudi arabia"], currency: "SAR", locale: "en-SA" },
  { iso: "QA", names: ["qatar"], currency: "QAR", locale: "en-QA" },
  { iso: "OM", names: ["oman"], currency: "OMR", locale: "en-OM" },
  { iso: "KW", names: ["kuwait"], currency: "KWD", locale: "en-KW" },
  { iso: "BH", names: ["bahrain"], currency: "BHD", locale: "en-BH" },
  { iso: "CA", names: ["canada"], currency: "CAD", locale: "en-CA" },
  { iso: "AU", names: ["australia"], currency: "AUD", locale: "en-AU" },
  { iso: "NZ", names: ["new zealand"], currency: "NZD", locale: "en-NZ" },
  { iso: "SG", names: ["singapore"], currency: "SGD", locale: "en-SG" },
  { iso: "MY", names: ["malaysia"], currency: "MYR", locale: "en-MY" },
  { iso: "LK", names: ["sri lanka"], currency: "LKR", locale: "en-LK" },
  { iso: "NP", names: ["nepal"], currency: "NPR", locale: "en-NP" },
  { iso: "BD", names: ["bangladesh"], currency: "BDT", locale: "en-BD" },
  { iso: "PK", names: ["pakistan"], currency: "PKR", locale: "en-PK" },
  { iso: "ZA", names: ["south africa"], currency: "ZAR", locale: "en-ZA" },
  { iso: "NG", names: ["nigeria"], currency: "NGN", locale: "en-NG" },
  { iso: "KE", names: ["kenya"], currency: "KES", locale: "en-KE" },
  { iso: "DE", names: ["germany", "deutschland"], currency: "EUR", locale: "de-DE" },
  { iso: "FR", names: ["france"], currency: "EUR", locale: "fr-FR" },
  { iso: "ES", names: ["spain"], currency: "EUR", locale: "es-ES" },
  { iso: "IT", names: ["italy"], currency: "EUR", locale: "it-IT" },
  { iso: "NL", names: ["netherlands"], currency: "EUR", locale: "nl-NL" },
  { iso: "IE", names: ["ireland"], currency: "EUR", locale: "en-IE" },
  { iso: "JP", names: ["japan"], currency: "JPY", locale: "ja-JP" },
  { iso: "BR", names: ["brazil"], currency: "BRL", locale: "pt-BR" },
  { iso: "MX", names: ["mexico"], currency: "MXN", locale: "es-MX" },
];

export type CountryLocale = { iso: string; currency: string; locale: string };
const DEFAULT: CountryLocale = { iso: "IN", currency: "INR", locale: "en-IN" };

/** Resolve a stored country (ISO code or English name) to its currency and locale; unknown → India default. */
export function countryLocale(country: string | null | undefined): CountryLocale {
  const v = (country ?? "").trim().toLowerCase();
  if (!v) return DEFAULT;
  const hit = COUNTRIES.find((c) => c.iso.toLowerCase() === v || c.names.includes(v));
  return hit ? { iso: hit.iso, currency: hit.currency, locale: hit.locale } : DEFAULT;
}

/** Best display locale for a currency code, so amounts look native (e.g. USD → en-US). */
export function localeForCurrency(currency: string): string {
  const c = currency.toUpperCase();
  return COUNTRIES.find((e) => e.currency === c)?.locale ?? "en-US";
}

export function formatMoneyIntl(n: number, currency = "INR", locale?: string): string {
  const cur = currency.toUpperCase();
  try {
    return new Intl.NumberFormat(locale ?? localeForCurrency(cur), { style: "currency", currency: cur, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${cur} ${n.toFixed(2)}`;
  }
}

/** Format a date/time in the business's own time zone; invalid zone falls back to UTC. */
export function formatInZone(d: Date | string, timeZone: string, locale = "en-IN"): string {
  const date = typeof d === "string" ? new Date(d) : d;
  const opts: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
  try { return new Intl.DateTimeFormat(locale, { ...opts, timeZone }).format(date); }
  catch { return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(date); }
}

/** Basic E.164 check for international phone numbers (+ and 8–15 digits). */
export function isE164(phone: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(phone.replace(/[\s()-]/g, ""));
}
