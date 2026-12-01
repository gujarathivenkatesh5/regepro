// Design types (NFC card, poster, label…) come from the design_categories table so the Master Admin
// can add new ones without code changes. These helpers only group and label them.
import { type Orientation } from "./model";
import { type Unit, isUnit, toMm } from "./units";

export const CATEGORY_GROUPS = [
  { key: "cards", label: "Cards & NFC" },
  { key: "qr_display", label: "QR display materials" },
  { key: "marketing", label: "Marketing & advertising" },
  { key: "labels", label: "Stickers, labels & packaging" },
  { key: "office", label: "Business & office" },
  { key: "digital", label: "Digital designs" },
  { key: "custom", label: "Custom & other" },
] as const;

export type DesignCategory = {
  key: string;
  label: string;
  group_key: string;
  sort: number;
  active: boolean;
  default_unit: string;
  default_width: number | string;
  default_height: number | string;
  default_dpi: number;
  double_sided: boolean;
  is_digital: boolean;
};

export function groupLabel(key: string) {
  return CATEGORY_GROUPS.find((g) => g.key === key)?.label ?? key.replace(/_/g, " ");
}

export function categoryName(list: Pick<DesignCategory, "key" | "label">[], key: string) {
  return list.find((c) => c.key === key)?.label ?? key.replace(/_/g, " ");
}

/** Categories grouped in the standard order; groups the admin invents come last. */
export function groupCategories<T extends Pick<DesignCategory, "group_key" | "sort" | "label">>(list: T[]): { key: string; label: string; items: T[] }[] {
  const keys = [...CATEGORY_GROUPS.map((g) => g.key as string), ...[...new Set(list.map((c) => c.group_key))].filter((k) => !CATEGORY_GROUPS.some((g) => g.key === k)).sort()];
  return keys
    .map((k) => ({ key: k, label: groupLabel(k), items: list.filter((c) => c.group_key === k).sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label)) }))
    .filter((g) => g.items.length);
}

/** The suggested size of a design type, exactly as specified (value + unit) and in mm. */
export function categoryDefaults(c: DesignCategory): { unit: Unit; wValue: number; hValue: number; dpi: number; w: number; h: number; orientation: Orientation; doubleSided: boolean } {
  const unit: Unit = isUnit(c.default_unit) ? c.default_unit : "mm";
  const wValue = Number(c.default_width);
  const hValue = Number(c.default_height);
  const dpi = c.default_dpi || 300;
  const w = toMm(wValue, unit, dpi);
  const h = toMm(hValue, unit, dpi);
  return { unit, wValue, hValue, dpi, w, h, orientation: w >= h ? "landscape" : "portrait", doubleSided: c.double_sided };
}

/** A key for a new admin-made category from its name ("Wedding cards" → "wedding_cards"). */
export function categoryKey(label: string): string {
  return label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "custom_type";
}
