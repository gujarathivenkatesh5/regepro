export type CustomLinkType =
  | "website"
  | "store"
  | "booking"
  | "portfolio"
  | "menu"
  | "catalog"
  | "whatsapp"
  | "payment"
  | "app"
  | "youtube"
  | "facebook"
  | "instagram"
  | "linkedin"
  | "twitter"
  | "telegram"
  | "other";

export type CustomLinkIconId =
  | "globe"
  | "shopping-bag"
  | "calendar"
  | "images"
  | "utensils"
  | "book-open"
  | "message-circle"
  | "credit-card"
  | "smartphone"
  | "video"
  | "camera"
  | "share-2"
  | "send"
  | "external-link";

export type CustomLinkRow = {
  id?: string;
  business_id?: string;
  title: string;
  url: string;
  link_type: string;
  custom_type: string;
  icon: string;
  display_order: number;
  is_public: boolean;
  is_active: boolean;
  open_in_new_tab: boolean;
};

export const CUSTOM_LINK_TYPES: ReadonlyArray<{ id: CustomLinkType; label: string; defaultIcon: CustomLinkIconId }> = [
  { id: "website", label: "Website", defaultIcon: "globe" },
  { id: "store", label: "Online Store", defaultIcon: "shopping-bag" },
  { id: "booking", label: "Booking / Appointment", defaultIcon: "calendar" },
  { id: "portfolio", label: "Portfolio", defaultIcon: "images" },
  { id: "menu", label: "Menu", defaultIcon: "utensils" },
  { id: "catalog", label: "Catalog", defaultIcon: "book-open" },
  { id: "whatsapp", label: "WhatsApp", defaultIcon: "message-circle" },
  { id: "payment", label: "Payment", defaultIcon: "credit-card" },
  { id: "app", label: "Download App", defaultIcon: "smartphone" },
  { id: "youtube", label: "YouTube", defaultIcon: "video" },
  { id: "facebook", label: "Facebook", defaultIcon: "share-2" },
  { id: "instagram", label: "Instagram", defaultIcon: "camera" },
  { id: "linkedin", label: "LinkedIn", defaultIcon: "share-2" },
  { id: "twitter", label: "X / Twitter", defaultIcon: "share-2" },
  { id: "telegram", label: "Telegram", defaultIcon: "send" },
  { id: "other", label: "Other", defaultIcon: "external-link" },
];

export const CUSTOM_LINK_ICONS: ReadonlyArray<{ id: CustomLinkIconId; label: string }> = [
  { id: "globe", label: "Globe" },
  { id: "calendar", label: "Calendar" },
  { id: "shopping-bag", label: "Shopping Bag" },
  { id: "images", label: "Portfolio / Images" },
  { id: "utensils", label: "Menu / Utensils" },
  { id: "book-open", label: "Catalog" },
  { id: "message-circle", label: "WhatsApp / Chat" },
  { id: "credit-card", label: "Payment" },
  { id: "smartphone", label: "App" },
  { id: "video", label: "Video" },
  { id: "camera", label: "Camera" },
  { id: "send", label: "Telegram / Send" },
  { id: "share-2", label: "Social" },
  { id: "external-link", label: "External Link" },
];

export function defaultIconForLinkType(type: string): CustomLinkIconId {
  return CUSTOM_LINK_TYPES.find((t) => t.id === type)?.defaultIcon ?? "external-link";
}

export function labelForLinkType(type: string, customType?: string): string {
  if (type === "other" && customType?.trim()) return customType.trim();
  return CUSTOM_LINK_TYPES.find((t) => t.id === type)?.label ?? "Link";
}

const FORBIDDEN_SCHEME_RE = /^(javascript|data|vbscript|file|blob):/i;

export function normalizeCustomLinkUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Enter a link URL" };
  if (FORBIDDEN_SCHEME_RE.test(trimmed)) return { ok: false, error: "Unsafe link protocol is not allowed" };
  if (/\s/.test(trimmed)) return { ok: false, error: "URL cannot contain spaces" };

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

  if (withScheme.length > 500) return { ok: false, error: "URL must be 500 characters or fewer" };

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Only http:// and https:// links are allowed" };
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return { ok: false, error: "Enter a valid website address (for example https://example.com)" };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: "Enter a valid URL (for example https://example.com)" };
  }
}

export function validateCustomLinks(links: CustomLinkRow[]): { ok: true; cleaned: CustomLinkRow[] } | { ok: false; error: string } {
  const seen = new Set<string>();
  const cleaned: CustomLinkRow[] = [];
  for (let i = 0; i < links.length; i++) {
    const item = links[i]!;
    const title = item.title.trim();
    if (!title) return { ok: false, error: `Custom link #${i + 1} needs a title` };
    if (title.length > 80) return { ok: false, error: `Custom link "${title.slice(0, 20)}…" title must be 80 characters or fewer` };
    const norm = normalizeCustomLinkUrl(item.url);
    if (!norm.ok) return { ok: false, error: `Custom link "${title}": ${norm.error}` };
    const key = norm.url.toLowerCase();
    if (seen.has(key)) return { ok: false, error: `Duplicate custom link URL: ${norm.url}` };
    seen.add(key);
    cleaned.push({
      ...item,
      title,
      url: norm.url,
      link_type: item.link_type || "website",
      custom_type: item.link_type === "other" ? item.custom_type.trim().slice(0, 40) : "",
      icon: item.icon || defaultIconForLinkType(item.link_type || "website"),
      display_order: i,
      is_public: item.is_public !== false,
      is_active: item.is_active !== false,
      open_in_new_tab: item.open_in_new_tab !== false,
    });
  }
  return { ok: true, cleaned };
}

export function filterPublicCustomLinks<T extends Pick<CustomLinkRow, "is_active" | "is_public" | "display_order" | "url">>(
  links: readonly T[],
): T[] {
  return [...links]
    .filter((l) => l.is_active && l.is_public && /^https?:\/\/\S+$/i.test(l.url))
    .sort((a, b) => a.display_order - b.display_order);
}