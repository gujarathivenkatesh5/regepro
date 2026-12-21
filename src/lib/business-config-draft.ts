import { z } from "zod";
import { BUSINESS_TYPES } from "./business-types";
import { cleanServiceEmoji } from "./service-emoji";
import { normalizedAiText } from "./ai-output";
import { BUSINESS_MODELS, INDUSTRY_CATEGORIES, OPERATING_STRUCTURES, findCategory } from "./industry-directory";
import { CUSTOM_LINK_TYPES } from "./custom-links";
import { LOCATION_TYPES } from "./review-locations";
import { parseWhatsAppNumber } from "./whatsapp";

/**
 * Shape of the "AI Business Assistant" setup draft. Models often leave out optional
 * fields or use near-miss values (labels instead of IDs, snake_case keys, comma strings
 * instead of arrays, bare domains, uppercase enums), so every field is normalised instead
 * of rejected; only a missing service list makes it unusable. The owner reviews and edits
 * every field before saving.
 */
const GENDERS = ["Male", "Female", "Non-binary"] as const;
type Gender = (typeof GENDERS)[number];

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const pickFirst = (obj: Record<string, unknown>, ...keys: string[]): unknown => {
  for (const k of keys) {
    const val = obj[k];
    if (val !== undefined && val !== null) return val;
  }
  return undefined;
};

const text = (max: number) =>
  z.unknown().transform((v) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "").slice(0, max));

const gender = z.unknown().transform((v): Gender => {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return GENDERS.find((g) => g.toLowerCase() === s) ?? "Non-binary";
});

const list = <T extends z.ZodTypeAny>(item: T) =>
  z.unknown().transform((v) => (Array.isArray(v) ? v : [])).pipe(z.array(item));

function parseStringList(raw: unknown, maxItems: number, maxLen: number): string[] {
  let parts: unknown[] = [];
  if (Array.isArray(raw)) {
    parts = raw;
  } else if (typeof raw === "string") {
    parts = raw.split(/[,;\n]+/);
  } else {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of parts) {
    let val = "";
    if (typeof item === "string") {
      val = item;
    } else if (typeof item === "number") {
      val = String(item);
    } else if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const nested = pickFirst(rec, "name", "title", "label", "value");
      if (typeof nested === "string" || typeof nested === "number") val = String(nested);
    }
    const clean = val.trim().slice(0, maxLen);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

const FORBIDDEN_SCHEME_RE = /^(javascript|data|vbscript|file|blob):/i;

function cleanHttpUrl(raw: unknown, max = 500, requireHttps = false): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed) || FORBIDDEN_SCHEME_RE.test(trimmed)) return "";
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
      ? trimmed
      : trimmed.includes(".")
        ? `https://${trimmed}`
        : "";
  if (!withScheme || withScheme.length > max) return "";
  const re = requireHttps ? /^https:\/\/\S+$/i : /^https?:\/\/\S+$/i;
  if (!re.test(withScheme)) return "";
  try {
    const parsed = new URL(withScheme);
    if (!parsed.hostname.includes(".")) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

const httpUrl = (max = 500) => z.unknown().transform((v) => cleanHttpUrl(v, max, false));
const httpsUrl = (max = 500) => z.unknown().transform((v) => cleanHttpUrl(v, max, true));

const emailField = z.unknown().transform((v) => {
  if (typeof v !== "string") return "";
  const s = v.trim().slice(0, 160);
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : "";
});

const whatsappField = z.unknown().transform((v) => {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  if (!s) return "";
  const parsed = parseWhatsAppNumber(s);
  return parsed.ok ? parsed.value : "";
});

const normKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function matchCategoryId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s) return "";
  const lower = s.toLowerCase();
  const key = normKey(s);
  const hit = INDUSTRY_CATEGORIES.find(
    (c) => c.id.toLowerCase() === lower || c.label.toLowerCase() === lower || normKey(c.label) === key,
  );
  return hit?.id ?? "";
}

function matchSubcategoryId(categoryId: string, raw: unknown): string {
  if (!categoryId || typeof raw !== "string") return "";
  const cat = findCategory(categoryId);
  if (!cat) return "";
  const s = raw.trim();
  if (!s) return "";
  const lower = s.toLowerCase();
  const key = normKey(s);
  const hit = cat.subcategories.find(
    (sub) => sub.id.toLowerCase() === lower || sub.label.toLowerCase() === lower || normKey(sub.label) === key,
  );
  return hit?.id ?? "";
}

function matchCanonicalList(raw: unknown, allowed: readonly string[], max: number): string[] {
  const items = parseStringList(raw, max * 2, 120);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const key = normKey(item);
    if (!key) continue;
    const exact = allowed.find((a) => normKey(a) === key);
    const prefix = exact ?? allowed.find((a) => {
      const ak = normKey(a);
      return ak.startsWith(`${key} `) || key.startsWith(`${ak} `);
    });
    if (prefix && !seen.has(prefix)) {
      seen.add(prefix);
      out.push(prefix);
      if (out.length >= max) break;
    }
  }
  return out;
}

