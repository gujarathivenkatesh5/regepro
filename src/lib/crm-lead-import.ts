import JSZip from "jszip";
import Papa from "papaparse";
import {
  buildAmbiguousFlagsFromWarnings,
  CRM_LEAD_ASSISTANT_INTERNAL_KEYS,
  readLeadAiPrefs,
  readLeadAmbiguousFlags,
} from "./crm-lead-assistant";
import {
  entityTypeShortLabel,
  isOrgEntityType,
  LEAD_BUSINESS_CATEGORY_MAX_LEN,
  LEAD_BUSINESS_NAME_MAX_LEN,
  LEAD_CONTACT_PERSON_MAX_LEN,
  mergeLeadEntityCustom,
  parseEntityType,
  phoneKey,
  readLeadEntityInfo,
  type LeadEntityType,
} from "./crm-rules";

export const MAX_UNIVERSAL_IMPORT_ROWS = 10_000;
export const MAX_IMPORT_FILE_BYTES = 15 * 1024 * 1024;
export const IMPORT_INTERNAL_CUSTOM_KEYS = new Set([
  "raw_payload",
  "source_records",
  "import_meta",
  "import_raw",
  ...CRM_LEAD_ASSISTANT_INTERNAL_KEYS,
]);

export type LeadImportSourceKey =
  | "google_maps"
  | "google_business_profile"
  | "justdial"
  | "indiamart"
  | "tradeindia"
  | "sulekha"
  | "facebook"
  | "instagram"
  | "bing_places"
  | "linkedin"
  | "generic";

