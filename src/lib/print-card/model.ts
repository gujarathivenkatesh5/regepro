// Print card model: sizes, design elements, templates and print-safety rules.
// Pure functions only (no DOM) so the rules are unit tested in src/test/print-card.test.ts.
import QRCode from "qrcode";

export const MM_PER_PT = 25.4 / 72;
export const PT_PER_MM = 72 / 25.4;
export const PRINT_DPI = 300;
export const DEFAULT_BLEED_MM = 3;
export const DEFAULT_SAFE_MM = 3;
export const CROP_MARK_MM = 6;

export const CARD_SIZES = [
  { key: "cr80", label: "CR80 standard PVC card", w: 85.6, h: 53.98 },
  { key: "bc90x50", label: "Business card 90 × 50 mm", w: 90, h: 50 },
  { key: "bc90x55", label: "Business card 90 × 55 mm", w: 90, h: 55 },
  { key: "custom", label: "Custom size", w: 85.6, h: 53.98 },
] as const;
export type SizeKey = (typeof CARD_SIZES)[number]["key"];
export type Orientation = "landscape" | "portrait";

export const MIN_CARD_MM = 20;
export const MAX_CARD_MM = 300;

/** Final trim size in mm for a preset + orientation (custom uses the given numbers). */
export function cardDimensions(size: SizeKey, orientation: Orientation, custom?: { w: number; h: number }): { w: number; h: number } {
  const preset = CARD_SIZES.find((s) => s.key === size) ?? CARD_SIZES[0];
  let w = size === "custom" && custom ? custom.w : preset.w;
  let h = size === "custom" && custom ? custom.h : preset.h;
  w = Math.round(clamp(w, MIN_CARD_MM, MAX_CARD_MM) * 100) / 100;
  h = Math.round(clamp(h, MIN_CARD_MM, MAX_CARD_MM) * 100) / 100;
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  return orientation === "landscape" ? { w: long, h: short } : { w: short, h: long };
}

export function customSizeProblem(w: number, h: number): string | null {
  if (!Number.isFinite(w) || !Number.isFinite(h)) return "Enter the width and height in millimetres.";
  if (w < MIN_CARD_MM || h < MIN_CARD_MM) return `Cards must be at least ${MIN_CARD_MM} mm on each side.`;
  if (w > MAX_CARD_MM || h > MAX_CARD_MM) return `Cards can be at most ${MAX_CARD_MM} mm on each side.`;
  return null;
}