const VALID_LINK_TYPES = new Set<string>(CUSTOM_LINK_TYPES.map((t) => t.id));
const VALID_LOCATION_TYPES = new Set<string>(LOCATION_TYPES.map((t) => t.id));

const normalizeServiceInput = (raw: unknown) => {
  const o = asRecord(raw);
  return {
    emoji: o["emoji"] ?? o["icon"],
    name: pickFirst(o, "name", "title", "serviceName", "service_name"),
    description: pickFirst(o, "description", "details", "summary"),
    serviceType: pickFirst(o, "serviceType", "service_type", "type"),
    serviceCategory: pickFirst(o, "serviceCategory", "service_category", "category"),
    subServices: pickFirst(o, "subServices", "sub_services", "items", "subItems", "sub_items", "variants"),
  };
};

const serviceSchema = z.preprocess(
  normalizeServiceInput,
  z.object({
    emoji: z.unknown().transform(cleanServiceEmoji),
    name: text(120),
    description: text(2000),
    serviceType: z.unknown().transform((v): "repeat" | "one-time" => {
      const s = typeof v === "string" ? v.trim().toLowerCase() : "";
      return s === "one-time" || s === "onetime" || s === "one time" || s === "single" ? "one-time" : "repeat";
    }),
    serviceCategory: z.unknown().transform((v): "General" | "Veg" | "Non-Veg" => {
      const s = typeof v === "string" ? v.trim().toLowerCase() : "";
      if (s === "veg" || s === "vegetarian") return "Veg";
      if (s === "non-veg" || s === "non veg" || s === "nonveg" || s === "non-vegetarian") return "Non-Veg";
      return "General";
    }),
    subServices: z.unknown().transform((v) => parseStringList(v, 100, 200)),
  }),
);

const normalizeLinkInput = (raw: unknown) => {
  const o = asRecord(raw);
  return {
    title: pickFirst(o, "title", "label", "name"),
    url: pickFirst(o, "url", "href", "link"),
    linkType: pickFirst(o, "linkType", "link_type", "type"),
  };
};

const customLinkSchema = z.preprocess(
  normalizeLinkInput,
  z.object({
    title: text(80),
    url: httpUrl(500),
    linkType: z.unknown().transform((v) => {
      const s = typeof v === "string" ? v.trim().toLowerCase() : "";
      return VALID_LINK_TYPES.has(s) ? s : "other";
    }),
  }),
);

const normalizeLocationInput = (raw: unknown) => {
  const o = asRecord(raw);
  return {
    name: pickFirst(o, "name", "title", "label"),
    locationType: pickFirst(o, "locationType", "location_type", "type"),
    address: o["address"],
    city: o["city"],
    state: o["state"],
    pinCode: pickFirst(o, "pinCode", "pin_code", "postalCode", "postal_code", "zip"),
    country: o["country"],
    phone: o["phone"],
    mapsLink: pickFirst(o, "mapsLink", "maps_link", "googleMapsLink", "google_maps_link"),
    coverage: pickFirst(o, "coverage", "areas", "serviceAreas", "service_areas"),
  };
};

const draftLocationSchema = z.preprocess(
  normalizeLocationInput,
  z.object({
    name: text(120),
    locationType: z.unknown().transform((v) => {
      const s = typeof v === "string" ? v.trim().toLowerCase() : "";
      return VALID_LOCATION_TYPES.has(s) ? s : "branch";
    }),
    address: text(240),
    city: text(100),
    state: text(100),
    pinCode: text(20),
    country: text(100),
    phone: text(30),
    mapsLink: httpsUrl(500),
    coverage: z.unknown().transform((v) => parseStringList(v, 25, 80)),
  }),
);

