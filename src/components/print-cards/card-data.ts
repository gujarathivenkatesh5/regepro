import type { Json, Tables } from "@/integrations/supabase/types";
import { type CardData, type CardDesign, type Orientation, type SizeKey, CARD_SIZES } from "@/lib/print-card/model";
import { placePlatformLine } from "@/lib/print-card/templates";
import { type QrSource, categoryAction } from "@/lib/print-card/sources";

const display = (url: string | null | undefined) => (url ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");

/** Card text values from Business Setup plus the chosen QR (staff names come from Review Staff). */
export function cardDataFor(business: Tables<"businesses">, source: Pick<QrSource, "label" | "staffName" | "department" | "actionText" | "category"> | null, platformLine: string): CardData {
  const insta = (business.instagram ?? "").trim();
  return {
    businessName: business.name || "",
    staffName: source?.staffName ?? "",
    department: source?.department ?? "",
    website: display(business.website),
    phone: business.phone || "",
    email: business.business_email || "",
    address: business.address || business.location || "",
    instagram: insta ? (insta.startsWith("http") ? display(insta) : `Instagram: ${insta.replace(/^@?/, "@")}`) : "",
    facebook: display(business.facebook),
    qrLabel: source?.label ?? "",
    actionText: source?.actionText || (source ? categoryAction(source.category) : "SCAN OR TAP"),
    tagline: business.location || "",
    logoUrl: business.logo_url || "",
    platformLine,
  };
}

export type SavedSource = Pick<QrSource, "key" | "category" | "label" | "url" | "staffName" | "department" | "actionText">;

export type DesignRow = Tables<"print_card_designs">;

export type EditorState = {
  id: string | null;
  name: string;
  source: SavedSource | null;
  qrUrl: string;
  nfcMode: "same" | "custom" | "none";
  nfcUrl: string;
  sizePreset: SizeKey;
  w: number;
  h: number;
  orientation: Orientation;
  doubleSided: boolean;
  templateKey: string | null;
  design: CardDesign;
};

export function isDesign(v: unknown): v is CardDesign {
  const d = v as CardDesign | null;
  return !!d && typeof d === "object" && d.version === 1 && !!d.front && Array.isArray(d.front.elements) && !!d.back && Array.isArray(d.back.elements);
}

export function stateFromRow(row: DesignRow, fallback: CardDesign): EditorState {
  const preset = (CARD_SIZES.find((s) => s.key === row.size_preset)?.key ?? "custom") as SizeKey;
  const src = row.source as unknown as SavedSource | null;
  return {
    id: row.id,
    name: row.name,
    source: src && typeof src === "object" && typeof src.url === "string" ? src : null,
    qrUrl: row.qr_url ?? src?.url ?? "",
    nfcMode: (row.nfc_mode as EditorState["nfcMode"]) ?? "same",
    nfcUrl: row.nfc_url ?? "",
    sizePreset: preset,
    w: Number(row.width_mm),
    h: Number(row.height_mm),
    orientation: row.orientation === "portrait" ? "portrait" : "landscape",
    doubleSided: row.double_sided,
    templateKey: row.template_key,
    design: isDesign(row.design) ? placePlatformLine(row.design, Number(row.width_mm), Number(row.height_mm), row.double_sided) : fallback,
  };
}

export function rowFromState(s: EditorState, businessId: string, kind: "card" | "template") {
  return {
    business_id: businessId,
    kind,
    name: s.name.trim().slice(0, 120) || "Untitled card",
    source: kind === "card" ? (s.source as unknown as Json) : null,
    qr_url: kind === "card" ? s.qrUrl || null : null,
    nfc_mode: s.nfcMode,
    nfc_url: s.nfcMode === "custom" ? s.nfcUrl.trim() || null : null,
    size_preset: s.sizePreset,
    width_mm: s.w,
    height_mm: s.h,
    orientation: s.orientation,
    double_sided: s.doubleSided,
    template_key: s.templateKey,
    design: s.design as unknown as Json,
  };
}

/** The link that should be written to the NFC chip for this card. */
export function nfcLink(s: Pick<EditorState, "nfcMode" | "nfcUrl" | "qrUrl">): string {
  if (s.nfcMode === "none") return "";
  return s.nfcMode === "custom" ? s.nfcUrl.trim() : s.qrUrl;
}