/** Pixels for a length in mm at a DPI (300 DPI by default), rounded to whole pixels. */
export function mmToPx(mm: number, dpi = PRINT_DPI): number {
  return Math.round((mm / 25.4) * dpi);
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

export type FontKey = "sans" | "serif" | "mono";
export const FONTS: { key: FontKey; label: string; css: string }[] = [
  { key: "sans", label: "Sans (Helvetica)", css: "Helvetica, Arial, sans-serif" },
  { key: "serif", label: "Serif (Times)", css: "'Times New Roman', Times, Georgia, serif" },
  { key: "mono", label: "Mono (Courier)", css: "'Courier New', Courier, monospace" },
];

export type ElementType = "text" | "qr" | "nfc" | "image" | "shape" | "nfc_zone" | "platform";

export type CardElement = {
  id: string;
  type: ElementType;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  locked?: boolean;
  hidden?: boolean;
  // text / platform
  text?: string;
  font?: FontKey;
  size?: number; // points
  bold?: boolean;
  italic?: boolean;
  color?: string;
  align?: "left" | "center" | "right";
  lineHeight?: number;
  // qr
  qrSource?: "primary" | "secondary";
  qrColor?: string;
  qrBg?: string;
  // image
  src?: string; // "{{logo}}" or a data URL
  // shape
  shape?: "rect" | "ellipse" | "line";
  fill?: string;
  stroke?: string;
  strokeWidth?: number; // mm
  radius?: number; // mm
  /** Decorative shapes may run to the bleed edge; everything else stays inside the safe area. */
  bleed?: boolean;
};

export type SideBackground = { type: "solid" | "gradient"; color: string; color2?: string; direction?: "horizontal" | "vertical" };
export type CardSide = { background: SideBackground; elements: CardElement[] };
export type CardDesign = {
  version: 1;
  front: CardSide;
  back: CardSide;
  /** Optional second QR (back side), e.g. the website. Never replaces the selected QR's link. */
  secondaryUrl?: string;
  cornerRadiusMm: number;
  bleedMm: number;
  safeMm: number;
};

/** Values that fill {{tokens}} in text. Taken from Business Setup and the chosen QR. */
export type CardData = {
  businessName: string;
  staffName: string;
  department: string;
  website: string;
  phone: string;
  email: string;
  address: string;
  instagram: string;
  facebook: string;
  qrLabel: string;
  actionText: string;
  tagline: string;
  logoUrl: string;
  platformLine: string;
};

export const TOKENS: { token: string; label: string; key: keyof CardData }[] = [
  { token: "{{business_name}}", label: "Business name", key: "businessName" },
  { token: "{{staff_name}}", label: "Staff name", key: "staffName" },
  { token: "{{department}}", label: "Department / role", key: "department" },
  { token: "{{action}}", label: "Action text", key: "actionText" },
  { token: "{{website}}", label: "Website", key: "website" },
  { token: "{{phone}}", label: "Phone", key: "phone" },
  { token: "{{email}}", label: "Email", key: "email" },
  { token: "{{address}}", label: "Address", key: "address" },
  { token: "{{instagram}}", label: "Instagram", key: "instagram" },
  { token: "{{facebook}}", label: "Facebook", key: "facebook" },
  { token: "{{tagline}}", label: "Tagline", key: "tagline" },
  { token: "{{qr_label}}", label: "QR name", key: "qrLabel" },
];

export function fillTokens(text: string, data: CardData): string {
  let out = text;
  for (const t of TOKENS) out = out.split(t.token).join(String(data[t.key] ?? ""));
  // Drop lines that became empty because their only content was a missing value.
  return out
    .split("\n")
    .filter((line, i, all) => line.trim() !== "" || all.length === 1)
    .join("\n")
    .trim();
}

// ---------- QR print checks ----------

export const QR_QUIET_MODULES = 4;

/** Module count of the QR for a link, with the error correction used for printing. */
export function qrModules(url: string, level: "M" | "Q" | "H" = "Q"): number {
  return QRCode.create(url, { errorCorrectionLevel: level }).modules.size;
}

/** Smallest dot size printers reliably reproduce; under this phones struggle to read the code. */
export const MIN_MODULE_MM = 0.33;
export const MIN_QR_MM = 15;

/** Problems that would make a printed QR hard to scan; empty when fine. */
export function qrPrintProblems(input: { url: string; sizeMm: number; color: string; bg: string }): string[] {
  const out: string[] = [];
  if (!input.url) return ["This QR has no link yet."];
  const modules = qrModules(input.url) + QR_QUIET_MODULES * 2;
  const moduleMm = input.sizeMm / modules;
  if (input.sizeMm < MIN_QR_MM) out.push(`The QR is ${input.sizeMm.toFixed(1)} mm wide. Make it at least ${MIN_QR_MM} mm so phones can read it.`);
  else if (moduleMm < MIN_MODULE_MM) out.push(`This link makes a dense QR. Make it at least ${Math.ceil(modules * MIN_MODULE_MM)} mm wide for reliable scanning.`);
  if (contrastRatio(input.color, input.bg) < 4) out.push("The QR colour and its background are too similar. Use a dark QR on a light background.");
  if (luminance(input.color) > luminance(input.bg)) out.push("Light QR on a dark background: many phone cameras can't read inverted codes.");
  return out;
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  let h = m[1]!;
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Simple RGB → CMYK (0–1) for CMYK-ready PDF colours. */
export function hexToCmyk(hex: string): [number, number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255) as [number, number, number];
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return [0, 0, 0, 1];
  return [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k];
}

// ---------- links ----------

/** Only secure web links can go on a card's QR or NFC chip. */
export function linkProblem(url: string): string | null {
  const v = url.trim();
  if (!v) return "Enter a link.";
  if (v.length > 2000) return "This link is too long.";
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return "Enter a full link starting with https://";
  }
  if (u.protocol !== "https:") return "Use a secure link starting with https://";
  if (!u.hostname.includes(".")) return "This link has no valid website address.";
  return null;
}

/** NFC chip capacities (NTAG21x user memory) and whether a URL fits as an NDEF URI record. */
export const NFC_CHIPS = [
  { key: "NTAG213", bytes: 144 },
  { key: "NTAG215", bytes: 504 },
  { key: "NTAG216", bytes: 888 },
] as const;