export const LEAD_IMPORT_SOURCES: { key: LeadImportSourceKey; label: string }[] = [
  { key: "google_maps", label: "Google Maps" },
  { key: "google_business_profile", label: "Google Business Profile" },
  { key: "justdial", label: "Justdial" },
  { key: "indiamart", label: "IndiaMART" },
  { key: "tradeindia", label: "TradeIndia" },
  { key: "sulekha", label: "Sulekha" },
  { key: "facebook", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
  { key: "bing_places", label: "Bing Places" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "generic", label: "Generic / Custom Source" },
];

export type ImportTargetField =
  | "name"
  | "business_name"
  | "category"
  | "subcategory"
  | "products"
  | "services"
  | "entity_type"
  | "contact_person"
  | "year_established"
  | "address"
  | "area"
  | "city"
  | "district"
  | "state"
  | "country"
  | "pincode"
  | "website"
  | "listing_url"
  | "phone"
  | "business_phone"
  | "justdial_phone"
  | "whatsapp_number"
  | "alternate_phone"
  | "mobile_number"
  | "owner_phone"
  | "direct_phone"
  | "landline_phone"
  | "email"
  | "alternate_email"
  | "rating"
  | "review_count"
  | "rating_count"
  | "individual_reviews"
  | "open_hours_monday"
  | "open_hours_tuesday"
  | "open_hours_wednesday"
  | "open_hours_thursday"
  | "open_hours_friday"
  | "open_hours_saturday"
  | "open_hours_sunday"
  | "photo_count"
  | "photo_urls"
  | "interest"
  | "value"
  | "source"
  | "notes"
  | "expected_close"
  | "consent"
  | "custom"
  | "ignore";

export type ImportFieldOption = {
  value: ImportTargetField;
  label: string;
  group: "Business" | "Contact" | "Reputation" | "Hours & Media" | "Lead" | "Other";
};

export const IMPORT_FIELD_OPTIONS: ImportFieldOption[] = [
  { value: "name", label: "Name / Business Name", group: "Business" },
  { value: "business_name", label: "Separate Business Name", group: "Business" },
  { value: "category", label: "Category", group: "Business" },
  { value: "subcategory", label: "Subcategory", group: "Business" },
  { value: "products", label: "Products", group: "Business" },
  { value: "services", label: "Services", group: "Business" },
  { value: "entity_type", label: "Relationship Type (B2C / B2B / B2B2C / D2C / B2G / B2E / B2B2B)", group: "Business" },
  { value: "contact_person", label: "Contact Person", group: "Business" },
  { value: "year_established", label: "Year Established", group: "Business" },
  { value: "address", label: "Full Address", group: "Business" },
  { value: "area", label: "Area / Locality", group: "Business" },
  { value: "city", label: "City", group: "Business" },
  { value: "district", label: "District", group: "Business" },
  { value: "state", label: "State", group: "Business" },
  { value: "country", label: "Country", group: "Business" },
  { value: "pincode", label: "Pincode / Zip", group: "Business" },
  { value: "website", label: "Website", group: "Business" },
  { value: "listing_url", label: "Listing / Source URL", group: "Business" },

  { value: "phone", label: "Primary Phone", group: "Contact" },
  { value: "business_phone", label: "Business Phone", group: "Contact" },
  { value: "justdial_phone", label: "Directory / Justdial Phone", group: "Contact" },
  { value: "whatsapp_number", label: "WhatsApp Number", group: "Contact" },
  { value: "alternate_phone", label: "Alternate Phone", group: "Contact" },
  { value: "mobile_number", label: "Mobile Number", group: "Contact" },
  { value: "owner_phone", label: "Owner Phone", group: "Contact" },
  { value: "direct_phone", label: "Direct Phone", group: "Contact" },
  { value: "landline_phone", label: "Landline Phone", group: "Contact" },
  { value: "email", label: "Primary Email", group: "Contact" },
  { value: "alternate_email", label: "Alternate Email", group: "Contact" },

  { value: "rating", label: "Star Rating (0-5)", group: "Reputation" },
  { value: "review_count", label: "Total Reviews / Count", group: "Reputation" },
  { value: "rating_count", label: "Total Ratings Count", group: "Reputation" },
  { value: "individual_reviews", label: "Individual Review Data", group: "Reputation" },

  { value: "open_hours_monday", label: "Hours — Monday", group: "Hours & Media" },
  { value: "open_hours_tuesday", label: "Hours — Tuesday", group: "Hours & Media" },
  { value: "open_hours_wednesday", label: "Hours — Wednesday", group: "Hours & Media" },
  { value: "open_hours_thursday", label: "Hours — Thursday", group: "Hours & Media" },
  { value: "open_hours_friday", label: "Hours — Friday", group: "Hours & Media" },
  { value: "open_hours_saturday", label: "Hours — Saturday", group: "Hours & Media" },
  { value: "open_hours_sunday", label: "Hours — Sunday", group: "Hours & Media" },
  { value: "photo_count", label: "Number of Photos", group: "Hours & Media" },
  { value: "photo_urls", label: "Photo / Image URLs", group: "Hours & Media" },

  { value: "interest", label: "Interested In", group: "Lead" },
  { value: "value", label: "Deal Value", group: "Lead" },
  { value: "source", label: "Lead Source", group: "Lead" },
  { value: "notes", label: "Notes / Description", group: "Lead" },
  { value: "expected_close", label: "Expected Close Date", group: "Lead" },
  { value: "consent", label: "Contact Consent", group: "Lead" },

  { value: "custom", label: "Save as Custom Field", group: "Other" },
  { value: "ignore", label: "Skip (still in raw payload)", group: "Other" },
];

export type DetectedDataType =
  | "empty"
  | "phone"
  | "email"
  | "multi_email"
  | "url"
  | "image_url"
  | "pincode"
  | "star_rating"
  | "review_count"
  | "integer"
  | "year"
  | "currency"
  | "hours"
  | "date"
  | "text";

export type MappingConfidence = "high" | "medium" | "ambiguous" | "custom";

export type ColumnAnalysis = {
  index: number;
  header: string;
  normalizedHeader: string;
  detectedType: DetectedDataType;
  target: ImportTargetField;
  confidence: MappingConfidence;
  samples: string[];
  nonEmptyCount: number;
  warnings: string[];
  /** Non-null when two columns look swapped (e.g., Rating holds review counts and Reviews holds 0-5 stars). */
  swapWithIndex: number | null;
  suggestedTarget: ImportTargetField | null;
};

export type ImportContact = {
  channel: "phone" | "whatsapp" | "email";
  value: string;
  normalized: string;
  role: string;
  label: string;
  source: string;
  whatsapp_verified: boolean | null;
};

export type ImportPlatformRating = {
  rating: number | null;
  review_count: number | null;
  rating_count: number | null;
  raw_rating?: string;
  raw_reviews?: string;
  listing_url?: string;
  captured_at: string;
};

export type ImportSourceRecord = {
  source_key: string;
  listing_url: string;
  listing_id: string;
  file_name: string;
  imported_at: string;
  raw: Record<string, string>;
};

export type LeadIntel = {
  businessName: string;
  category: string;
  subcategory: string;
  products: string[];
  services: string[];
  yearEstablished: string;
  address: string;
  area: string;
  city: string;
  district: string;
  state: string;
  country: string;
  pincode: string;
  website: string;
  listingUrl: string;
  listingId: string;
  contacts: ImportContact[];
  ratingsByPlatform: Record<string, ImportPlatformRating>;
  bestRating: number | null;
  totalReviews: number | null;
  hasWhatsapp: boolean;
  openHours: Record<string, string>;
  photoCount: number | null;
  photoUrls: string[];
  individualReviews: string[];
  extraFields: Record<string, string>;
  sourceRecords: ImportSourceRecord[];
  rawPayload: Record<string, string>;
  importMeta: {
    source_key?: string;
    file_name?: string;
    imported_at?: string;
    unmapped_columns?: string[];
    warnings?: string[];
  } | null;
};

export type DuplicatePolicy = "skip" | "merge" | "create";

export type MappedImportRow = {
  rowNumber: number;
  name: string;
  phone: string;
  email: string;
  interest: string;
  value: number;
  source: string;
  notes: string;
  expected_close: string | null;
  consent: boolean | undefined;
  entityType: LeadEntityType;
  businessCategory: string;
  contactPerson: string;
  custom: Record<string, unknown>;
  intel: LeadIntel;
  warnings: string[];
  valid: boolean;
  invalidReason: string;
};

export type ImportMappingTemplate = {
  id: string;
  name: string;
  sourceKey: LeadImportSourceKey;
  mappings: Record<string, ImportTargetField>;
  updatedAt: string;
};

export type ImportTable = {
  headers: string[];
  rows: string[][];
  format: "csv" | "xlsx" | "json";
  trailingEmptyCollapsed: boolean;
  rawRowCount: number;
  hasHeaderRow?: boolean;
  /** Original raw grid (including row 0) so the user can toggle "Row 1 is header / data" in Step 2. */
  allRows?: string[][];
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const URL_RE = /^https?:\/\/[^\s]+$/i;
const PIN_RE = /^\d{5,6}$/;
const YEAR_RE = /^(18|19|20)\d{2}$/;
const COUNT_WITH_LABEL_RE = /^([\d,]+)\s*(?:ratings?|reviews?|votes?|feedbacks?)\b/i;
const STAR_RATING_RE = /^([0-5](?:\.\d{1,2})?)\s*(?:\/\s*5|stars?)?$/i;
const HOURS_RE = /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|24\s*hours?|open\s*24|closed)\b/i;
const PHONE_CHARS_RE = /^[+\d][\d\s().-]{5,24}$/;
const IMAGE_URL_RE = /\.(?:jpe?g|png|webp|gif|avif)(?:\?|$)|googleusercontent\.com|\/photo\.jpg|images\.|cdn\./i;

export function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[_./-]+/g, " ")
    .replace(/[^\w\s]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Decodes legacy `%uXXXX` unicode escapes occasionally produced by lead grabbers without throwing on malformed `%`. */
export function decodeScraperEscapes(input: string): string {
  if (!input || !input.includes("%u")) return input;
  return input.replace(/%u([0-9a-fA-F]{4})/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

export function cleanCellValue(raw: string | null | undefined): string {
  if (raw == null) return "";
  return decodeScraperEscapes(String(raw)).trim();
}

const PLACEHOLDER_CELL_RE = /^(?:-+|–+|—+|n\/?a|nil|null|none|not\s+(?:available|provided|applicable)|\.+|\?+)$/i;

/** True when a cell is blank or a scraper placeholder like "-", "--", "N/A", "null". */
export function isPlaceholderCell(raw: string | null | undefined): boolean {
  const s = cleanCellValue(raw);
  return !s || PLACEHOLDER_CELL_RE.test(s);
}

/** Replaces blank/placeholder headers ("-", "N/A") and deduplicates repeated headers so no column collides. */
export function normalizeUniqueHeaders(rawHeaders: string[]): string[] {
  const counts = new Map<string, number>();
  return rawHeaders.map((h, i) => {
    const cleaned = cleanCellValue(h);
    const base = !cleaned || PLACEHOLDER_CELL_RE.test(cleaned) ? `Column ${i + 1}` : cleaned;
    const key = base.toLowerCase();
    const seen = counts.get(key) ?? 0;
    counts.set(key, seen + 1);
    return seen === 0 ? base : `${base} (${seen + 1})`;
  });
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWholePhrase(haystack: string, phrase: string): boolean {
  const p = phrase.trim();
  if (!p) return false;
  return new RegExp(`(?:^|\\s)${escapeRegExp(p)}(?:\\s|$)`).test(haystack);
}

const ADDRESS_HINT_RE =
  /\b(road|rd|street|st|lane|ln|nagar|colony|sector|phase|opp|opposite|near|behind|floor|plaza|estate|layout|main|cross|marg|ave|avenue|apt|apartment|building|bldg|plot|shop|complex|tower|towers|circle|junction|bus\s+stand|station|chowk|bazaar|market|district|dist|pin|india)\b/i;

const CATEGORY_HINT_RE =
  /\b(restaurant|restaurants|clinic|clinics|dental|dentist|hospital|hospitals|hotel|hotels|resort|lodge|cafe|coffee|bakery|sweet|sweets|salon|saloon|spa|parlour|parlor|store|stores|shop|shops|boutique|mart|supermarket|firm|studio|studios|agency|agencies|centre|center|school|college|university|academy|institute|coaching|services|service|dealers|dealer|buyers|buyer|jeweller|jewellers|jewellery|jewelry|pharmacy|medical|diagnostic|diagnostics|lab|labs|gym|fitness|yoga|motors|auto|garage|consult|consultant|consultancy|architect|architecture|builder|builders|construction|contractor|interior|interiors|travels|tours|logistics|courier|packaging|printing|wholesale|distributor|manufacturer|software|digital|marketing|bank|finance|insurance|advocate|lawyer|real\s+estate|property|catering|events|wedding|photography|photographer)\b/i;

function looksLikeAddress(s: string): boolean {
  const v = s.trim();
  if (!v || isPlaceholderCell(v) || isPhoneLike(v) || EMAIL_RE.test(v) || URL_RE.test(v)) return false;
  const hasPin = /(?:^|[\s,-])[1-9]\d{5}(?:$|[\s,-])/.test(v);
  const hasPlusCode = /^[2-9CFGHJMPQRVWX]{4,8}\+[2-9CFGHJMPQRVWX]{2,3}\b/i.test(v);
  const commas = (v.match(/,/g) ?? []).length;
  if (hasPlusCode) return true;
  if (hasPin && (commas >= 1 || ADDRESS_HINT_RE.test(v) || v.length >= 20)) return true;
  if (commas >= 2 && ADDRESS_HINT_RE.test(v)) return true;
  if (commas >= 3 && v.length >= 30) return true;
  return false;
}

function isSyntheticHeader(header: string): boolean {
  return /^column\s+\d+$/i.test(header.trim());
}

/**
 * Determines whether row 0 is a header row or actual data (e.g. headerless Google Maps scraper CSVs).
 * Returns false when row 0 contains data values like phones, emails, URLs, star decimals, integers,
 * addresses with PIN codes, or placeholder cells like "-".
 */
export function detectHeaderRow(allRows: string[][]): boolean {
  if (allRows.length < 2) return true;
  const first = allRows[0]!;
  const body = allRows.slice(1, 31);
  let headerScore = 0;
  let dataScore = 0;

  for (let i = 0; i < first.length; i++) {
    const raw = cleanCellValue(first[i]);
    if (!raw || PLACEHOLDER_CELL_RE.test(raw)) {
      dataScore += 1.5;
      continue;
    }
    const norm = normalizeHeader(raw);
    const exactMatch = HEADER_RULES.some((r) => r.exact.includes(norm));
    if (exactMatch) {
      headerScore += 3;
      continue;
    }
    if (
      isPhoneLike(raw) ||
      EMAIL_RE.test(raw) ||
      URL_RE.test(raw) ||
      COUNT_WITH_LABEL_RE.test(raw) ||
      looksLikeAddress(raw) ||
      HOURS_RE.test(raw) ||
      parseLeadDate(raw) !== null ||
      (/^\d+(?:\.\d+)?$/.test(raw.replace(/,/g, "")))
    ) {
      dataScore += 2.5;
      continue;
    }
    if (raw.length > 40 || raw.includes(",")) {
      dataScore += 1.5;
      continue;
    }
    // Check if row 0 cell matches values repeating in the column (e.g. "Andhra restaurant")
    const colVals = body.map((r) => cleanCellValue(r[i])).filter((v) => !isPlaceholderCell(v));
    if (colVals.some((v) => v.toLowerCase() === raw.toLowerCase())) {
      dataScore += 2;
      continue;
    }
    // If row 0 cell looks like a specific business/person name in a column of text values
    if (raw.split(/\s+/).length >= 2 && CATEGORY_HINT_RE.test(raw)) {
      dataScore += 1;
    }
  }

  // Strongly prefer header=true only when headerScore clearly outweighs data evidence.
  if (dataScore >= 3 && headerScore <= 2) return false;
  if (dataScore >= 4.5 && dataScore > headerScore) return false;
  return true;
}

function isPhoneLike(v: string): boolean {
  const s = v.trim();
  if (!s || s.includes("@") || URL_RE.test(s) || !PHONE_CHARS_RE.test(s)) return false;
  const digits = s.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

function extractEmails(v: string): string[] {
  const parts = v
    .split(/[,;\s|]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(parts.filter((x) => EMAIL_RE.test(x)))];
}

function parseMoney(raw: string): number | null {
  const s0 = raw.trim();
  if (!s0) return 0;
  if (/^\(.*\)$/.test(s0)) return null;
  const stripped = s0
    .replace(/^(?:rs\.?|inr|usd|eur|gbp|aed|sgd|aud|cad|nzd|chf|jpy|myr|sar|qar|omr|kwd|bhd|[₹$€£¥])\s*/i, "")
    .replace(/\s*(?:rs\.?|inr|usd|eur|gbp|aed|sgd|aud|cad|nzd|chf|jpy|myr|sar|qar|omr|kwd|bhd|[₹$€£¥])$/i, "")
    .replace(/\s+/g, "");
  if (!stripped || /[^0-9.,+]/.test(stripped)) return null;
  const s = stripped.startsWith("+") ? stripped.slice(1) : stripped;
  if (!s || s.includes("+")) return null;
  let norm = s;
  if (s.includes(".") && s.includes(",")) {
    norm = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(",")) {
    const commas = s.match(/,/g)?.length ?? 0;
    if (commas === 1) {
      const [a = "", b = ""] = s.split(",");
      norm = b.length === 3 && a.length <= 3 ? `${a}${b}` : `${a}.${b}`;
    } else {
      norm = s.replace(/,/g, "");
    }
  }
  const n = Number(norm);
  return Number.isFinite(n) && n >= 0 && n < 1e12 ? n : null;
}

function parseStarRating(raw: string): number | null {
  const s = raw.trim();
  if (!s || COUNT_WITH_LABEL_RE.test(s)) return null;
  const m = STAR_RATING_RE.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 && n <= 5 ? Math.round(n * 100) / 100 : null;
}

function parseCountValue(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const labelled = COUNT_WITH_LABEL_RE.exec(s);
  if (labelled) {
    const n = Number(labelled[1]!.replace(/,/g, ""));
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }
  if (/^\d[\d,]*$/.test(s)) {
    const n = Number(s.replace(/,/g, ""));
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }
  return null;
}

function parseLeadDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) {
    const [, y, m, d] = iso;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() === Number(m) - 1 && dt.getUTCDate() === Number(d)
      ? `${y}-${m}-${d}`
      : null;
  }
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dmy) {
    const d = dmy[1]!.padStart(2, "0");
    const m = dmy[2]!.padStart(2, "0");
    const y = dmy[3]!;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() === Number(m) - 1 && dt.getUTCDate() === Number(d)
      ? `${y}-${m}-${d}`
      : null;
  }
  return null;
}

function parseBoolYes(raw: string): boolean | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  if (/^(yes|y|true|1|agreed|opted in|opt in)$/i.test(s)) return true;
  if (/^(no|n|false|0|declined|opt out|opted out|dnc)$/i.test(s)) return false;
  return undefined;
}

function splitList(raw: string): string[] {
  return [...new Set(raw.split(/[,;|]+/).map((s) => s.trim()).filter(Boolean))];
}

function extractListingId(url: string): string {
  const jd = /\/([0-9A-Za-z-]+_BZDET)(?:[/?#]|$)/.exec(url);
  if (jd) return jd[1]!;
  const placeId = /[?&](?:query_place_id|place_id)=([A-Za-z0-9_-]+)/.exec(url);
  if (placeId) return placeId[1]!;
  const cid = /[?&]cid=(\d+)/.exec(url);
  if (cid) return cid[1]!;
  return "";
}

/** Extracts city/state/pincode conservatively from formatted directory addresses when dedicated columns are blank. */
function parseAddressParts(address: string): { city: string; state: string; pincode: string } {
  if (!address.trim()) return { city: "", state: "", pincode: "" };
  const pinMatch = /(?:^|[\s,-])([1-9]\d{5})(?:$|[\s,-])/.exec(address);
  const pincode = pinMatch ? pinMatch[1]! : "";
  // Pattern: "... Locality, City-500082, State"
  const hyphenated = /,\s*([^,-]+?)\s*-\s*([1-9]\d{5})\s*,\s*([^,]+?)\s*$/.exec(address);
  if (hyphenated) {
    return {
      city: hyphenated[1]!.trim(),
      pincode: hyphenated[2]!.trim(),
      state: hyphenated[3]!.trim(),
    };
  }
  // Pattern: "... Locality, City, State 518001"
  const spaced = /,\s*([^,]+?)\s*,\s*([A-Za-z][A-Za-z\s]{1,40}?)\s+([1-9]\d{5})\s*$/.exec(address);
  if (spaced) {
    return {
      city: spaced[1]!.trim(),
      state: spaced[2]!.trim(),
      pincode: spaced[3]!.trim(),
    };
  }
  return { city: "", state: "", pincode };
}

function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function colIndexFromRef(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0]?.toUpperCase() ?? "A";
  let idx = 0;
  for (let i = 0; i < letters.length; i++) idx = idx * 26 + (letters.charCodeAt(i) - 64);
  return idx - 1;
}

function xmlDecode(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n: string) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

function xmlEncode(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function extractXmlText(fragment: string): string {
  const texts = [...fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) =>
    xmlDecode(m[1] ?? ""),
  );
  return texts.join("");
}

/** Re-splits an ImportTable when the user toggles "Row 1 is header / data" in Step 2. */
export function rebuildImportTableWithHeaderMode(
  table: ImportTable,
  hasHeaderRow: boolean,
): ImportTable {
  const source = table.allRows;
  if (!source || !source.length) return { ...table, hasHeaderRow };
  const maxCols = Math.max(...source.map((r) => r.length));
  if (hasHeaderRow) {
    const [rawHead = [], ...rawRows] = source;
    const headers = rawHead.map((h, i) => cleanCellValue(h) || `Column ${i + 1}`);
    const trailingBlank =
      rawRows.length > 0 &&
      maxCols === headers.length + 1 &&
      rawRows.every((r) => !(r[headers.length] ?? "").trim());
    const effectiveCols = trailingBlank ? headers.length : maxCols;
    const padded = [...headers];
    while (padded.length < effectiveCols) padded.push(`Column ${padded.length + 1}`);
    const uniqueHeaders = normalizeUniqueHeaders(padded);
    const rows = rawRows.map((r) => {
      const out = r.slice(0, effectiveCols).map((c) => (c == null ? "" : String(c)));
      while (out.length < effectiveCols) out.push("");
      return out;
    });
    return {
      ...table,
      headers: uniqueHeaders,
      rows,
      trailingEmptyCollapsed: trailingBlank,
      rawRowCount: rows.length,
      hasHeaderRow: true,
    };
  }
  const trailingBlank =
    source.length > 0 &&
    maxCols > 1 &&
    source.every((r) => !(r[maxCols - 1] ?? "").trim());
  const effectiveCols = trailingBlank ? maxCols - 1 : maxCols;
  const headers = Array.from({ length: effectiveCols }, (_, i) => `Column ${i + 1}`);
  const rows = source.map((r) => {
    const out = r.slice(0, effectiveCols).map((c) => (c == null ? "" : String(c)));
    while (out.length < effectiveCols) out.push("");
    return out;
  });
  return {
    ...table,
    headers,
    rows,
    trailingEmptyCollapsed: trailingBlank,
    rawRowCount: rows.length,
    hasHeaderRow: false,
  };
}

/** Pure JS `.xlsx` reader using existing `jszip` (zero extra dependencies). */
export async function parseXlsxBuffer(
  buffer: ArrayBuffer | Uint8Array,
  opts?: { hasHeaderRow?: boolean },
): Promise<ImportTable> {
  const zip = await JSZip.loadAsync(buffer);
  const sharedStrings: string[] = [];
  const ssFile = zip.file("xl/sharedStrings.xml");
  if (ssFile) {
    const ssXml = await ssFile.async("text");
    for (const m of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      sharedStrings.push(extractXmlText(m[1] ?? ""));
    }
  }
  const resolveFirstSheetPath = async (): Promise<string | null> => {
    const zipKeys = Object.keys(zip.files);
    const findZipKey = (candidate: string): string | null => {
      const normalized = candidate.replace(/\\/g, "/").replace(/^\/+/, "");
      const lower = normalized.toLowerCase();
      return zipKeys.find((k) => k.toLowerCase() === lower) ?? null;
    };

    const workbookFile = zip.file("xl/workbook.xml") ?? zip.file(findZipKey("xl/workbook.xml") ?? "");
    const relsFile =
      zip.file("xl/_rels/workbook.xml.rels") ?? zip.file(findZipKey("xl/_rels/workbook.xml.rels") ?? "");
    if (workbookFile && relsFile) {
      try {
        const [wbXml, relsXml] = await Promise.all([workbookFile.async("text"), relsFile.async("text")]);
        const relTargets = new Map<string, string>();
        for (const rm of relsXml.matchAll(/<Relationship\b([^>]*?)\/?>/gi)) {
          const attrs = rm[1] ?? "";
          const id = /\bId="([^"]+)"/i.exec(attrs)?.[1];
          const target = /\bTarget="([^"]+)"/i.exec(attrs)?.[1];
          const type = /\bType="([^"]+)"/i.exec(attrs)?.[1] ?? "";
          if (!id || !target) continue;
          if (type && !/worksheet/i.test(type)) continue;
          relTargets.set(id, xmlDecode(target));
        }
        const sheetTags = [...wbXml.matchAll(/<sheet\b([^>]*?)\/?>/gi)].map((m) => m[1] ?? "");
        const orderedTags = [
          ...sheetTags.filter((a) => !/\bstate="(?:hidden|veryHidden)"/i.test(a)),
          ...sheetTags.filter((a) => /\bstate="(?:hidden|veryHidden)"/i.test(a)),
        ];
        for (const attrs of orderedTags) {
          const rid = /\b(?:[a-z0-9_]+:)?id="([^"]+)"/i.exec(attrs)?.[1];
          if (!rid) continue;
          const rawTarget = relTargets.get(rid);
          if (!rawTarget) continue;
          const cleaned = rawTarget
            .replace(/\\/g, "/")
            .replace(/^\.\.\//, "")
            .replace(/^\/+/, "");
          const path = cleaned.toLowerCase().startsWith("xl/") ? cleaned : `xl/${cleaned}`;
          const matchedKey = findZipKey(path);
          if (matchedKey) return matchedKey;
        }
      } catch {
        // Fallback to numeric worksheet filename sort below.
      }
    }

    const sheetNum = (n: string) => Number(/sheet(\d+)\.xml$/i.exec(n)?.[1] ?? Number.MAX_SAFE_INTEGER);
    const sheetNames = zipKeys
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
      .sort((a, b) => sheetNum(a) - sheetNum(b) || a.localeCompare(b));
    return sheetNames[0] ?? null;
  };
  const firstSheetPath = await resolveFirstSheetPath();
  if (!firstSheetPath) throw new Error("No worksheet found in this Excel file.");
  const sheetXml = await zip.file(firstSheetPath)!.async("text");
  const allRows: string[][] = [];
  for (const rm of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowBody = rm[1] ?? "";
    const row: string[] = [];
    for (const cm of rowBody.matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1] ?? "";
      const body = cm[2] ?? "";
      const ref = /\br="([A-Z]+\d+)"/i.exec(attrs)?.[1] ?? "";
      const col = ref ? colIndexFromRef(ref) : row.length;
      const t = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? "";
      let val = "";
      if (t === "inlineStr") {
        val = extractXmlText(body);
      } else if (t === "s") {
        const idx = Number(/<v[^>]*>([^<]*)<\/v>/.exec(body)?.[1] ?? "-1");
        val = Number.isInteger(idx) && idx >= 0 ? (sharedStrings[idx] ?? "") : "";
      } else if (t === "b") {
        const b = /<v[^>]*>([^<]*)<\/v>/.exec(body)?.[1];
        val = b === "1" ? "TRUE" : b === "0" ? "FALSE" : "";
      } else {
        const v = /<v[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
        val = v != null ? xmlDecode(v) : extractXmlText(body);
      }
      while (row.length < col) row.push("");
      row[col] = val;
    }
    if (row.some((c) => c.trim())) allRows.push(row);
  }
  const hasHeader = opts?.hasHeaderRow ?? detectHeaderRow(allRows);
  return rebuildImportTableWithHeaderMode(
    { headers: [], rows: [], format: "xlsx", trailingEmptyCollapsed: false, rawRowCount: 0, allRows },
    hasHeader,
  );
}

