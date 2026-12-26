// Print card model: sizes, design elements, templates and print-safety rules.
// Pure functions only (no DOM) so the rules are unit tested in src/test/print-card.test.ts.
import QRCode from "qrcode";
import { MAX_DESIGN_MM, MIN_DESIGN_MM, dimensionProblem } from "./units";

export const MM_PER_PT = 25.4 / 72;
export const PT_PER_MM = 72 / 25.4;
export const PRINT_DPI = 300;
export const DEFAULT_BLEED_MM = 3;
export const DEFAULT_SAFE_MM = 3;
export const CROP_MARK_MM = 6;

/** Built-in size presets. Each keeps the unit it is normally specified in, so it shows as entered. */
export const CARD_SIZES = [
  { key: "cr80", label: "NFC / PVC card (CR80) 85.60 × 53.98 mm", w: 85.6, h: 53.98, unit: "mm", group: "Cards" },
  { key: "bc90x50", label: "Business card 90 × 50 mm", w: 90, h: 50, unit: "mm", group: "Cards" },
  { key: "bc90x55", label: "Visiting card 90 × 55 mm", w: 90, h: 55, unit: "mm", group: "Cards" },
  { key: "card100x150", label: "Card 100 × 150 mm", w: 100, h: 150, unit: "mm", group: "Cards" },
  { key: "card3x5in", label: "Card 3 × 5 in", w: 76.2, h: 127, unit: "in", group: "Cards" },
  { key: "a6", label: "A6 105 × 148 mm", w: 105, h: 148, unit: "mm", group: "Paper" },
  { key: "a5", label: "A5 148 × 210 mm", w: 148, h: 210, unit: "mm", group: "Paper" },
  { key: "a4", label: "A4 210 × 297 mm", w: 210, h: 297, unit: "mm", group: "Paper" },
  { key: "a3", label: "A3 297 × 420 mm", w: 297, h: 420, unit: "mm", group: "Paper" },
  { key: "a2", label: "A2 420 × 594 mm", w: 420, h: 594, unit: "mm", group: "Paper" },
  { key: "a1", label: "A1 594 × 841 mm", w: 594, h: 841, unit: "mm", group: "Paper" },
  { key: "a0", label: "A0 841 × 1189 mm", w: 841, h: 1189, unit: "mm", group: "Paper" },
  { key: "label2x3in", label: "Small label 2 × 3 in", w: 50.8, h: 76.2, unit: "in", group: "Labels" },
  { key: "poster12x18in", label: "Poster 12 × 18 in", w: 304.8, h: 457.2, unit: "in", group: "Large format" },
  { key: "banner2x6ft", label: "Banner 2 × 6 ft (24 × 72 in)", w: 609.6, h: 1828.8, unit: "in", group: "Large format" },
  { key: "custom", label: "Custom size", w: 85.6, h: 53.98, unit: "mm", group: "Custom" },
] as const;
export type SizeKey = string;
export type Orientation = "landscape" | "portrait";

/** @deprecated kept for older callers; designs may be 5 mm – 6 m (see units.ts). */
export const MIN_CARD_MM = MIN_DESIGN_MM;
export const MAX_CARD_MM = MAX_DESIGN_MM;

export function sizePreset(key: string) {
  return CARD_SIZES.find((s) => s.key === key);
}

/** Final trim size in mm for a preset + orientation (custom uses the given numbers exactly). */
export function cardDimensions(size: SizeKey, orientation: Orientation, custom?: { w: number; h: number }): { w: number; h: number } {
  const preset = sizePreset(size);
  const w = !preset || size === "custom" ? custom?.w ?? CARD_SIZES[0].w : preset.w;
  const h = !preset || size === "custom" ? custom?.h ?? CARD_SIZES[0].h : preset.h;
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  return orientation === "landscape" ? { w: long, h: short } : { w: short, h: long };
}

/** Millimetre size check (any unit: use dimensionProblem from units.ts). */
export function customSizeProblem(w: number, h: number): string | null {
  return dimensionProblem(w, h, "mm");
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

export type ElementType = "text" | "qr" | "nfc" | "ai_brain" | "image" | "shape" | "nfc_zone" | "platform";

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
  // text colour customisation
  /** What the text is for (heading, staff name, CTA…), used by the Text colours panel. */
  role?: TextRole;
  /** The template's colour for this text, used by "Reset to default". */
  defaultColor?: string;
  /** Button background behind the text (button / CTA elements only). Independent of the text colour. */
  bgColor?: string;
  /** Clockwise rotation in degrees around the element's centre. */
  rotation?: number;
  /** 0–1; 1 (or missing) is fully opaque. */
  opacity?: number;
  underline?: boolean;
  /** Extra space between letters, in em (0.1 = 10% of the font size). */
  letterSpacing?: number;
  /** Soft shadow colour behind text; missing = no shadow. */
  shadowColor?: string;
};

