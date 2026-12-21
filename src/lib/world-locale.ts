// Country-aware currency, dial code, timezone and locale rules (ISO 3166 / ISO 4217). Pure; safe in browser and server.
type Entry = {
  iso: string;
  label: string;
  names: string[];
  currency: string;
  locale: string;
  dialCode: string;
  timezone: string;
};
const COUNTRIES: Entry[] = [
  { iso: "IN", label: "India", names: ["india", "bharat"], currency: "INR", locale: "en-IN", dialCode: "91", timezone: "Asia/Kolkata" },
  { iso: "US", label: "United States", names: ["united states", "usa", "united states of america"], currency: "USD", locale: "en-US", dialCode: "1", timezone: "America/New_York" },
  { iso: "GB", label: "United Kingdom", names: ["united kingdom", "uk", "great britain", "england", "scotland", "wales"], currency: "GBP", locale: "en-GB", dialCode: "44", timezone: "Europe/London" },
  { iso: "CA", label: "Canada", names: ["canada"], currency: "CAD", locale: "en-CA", dialCode: "1", timezone: "America/Toronto" },
  { iso: "AU", label: "Australia", names: ["australia"], currency: "AUD", locale: "en-AU", dialCode: "61", timezone: "Australia/Sydney" },
  { iso: "NZ", label: "New Zealand", names: ["new zealand"], currency: "NZD", locale: "en-NZ", dialCode: "64", timezone: "Pacific/Auckland" },
  { iso: "AE", label: "United Arab Emirates", names: ["united arab emirates", "uae", "dubai"], currency: "AED", locale: "en-AE", dialCode: "971", timezone: "Asia/Dubai" },
  { iso: "SA", label: "Saudi Arabia", names: ["saudi arabia", "ksa"], currency: "SAR", locale: "en-SA", dialCode: "966", timezone: "Asia/Riyadh" },
  { iso: "QA", label: "Qatar", names: ["qatar"], currency: "QAR", locale: "en-QA", dialCode: "974", timezone: "Asia/Qatar" },
  { iso: "OM", label: "Oman", names: ["oman"], currency: "OMR", locale: "en-OM", dialCode: "968", timezone: "Asia/Muscat" },
  { iso: "KW", label: "Kuwait", names: ["kuwait"], currency: "KWD", locale: "en-KW", dialCode: "965", timezone: "Asia/Kuwait" },
  { iso: "BH", label: "Bahrain", names: ["bahrain"], currency: "BHD", locale: "en-BH", dialCode: "973", timezone: "Asia/Bahrain" },
  { iso: "SG", label: "Singapore", names: ["singapore"], currency: "SGD", locale: "en-SG", dialCode: "65", timezone: "Asia/Singapore" },
  { iso: "MY", label: "Malaysia", names: ["malaysia"], currency: "MYR", locale: "en-MY", dialCode: "60", timezone: "Asia/Kuala_Lumpur" },
  { iso: "ID", label: "Indonesia", names: ["indonesia"], currency: "IDR", locale: "id-ID", dialCode: "62", timezone: "Asia/Jakarta" },
  { iso: "PH", label: "Philippines", names: ["philippines"], currency: "PHP", locale: "en-PH", dialCode: "63", timezone: "Asia/Manila" },
  { iso: "TH", label: "Thailand", names: ["thailand"], currency: "THB", locale: "th-TH", dialCode: "66", timezone: "Asia/Bangkok" },
  { iso: "VN", label: "Vietnam", names: ["vietnam", "viet nam"], currency: "VND", locale: "vi-VN", dialCode: "84", timezone: "Asia/Ho_Chi_Minh" },
  { iso: "HK", label: "Hong Kong", names: ["hong kong"], currency: "HKD", locale: "en-HK", dialCode: "852", timezone: "Asia/Hong_Kong" },
  { iso: "TW", label: "Taiwan", names: ["taiwan"], currency: "TWD", locale: "zh-TW", dialCode: "886", timezone: "Asia/Taipei" },
  { iso: "JP", label: "Japan", names: ["japan"], currency: "JPY", locale: "ja-JP", dialCode: "81", timezone: "Asia/Tokyo" },
  { iso: "KR", label: "South Korea", names: ["south korea", "korea"], currency: "KRW", locale: "ko-KR", dialCode: "82", timezone: "Asia/Seoul" },
  { iso: "LK", label: "Sri Lanka", names: ["sri lanka"], currency: "LKR", locale: "en-LK", dialCode: "94", timezone: "Asia/Colombo" },
  { iso: "NP", label: "Nepal", names: ["nepal"], currency: "NPR", locale: "en-NP", dialCode: "977", timezone: "Asia/Kathmandu" },
  { iso: "BD", label: "Bangladesh", names: ["bangladesh"], currency: "BDT", locale: "en-BD", dialCode: "880", timezone: "Asia/Dhaka" },
  { iso: "PK", label: "Pakistan", names: ["pakistan"], currency: "PKR", locale: "en-PK", dialCode: "92", timezone: "Asia/Karachi" },
  { iso: "DE", label: "Germany", names: ["germany", "deutschland"], currency: "EUR", locale: "de-DE", dialCode: "49", timezone: "Europe/Berlin" },
  { iso: "FR", label: "France", names: ["france"], currency: "EUR", locale: "fr-FR", dialCode: "33", timezone: "Europe/Paris" },
  { iso: "ES", label: "Spain", names: ["spain"], currency: "EUR", locale: "es-ES", dialCode: "34", timezone: "Europe/Madrid" },
  { iso: "IT", label: "Italy", names: ["italy"], currency: "EUR", locale: "it-IT", dialCode: "39", timezone: "Europe/Rome" },
  { iso: "NL", label: "Netherlands", names: ["netherlands", "holland"], currency: "EUR", locale: "nl-NL", dialCode: "31", timezone: "Europe/Amsterdam" },
  { iso: "BE", label: "Belgium", names: ["belgium"], currency: "EUR", locale: "nl-BE", dialCode: "32", timezone: "Europe/Brussels" },
  { iso: "PT", label: "Portugal", names: ["portugal"], currency: "EUR", locale: "pt-PT", dialCode: "351", timezone: "Europe/Lisbon" },
  { iso: "AT", label: "Austria", names: ["austria"], currency: "EUR", locale: "de-AT", dialCode: "43", timezone: "Europe/Vienna" },
  { iso: "IE", label: "Ireland", names: ["ireland"], currency: "EUR", locale: "en-IE", dialCode: "353", timezone: "Europe/Dublin" },
  { iso: "CH", label: "Switzerland", names: ["switzerland"], currency: "CHF", locale: "de-CH", dialCode: "41", timezone: "Europe/Zurich" },
  { iso: "SE", label: "Sweden", names: ["sweden"], currency: "SEK", locale: "sv-SE", dialCode: "46", timezone: "Europe/Stockholm" },
  { iso: "NO", label: "Norway", names: ["norway"], currency: "NOK", locale: "nb-NO", dialCode: "47", timezone: "Europe/Oslo" },
  { iso: "DK", label: "Denmark", names: ["denmark"], currency: "DKK", locale: "da-DK", dialCode: "45", timezone: "Europe/Copenhagen" },
  { iso: "PL", label: "Poland", names: ["poland"], currency: "PLN", locale: "pl-PL", dialCode: "48", timezone: "Europe/Warsaw" },
  { iso: "TR", label: "Turkey", names: ["turkey", "türkiye", "turkiye"], currency: "TRY", locale: "tr-TR", dialCode: "90", timezone: "Europe/Istanbul" },
  { iso: "IL", label: "Israel", names: ["israel"], currency: "ILS", locale: "he-IL", dialCode: "972", timezone: "Asia/Jerusalem" },
  { iso: "ZA", label: "South Africa", names: ["south africa"], currency: "ZAR", locale: "en-ZA", dialCode: "27", timezone: "Africa/Johannesburg" },
  { iso: "EG", label: "Egypt", names: ["egypt"], currency: "EGP", locale: "en-EG", dialCode: "20", timezone: "Africa/Cairo" },
  { iso: "NG", label: "Nigeria", names: ["nigeria"], currency: "NGN", locale: "en-NG", dialCode: "234", timezone: "Africa/Lagos" },
  { iso: "KE", label: "Kenya", names: ["kenya"], currency: "KES", locale: "en-KE", dialCode: "254", timezone: "Africa/Nairobi" },
  { iso: "GH", label: "Ghana", names: ["ghana"], currency: "GHS", locale: "en-GH", dialCode: "233", timezone: "Africa/Accra" },
  { iso: "BR", label: "Brazil", names: ["brazil", "brasil"], currency: "BRL", locale: "pt-BR", dialCode: "55", timezone: "America/Sao_Paulo" },
  { iso: "MX", label: "Mexico", names: ["mexico"], currency: "MXN", locale: "es-MX", dialCode: "52", timezone: "America/Mexico_City" },
  { iso: "AR", label: "Argentina", names: ["argentina"], currency: "ARS", locale: "es-AR", dialCode: "54", timezone: "America/Argentina/Buenos_Aires" },
  { iso: "CL", label: "Chile", names: ["chile"], currency: "CLP", locale: "es-CL", dialCode: "56", timezone: "America/Santiago" },
  { iso: "CO", label: "Colombia", names: ["colombia"], currency: "COP", locale: "es-CO", dialCode: "57", timezone: "America/Bogota" },
];

