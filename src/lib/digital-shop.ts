// Pure rules for the Digital Shop (public catalogue + owner listing editor).
// Tests: src/test/digital-shop.test.ts. Images are external https links only — never uploads.
import { whatsappHref } from "./whatsapp";

export const LISTING_TYPES = [
  { value: "product", label: "Physical product" },
  { value: "service", label: "Service" },
  { value: "digital", label: "Digital product" },
] as const;
export type ListingKind = (typeof LISTING_TYPES)[number]["value"];
export const PRICE_MODES = [
  { value: "fixed", label: "Fixed price" },
  { value: "from", label: "Starting from" },
  { value: "enquiry", label: "Price on request" },
] as const;
export type PriceMode = (typeof PRICE_MODES)[number]["value"];

export const MAX_IMAGE_URLS = 8;
export const IMAGE_URL_ERROR = "Upload an image or paste a valid https:// link.";

export type ShopListing = {
  id: string;
  name: string;
  description: string;
  price: number;
  tax: number;
  unit: string;
  category: string;
  image: string | null;
  images?: string[] | null;
  kind?: string | null;
  sale_price?: number | null;
  price_mode?: string | null;
  duration?: number | null;
  tags?: string[] | null;
  featured?: boolean | null;
  in_stock: boolean;
};

/** True for a public https link OR a self-hosted VPS media URL (/api/media/<uuid>). */
export function isImageUrl(value: string): boolean {
  const v = value.trim();
  return (
    /^https:\/\/[^\s<>"]{4,1000}$/i.test(v) ||
    /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\?variant=[a-z]+)?$/i.test(
      v,
    )
  );
}

/** Splits, trims and de-duplicates picture links; returns an error message instead when any link is invalid or too many. */
export function cleanImageUrls(
  input: string | string[] | null | undefined,
  max = MAX_IMAGE_URLS,
): { ok: true; urls: string[] } | { ok: false; error: string } {
  const raw = Array.isArray(input) ? input : String(input ?? "").split(/[\n,]+/);
  const urls = [...new Set(raw.map((u) => u.trim()).filter(Boolean))];
  if (urls.some((u) => !isImageUrl(u))) return { ok: false, error: IMAGE_URL_ERROR };
  if (urls.length > max) return { ok: false, error: `Add at most ${max} picture links.` };
  return { ok: true, urls };
}

/** Main picture first, then the extra links, without duplicates. Data-URL main images are kept (older listings). */
export function listingImages(l: Pick<ShopListing, "image" | "images">): string[] {
  return [...new Set([l.image ?? "", ...(l.images ?? [])].map((u) => u.trim()).filter(Boolean))];
}

export function listingKind(kind: string | null | undefined): ListingKind {
  return kind === "service" || kind === "digital" ? kind : "product";
}

export function priceMode(mode: string | null | undefined): PriceMode {
  return mode === "from" || mode === "enquiry" ? mode : "fixed";
}

/** Price a customer pays: the sale price only when it is set and lower than the normal price. */
export function effectivePrice(l: Pick<ShopListing, "price" | "sale_price">): number {
  const sale = l.sale_price;
  return sale !== null &&
    sale !== undefined &&
    Number.isFinite(Number(sale)) &&
    Number(sale) >= 0 &&
    Number(sale) < Number(l.price)
    ? Number(sale)
    : Number(l.price);
}

export type PriceDisplay = {
  mode: PriceMode;
  amount: number | null;
  was: number | null;
  prefix: string;
};
export function priceDisplay(
  l: Pick<ShopListing, "price" | "sale_price" | "price_mode">,
): PriceDisplay {
  const mode = priceMode(l.price_mode);
  if (mode === "enquiry") return { mode, amount: null, was: null, prefix: "" };
  const amount = effectivePrice(l);
  return {
    mode,
    amount,
    was: amount < Number(l.price) ? Number(l.price) : null,
    prefix: mode === "from" ? "From " : "",
  };
}

/** Whether a listing can go in the cart: ordering on, not price-on-request, and in stock. */
export function isOrderable(
  l: Pick<ShopListing, "price_mode" | "in_stock">,
  allowOrders: boolean,
): boolean {
  return allowOrders && priceMode(l.price_mode) !== "enquiry" && l.in_stock;
}

export function formatDuration(minutes: number | null | undefined): string {
  const m = Math.round(Number(minutes ?? 0));
  if (!m || m < 0) return "";
  const h = Math.floor(m / 60),
    r = m % 60;
  return h ? `${h} hr${h > 1 ? "s" : ""}${r ? ` ${r} min` : ""}` : `${r} min`;
}

export type ListingFilter = {
  q?: string;
  category?: string;
  kind?: string;
  sort?: "featured" | "price_asc" | "price_desc" | "name";
};
export function filterListings<T extends ShopListing>(items: T[], f: ListingFilter): T[] {
  const q = (f.q ?? "").trim().toLowerCase();
  const out = items.filter(
    (l) =>
      (!f.category || l.category === f.category) &&
      (!f.kind || listingKind(l.kind) === f.kind) &&
      (!q ||
        [l.name, l.description, l.category, ...(l.tags ?? [])].some((t) =>
          (t ?? "").toLowerCase().includes(q),
        )),
  );
  const sort = f.sort ?? "featured";
  const priced = (l: T) =>
    priceMode(l.price_mode) === "enquiry" ? Number.POSITIVE_INFINITY : effectivePrice(l);
  if (sort === "price_asc") return [...out].sort((a, b) => priced(a) - priced(b));
  if (sort === "price_desc")
    return [...out].sort((a, b) =>
      priced(b) === Infinity ? -1 : priced(a) === Infinity ? 1 : priced(b) - priced(a),
    );
  if (sort === "name") return [...out].sort((a, b) => a.name.localeCompare(b.name));
  return [...out].sort((a, b) => Number(!!b.featured) - Number(!!a.featured));
}

export function shopCategories(items: Pick<ShopListing, "category">[]): string[] {
  return [...new Set(items.map((l) => l.category.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/** WhatsApp enquiry link about one listing (or the shop) — empty when the business has no number. */
export function enquiryHref(
  whatsapp: string | null | undefined,
  shopName: string,
  listingName?: string,
  pageUrl?: string,
): string {
  const msg = listingName
    ? `Hello ${shopName}, I'm interested in "${listingName}".${pageUrl ? ` ${pageUrl}` : ""} Please share details.`
    : `Hello ${shopName}, I found your shop online and would like to know more.`;
  return whatsappHref(whatsapp, msg);
}

/** Suggested custom attributes by industry base type — suggestions only, never a restriction. */
export const ATTRIBUTE_SUGGESTIONS: Record<string, string[]> = {
  jewelry_accessories: ["Metal", "Purity", "Weight", "Size"],
  fashion_lifestyle: ["Size", "Colour", "Fabric"],
  technology_communication: ["Brand", "Model", "Specifications"],
  food_beverage: ["Portion", "Ingredients", "Dietary details"],
  photography_videography: ["Package", "Coverage", "Deliverables", "Duration"],
  healthcare_wellness: ["Consultation details", "Appointment notes"],
  real_estate_construction: ["Property type", "Location", "Area", "Bedrooms"],
  beauty_personal_care: ["Duration", "Variations"],
  retail_ecommerce: ["Brand", "Size", "MOQ", "Unit"],
  automotive: ["Make", "Model", "Year", "Compatibility"],
};
export function attributeSuggestions(baseType: string | null | undefined): string[] {
  return ATTRIBUTE_SUGGESTIONS[baseType ?? ""] ?? ["Brand", "Size", "Colour"];
}