/** "none" = transparent (PNG/SVG keep transparency; JPG and PDF print on white paper). */
export type SideBackground = { type: "solid" | "gradient" | "none"; color: string; color2?: string; direction?: "horizontal" | "vertical" };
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
  /** Business-written values for {{custom_heading}} / {{custom_description}}. */
  custom?: { heading?: string; description?: string };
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
  /** The printed QR's link without https:// ({{review_url}}). */
  reviewUrl?: string;
  customHeading?: string;
  customDescription?: string;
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
  { token: "{{review_url}}", label: "QR link (short)", key: "reviewUrl" },
  { token: "{{custom_heading}}", label: "Custom heading", key: "customHeading" },
  { token: "{{custom_description}}", label: "Custom description", key: "customDescription" },
];

/** Other names accepted for the same values (used by official templates). */
const TOKEN_ALIASES: Record<string, keyof CardData> = {
  business_phone: "phone",
  business_website: "website",
  department_name: "department",
  business_address: "address",
};

/** Every placeholder a design may use. Mirrored by public.qr_template_problems() in the database. */
export const ALLOWED_TOKEN_KEYS = [
  ...TOKENS.map((t) => t.token.slice(2, -2)),
  ...Object.keys(TOKEN_ALIASES),
  "logo",
  "business_logo",
  "qr_code",
] as const;

/** Matches {{key}} and {{key|fallback text}}. */
const TOKEN_RE = /\{\{\s*([A-Za-z0-9_]*)\s*(?:\|([^{}]*))?\}\}/g;

function tokenValue(key: string, data: CardData): string {
  const k = key.toLowerCase();
  const field = TOKENS.find((t) => t.token === `{{${k}}}`)?.key ?? TOKEN_ALIASES[k];
  return field ? String(data[field] ?? "").trim() : "";
}

/** Fills placeholders; a missing value uses the fallback after "|", and unknown placeholders are never shown. */
export function fillTokens(text: string, data: CardData): string {
  const out = text.replace(TOKEN_RE, (_m, key: string, fallback?: string) => tokenValue(key, data) || (fallback ?? "").trim());
  // Drop lines that became empty because their only content was a missing value.
  return out
    .replace(/\{\{|\}\}/g, "")
    .split("\n")
    .filter((line, i, all) => line.trim() !== "" || all.length === 1)
    .join("\n")
    .trim();
}

/** Placeholders a template uses whose value is empty for this data and that have no fallback. */
export function missingValues(design: CardDesign, data: CardData, doubleSided: boolean): string[] {
  const out = new Set<string>();
  for (const sd of doubleSided ? [design.front, design.back] : [design.front]) {
    for (const el of sd.elements) {
      if (el.hidden || el.type !== "text" || !el.text) continue;
      for (const m of el.text.matchAll(TOKEN_RE)) {
        const key = (m[1] ?? "").toLowerCase();
        if (key === "qr_code" || m[2]?.trim()) continue;
        if ((ALLOWED_TOKEN_KEYS as readonly string[]).includes(key) && !tokenValue(key, data)) out.add(`{{${key}}}`);
      }
    }
    for (const el of sd.elements) if (!el.hidden && el.type === "image" && (el.src === "{{logo}}" || el.src === "{{business_logo}}") && !data.logoUrl) out.add("{{business_logo}}");
  }
  return [...out];
}

// ---------- text roles & colours ----------

export const TEXT_ROLES = [
  { key: "heading", label: "Main heading" },
  { key: "business_name", label: "Business name" },
  { key: "staff_name", label: "Staff name" },
  { key: "department", label: "Department name" },
  { key: "subtitle", label: "Subtitle" },
  { key: "description", label: "Description" },
  { key: "instructions", label: "Instructions" },
  { key: "cta", label: "CTA text" },
  { key: "button", label: "Button text" },
  { key: "footer", label: "Footer text" },
  { key: "contact", label: "Contact information" },
  { key: "label", label: "Custom label" },
  { key: "other", label: "Additional text" },
  { key: "platform", label: "Platform line (required)" },
] as const;
export type TextRole = (typeof TEXT_ROLES)[number]["key"];