function flattenJsonObject(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v === null || v === undefined) {
      out[key] = "";
    } else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      out[key] = String(v);
    } else if (Array.isArray(v)) {
      const simple = v.every((x) => x == null || ["string", "number", "boolean"].includes(typeof x));
      out[key] = simple ? v.map((x) => (x == null ? "" : String(x))).filter(Boolean).join(", ") : JSON.stringify(v);
    } else if (typeof v === "object") {
      const nested = flattenJsonObject(v as Record<string, unknown>, key);
      if (Object.keys(nested).length <= 12) Object.assign(out, nested);
      else out[key] = JSON.stringify(v);
    }
  }
  return out;
}

export function parseImportTableFromText(
  text: string,
  format: "csv" | "json",
  opts?: { hasHeaderRow?: boolean },
): ImportTable {
  const cleaned = text.replace(/^\uFEFF/, "");
  if (format === "json") {
    const parsed = JSON.parse(cleaned) as unknown;
    let items: unknown[] = [];
    if (Array.isArray(parsed)) items = parsed;
    else if (parsed && typeof parsed === "object") {
      const rec = parsed as Record<string, unknown>;
      const listKey = ["leads", "results", "items", "data", "records", "businesses"].find((k) => Array.isArray(rec[k]));
      items = listKey ? (rec[listKey] as unknown[]) : [rec];
    }
    const flatRows = items
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object" && !Array.isArray(x)))
      .map((x) => flattenJsonObject(x));
    const headerSet = new Set<string>();
    for (const r of flatRows) for (const k of Object.keys(r)) headerSet.add(k);
    const headers = [...headerSet];
    const rows = flatRows.map((r) => headers.map((h) => r[h] ?? ""));
    return { headers, rows, format: "json", trailingEmptyCollapsed: false, rawRowCount: rows.length, hasHeaderRow: true };
  }

  const parsed = Papa.parse<string[]>(cleaned, {
    skipEmptyLines: "greedy",
  });
  const all = (parsed.data ?? []).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim()));
  if (!all.length) return { headers: [], rows: [], format: "csv", trailingEmptyCollapsed: false, rawRowCount: 0, hasHeaderRow: true };
  const hasHeader = opts?.hasHeaderRow ?? detectHeaderRow(all);
  return rebuildImportTableWithHeaderMode(
    { headers: [], rows: [], format: "csv", trailingEmptyCollapsed: false, rawRowCount: 0, allRows: all },
    hasHeader,
  );
}

export async function parseImportFile(file: File): Promise<ImportTable> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error(`File is too large (max ${Math.round(MAX_IMPORT_FILE_BYTES / 1024 / 1024)} MB).`);
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".xlsx")) {
    return parseXlsxBuffer(await file.arrayBuffer());
  }
  if (lower.endsWith(".xls")) {
    throw new Error("Legacy .xls binary format is not supported directly — please save as .xlsx or .csv and re-upload.");
  }
  const text = await file.text();
  if (lower.endsWith(".json") || text.trimStart().startsWith("[") || text.trimStart().startsWith("{")) {
    try {
      return parseImportTableFromText(text, "json");
    } catch {
      if (lower.endsWith(".json")) throw new Error("Invalid JSON file.");
    }
  }
  return parseImportTableFromText(text, "csv");
}