export const ALL_COUNTRY_OPTIONS = [...COUNTRIES].sort((a, b) => a.label.localeCompare(b.label));

export type CountryLocale = {
  iso: string;
  currency: string;
  locale: string;
  dialCode: string;
  timezone: string;
};
const DEFAULT: CountryLocale = {
  iso: "IN",
  currency: "INR",
  locale: "en-IN",
  dialCode: "91",
  timezone: "Asia/Kolkata",
};

/** Resolve a stored country (ISO code or English name) to its currency, locale, dial code & timezone; unknown → default. */
export function countryLocale(country: string | null | undefined): CountryLocale {
  const v = (country ?? "").trim().toLowerCase();
  if (!v) return DEFAULT;
  const hit = COUNTRIES.find((c) => c.iso.toLowerCase() === v || c.names.includes(v));
  return hit
    ? { iso: hit.iso, currency: hit.currency, locale: hit.locale, dialCode: hit.dialCode, timezone: hit.timezone }
    : DEFAULT;
}

export function dialCodeForCountry(country: string | null | undefined): string {
  return countryLocale(country).dialCode;
}

export function formatPhoneForWhatsApp(raw: string | null | undefined, country?: string | null): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (trimmed.startsWith("+") || digits.length >= 11) return digits;
  return `${dialCodeForCountry(country)}${digits.replace(/^0+/, "")}`;
}

export function currencySymbol(currency = "USD", locale?: string): string {
  const cur = currency.toUpperCase();
  try {
    const part = new Intl.NumberFormat(locale ?? localeForCurrency(cur), {
      style: "currency",
      currency: cur,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    return part?.value || cur;
  } catch {
    return cur;
  }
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
export function formatInZone(d: Date | string, timeZone: string, locale = "en-US"): string {
  const date = typeof d === "string" ? new Date(d) : d;
  const opts: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
  try { return new Intl.DateTimeFormat(locale, { ...opts, timeZone }).format(date); }
  catch { return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(date); }
}

/** Basic E.164 check for international phone numbers (+ and 8–15 digits). */
export function isE164(phone: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(phone.replace(/[\s()-]/g, ""));
}