const normalizeRootInput = (raw: unknown) => {
  const o = asRecord(raw);
  return {
    businessName: pickFirst(o, "businessName", "business_name", "name"),
    location: o["location"],
    businessType: pickFirst(o, "businessType", "business_type"),
    customBusinessType: pickFirst(o, "customBusinessType", "custom_business_type", "custom_business_type_name"),
    industryCategory: pickFirst(o, "industryCategory", "industry_category"),
    industrySubcategory: pickFirst(o, "industrySubcategory", "industry_subcategory"),
    industryItem: pickFirst(o, "industryItem", "industry_item"),
    customSubcategory: pickFirst(o, "customSubcategory", "custom_subcategory"),
    businessModels: pickFirst(o, "businessModels", "business_models"),
    operatingStructures: pickFirst(o, "operatingStructures", "operating_structures"),
    isGenderSpecificBusiness: pickFirst(o, "isGenderSpecificBusiness", "is_gender_specific", "genderSpecific"),
    description: pickFirst(o, "description", "about", "summary"),
    website: o["website"],
    businessEmail: pickFirst(o, "businessEmail", "business_email", "email"),
    address: o["address"],
    city: o["city"],
    state: o["state"],
    postalCode: pickFirst(o, "postalCode", "postal_code", "pinCode", "pin_code", "zip"),
    country: o["country"],
    googlePlaceId: pickFirst(o, "googlePlaceId", "google_place_id", "placeId"),
    manualReviewUrl: pickFirst(o, "manualReviewUrl", "manual_review_url", "googleReviewUrl", "google_review_url"),
    owner: pickFirst(o, "owner", "primaryContact", "primary_contact"),
    team: pickFirst(o, "team", "staff"),
    services: pickFirst(o, "services", "offerings", "menu"),
    phone: o["phone"],
    phone2: pickFirst(o, "phone2", "phone_2"),
    phone3: pickFirst(o, "phone3", "phone_3"),
    whatsapp: pickFirst(o, "whatsapp", "whatsappNumber", "whatsapp_number"),
    facebook: o["facebook"],
    instagram: o["instagram"],
    youtube: o["youtube"],
    twitter: o["twitter"],
    linkedin: o["linkedin"],
    mapsDirectionLink: pickFirst(o, "mapsDirectionLink", "maps_direction_link", "mapsLink", "googleMapsUrl"),
    customLinks: pickFirst(o, "customLinks", "custom_links", "links"),
    locations: pickFirst(o, "locations", "branches", "serviceAreas", "service_areas"),
  };
};

const rawBusinessConfigSchema = z.preprocess(
  normalizeRootInput,
  z.object({
    businessName: text(120),
    location: text(120),
    businessType: z.unknown().transform((v) => (typeof v === "string" && BUSINESS_TYPES.some((t) => t.id === v.trim()) ? v.trim() : "")),
    customBusinessType: text(80),
    industryCategory: z.unknown().transform(matchCategoryId),
    industrySubcategory: text(120),
    industryItem: text(120),
    customSubcategory: text(80),
    businessModels: z.unknown().transform((v) => matchCanonicalList(v, BUSINESS_MODELS, 40)),
    operatingStructures: z.unknown().transform((v) => matchCanonicalList(v, OPERATING_STRUCTURES, 24)),
    isGenderSpecificBusiness: z.unknown().transform((v) => v === true || v === "true"),
    description: text(1000),
    website: httpUrl(500),
    businessEmail: emailField,
    address: text(250),
    city: text(100),
    state: text(100),
    postalCode: text(20),
    country: text(100),
    googlePlaceId: text(200),
    manualReviewUrl: httpsUrl(500),
    owner: z.unknown().transform((v) => asRecord(v)).pipe(z.object({ name: text(100), gender, role: text(100) })),
    team: list(z.object({ name: text(100), gender, role: text(100) })).transform((rows) => rows.filter((r) => r.name).slice(0, 200)),
    services: list(serviceSchema).transform((rows) => {
      const seen = new Set<string>();
      return rows.filter((s) => {
        const key = normalizedAiText(s.name);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 50);
    }).pipe(z.array(z.any()).min(1)),
    phone: text(30),
    phone2: text(30),
    phone3: text(30),
    whatsapp: whatsappField,
    facebook: httpUrl(2000),
    instagram: httpUrl(2000),
    youtube: httpUrl(2000),
    twitter: httpUrl(2000),
    linkedin: httpUrl(2000),
    mapsDirectionLink: httpUrl(2000),
    customLinks: list(customLinkSchema).transform((rows) => {
      const seen = new Set<string>();
      return rows.filter((r) => {
        if (!r.title || !r.url) return false;
        const key = r.url.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 20);
    }),
    locations: list(draftLocationSchema).transform((rows) => {
      const seen = new Set<string>();
      return rows.filter((r) => {
        const key = normalizedAiText(r.name);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 30);
    }),
  }),
);

export const businessConfigDraftSchema = rawBusinessConfigSchema.transform((d) => {
  const industryCategory = d.industryCategory;
  const industrySubcategory = industryCategory ? matchSubcategoryId(industryCategory, d.industrySubcategory) : "";
  const rawSub = d.industrySubcategory.trim();
  const customSubcategory = d.customSubcategory || (industryCategory && !industrySubcategory && rawSub ? rawSub.slice(0, 80) : "");
  const derivedType = industryCategory ? findCategory(industryCategory)?.baseType ?? "" : "";
  const businessType = d.businessType || derivedType || "custom";
  return {
    ...d,
    businessType,
    industryCategory,
    industrySubcategory,
    customSubcategory,
  };
});

export type AiBusinessConfigLocation = z.infer<typeof draftLocationSchema>;
export type AiBusinessConfigCustomLink = z.infer<typeof customLinkSchema>;
export type AiBusinessConfig = Omit<z.infer<typeof businessConfigDraftSchema>, "services"> & {
  services: z.infer<typeof serviceSchema>[];
};