/** Generates a clean `.xlsx` workbook as bytes using existing `jszip` (safe against formula injection). */
export async function buildXlsxBytes(
  sheetName: string,
  header: readonly string[],
  rows: readonly (readonly unknown[])[],
): Promise<Uint8Array> {
  const safeSheet = sheetName.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Leads";
  const allRows = [header, ...rows];
  const colRef = (idx: number): string => {
    let n = idx + 1;
    let out = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  };
  const sheetRowsXml = allRows
    .map((r, ri) => {
      const cells = r
        .map((val, ci) => {
          const ref = `${colRef(ci)}${ri + 1}`;
          if (typeof val === "number" && Number.isFinite(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          let text = val == null ? "" : String(val);
          if (typeof val === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
          // eslint-disable-next-line no-control-regex
          text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEncode(text)}</t></is></c>`;
        })
        .join("");
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join("");
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
      `</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
  );
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets><sheet name="${xmlEncode(safeSheet)}" sheetId="1" r:id="rId1"/></sheets>` +
      `</workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
      `</Relationships>`,
  );
  zip.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<sheetData>${sheetRowsXml}</sheetData>` +
      `</worksheet>`,
  );
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/** Generates a clean `.xlsx` workbook Blob using existing `jszip` (safe against formula injection). */
export async function buildXlsxBlob(
  sheetName: string,
  header: readonly string[],
  rows: readonly (readonly unknown[])[],
): Promise<Blob> {
  const bytes = await buildXlsxBytes(sheetName, header, rows);
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function detectImportSource(headers: string[], rows: string[][]): LeadImportSourceKey {
  const norm = headers.map(normalizeHeader);
  const joined = norm.join(" ");
  const sampleText = rows.slice(0, 25).flat().join(" ").toLowerCase();
  if (joined.includes("justdial") || sampleText.includes("justdial.com")) return "justdial";
  if (sampleText.includes("indiamart.com") || joined.includes("indiamart")) return "indiamart";
  if (sampleText.includes("tradeindia.com") || joined.includes("tradeindia")) return "tradeindia";
  if (sampleText.includes("sulekha.com") || joined.includes("sulekha")) return "sulekha";
  if (sampleText.includes("linkedin.com") || joined.includes("linkedin")) return "linkedin";
  if (sampleText.includes("facebook.com") || joined.includes("facebook")) return "facebook";
  if (sampleText.includes("instagram.com") || joined.includes("instagram")) return "instagram";
  if (sampleText.includes("bing.com/maps") || joined.includes("bing place")) return "bing_places";
  if (
    joined.includes("open hours monday") ||
    joined.includes("number of photos") ||
    sampleText.includes("googleusercontent.com")
  ) {
    return "google_maps";
  }
  if (joined.includes("place id") || joined.includes("gbp") || joined.includes("google business")) {
    return "google_business_profile";
  }
  return "generic";
}

function classifyColumnValues(samples: string[]): DetectedDataType {
  // Ignore blank cells and scraper placeholders like "-", "N/A", "null" when inferring column type.
  const nonEmpty = samples.map((s) => s.trim()).filter((s) => !isPlaceholderCell(s));
  if (!nonEmpty.length) return "empty";
  const ratio = (fn: (s: string) => boolean) => nonEmpty.filter(fn).length / nonEmpty.length;
  if (ratio((s) => extractEmails(s).length > 1) >= 0.3) return "multi_email";
  if (ratio((s) => EMAIL_RE.test(s)) >= 0.6) return "email";
  if (ratio((s) => URL_RE.test(s) && IMAGE_URL_RE.test(s)) >= 0.6) return "image_url";
  if (ratio((s) => URL_RE.test(s)) >= 0.6) return "url";
  if (ratio((s) => COUNT_WITH_LABEL_RE.test(s)) >= 0.5) return "review_count";
  if (ratio((s) => isPhoneLike(s)) >= 0.6) return "phone";
  if (ratio((s) => PIN_RE.test(s)) >= 0.7) return "pincode";
  if (ratio((s) => YEAR_RE.test(s)) >= 0.7) return "year";
  if (ratio((s) => { const n = Number(s); return Number.isFinite(n) && n >= 0 && n <= 5 && (s.includes(".") || nonEmpty.some((x) => x.includes("."))); }) >= 0.7) {
    return "star_rating";
  }
  if (ratio((s) => /^\d[\d,]*$/.test(s)) >= 0.7) {
    const nums = nonEmpty.map((s) => Number(s.replace(/,/g, ""))).filter(Number.isFinite);
    if (nums.some((n) => n > 5)) return "integer";
    return "star_rating";
  }
  if (ratio((s) => HOURS_RE.test(s)) >= 0.6) return "hours";
  if (ratio((s) => parseLeadDate(s) !== null) >= 0.7) return "date";
  if (ratio((s) => /^[₹$€£¥]/.test(s)) >= 0.6) return "currency";
  return "text";
}

const HEADER_RULES: { field: ImportTargetField; exact: string[]; partial?: string[]; exclude?: string[] }[] = [
  { field: "justdial_phone", exact: ["justdial phone", "jd phone", "justdial number", "jd number", "virtual number", "directory phone"], partial: ["justdial", "jd phone", "jd no"] },
  { field: "whatsapp_number", exact: ["whatsapp", "whatsapp number", "whatsapp no", "wa number", "wa phone", "whatsapp business"], partial: ["whatsapp"] },
  { field: "owner_phone", exact: ["owner phone", "owner mobile", "owner number", "proprietor phone", "founder phone"], partial: ["owner phone", "owner mobile", "proprietor phone", "founder phone"] },
  { field: "direct_phone", exact: ["direct phone", "direct number", "direct mobile", "personal phone", "personal mobile"], partial: ["direct phone", "direct no", "personal phone"] },
  { field: "alternate_phone", exact: ["alternate phone", "alt phone", "secondary phone", "other phone", "phone 2", "phone2", "mobile 2"], partial: ["alternate phone", "alt phone", "secondary phone", "phone 2", "phone 3"] },
  { field: "landline_phone", exact: ["landline", "landline phone", "landline number", "std phone", "office phone"], partial: ["landline"] },
  { field: "business_phone", exact: ["business phone", "company phone", "office number", "work phone", "store phone"], partial: ["business phone", "company phone", "store phone"] },
  { field: "mobile_number", exact: ["mobile", "mobile number", "mobile no", "mob", "cell", "cell phone"], partial: ["mobile", "cell"] },
  {
    field: "phone",
    exact: ["phone", "phone number", "phone no", "contact", "contact number", "contact no", "number", "tel", "telephone", "ph"],
    partial: ["phone", "telephone", "contact number", "contact no"],
    exclude: ["name", "person", "email", "mail", "justdial", "whatsapp", "owner", "direct", "alternate", "alt ", "landline", "business phone", "mobile"],
  },
  { field: "alternate_email", exact: ["alternate email", "alt email", "secondary email", "email 2", "other email"], partial: ["alternate email", "alt email", "secondary email", "email 2"] },
  { field: "email", exact: ["email", "e mail", "email address", "mail", "business email"], partial: ["email", "e mail", "mail"] },
  { field: "contact_person", exact: ["contact person", "owner", "owner name", "proprietor", "founder", "director", "decision maker", "attn", "representative", "primary contact"], partial: ["contact person", "owner name", "decision maker", "representative"] },
  { field: "business_name", exact: ["business name", "company name", "legal name", "registered name", "shop name", "store name", "organization", "organisation", "firm name"], partial: ["company name", "legal name", "registered name"] },
  {
    field: "name",
    exact: ["name", "full name", "business", "company", "shop", "store", "title", "lead", "lead name", "client", "customer", "contact name", "party"],
    partial: ["business name", "contact name", "full name", "shop name", "store name", "name"],
    exclude: ["email", "phone", "mobile", "number", "whatsapp", "category", "type", "owner", "file", "campaign", "domain"],
  },
  { field: "subcategory", exact: ["subcategory", "sub category", "nested category", "secondary category", "sub type"], partial: ["subcategory", "sub category"] },
  { field: "category", exact: ["category", "business category", "business type", "industry", "vertical", "sector", "segment", "niche", "main category"], partial: ["category", "industry", "vertical", "sector", "niche"], exclude: ["sub", "lead type", "entity type", "contact type", "customer type"] },
  { field: "products", exact: ["product", "products", "product list", "items", "specialities", "specialties", "keywords"], partial: ["product", "specialit"] },
  { field: "services", exact: ["service", "services", "offerings", "service list"], partial: ["service"] },
  { field: "entity_type", exact: ["type", "lead type", "entity type", "contact type", "customer type", "relationship type", "business model", "b2b b2c"], partial: ["lead type", "entity type", "customer type", "relationship type", "business model", "b2b2c", "b2b2b", "b2b", "b2g", "b2e", "d2c"] },
  { field: "year_established", exact: ["year established", "established", "established year", "founded", "founded year", "since", "est year", "year"], partial: ["established", "founded year", "est year"] },
  { field: "open_hours_monday", exact: ["open hours monday", "hours monday", "monday hours", "monday", "mon hours"] },
  { field: "open_hours_tuesday", exact: ["open hours tuesday", "hours tuesday", "tuesday hours", "tuesday", "tue hours"] },
  { field: "open_hours_wednesday", exact: ["open hours wednesday", "hours wednesday", "wednesday hours", "wednesday", "wed hours"] },
  { field: "open_hours_thursday", exact: ["open hours thursday", "hours thursday", "thursday hours", "thursday", "thu hours"] },
  { field: "open_hours_friday", exact: ["open hours friday", "hours friday", "friday hours", "friday", "fri hours"] },
  { field: "open_hours_saturday", exact: ["open hours saturday", "hours saturday", "saturday hours", "saturday", "sat hours"] },
  { field: "open_hours_sunday", exact: ["open hours sunday", "hours sunday", "sunday hours", "sunday", "sun hours"] },
  { field: "photo_urls", exact: ["photo urls", "photo url", "business images", "images", "image url", "image urls", "photos url", "thumbnail", "logo", "logo url"], partial: ["photo url", "image url", "business image", "thumbnail", "gallery"] },
  { field: "photo_count", exact: ["number of photos", "photo count", "photos count", "total photos", "num photos", "photos"], partial: ["number of photo", "photo count", "total photo"] },
  { field: "rating_count", exact: ["total ratings", "rating count", "ratings count", "number of ratings", "num ratings", "ratings"], partial: ["total rating", "rating count", "ratings count"] },
  { field: "review_count", exact: ["total reviews", "review count", "reviews count", "number of reviews", "num reviews", "reviews"], partial: ["total review", "review count", "reviews count"] },
  { field: "individual_reviews", exact: ["individual review data", "review text", "reviews text", "customer reviews", "latest reviews", "review snippets"], partial: ["review text", "individual review", "latest review"] },
  { field: "rating", exact: ["rating", "star rating", "stars", "avg rating", "average rating", "google rating", "jd rating", "score"], partial: ["star rating", "avg rating", "average rating"], exclude: ["count", "total", "number", "num"] },
  { field: "pincode", exact: ["pincode", "pin code", "pin", "zip", "zip code", "zipcode", "postal", "postal code", "postcode"], partial: ["pincode", "pin code", "zip", "postal"] },
  { field: "area", exact: ["area", "locality", "neighbourhood", "neighborhood", "sub locality", "sublocality", "colony", "landmark", "street"], partial: ["locality", "neighbourhood", "neighborhood", "area"] },
  { field: "city", exact: ["city", "town", "municipality", "location"], partial: ["city"], exclude: ["state", "pin", "zip"] },
  { field: "district", exact: ["district", "dist", "county"], partial: ["district"] },
  { field: "state", exact: ["state", "province", "region"], partial: ["state"] },
  { field: "country", exact: ["country", "nation"] },
  { field: "address", exact: ["address", "full address", "street address", "complete address", "location address"], partial: ["address"] },
  { field: "website", exact: ["website", "web", "site", "url", "website url", "domain", "homepage"], partial: ["website", "homepage"], exclude: ["listing", "source", "map", "justdial", "profile", "photo", "image"] },
  { field: "listing_url", exact: ["link", "listing url", "source url", "profile url", "page url", "map url", "maps url", "google maps url", "jd link", "justdial link"], partial: ["listing url", "source url", "profile url", "map url", "maps url"] },
  { field: "interest", exact: ["interest", "interested in", "requirement", "enquiry", "inquiry", "plan"], partial: ["interest", "requirement", "enquiry", "inquiry"] },
  { field: "value", exact: ["value", "deal value", "amount", "budget", "price"], partial: ["deal value", "budget"] },
  { field: "source", exact: ["source", "lead source", "channel", "origin"], partial: ["lead source", "origin"] },
  { field: "notes", exact: ["notes", "note", "remarks", "comments", "description", "about", "summary"], partial: ["notes", "remark", "comment", "description"] },
  { field: "expected_close", exact: ["expected close", "close date", "target date", "follow up date"], partial: ["expected close", "close date"] },
  { field: "consent", exact: ["consent", "agreed", "agreed to be contacted", "opt in", "opted in", "permission"], partial: ["consent", "opt in", "permission"] },
];

function matchHeader(rawHeader: string, norm: string): { field: ImportTargetField; confidence: MappingConfidence } {
  if (!norm || isSyntheticHeader(rawHeader) || PLACEHOLDER_CELL_RE.test(rawHeader.trim())) {
    return { field: "custom", confidence: "custom" };
  }
  for (const r of HEADER_RULES) {
    if (r.exact.includes(norm)) return { field: r.field, confidence: "high" };
  }
  // Never run fuzzy partial header rules against values that look like real data rows (long text, addresses, phones, emails, URLs).
  if (
    rawHeader.length > 36 ||
    rawHeader.includes(",") ||
    isPhoneLike(rawHeader) ||
    EMAIL_RE.test(rawHeader) ||
    URL_RE.test(rawHeader) ||
    looksLikeAddress(rawHeader)
  ) {
    return { field: "custom", confidence: "custom" };
  }
  for (const r of HEADER_RULES) {
    if (r.exclude?.some((ex) => hasWholePhrase(norm, ex))) continue;
    if (r.partial?.some((p) => hasWholePhrase(norm, p))) return { field: r.field, confidence: "medium" };
  }
  return { field: "custom", confidence: "custom" };
}

function isListingDirectoryUrl(url: string): boolean {
  return /(google\.[a-z.]+\/maps|goo\.gl\/maps|maps\.app\.goo\.gl|g\.page|justdial\.com|indiamart\.com|tradeindia\.com|sulekha\.com|bing\.com\/maps|facebook\.com|instagram\.com|linkedin\.com)/i.test(url);
}

/**
 * Analyses every header + sample values across rows to produce confident mappings,
 * anomaly flags (e.g., Rating ↔ Reviews swap, photo URLs in a photo-count column,
 * emails in phone columns, PINs in city columns), and automatic correction suggestions.
 */
export function analyzeImportColumns(
  headers: string[],
  rows: string[][],
  template?: ImportMappingTemplate | null,
): ColumnAnalysis[] {
  const sampleSlice = rows.slice(0, 120);
  const analyses: ColumnAnalysis[] = headers.map((header, index) => {
    const norm = normalizeHeader(header);
    const colVals = sampleSlice.map((r) => cleanCellValue(r[index]));
    const rawHasUnicodeEscape = sampleSlice.some((r) => /%u[0-9a-fA-F]{4}/i.test(String(r[index] ?? "")));
    const nonEmpty = colVals.filter((v) => !isPlaceholderCell(v));
    const samples = [...new Set(nonEmpty)].slice(0, 3);
    const detectedType = classifyColumnValues(nonEmpty);
    const synthetic = isSyntheticHeader(header);
    const fromTemplate = synthetic ? undefined : (template?.mappings[header] ?? template?.mappings[norm]);
    let target: ImportTargetField;
    let confidence: MappingConfidence;
    let suggestedTarget: ImportTargetField | null = null;
    const warnings: string[] = [];

    if (fromTemplate) {
      target = fromTemplate;
      confidence = "high";
    } else {
      const matched = matchHeader(header, norm);
      target = matched.field;
      confidence = matched.confidence;
    }

    // If both "Name" and "Business Name" exist, map "Name" -> name and "Business Name" -> business_name
    // (handled after the loop for cross-column disambiguation).

    // Value-pattern anomaly checks
    if (target === "photo_count" && (detectedType === "image_url" || detectedType === "url")) {
      warnings.push("Contains image URLs instead of a count — remapped to Photo URLs.");
      suggestedTarget = "photo_urls";
      if (!fromTemplate) {
        target = "photo_urls";
        confidence = "medium";
      }
    }

    if ((target === "phone" || target.endsWith("_phone") || target === "whatsapp_number" || target === "mobile_number") && detectedType === "email") {
      warnings.push("Values look like email addresses, not phone numbers.");
      suggestedTarget = "email";
      confidence = "ambiguous";
    }

    if ((target === "email" || target === "alternate_email") && detectedType === "url") {
      warnings.push("Values look like URLs, not email addresses.");
      suggestedTarget = "website";
      confidence = "ambiguous";
    }

    if ((target === "email" || target === "alternate_email") && detectedType === "multi_email") {
      warnings.push("Multiple emails found in single cells — extra emails will be saved as alternate emails.");
    }

    if (target === "address" && detectedType === "phone") {
      warnings.push("Values look like phone numbers inside an Address column.");
      suggestedTarget = "phone";
      confidence = "ambiguous";
    }

    if (target === "address" && detectedType === "url") {
      warnings.push("Values look like URLs inside an Address column.");
      suggestedTarget = "website";
      confidence = "ambiguous";
    }

    if (target === "city" && nonEmpty.some((v) => PIN_RE.test(v))) {
      warnings.push("Some rows contain a PIN/ZIP code in the City column — flagged for review.");
    }

    if (target === "name" && rawHasUnicodeEscape) {
      warnings.push("Encoded Unicode characters (%uXXXX) detected — will be decoded cleanly.");
    }

    if (target === "custom" && detectedType !== "empty") {
      // Content-based auto-assignment when headers are missing, synthetic ("Column 1"), or unfamiliar.
      const urlIsListing =
        detectedType === "url" &&
        nonEmpty.filter((v) => isListingDirectoryUrl(v)).length / nonEmpty.length >= 0.5;
      const addrRatio = nonEmpty.filter((v) => looksLikeAddress(v)).length / nonEmpty.length;
      if (detectedType === "multi_email" || detectedType === "email") {
        if (synthetic) {
          target = "email";
          confidence = "medium";
        } else {
          warnings.push("Unfamiliar header, but values look like emails — saved as custom field unless remapped.");
          suggestedTarget = "email";
          confidence = "ambiguous";
        }
      } else if (detectedType === "phone") {
        if (synthetic) {
          target = "phone";
          confidence = "medium";
        } else {
          warnings.push("Unfamiliar header, but values look like phone numbers — saved as custom field unless remapped.");
          suggestedTarget = "phone";
          confidence = "ambiguous";
        }
      } else if (detectedType === "image_url") {
        if (synthetic) {
          target = "photo_urls";
          confidence = "medium";
        } else {
          warnings.push("Unfamiliar header, but values look like image URLs.");
          suggestedTarget = "photo_urls";
        }
      } else if (detectedType === "url") {
        const autoUrl: ImportTargetField = urlIsListing ? "listing_url" : "website";
        if (synthetic) {
          target = autoUrl;
          confidence = "medium";
        } else {
          warnings.push("Unfamiliar header, but values look like URLs.");
          suggestedTarget = autoUrl;
        }
      } else if (synthetic && detectedType === "pincode") {
        target = "pincode";
        confidence = "medium";
      } else if (synthetic && detectedType === "year") {
        target = "year_established";
        confidence = "medium";
      } else if (synthetic && detectedType === "review_count") {
        target = "review_count";
        confidence = "medium";
      } else if (synthetic && detectedType === "star_rating") {
        target = "rating";
        confidence = "medium";
      } else if (synthetic && detectedType === "hours") {
        target = "notes";
        confidence = "medium";
      } else if (synthetic && addrRatio >= 0.4) {
        target = "address";
        confidence = "medium";
      }
    }

    return {
      index,
      header,
      normalizedHeader: norm,
      detectedType,
      target,
      confidence,
      samples,
      nonEmptyCount: rows.filter((r) => cleanCellValue(r[index]).length > 0).length,
      warnings,
      swapWithIndex: null,
      suggestedTarget,
    };
  });

  // Cross-column content-based auto-assignment for remaining unmapped columns (headerless / synthetic exports).
  const takenTargets = new Set<ImportTargetField>(analyses.map((a) => a.target));
  const syntheticCount = analyses.filter((a) => isSyntheticHeader(a.header)).length;
  const isHeaderlessMode = syntheticCount >= Math.max(2, Math.ceil(analyses.length * 0.5));

  if (isHeaderlessMode || !takenTargets.has("name")) {
    // 1) Deduplicate multiple auto-assigned phone columns (keep first as primary, rest as alternate)
    let seenPhone = false;
    for (const a of analyses) {
      if (a.target === "phone" && isSyntheticHeader(a.header)) {
        if (!seenPhone) seenPhone = true;
        else a.target = "alternate_phone";
      }
    }

    // 2) Deduplicate multiple auto-assigned email columns
    let seenEmail = false;
    for (const a of analyses) {
      if (a.target === "email" && isSyntheticHeader(a.header)) {
        if (!seenEmail) seenEmail = true;
        else a.target = "alternate_email";
      }
    }

    // 3) Assign review_count (first larger-range integer column) and photo_count (second integer column if any)
    if (!takenTargets.has("review_count")) {
      const intCols = analyses.filter((a) => a.target === "custom" && a.detectedType === "integer" && isSyntheticHeader(a.header));
      if (intCols.length > 0) {
        intCols[0]!.target = "review_count";
        intCols[0]!.confidence = "medium";
        intCols[0]!.warnings.push("Auto-matched as review count from numeric row values — verify before importing.");
        takenTargets.add("review_count");
        if (intCols.length > 1) {
          intCols[1]!.suggestedTarget = "photo_count";
          intCols[1]!.warnings.push("Numeric column kept as custom field (could be photo count or rank).");
        }
      }
    }

    // 4) Assign category from repeating short text / category keyword column
    if (!takenTargets.has("category") && isHeaderlessMode) {
      let bestCat: ColumnAnalysis | null = null;
      let bestCatScore = 0;
      for (const a of analyses) {
        if (a.target !== "custom" || a.detectedType !== "text" || !isSyntheticHeader(a.header)) continue;
        const vals = sampleSlice.map((r) => cleanCellValue(r[a.index])).filter((v) => !isPlaceholderCell(v));
        if (!vals.length) continue;
        if (vals.filter((v) => looksLikeAddress(v)).length / vals.length >= 0.4) continue;
        const uniqueRatio = new Set(vals.map((v) => v.toLowerCase())).size / vals.length;
        const catKeywordRatio = vals.filter((v) => CATEGORY_HINT_RE.test(v)).length / vals.length;
        const avgLen = vals.reduce((s, v) => s + v.length, 0) / vals.length;
        const score = (uniqueRatio < 0.7 ? 2 : 0) + (uniqueRatio < 0.45 ? 1 : 0) + catKeywordRatio * 3 + (avgLen <= 35 ? 1 : 0);
        if (score >= 3 && score > bestCatScore) {
          bestCatScore = score;
          bestCat = a;
        }
      }
      if (bestCat) {
        bestCat.target = "category";
        bestCat.confidence = "medium";
        bestCat.warnings.push("Auto-matched as Category from repeating row values.");
        takenTargets.add("category");
      }
    }

    // 5) Assign name from remaining highest-uniqueness early text column
    if (!takenTargets.has("name")) {
      const nameCandidate = analyses.find((a) => {
        if (a.target !== "custom" || a.detectedType !== "text") return false;
        if (!isSyntheticHeader(a.header)) return false;
        const vals = sampleSlice.map((r) => cleanCellValue(r[a.index])).filter((v) => !isPlaceholderCell(v));
        if (!vals.length) return false;
        if (vals.filter((v) => looksLikeAddress(v)).length / vals.length >= 0.35) return false;
        const uniqueRatio = new Set(vals.map((v) => v.toLowerCase())).size / vals.length;
        return uniqueRatio >= 0.6;
      });
      if (nameCandidate) {
        nameCandidate.target = "name";
        nameCandidate.confidence = "medium";
        nameCandidate.warnings.push("Auto-matched as Name / Business Name from row text.");
        takenTargets.add("name");
      }
    }
  }

  // Cross-column check: if no column mapped to `name`, promote `business_name` to `name`
  const hasName = analyses.some((a) => a.target === "name");
  if (!hasName) {
    const bizCol = analyses.find((a) => a.target === "business_name");
    if (bizCol) bizCol.target = "name";
  }

  // Cross-column check: detect swapped Rating <-> Reviews columns
  const ratingCol = analyses.find((a) => a.target === "rating");
  const countCol = analyses.find((a) => a.target === "review_count" || a.target === "rating_count");
  if (ratingCol && countCol) {
    const rSamples = sampleSlice.map((r) => cleanCellValue(r[ratingCol.index])).filter(Boolean);
    const cSamples = sampleSlice.map((r) => cleanCellValue(r[countCol.index])).filter(Boolean);
    const ratingLooksLikeCount =
      rSamples.length > 0 &&
      rSamples.filter((s) => COUNT_WITH_LABEL_RE.test(s) || (/^\d[\d,]*$/.test(s) && Number(s.replace(/,/g, "")) > 5)).length / rSamples.length >= 0.5;
    const countLooksLikeStars =
      cSamples.length > 0 &&
      cSamples.filter((s) => parseStarRating(s) !== null).length / cSamples.length >= 0.6 &&
      cSamples.some((s) => s.includes("."));
    if (ratingLooksLikeCount && countLooksLikeStars) {
      ratingCol.swapWithIndex = countCol.index;
      countCol.swapWithIndex = ratingCol.index;
      ratingCol.suggestedTarget = "review_count";
      countCol.suggestedTarget = "rating";
      ratingCol.confidence = "ambiguous";
      countCol.confidence = "ambiguous";
      ratingCol.warnings.push(`Likely swapped with "${countCol.header}" — values look like review counts (e.g. "${rSamples[0]}").`);
      countCol.warnings.push(`Likely swapped with "${ratingCol.header}" — values look like star ratings (e.g. "${cSamples[0]}").`);
      if (!template) {
        // Safe auto-correction preview with clear "ambiguous" flag so user sees and can undo if desired
        ratingCol.target = "review_count";
        countCol.target = "rating";
      }
    }
  } else if (ratingCol) {
    const rSamples = sampleSlice.map((r) => cleanCellValue(r[ratingCol.index])).filter(Boolean);
    if (
      rSamples.length > 0 &&
      rSamples.filter((s) => COUNT_WITH_LABEL_RE.test(s)).length / rSamples.length >= 0.5
    ) {
      ratingCol.suggestedTarget = "review_count";
      ratingCol.confidence = "ambiguous";
      ratingCol.warnings.push(`Values look like counts ("${rSamples[0]}"), not 0-5 star ratings.`);
    }
  }

  return analyses;
}

const PHONE_ROLE_LABELS: Record<string, { role: string; label: string; isWhatsapp?: boolean }> = {
  phone: { role: "primary", label: "Primary phone" },
  business_phone: { role: "business", label: "Business phone" },
  justdial_phone: { role: "justdial", label: "Directory / Justdial phone" },
  whatsapp_number: { role: "whatsapp", label: "WhatsApp number", isWhatsapp: true },
  alternate_phone: { role: "alternate", label: "Alternate phone" },
  mobile_number: { role: "mobile", label: "Mobile number" },
  owner_phone: { role: "owner", label: "Owner phone" },
  direct_phone: { role: "direct", label: "Direct phone" },
  landline_phone: { role: "landline", label: "Landline" },
};

const OPEN_HOURS_KEYS: Record<string, string> = {
  open_hours_monday: "monday",
  open_hours_tuesday: "tuesday",
  open_hours_wednesday: "wednesday",
  open_hours_thursday: "thursday",
  open_hours_friday: "friday",
  open_hours_saturday: "saturday",
  open_hours_sunday: "sunday",
};

function addContact(list: ImportContact[], contact: ImportContact): void {
  const normKey = `${contact.channel}:${contact.normalized}:${contact.role}`;
  if (list.some((c) => `${c.channel}:${c.normalized}:${c.role}` === normKey)) return;
  list.push(contact);
}

/** Builds validated, normalized, zero-loss lead rows from any parsed table + user-confirmed mappings. */
export function buildMappedRecords(opts: {
  headers: string[];
  rows: string[][];
  mappings: ImportTargetField[];
  sourceKey: LeadImportSourceKey;
  fileName: string;
  nowIso?: string;
}): MappedImportRow[] {
  const { headers, rows, mappings, sourceKey, fileName } = opts;
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const unmappedColumns = headers.filter((_, idx) => mappings[idx] === "custom");

  return rows.slice(0, MAX_UNIVERSAL_IMPORT_ROWS).map((rawRow, rowIdx) => {
    const warnings: string[] = [];
    const rawPayload: Record<string, string> = {};
    const extraFields: Record<string, string> = {};
    const contacts: ImportContact[] = [];
    const openHours: Record<string, string> = {};
    const photoUrls: string[] = [];
    const individualReviews: string[] = [];
    const products: string[] = [];
    const services: string[] = [];
    const notesParts: string[] = [];

    let name = "";
    let businessName = "";
    let category = "";
    let subcategory = "";
    let entityType: LeadEntityType = "";
    let contactPerson = "";
    let yearEstablished = "";
    let address = "";
    let area = "";
    let city = "";
    let district = "";
    let state = "";
    let country = "";
    let pincode = "";
    let website = "";
    let listingUrl = "";
    let interest = "";
    let value = 0;
    let source = sourceKey === "generic" ? "csv_import" : sourceKey;
    let expectedClose: string | null = null;
    let consent: boolean | undefined;
    let rating: number | null = null;
    let reviewCount: number | null = null;
    let ratingCount: number | null = null;
    let rawRatingText = "";
    let rawReviewsText = "";
    let photoCount: number | null = null;

    headers.forEach((header, idx) => {
      const original = rawRow[idx] == null ? "" : String(rawRow[idx]);
      const cleaned = cleanCellValue(original);
      if (cleaned) rawPayload[header] = original.trim();
      const target = mappings[idx] ?? "custom";
      if (!cleaned || isPlaceholderCell(cleaned) || target === "ignore") return;

      switch (target) {
        case "name":
          if (!name) name = cleaned;
          else if (!businessName && cleaned.toLowerCase() !== name.toLowerCase()) businessName = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "business_name":
          if (!businessName) businessName = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "category":
          if (!category) category = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "subcategory":
          if (!subcategory) subcategory = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "products":
          for (const p of splitList(cleaned)) if (!products.includes(p)) products.push(p);
          break;
        case "services":
          for (const s of splitList(cleaned)) if (!services.includes(s)) services.push(s);
          break;
        case "entity_type": {
          const parsed = parseEntityType(cleaned);
          if (parsed) entityType = parsed;
          else extraFields[header] = cleaned;
          break;
        }
        case "contact_person":
          if (!contactPerson) contactPerson = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "year_established":
          if (YEAR_RE.test(cleaned)) yearEstablished = cleaned;
          else {
            yearEstablished = cleaned;
            warnings.push(`Unusual year established "${cleaned}"`);
          }
          break;
        case "address":
          if (isPhoneLike(cleaned)) {
            warnings.push(`Phone-like value "${cleaned}" found in Address — saved as alternate phone too.`);
            addContact(contacts, {
              channel: "phone",
              value: cleaned,
              normalized: normalizePhoneDigits(cleaned),
              role: "alternate",
              label: `${header} (detected phone)`,
              source: sourceKey,
              whatsapp_verified: null,
            });
          }
          if (!address) address = cleaned;
          else if (!address.includes(cleaned)) address = `${address}; ${cleaned}`;
          break;
        case "area":
          if (!area) area = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "city":
          if (PIN_RE.test(cleaned)) {
            warnings.push(`PIN/ZIP code "${cleaned}" found in City column.`);
            if (!pincode) pincode = cleaned;
            else extraFields[header] = cleaned;
          } else if (!city) {
            city = cleaned;
          } else {
            extraFields[header] = cleaned;
          }
          break;
        case "district":
          if (!district) district = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "state":
          if (!state) state = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "country":
          if (!country) country = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "pincode":
          if (!pincode) pincode = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "website":
          if (!website) website = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "listing_url":
          if (!listingUrl) listingUrl = cleaned;
          else extraFields[header] = cleaned;
          break;
        case "phone":
        case "business_phone":
        case "justdial_phone":
        case "whatsapp_number":
        case "alternate_phone":
        case "mobile_number":
        case "owner_phone":
        case "direct_phone":
        case "landline_phone": {
          const meta = PHONE_ROLE_LABELS[target]!;
          const parts = cleaned
            .split(/[,;/|]+/)
            .map((p) => p.trim())
            .filter((p) => p && !isPlaceholderCell(p));
          const emailsInPhone = extractEmails(cleaned);
          if (emailsInPhone.length && !isPhoneLike(cleaned)) {
            warnings.push(`Email "${emailsInPhone[0]}" found inside "${header}" column.`);
          }
          for (const part of parts) {
            if (EMAIL_RE.test(part.toLowerCase())) {
              const em = part.toLowerCase();
              addContact(contacts, {
                channel: "email",
                value: em,
                normalized: em,
                role: "alternate",
                label: `${header} (detected email)`,
                source: sourceKey,
                whatsapp_verified: null,
              });
              continue;
            }
            const norm = normalizePhoneDigits(part);
            addContact(contacts, {
              channel: meta.isWhatsapp ? "whatsapp" : "phone",
              value: part,
              normalized: norm || part,
              role: meta.role,
              label: meta.label,
              source: sourceKey,
              whatsapp_verified: meta.isWhatsapp ? true : null,
            });
            if (norm.length > 0 && norm.length < 7) {
              warnings.push(`Incomplete phone "${part.slice(0, 30)}" imported for review.`);
            } else if (!norm) {
              warnings.push(`Incomplete phone "${part.slice(0, 30)}" imported for review.`);
              extraFields[header] = extraFields[header] ? `${extraFields[header]}, ${part}` : part;
            }
          }
          break;
        }
        case "email":
        case "alternate_email": {
          if (URL_RE.test(cleaned) && !cleaned.includes("@")) {
            warnings.push(`URL "${cleaned.slice(0, 60)}" found inside "${header}" column.`);
            if (!website) website = cleaned;
            else extraFields[header] = cleaned;
            break;
          }
          const parts = cleaned
            .split(/[,;\s|]+/)
            .map((x) => x.trim())
            .filter((x) => x && !isPlaceholderCell(x));
          const validEmails = extractEmails(cleaned);
          const validSet = new Set(validEmails);
          const invalidParts = parts.filter((p) => !validSet.has(p.toLowerCase()));
          validEmails.forEach((em, ei) => {
            addContact(contacts, {
              channel: "email",
              value: em,
              normalized: em,
              role: target === "email" && ei === 0 ? "primary" : "alternate",
              label: target === "email" && ei === 0 ? "Primary email" : "Alternate email",
              source: sourceKey,
              whatsapp_verified: null,
            });
          });
          if (invalidParts.length) {
            const rawIncomplete = invalidParts.join(", ");
            warnings.push(`Incomplete email "${rawIncomplete.slice(0, 60)}" imported for review.`);
            extraFields[header] = extraFields[header] ? `${extraFields[header]}, ${rawIncomplete}` : rawIncomplete;
            invalidParts.forEach((bad, bi) => {
              addContact(contacts, {
                channel: "email",
                value: bad,
                normalized: bad.toLowerCase(),
                role: target === "email" && validEmails.length === 0 && bi === 0 ? "primary" : "alternate",
                label:
                  target === "email" && validEmails.length === 0 && bi === 0
                    ? "Primary email (incomplete)"
                    : "Alternate email (incomplete)",
                source: sourceKey,
                whatsapp_verified: null,
              });
            });
          }
          break;
        }
        case "rating": {
          rawRatingText = rawRatingText || cleaned;
          const star = parseStarRating(cleaned);
          if (star !== null) rating = star;
          else {
            const cnt = parseCountValue(cleaned);
            if (cnt !== null && reviewCount === null) {
              reviewCount = cnt;
              warnings.push(`"${cleaned}" in "${header}" looked like a review count and was stored under Review Count.`);
            } else {
              warnings.push(`Could not parse star rating "${cleaned}" — kept in raw payload.`);
              extraFields[header] = cleaned;
            }
          }
          break;
        }
        case "review_count": {
          rawReviewsText = rawReviewsText || cleaned;
          const cnt = parseCountValue(cleaned);
          if (cnt !== null) reviewCount = cnt;
          else {
            const star = parseStarRating(cleaned);
            if (star !== null && rating === null) {
              rating = star;
              warnings.push(`"${cleaned}" in "${header}" looked like a star rating and was stored under Rating.`);
            } else {
              extraFields[header] = cleaned;
            }
          }
          break;
        }
        case "rating_count": {
          rawReviewsText = rawReviewsText || cleaned;
          const cnt = parseCountValue(cleaned);
          if (cnt !== null) ratingCount = cnt;
          else extraFields[header] = cleaned;
          break;
        }
        case "individual_reviews":
          individualReviews.push(cleaned);
          break;
        case "open_hours_monday":
        case "open_hours_tuesday":
        case "open_hours_wednesday":
        case "open_hours_thursday":
        case "open_hours_friday":
        case "open_hours_saturday":
        case "open_hours_sunday": {
          const day = OPEN_HOURS_KEYS[target]!;
          openHours[day] = cleaned;
          break;
        }
        case "photo_count":
          if (URL_RE.test(cleaned)) {
            if (!photoUrls.includes(cleaned)) photoUrls.push(cleaned);
          } else {
            const cnt = parseCountValue(cleaned);
            if (cnt !== null) photoCount = cnt;
            else extraFields[header] = cleaned;
          }
          break;
        case "photo_urls": {
          const urls = cleaned
            .split(/[\s,;|]+/)
            .map((u) => u.trim())
            .filter((u) => URL_RE.test(u));
          if (urls.length) {
            for (const u of urls) if (!photoUrls.includes(u)) photoUrls.push(u);
          } else {
            extraFields[header] = cleaned;
          }
          break;
        }
        case "interest":
          if (!interest) interest = cleaned;
          else interest = `${interest}, ${cleaned}`;
          break;
        case "value": {
          const parsedVal = parseMoney(cleaned);
          if (parsedVal === null) warnings.push(`Invalid deal value "${cleaned}" — kept in raw payload.`);
          else value = parsedVal;
          break;
        }
        case "source": {
          const sNorm = cleaned.toLowerCase().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 60);
          if (sNorm) source = sNorm;
          break;
        }
        case "notes":
          notesParts.push(cleaned);
          break;
        case "expected_close": {
          const dt = parseLeadDate(cleaned);
          if (dt) expectedClose = dt;
          else warnings.push(`Invalid date "${cleaned}" — kept in raw payload.`);
          break;
        }
        case "consent": {
          const b = parseBoolYes(cleaned);
          if (b !== undefined) consent = b;
          break;
        }
        case "custom":
        default:
          extraFields[header] = cleaned;
          break;
      }
    });

    // Non-destructive address fallback for missing city / state / pincode
    if (address && (!city || !state || !pincode)) {
      const parsedAddr = parseAddressParts(address);
      if (!city && parsedAddr.city) city = parsedAddr.city;
      if (!state && parsedAddr.state) state = parsedAddr.state;
      if (!pincode && parsedAddr.pincode) pincode = parsedAddr.pincode;
    }

    // Fallback name -> business_name if Name column was blank
    const hasRealName = Boolean(name.trim() || businessName.trim());
    if (!name && businessName) {
      name = businessName;
      businessName = "";
    }

    // Primary phone priority: primary -> business -> mobile -> whatsapp -> direct -> owner -> alternate -> justdial -> landline
    const phoneOrder = [
      "primary",
      "business",
      "mobile",
      "whatsapp",
      "direct",
      "owner",
      "alternate",
      "justdial",
      "landline",
    ];
    const primaryPhoneContact =
      phoneOrder
        .map((role) => contacts.find((c) => (c.channel === "phone" || c.channel === "whatsapp") && c.role === role))
        .find(Boolean) ?? null;
    // Prefer a complete email for primaryEmail; fall back to an incomplete email so nothing is hidden.
    const emailContacts = contacts.filter((c) => c.channel === "email");
    const primaryEmailContact =
      emailContacts.find((c) => c.role === "primary" && EMAIL_RE.test(c.value.toLowerCase())) ??
      emailContacts.find((c) => EMAIL_RE.test(c.value.toLowerCase())) ??
      emailContacts.find((c) => c.role === "primary") ??
      emailContacts[0] ??
      null;

    const primaryPhone = primaryPhoneContact?.value ?? "";
    const primaryEmail = primaryEmailContact?.value ?? "";
    const listingId = extractListingId(listingUrl);

    const hasAnyData =
      hasRealName ||
      Boolean(
        contactPerson ||
          primaryPhone ||
          primaryEmail ||
          address ||
          website ||
          listingUrl ||
          category ||
          subcategory ||
          products.length ||
          services.length ||
          notesParts.length ||
          interest ||
          value > 0 ||
          expectedClose ||
          rating !== null ||
          reviewCount !== null ||
          ratingCount !== null ||
          photoCount !== null ||
          photoUrls.length ||
          individualReviews.length ||
          Object.keys(openHours).length ||
          Object.keys(extraFields).length ||
          Object.values(rawPayload).some((v) => !isPlaceholderCell(v)),
      );

    // Keep every non-empty row — Postgres `leads.name` requires 1–120 chars, so label nameless rows honestly.
    if (!name.trim() && hasAnyData) {
      name =
        contactPerson.trim() ||
        primaryPhone.trim() ||
        primaryEmail.trim() ||
        category.trim() ||
        city.trim() ||
        website.trim() ||
        "Unnamed lead";
      warnings.push(`Incomplete — missing name (labelled "${name.slice(0, 40)}" for review).`);
    }
    if (hasAnyData && !primaryPhone.trim() && !primaryEmail.trim()) {
      warnings.push("Incomplete — missing phone and email (imported for review).");
    }

    if (!entityType && (businessName || category || subcategory || products.length || listingUrl || yearEstablished)) {
      entityType = "business";
    }
    const derivedInterest = interest || products.slice(0, 3).join(", ") || services.slice(0, 3).join(", ") || category;
    const totalReviews = reviewCount ?? ratingCount;
    const platformKey = source || sourceKey;
    const ratingsByPlatform: Record<string, ImportPlatformRating> = {};
    if (rating !== null || reviewCount !== null || ratingCount !== null || listingUrl) {
      ratingsByPlatform[platformKey] = {
        rating,
        review_count: reviewCount,
        rating_count: ratingCount,
        ...(rawRatingText ? { raw_rating: rawRatingText } : {}),
        ...(rawReviewsText ? { raw_reviews: rawReviewsText } : {}),
        ...(listingUrl ? { listing_url: listingUrl } : {}),
        captured_at: nowIso,
      };
    }

    const sourceRecord: ImportSourceRecord = {
      source_key: platformKey,
      listing_url: listingUrl,
      listing_id: listingId,
      file_name: fileName,
      imported_at: nowIso,
      raw: rawPayload,
    };

    const hasWhatsapp = contacts.some((c) => c.channel === "whatsapp" && c.whatsapp_verified === true);
    const intel: LeadIntel = {
      businessName: businessName || (hasRealName && isOrgEntityType(entityType) ? name : ""),
      category,
      subcategory,
      products,
      services,
      yearEstablished,
      address,
      area,
      city,
      district,
      state,
      country,
      pincode,
      website,
      listingUrl,
      listingId,
      contacts,
      ratingsByPlatform,
      bestRating: rating,
      totalReviews,
      hasWhatsapp,
      openHours,
      photoCount,
      photoUrls,
      individualReviews,
      extraFields,
      sourceRecords: [sourceRecord],
      rawPayload,
      importMeta: {
        source_key: platformKey,
        file_name: fileName,
        imported_at: nowIso,
        unmapped_columns: unmappedColumns,
        warnings,
      },
    };

    const ambiguousFlags = buildAmbiguousFlagsFromWarnings(warnings);
    const custom = mergeLeadEntityCustom(
      {
        ...(subcategory ? { subcategory } : {}),
        ...(products.length ? { products } : {}),
        ...(services.length ? { services } : {}),
        ...(yearEstablished ? { year_established: yearEstablished } : {}),
        ...(address ? { address } : {}),
        ...(area ? { area } : {}),
        ...(city ? { city } : {}),
        ...(district ? { district } : {}),
        ...(state ? { state } : {}),
        ...(country ? { country } : {}),
        ...(pincode ? { pincode } : {}),
        ...(website ? { website } : {}),
        ...(listingUrl ? { listing_url: listingUrl } : {}),
        ...(listingId ? { listing_id: listingId } : {}),
        ...(contacts.length ? { contacts } : {}),
        ...(Object.keys(ratingsByPlatform).length ? { ratings_by_platform: ratingsByPlatform } : {}),
        ...(Object.keys(openHours).length ? { open_hours: openHours } : {}),
        ...(photoCount !== null ? { photo_count: photoCount } : {}),
        ...(photoUrls.length ? { photo_urls: photoUrls } : {}),
        ...(individualReviews.length ? { individual_reviews: individualReviews } : {}),
        ...(Object.keys(extraFields).length ? { extra_fields: extraFields } : {}),
        ...(ambiguousFlags.length ? { _ambiguous: ambiguousFlags } : {}),
        source_records: [sourceRecord],
        raw_payload: rawPayload,
        import_meta: intel.importMeta,
      },
      {
        ...(entityType ? { entityType } : {}),
        ...(businessName ? { businessName: businessName.slice(0, LEAD_BUSINESS_NAME_MAX_LEN) } : {}),
        ...(category ? { businessCategory: category.slice(0, LEAD_BUSINESS_CATEGORY_MAX_LEN) } : {}),
        ...(contactPerson ? { contactPerson: contactPerson.slice(0, LEAD_CONTACT_PERSON_MAX_LEN) } : {}),
      },
    ) as Record<string, unknown>;

    // Never skip rows with incomplete data (missing/partial phone, email, or name) — only truly empty rows.
    const valid = hasAnyData;
    const invalidReason = hasAnyData ? "" : "Empty row (no data)";

    const fullNotes = notesParts.join("\n");
    const notesTruncated = fullNotes.length > 2000;
    if (notesTruncated) {
      warnings.push(
        `Notes exceeded 2,000 characters (${fullNotes.length.toLocaleString()} chars) — trimmed to 2,000; full text kept in raw payload.`,
      );
    }

    return {
      rowNumber: rowIdx + 2,
      name: name.slice(0, 120),
      phone: primaryPhone.slice(0, 30),
      email: primaryEmail.slice(0, 255),
      interest: derivedInterest.slice(0, 200),
      value,
      source: source.slice(0, 60) || "csv_import",
      notes: notesTruncated ? fullNotes.slice(0, 2000) : fullNotes,
      expected_close: expectedClose,
      consent,
      entityType,
      businessCategory: category.slice(0, LEAD_BUSINESS_CATEGORY_MAX_LEN),
      contactPerson: contactPerson.slice(0, LEAD_CONTACT_PERSON_MAX_LEN),
      custom,
      intel,
      warnings,
      valid,
      invalidReason,
    };
  });
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
}

function asStrArr(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => asStr(x)).filter(Boolean);
}

/** Reads structured Lead Intelligence metadata from `leads.custom` or `customers.custom`. */
export function readLeadIntel(custom: unknown): LeadIntel {
  const obj = asObj(custom);
  const ent = readLeadEntityInfo(custom);
  const contacts: ImportContact[] = Array.isArray(obj["contacts"])
    ? (obj["contacts"] as unknown[])
        .map((x) => asObj(x))
        .filter((c) => asStr(c["value"]))
        .map((c) => ({
          channel: (c["channel"] === "whatsapp" || c["channel"] === "email" ? c["channel"] : "phone") as
            | "phone"
            | "whatsapp"
            | "email",
          value: asStr(c["value"]),
          normalized: asStr(c["normalized"]) || asStr(c["value"]),
          role: asStr(c["role"]) || "alternate",
          label: asStr(c["label"]) || "Contact",
          source: asStr(c["source"]) || "import",
          whatsapp_verified: typeof c["whatsapp_verified"] === "boolean" ? c["whatsapp_verified"] : null,
        }))
    : [];

  const ratingsRaw = asObj(obj["ratings_by_platform"]);
  const ratingsByPlatform: Record<string, ImportPlatformRating> = {};
  let bestRating: number | null = null;
  let totalReviews: number | null = null;
  for (const [platform, rawVal] of Object.entries(ratingsRaw)) {
    const r = asObj(rawVal);
    const rat = typeof r["rating"] === "number" && Number.isFinite(r["rating"]) ? r["rating"] : null;
    const rev = typeof r["review_count"] === "number" && Number.isFinite(r["review_count"]) ? r["review_count"] : null;
    const rc = typeof r["rating_count"] === "number" && Number.isFinite(r["rating_count"]) ? r["rating_count"] : null;
    ratingsByPlatform[platform] = {
      rating: rat,
      review_count: rev,
      rating_count: rc,
      ...(asStr(r["raw_rating"]) ? { raw_rating: asStr(r["raw_rating"]) } : {}),
      ...(asStr(r["raw_reviews"]) ? { raw_reviews: asStr(r["raw_reviews"]) } : {}),
      ...(asStr(r["listing_url"]) ? { listing_url: asStr(r["listing_url"]) } : {}),
      captured_at: asStr(r["captured_at"]),
    };
    if (rat !== null && (bestRating === null || rat > bestRating)) bestRating = rat;
    const cnt = rev ?? rc;
    if (cnt !== null && (totalReviews === null || cnt > totalReviews)) totalReviews = cnt;
  }

  const openHours: Record<string, string> = {};
  for (const [k, v] of Object.entries(asObj(obj["open_hours"]))) {
    const s = asStr(v);
    if (s) openHours[k] = s;
  }

  const extraFields: Record<string, string> = {};
  for (const [k, v] of Object.entries(asObj(obj["extra_fields"]))) {
    const s = asStr(v);
    if (s) extraFields[k] = s;
  }

  const rawPayload: Record<string, string> = {};
  for (const [k, v] of Object.entries(asObj(obj["raw_payload"]))) {
    const s = asStr(v);
    if (s) rawPayload[k] = s;
  }

  const sourceRecords: ImportSourceRecord[] = Array.isArray(obj["source_records"])
    ? (obj["source_records"] as unknown[]).map((x) => {
        const s = asObj(x);
        const r: Record<string, string> = {};
        for (const [k, v] of Object.entries(asObj(s["raw"]))) {
          const val = asStr(v);
          if (val) r[k] = val;
        }
        return {
          source_key: asStr(s["source_key"]),
          listing_url: asStr(s["listing_url"]),
          listing_id: asStr(s["listing_id"]),
          file_name: asStr(s["file_name"]),
          imported_at: asStr(s["imported_at"]),
          raw: r,
        };
      })
    : [];

  const metaObj = asObj(obj["import_meta"]);
  const importMeta =
    Object.keys(metaObj).length > 0
      ? {
          ...(asStr(metaObj["source_key"]) ? { source_key: asStr(metaObj["source_key"]) } : {}),
          ...(asStr(metaObj["file_name"]) ? { file_name: asStr(metaObj["file_name"]) } : {}),
          ...(asStr(metaObj["imported_at"]) ? { imported_at: asStr(metaObj["imported_at"]) } : {}),
          ...(Array.isArray(metaObj["unmapped_columns"])
            ? { unmapped_columns: asStrArr(metaObj["unmapped_columns"]) }
            : {}),
          ...(Array.isArray(metaObj["warnings"]) ? { warnings: asStrArr(metaObj["warnings"]) } : {}),
        }
      : null;

  return {
    businessName: ent.businessName,
    category: ent.businessCategory,
    subcategory: asStr(obj["subcategory"]),
    products: asStrArr(obj["products"]),
    services: asStrArr(obj["services"]),
    yearEstablished: asStr(obj["year_established"]),
    address: asStr(obj["address"]),
    area: asStr(obj["area"]),
    city: asStr(obj["city"]),
    district: asStr(obj["district"]),
    state: asStr(obj["state"]),
    country: asStr(obj["country"]),
    pincode: asStr(obj["pincode"]),
    website: asStr(obj["website"]),
    listingUrl: asStr(obj["listing_url"]),
    listingId: asStr(obj["listing_id"]),
    contacts,
    ratingsByPlatform,
    bestRating,
    totalReviews,
    hasWhatsapp: contacts.some((c) => c.channel === "whatsapp" && c.whatsapp_verified === true),
    openHours,
    photoCount: typeof obj["photo_count"] === "number" && Number.isFinite(obj["photo_count"]) ? obj["photo_count"] : null,
    photoUrls: asStrArr(obj["photo_urls"]),
    individualReviews: asStrArr(obj["individual_reviews"]),
    extraFields,
    sourceRecords,
    rawPayload,
    importMeta,
  };
}

/** Non-destructively merges incoming imported custom JSON into an existing lead/customer `custom` object. */
export function mergeLeadCustomNonDestructive(
  existing: unknown,
  incoming: unknown,
): Record<string, unknown> {
  const base = { ...asObj(existing) };
  const inc = asObj(incoming);
  const strKeys = [
    "entity_type",
    "business_name",
    "business_category",
    "contact_person",
    "subcategory",
    "year_established",
    "address",
    "area",
    "city",
    "district",
    "state",
    "country",
    "pincode",
    "website",
    "listing_url",
    "listing_id",
  ];
  for (const k of strKeys) {
    if (!asStr(base[k]) && asStr(inc[k])) base[k] = inc[k];
  }

  for (const arrKey of ["products", "services", "photo_urls", "individual_reviews"]) {
    const merged = [...new Set([...asStrArr(base[arrKey]), ...asStrArr(inc[arrKey])])];
    if (merged.length) base[arrKey] = merged;
  }

  if (typeof base["photo_count"] !== "number" && typeof inc["photo_count"] === "number") {
    base["photo_count"] = inc["photo_count"];
  }

  const contacts: ImportContact[] = [];
  for (const c of [...readLeadIntel(base).contacts, ...readLeadIntel(inc).contacts]) {
    addContact(contacts, c);
  }
  if (contacts.length) base["contacts"] = contacts;

  const baseRatings = asObj(base["ratings_by_platform"]);
  const incRatings = asObj(inc["ratings_by_platform"]);
  const mergedRatings: Record<string, unknown> = { ...baseRatings };
  for (const [platform, rawInc] of Object.entries(incRatings)) {
    const prev = asObj(baseRatings[platform]);
    const next = asObj(rawInc);
    if (!Object.keys(prev).length) {
      mergedRatings[platform] = next;
      continue;
    }
    const combined: Record<string, unknown> = { ...prev };
    for (const [fk, fv] of Object.entries(next)) {
      if (fv === null || fv === undefined || fv === "") continue;
      if (combined[fk] === null || combined[fk] === undefined || combined[fk] === "") {
        combined[fk] = fv;
      }
    }
    mergedRatings[platform] = combined;
  }
  if (Object.keys(mergedRatings).length) base["ratings_by_platform"] = mergedRatings;

  const baseHours = asObj(base["open_hours"]);
  const incHours = asObj(inc["open_hours"]);
  const mergedHours = { ...incHours, ...baseHours };
  if (Object.keys(mergedHours).length) base["open_hours"] = mergedHours;

  const baseExtra = asObj(base["extra_fields"]);
  const incExtra = asObj(inc["extra_fields"]);
  const mergedExtra = { ...incExtra, ...baseExtra };
  if (Object.keys(mergedExtra).length) base["extra_fields"] = mergedExtra;

  const MAX_SOURCE_RECORDS = 50;
  const existingRecords = Array.isArray(base["source_records"]) ? (base["source_records"] as unknown[]) : [];
  const incomingRecords = Array.isArray(inc["source_records"]) ? (inc["source_records"] as unknown[]) : [];
  if (existingRecords.length || incomingRecords.length) {
    const deduped = [...existingRecords];
    for (const r of incomingRecords) {
      const ro = asObj(r);
      const sig = `${asStr(ro["source_key"])}|${asStr(ro["listing_id"])}|${asStr(ro["file_name"])}`;
      const exists = deduped.some((e) => {
        const eo = asObj(e);
        return `${asStr(eo["source_key"])}|${asStr(eo["listing_id"])}|${asStr(eo["file_name"])}` === sig;
      });
      if (!exists) deduped.push(r);
    }
    if (deduped.length > MAX_SOURCE_RECORDS) {
      const droppedNow = deduped.length - MAX_SOURCE_RECORDS;
      const priorDropped =
        typeof base["source_records_dropped"] === "number" && Number.isFinite(base["source_records_dropped"])
          ? base["source_records_dropped"]
          : 0;
      base["source_records_dropped"] = priorDropped + droppedNow;
      base["source_records"] = deduped.slice(-MAX_SOURCE_RECORDS);
      const meta = { ...asObj(base["import_meta"]) };
      const existingWarnings = asStrArr(meta["warnings"]);
      const truncMsg = `Source history capped at latest ${MAX_SOURCE_RECORDS} records (${priorDropped + droppedNow} older record(s) dropped).`;
      meta["warnings"] = [
        ...existingWarnings.filter((w) => !w.startsWith("Source history capped at latest")),
        truncMsg,
      ];
      base["import_meta"] = meta;
    } else {
      base["source_records"] = deduped;
    }
  }

  if (Object.keys(asObj(base["raw_payload"])).length === 0 && Object.keys(asObj(inc["raw_payload"])).length > 0) {
    base["raw_payload"] = inc["raw_payload"];
  }
  if (!base["import_meta"] && inc["import_meta"]) {
    base["import_meta"] = inc["import_meta"];
  }

  // Copy any unrelated custom keys from existing/incoming without losing them
  for (const [k, v] of Object.entries(inc)) {
    if (!(k in base) && v !== null && v !== undefined && v !== "") base[k] = v;
  }
  return base;
}

/** Flat search string across all structured lead intelligence fields (phones, emails, location, products, custom fields). */
export function leadIntelSearchText(custom: unknown): string {
  const intel = readLeadIntel(custom);
  return [
    intel.businessName,
    intel.category,
    intel.subcategory,
    ...intel.products,
    ...intel.services,
    intel.yearEstablished,
    intel.address,
    intel.area,
    intel.city,
    intel.district,
    intel.state,
    intel.country,
    intel.pincode,
    intel.website,
    intel.listingId,
    ...intel.contacts.map((c) => c.value),
    ...Object.values(intel.extraFields),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** Compact, AI-safe key/value summary (excludes raw JSON payloads and unresolved ambiguous fields). */
export function summarizeLeadIntelForAi(custom: unknown): Record<string, string> {
  const intel = readLeadIntel(custom);
  const aiPrefs = readLeadAiPrefs(custom);
  const ambiguousFields = new Set(
    readLeadAmbiguousFlags(custom, aiPrefs.resolvedAmbiguousFields ?? []).map((a) =>
      a.field.toLowerCase(),
    ),
  );
  const out: Record<string, string> = {};
  if (intel.subcategory) out["Subcategory"] = intel.subcategory;
  if (intel.products.length) out["Products"] = intel.products.slice(0, 8).join(", ");
  if (intel.services.length) out["Services"] = intel.services.slice(0, 8).join(", ");
  if (intel.yearEstablished && !ambiguousFields.has("year_established")) {
    out["Year Established"] = intel.yearEstablished;
  }
  const safeCity = ambiguousFields.has("city") ? "" : intel.city;
  if (intel.area || safeCity || intel.state || intel.pincode) {
    out["Location"] = [intel.area, safeCity, intel.state, intel.pincode].filter(Boolean).join(", ");
  }
  if (intel.address && !ambiguousFields.has("address")) out["Address"] = intel.address.slice(0, 200);
  if (intel.website) out["Website"] = intel.website;
  else out["Website"] = "missing";
  if (!ambiguousFields.has("ratings")) {
    if (intel.bestRating !== null) out["Directory Rating"] = String(intel.bestRating);
    if (intel.totalReviews !== null) out["Directory Reviews"] = String(intel.totalReviews);
    const platformSummary = Object.entries(intel.ratingsByPlatform)
      .map(([p, r]) => `${p}: ${r.rating ?? "—"}★ (${r.review_count ?? r.rating_count ?? "—"})`)
      .join("; ");
    if (platformSummary) out["Ratings by Platform"] = platformSummary.slice(0, 200);
  }
  if (intel.hasWhatsapp) out["WhatsApp Listed"] = "yes";
  if (intel.contacts.length > 1) {
    out["Additional Contacts"] = intel.contacts
      .slice(0, 6)
      .map((c) => `${c.label}: ${c.value}`)
      .join(" | ")
      .slice(0, 200);
  }
  if (Object.keys(intel.openHours).length) {
    out["Opening Hours"] = Object.entries(intel.openHours)
      .map(([d, h]) => `${d.slice(0, 3)}: ${h}`)
      .join(", ")
      .slice(0, 180);
  }
  if (intel.photoCount !== null) out["Photos Count"] = String(intel.photoCount);
  else if (intel.photoUrls.length) out["Photos Listed"] = `${intel.photoUrls.length} URL(s)`;
  for (const [k, v] of Object.entries(intel.extraFields).slice(0, 8)) {
    out[k.slice(0, 40)] = v.slice(0, 140);
  }
  return out;
}

export function matchesDuplicateLead(
  row: { name: string; phone: string; email: string; intel: LeadIntel },
  existing: { id: string; name: string; phone: string; email: string; custom?: unknown }[],
): { id: string; name: string; phone: string; email: string; custom?: unknown } | null {
  const rowPhones = new Set<string>();
  const primaryPk = phoneKey(row.phone);
  if (primaryPk.length >= 7) rowPhones.add(primaryPk);
  for (const c of row.intel.contacts) {
    if (c.channel === "phone" || c.channel === "whatsapp") {
      const pk = phoneKey(c.value);
      if (pk.length >= 7) rowPhones.add(pk);
    }
  }
  const rowEmails = new Set<string>();
  const primaryEm = row.email.trim().toLowerCase();
  if (primaryEm && EMAIL_RE.test(primaryEm)) rowEmails.add(primaryEm);
  for (const c of row.intel.contacts) {
    const em = c.value.trim().toLowerCase();
    if (c.channel === "email" && EMAIL_RE.test(em)) rowEmails.add(em);
  }
  const rowListingId = row.intel.listingId.trim();

  for (const ex of existing) {
    const exIntel = readLeadIntel(ex.custom);
    if (rowListingId && exIntel.listingId && rowListingId === exIntel.listingId) return ex;
    const exPk = phoneKey(ex.phone);
    if (exPk.length >= 7 && rowPhones.has(exPk)) return ex;
    const exEm = ex.email.trim().toLowerCase();
    if (exEm && EMAIL_RE.test(exEm) && rowEmails.has(exEm)) return ex;
    for (const c of exIntel.contacts) {
      if ((c.channel === "phone" || c.channel === "whatsapp") && phoneKey(c.value).length >= 7 && rowPhones.has(phoneKey(c.value))) return ex;
      const cEm = c.value.trim().toLowerCase();
      if (c.channel === "email" && EMAIL_RE.test(cEm) && rowEmails.has(cEm)) return ex;
    }
  }
  return null;
}

/** Local storage helpers for reusable per-business mapping templates. */
function templateStorageKey(businessId: string): string {
  return `rgp_crm_import_templates_v1_${businessId}`;
}

export function loadMappingTemplates(businessId: string): ImportMappingTemplate[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(templateStorageKey(businessId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ImportMappingTemplate[]) : [];
  } catch {
    return [];
  }
}

export function saveMappingTemplate(
  businessId: string,
  tpl: Omit<ImportMappingTemplate, "id" | "updatedAt"> & { id?: string },
): ImportMappingTemplate[] {
  const existing = loadMappingTemplates(businessId);
  const nextItem: ImportMappingTemplate = {
    id: tpl.id ?? `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: tpl.name.trim().slice(0, 80) || "Untitled template",
    sourceKey: tpl.sourceKey,
    mappings: tpl.mappings,
    updatedAt: new Date().toISOString(),
  };
  const next = [nextItem, ...existing.filter((x) => x.id !== nextItem.id && x.name.toLowerCase() !== nextItem.name.toLowerCase())].slice(0, 30);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(templateStorageKey(businessId), JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function deleteMappingTemplate(businessId: string, id: string): ImportMappingTemplate[] {
  const next = loadMappingTemplates(businessId).filter((x) => x.id !== id);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(templateStorageKey(businessId), JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export type ExportableLead = {
  created_at: string;
  name: string;
  phone: string;
  email: string;
  interest: string;
  message: string;
  source: string;
  landing_page_id: string | null;
  campaign: string;
  status: string;
  value: number;
  expected_close: string | null;
  assigned_staff_id: string | null;
  lost_reason: string;
  notes: string;
  custom: unknown;
};

/** Builds lossless export table headers + rows including every imported contact, rating, hour, photo, and custom field. */
export function buildLosslessLeadExport(
  leads: ExportableLead[],
  helpers: {
    pageName: (id: string | null) => string;
    assignedName: (id: string | null) => string;
    scoreOf: (l: ExportableLead) => number;
    stageLabel: (s: string) => string;
    sourceLabel: (s: string) => string;
  },
): { headers: string[]; rows: (string | number)[][] } {
  const extraKeySet = new Set<string>();
  const intelList = leads.map((l) => {
    const intel = readLeadIntel(l.custom);
    for (const k of Object.keys(intel.extraFields)) extraKeySet.add(k);
    return intel;
  });
  const extraKeys = [...extraKeySet].sort();
  const baseHeaders = [
    "Date",
    "Name",
    "Type",
    "Business Name",
    "Category",
    "Subcategory",
    "Contact Person",
    "Primary Phone",
    "WhatsApp Number",
    "Directory / Justdial Phone",
    "All Phones",
    "Primary Email",
    "All Emails",
    "Products",
    "Services",
    "Year Established",
    "Area",
    "City",
    "District",
    "State",
    "Country",
    "Pincode",
    "Address",
    "Website",
    "Listing URL",
    "Listing ID",
    "Rating",
    "Total Reviews",
    "Ratings by Platform",
    "Opening Hours",
    "Photo Count",
    "Photo URLs",
    "Interest",
    "Message",
    "Source",
    "Page",
    "Campaign",
    "Stage",
    "Value",
    "Expected Close",
    "Assigned To",
    "Score",
    "Lost Reason",
    "Notes",
    ...extraKeys.map((k) => `Custom: ${k}`),
  ];
  const rows = leads.map((l, idx) => {
    const intel = intelList[idx]!;
    const ent = readLeadEntityInfo(l.custom);
    const wa = intel.contacts.filter((c) => c.channel === "whatsapp").map((c) => c.value).join(" | ");
    const jd = intel.contacts.filter((c) => c.role === "justdial").map((c) => c.value).join(" | ");
    const allPhones = intel.contacts
      .filter((c) => c.channel === "phone" || c.channel === "whatsapp")
      .map((c) => `${c.label}: ${c.value}`)
      .join(" | ");
    const allEmails = intel.contacts
      .filter((c) => c.channel === "email")
      .map((c) => c.value)
      .join(" | ");
    const platformRatings = Object.entries(intel.ratingsByPlatform)
      .map(([p, r]) => `${p}:${r.rating ?? ""}(${r.review_count ?? r.rating_count ?? ""})`)
      .join(" | ");
    const hours = Object.entries(intel.openHours)
      .map(([d, h]) => `${d}: ${h}`)
      .join(" | ");
    return [
      l.created_at,
      l.name,
      entityTypeShortLabel(ent.entityType) || ent.entityType || "auto",
      intel.businessName,
      ent.businessCategory || intel.category,
      intel.subcategory,
      ent.contactPerson,
      l.phone,
      wa,
      jd,
      allPhones,
      l.email,
      allEmails,
      intel.products.join(", "),
      intel.services.join(", "),
      intel.yearEstablished,
      intel.area,
      intel.city,
      intel.district,
      intel.state,
      intel.country,
      intel.pincode,
      intel.address,
      intel.website,
      intel.listingUrl,
      intel.listingId,
      intel.bestRating ?? "",
      intel.totalReviews ?? "",
      platformRatings,
      hours,
      intel.photoCount ?? "",
      intel.photoUrls.join(" | "),
      l.interest,
      l.message,
      helpers.sourceLabel(l.source),
      helpers.pageName(l.landing_page_id),
      l.campaign,
      helpers.stageLabel(l.status),
      l.value,
      l.expected_close ?? "",
      helpers.assignedName(l.assigned_staff_id),
      helpers.scoreOf(l),
      l.lost_reason,
      l.notes,
      ...extraKeys.map((k) => intel.extraFields[k] ?? ""),
    ];
  });
  return { headers: baseHeaders, rows };
}