/** Bytes an NDEF URI record needs: "https://" and "https://www." are stored as a 1-byte prefix. */
export function ndefUriBytes(url: string): number {
  const rest = url.startsWith("https://www.") ? url.slice(12) : url.startsWith("https://") ? url.slice(8) : url;
  const payload = 1 + new TextEncoder().encode(rest).length;
  const record = 3 + 1 + payload + (payload > 255 ? 3 : 0); // header, type length, payload length, type "U"
  const tlv = record > 254 ? 4 : 2;
  return record + tlv + 1; // + terminator TLV
}

export function smallestChip(url: string): string | null {
  const need = ndefUriBytes(url);
  return NFC_CHIPS.find((c) => c.bytes >= need)?.key ?? null;
}

// ---------- safe area ----------

/** Keeps content inside the safe area (shrinking it if needed); decorative bleed shapes may reach the bleed edge. */
export function keepInside(el: CardElement, cardW: number, cardH: number, safeMm: number, bleedMm: number): CardElement {
  const minW = el.type === "shape" && el.shape === "line" ? 0.2 : 2;
  if (el.type === "shape" && el.bleed) {
    const w = clamp(el.w, minW, cardW + bleedMm * 2);
    const h = clamp(el.h, el.shape === "line" ? 0 : 2, cardH + bleedMm * 2);
    return { ...el, w, h, x: clamp(el.x, -bleedMm, cardW + bleedMm - w), y: clamp(el.y, -bleedMm, cardH + bleedMm - h) };
  }
  const maxW = cardW - safeMm * 2;
  const maxH = cardH - safeMm * 2;
  let w = clamp(el.w, minW, maxW);
  let h = clamp(el.h, el.type === "shape" && el.shape === "line" ? 0 : 2, maxH);
  if (el.type === "qr" || el.type === "nfc" || el.type === "nfc_zone") {
    const s = Math.min(w, h, maxW, maxH);
    w = s;
    h = s;
  }
  return { ...el, w, h, x: clamp(el.x, safeMm, cardW - safeMm - w), y: clamp(el.y, safeMm, cardH - safeMm - h) };
}

export function outsideSafeArea(el: CardElement, cardW: number, cardH: number, safeMm: number): boolean {
  if (el.type === "shape" && el.bleed) return false;
  const e = 0.01;
  return el.x < safeMm - e || el.y < safeMm - e || el.x + el.w > cardW - safeMm + e || el.y + el.h > cardH - safeMm + e;
}

/** Re-fits every element after the card size or orientation changes, keeping relative positions. */
export function rescaleDesign(design: CardDesign, from: { w: number; h: number }, to: { w: number; h: number }): CardDesign {
  const sx = to.w / from.w;
  const sy = to.h / from.h;
  const s = Math.min(sx, sy);
  const side = (sd: CardSide): CardSide => ({
    ...sd,
    elements: sd.elements.map((el) => {
      const square = el.type === "qr" || el.type === "nfc" || el.type === "nfc_zone";
      const w = square ? el.w * s : el.w * sx;
      const h = square ? el.h * s : el.h * sy;
      const cx = (el.x + el.w / 2) * sx;
      const cy = (el.y + el.h / 2) * sy;
      return keepInside({ ...el, w, h, x: cx - w / 2, y: cy - h / 2, ...(el.size ? { size: Math.max(4, el.size * Math.sqrt(s)) } : {}) }, to.w, to.h, design.safeMm, design.bleedMm);
    }),
  });
  return { ...design, front: side(design.front), back: side(design.back) };
}

// ---------- bulk ----------

export type BulkItem = { key: string; url: string; label: string };

/** Splits a selection into unique cards and duplicates (same printed link), keeping the first of each. */
export function splitDuplicates<T extends BulkItem>(items: T[]): { unique: T[]; duplicates: T[] } {
  const seen = new Set<string>();
  const unique: T[] = [];
  const duplicates: T[] = [];
  for (const it of items) {
    const k = normaliseUrl(it.url);
    if (seen.has(k)) duplicates.push(it);
    else {
      seen.add(k);
      unique.push(it);
    }
  }
  return { unique, duplicates };
}

export function normaliseUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    u.hash = "";
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return url.trim();
  }
}

export function bulkSummary(cards: number, doubleSided: boolean, copies: number) {
  const c = Math.max(1, Math.floor(copies || 1));
  return { designs: cards, sides: doubleSided ? 2 : 1, pages: cards * (doubleSided ? 2 : 1), printQuantity: cards * c };
}

export const BULK_LIMIT = 300;

let seq = 0;
export function newId(prefix = "el") {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}