export function roleLabel(r: TextRole | undefined) {
  return TEXT_ROLES.find((x) => x.key === r)?.label ?? "Additional text";
}

/** Role of a text element; older saved designs have none, so it is worked out from the layer name or text. */
export function textRole(el: CardElement): TextRole {
  if (el.type === "platform") return "platform";
  if (el.role) return el.role;
  if (el.bgColor) return "button";
  const n = `${el.name} ${el.text ?? ""}`.toLowerCase();
  if (n.includes("staff")) return "staff_name";
  if (n.includes("department")) return "department";
  if (n.includes("brand tagline") || n.includes("footer")) return "footer";
  if (n.includes("business name") || n.includes("{{business_name}}")) return "business_name";
  if (n.includes("tagline") || n.includes("subtitle")) return "subtitle";
  if (n.includes("instruction") || n.includes("{{action}}")) return "instructions";
  if (n.includes("tap text") || n.includes("cta")) return "cta";
  if (n.includes("contact") || n.includes("social") || n.includes("{{phone}}") || n.includes("{{website}}")) return "contact";
  if (n.includes("heading")) return "heading";
  if (n.includes("description")) return "description";
  return "other";
}

/** Gives every text element of an older saved design a role and a reset colour (its current colour). */
export function withTextMeta(design: CardDesign): CardDesign {
  const side = (sd: CardSide): CardSide => ({
    ...sd,
    elements: sd.elements.map((el) =>
      el.type === "text" || el.type === "platform"
        ? { ...el, role: el.role ?? textRole(el), defaultColor: el.defaultColor ?? el.color ?? "#000000" }
        : el,
    ),
  });
  return { ...design, front: side(design.front), back: side(design.back) };
}

