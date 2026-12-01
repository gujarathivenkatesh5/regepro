// Official (Master Admin) QR card templates: categories, sample data for previews, and how a
// business copy is made from a published version. Business copies are separate saved cards,
// so later template updates never overwrite them.
import type { Tables } from "@/integrations/supabase/types";
import { type CardDesign, rescaleDesign, withTextMeta } from "./model";
import { placePlatformLine } from "./templates";
import { type QrSource, SOURCE_CATEGORIES } from "./sources";

export const OFFICIAL_PREFIX = "official:";

/** QR categories a template can be made for; "any" fits every QR. */
export const TEMPLATE_CATEGORIES: { key: string; label: string }[] = [
  { key: "any", label: "Any QR type (universal)" },
  ...SOURCE_CATEGORIES.map((c) => ({ key: c.key, label: c.label })),
];

export function templateCategoryLabel(key: string) {
  return TEMPLATE_CATEGORIES.find((c) => c.key === key)?.label ?? key;
}

export const VISIBILITY_OPTIONS = [
  { key: "global", label: "Global — all businesses" },
  { key: "industry", label: "Selected industries" },
  { key: "subcategory", label: "Selected subcategories" },
  { key: "businesses", label: "Selected businesses only" },
  { key: "private", label: "Private — Master Admin only" },
] as const;
export type TemplateVisibility = (typeof VISIBILITY_OPTIONS)[number]["key"];

export const STATUS_LABELS: Record<string, string> = { draft: "Draft", published: "Published", unpublished: "Unpublished", archived: "Archived" };

/** A published template as a business sees it (from qr_templates_for_business). */
export type OfficialTemplate = {
  id: string;
  version: number;
  name: string;
  description: string;
  category: string;
  collection: string;
  featured: boolean;
  is_default: boolean;
  size_preset: string;
  width_mm: number;
  height_mm: number;
  orientation: string;
  double_sided: boolean;
  design: CardDesign;
  published_at: string;
  design_category: string;
  unit: string;
  width_value: number | null;
  height_value: number | null;
  dpi: number;
};

/** Whether a template suits a QR category (universal templates suit all). */
export function categoryFits(templateCategory: string, sourceCategory: string | null | undefined) {
  return templateCategory === "any" || !sourceCategory || templateCategory === sourceCategory;
}

/** Orders a library: templates for this QR first, then featured, then defaults, newest first. */
export function sortLibrary<T extends Pick<OfficialTemplate, "category" | "featured" | "is_default" | "published_at">>(list: T[], sourceCategory?: string | null): T[] {
  const score = (t: T) => (sourceCategory && t.category === sourceCategory ? 8 : 0) + (t.featured ? 4 : 0) + (t.is_default ? 2 : 0);
  return [...list].sort((a, b) => score(b) - score(a) || b.published_at.localeCompare(a.published_at));
}

/** The business's own copy of an official design, fitted to the card size. */
export function designFromOfficial(t: Pick<OfficialTemplate, "design" | "width_mm" | "height_mm">, w: number, h: number, doubleSided: boolean): CardDesign {
  const fitted = rescaleDesign(withTextMeta(t.design), { w: Number(t.width_mm), h: Number(t.height_mm) }, { w, h });
  return placePlatformLine(fitted, w, h, doubleSided);
}

/** Newer published version than the one a saved card started from. */
export function hasNewerVersion(savedVersion: number | null | undefined, latest: number | null | undefined) {
  return !!latest && !!savedVersion && latest > savedVersion;
}

// ---------- sample data for Master Admin previews ----------

const SAMPLE_LOGO =
  "data:image/svg+xml;base64," +
  (typeof btoa === "function"
    ? btoa('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120"><rect x="4" y="14" width="92" height="92" rx="20" fill="#0f766e"/><text x="50" y="76" font-family="Arial" font-size="44" font-weight="700" fill="#fff" text-anchor="middle">SS</text><text x="108" y="72" font-family="Arial" font-size="30" font-weight="700" fill="#0f172a">Sample</text></svg>')
    : "");

/** A made-up business used only to preview templates; never saved. */
export function sampleBusiness(withLogo = true): Tables<"businesses"> {
  return {
    id: "SAMPLE",
    name: "Sunrise Studio",
    website: "https://sunrisestudio.in",
    phone: "98480 12345",
    business_email: "hello@sunrisestudio.in",
    address: "12 MG Road, Hyderabad",
    location: "Hyderabad",
    instagram: "sunrisestudio",
    facebook: "",
    logo_url: withLogo ? SAMPLE_LOGO : "",
  } as unknown as Tables<"businesses">;
}

/** One sample QR per category, with a sample staff member for staff cards. */
export function sampleSources(origin: string): QrSource[] {
  const base = origin.replace(/\/+$/, "") || "https://reviewgeniepro.in";
  return SOURCE_CATEGORIES.filter((c) => c.key !== "custom").map((c) => ({
    key: `sample:${c.key}`,
    category: c.key,
    label: `Sample — ${c.label}`,
    url: `${base}/r/SAMPLE?src=${c.key}`,
    staffName: c.key === "staff" || c.key === "employee" ? "Priya Sharma" : "",
    department: c.key === "staff" || c.key === "department" ? "Front desk" : "",
    actionText: c.action,
  }));
}