/** "#abc" / "abc" / "#AABBCC" → "#aabbcc"; null when not a colour. */
export function normaliseHex(v: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
  if (!m) return null;
  let h = m[1]!.toLowerCase();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return `#${h}`;
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.round(clamp(Number.isFinite(v) ? v : 0, 0, 255)).toString(16).padStart(2, "0")).join("")}`;
}

/** Colours already used in a design (text, shapes, backgrounds, QR), most used first — "brand & design colours". */
export function designColours(design: CardDesign): string[] {
  const count = new Map<string, number>();
  const add = (c?: string) => {
    const h = c ? normaliseHex(c) : null;
    if (h) count.set(h, (count.get(h) ?? 0) + 1);
  };
  for (const sd of [design.front, design.back]) {
    add(sd.background.color);
    if (sd.background.type === "gradient") add(sd.background.color2);
    for (const el of sd.elements) [el.color, el.fill, el.stroke, el.bgColor, el.qrColor].forEach(add);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 12);
}

function mixHex(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
}

/** The colour printed behind the middle of a text element: its button, the shape or QR below it, else the card background. */
export function backgroundBehind(side: CardSide, el: CardElement, cardW: number, cardH: number): string {
  if (el.bgColor) return el.bgColor;
  const cx = el.x + el.w / 2;
  const cy = el.y + el.h / 2;
  const idx = side.elements.findIndex((e) => e.id === el.id);
  const below = idx < 0 ? side.elements : side.elements.slice(0, idx);
  for (let i = below.length - 1; i >= 0; i--) {
    const e = below[i]!;
    if (e.hidden) continue;
    const inside = cx >= e.x && cx <= e.x + e.w && cy >= e.y && cy <= e.y + e.h;
    if (!inside) continue;
    if (e.type === "shape" && e.fill && e.shape !== "line") return e.fill;
    if (e.type === "qr") return e.qrBg || "#ffffff";
    if (e.type === "text" && e.bgColor) return e.bgColor;
  }
  const bg = side.background;
  if (bg.type === "none") return "#ffffff";
  if (bg.type !== "gradient" || !bg.color2) return bg.color;
  const t = bg.direction === "vertical" ? cy / cardH : cx / cardW;
  return mixHex(bg.color, bg.color2, clamp(t, 0, 1));
}

/** WCAG minimum: 4.5:1 for normal text, 3:1 for large text (14 pt+, or 11 pt+ bold). */
export function minTextContrast(el: Pick<CardElement, "size" | "bold">): number {
  const size = el.size ?? 8;
  return size >= 14 || (el.bold && size >= 11) ? 3 : 4.5;
}

export type ContrastIssue = { side: "front" | "back"; id: string; name: string; ratio: number; needed: number };

/** Text that is hard to read against what is behind it. */
export function textContrastIssues(design: CardDesign, cardW: number, cardH: number, doubleSided: boolean): ContrastIssue[] {
  const out: ContrastIssue[] = [];
  for (const sk of doubleSided ? (["front", "back"] as const) : (["front"] as const)) {
    const side = design[sk];
    for (const el of side.elements) {
      if (el.hidden || (el.type !== "text" && el.type !== "platform")) continue;
      const ratio = contrastRatio(el.color || "#000000", backgroundBehind(side, el, cardW, cardH));
      const needed = minTextContrast(el);
      if (ratio < needed) out.push({ side: sk, id: el.id, name: el.name, ratio: Math.round(ratio * 10) / 10, needed });
    }
  }
  return out;
}

/** Reasons an official template cannot be published. Mirrored by public.qr_template_problems() in the database. */
export function templatePublishProblems(design: CardDesign, doubleSided: boolean): string[] {
  const out: string[] = [];
  let hasQr = false;
  const sides = doubleSided ? (["front", "back"] as const) : (["front"] as const);
  for (const sk of sides) {
    const title = sk === "front" ? "Front" : "Back";
    for (const el of design[sk].elements) {
      if (el.hidden) continue;
      if (el.type === "text") {
        const t = el.text ?? "";
        for (const m of t.matchAll(TOKEN_RE)) {
          if (!(ALLOWED_TOKEN_KEYS as readonly string[]).includes((m[1] ?? "").toLowerCase())) out.push(`${title}: "${el.name}" uses an unknown placeholder {{${m[1]}}}.`);
        }
        if (/\{\{|\}\}/.test(t.replace(TOKEN_RE, ""))) out.push(`${title}: "${el.name}" has an incomplete placeholder.`);
      } else if (el.type === "image") {
        if ((el.src ?? "").startsWith("{{") && el.src !== "{{logo}}" && el.src !== "{{business_logo}}") out.push(`${title}: image "${el.name}" uses an unknown placeholder.`);
      } else if (el.type === "qr") {
        if (el.qrSource !== "secondary") hasQr = true;
        if (el.w < MIN_QR_MM) out.push(`${title}: QR "${el.name}" is smaller than ${MIN_QR_MM} mm.`);
        const c = el.qrColor || "#000000";
        const b = el.qrBg || "#ffffff";
        if (!normaliseHex(c) || !normaliseHex(b)) out.push(`${title}: QR "${el.name}" has an invalid colour.`);
        else if (contrastRatio(c, b) < 4) out.push(`${title}: QR "${el.name}" colour and background are too similar.`);
        else if (luminance(c) > luminance(b)) out.push(`${title}: QR "${el.name}" is light on dark, which many phones cannot read.`);
      }
    }
  }
  void hasQr; // a QR is optional (letterheads, packaging); QRs that are present must be readable
  return out;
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
  if (el.type === "qr" || el.type === "nfc" || el.type === "ai_brain" || el.type === "nfc_zone") {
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
      const square = el.type === "qr" || el.type === "nfc" || el.type === "ai_brain" || el.type === "nfc_zone";
      const w = square ? el.w * s : el.w * sx;
      const h = square ? el.h * s : el.h * sy;
      const cx = (el.x + el.w / 2) * sx;
      const cy = (el.y + el.h / 2) * sy;
      return keepInside({ ...el, w, h, x: cx - w / 2, y: cy - h / 2, ...(el.size ? { size: Math.max(4, el.size * Math.sqrt(s)) } : {}), ...(el.strokeWidth ? { strokeWidth: el.strokeWidth * s } : {}), ...(el.radius ? { radius: el.radius * s } : {}) }, to.w, to.h, design.safeMm, design.bleedMm);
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

/** Scales every position, size, font and line by k (used to lay card templates out on large formats). */
export function scaleDesign(design: CardDesign, k: number): CardDesign {
  const side = (sd: CardSide): CardSide => ({
    ...sd,
    elements: sd.elements.map((el) => ({
      ...el, x: el.x * k, y: el.y * k, w: el.w * k, h: el.h * k,
      ...(el.size ? { size: el.size * k } : {}),
      ...(el.strokeWidth ? { strokeWidth: el.strokeWidth * k } : {}),
      ...(el.radius ? { radius: el.radius * k } : {}),
    })),
  });
  return { ...design, front: side(design.front), back: side(design.back), cornerRadiusMm: design.cornerRadiusMm * k };
}

/** Largest font size the editor accepts (pt); big enough for banners. */
export const MAX_FONT_PT = 2000;

export { MIN_DESIGN_MM, MAX_DESIGN_MM };
