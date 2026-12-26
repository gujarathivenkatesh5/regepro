// Ready-made card templates. Every template is laid out in millimetres for the chosen card size,
// keeps content in the safe area and uses {{tokens}} so bulk cards fill in their own names and links.
import { type CardDesign, type CardElement, type CardSide, type FontKey, DEFAULT_BLEED_MM, DEFAULT_SAFE_MM, keepInside, newId, scaleDesign, textRole } from "./model";

export const TEMPLATE_KEYS = [
  "premium_corporate",
  "minimal_white",
  "black_gold",
  "modern_corporate",
  "elegant_business",
  "gradient_modern",
  "google_review",
  "nfc_smart_tap",
  "restaurant_review",
  "retail_business",
  "staff_review",
  "blank",
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

type Style = {
  label: string;
  bg: string;
  bg2?: string;
  text: string;
  muted: string;
  accent: string;
  qr: string;
  qrBg: string;
  font: FontKey;
  decor: "none" | "band" | "corner" | "frame" | "google" | "stripe" | "corporate";
  staff?: boolean;
};

export const TEMPLATE_STYLES: Record<TemplateKey, Style> = {
  premium_corporate: { label: "Premium Corporate Design", bg: "#ffffff", text: "#0f172a", muted: "#475569", accent: "#1e3a8a", qr: "#0f172a", qrBg: "#ffffff", font: "sans", decor: "corporate" },
  minimal_white: { label: "Minimal White", bg: "#ffffff", text: "#111827", muted: "#4b5563", accent: "#111827", qr: "#000000", qrBg: "#ffffff", font: "sans", decor: "none" },
  black_gold: { label: "Premium Black & Gold", bg: "#0b0b0b", text: "#d4af37", muted: "#e9d8a6", accent: "#d4af37", qr: "#000000", qrBg: "#ffffff", font: "serif", decor: "frame" },
  modern_corporate: { label: "Modern Corporate", bg: "#ffffff", text: "#0f172a", muted: "#475569", accent: "#1d4ed8", qr: "#0f172a", qrBg: "#ffffff", font: "sans", decor: "band" },
  elegant_business: { label: "Elegant Business", bg: "#f8f5ef", text: "#3b2f2f", muted: "#6b5b4b", accent: "#7a5f3b", qr: "#2b2121", qrBg: "#ffffff", font: "serif", decor: "stripe" },
  gradient_modern: { label: "Gradient Modern", bg: "#4f46e5", bg2: "#db2777", text: "#ffffff", muted: "#f5f3ff", accent: "#ffffff", qr: "#111827", qrBg: "#ffffff", font: "sans", decor: "none" },
  google_review: { label: "Google Review Style", bg: "#ffffff", text: "#202124", muted: "#5f6368", accent: "#1a73e8", qr: "#202124", qrBg: "#ffffff", font: "sans", decor: "google" },
  nfc_smart_tap: { label: "NFC Smart Tap", bg: "#0f172a", bg2: "#0e7490", text: "#ffffff", muted: "#cbd5e1", accent: "#22d3ee", qr: "#0f172a", qrBg: "#ffffff", font: "sans", decor: "corner" },
  restaurant_review: { label: "Restaurant Review Card", bg: "#7f1d1d", text: "#fff7ed", muted: "#fed7aa", accent: "#fbbf24", qr: "#1c1917", qrBg: "#ffffff", font: "serif", decor: "frame" },
  retail_business: { label: "Retail Business Card", bg: "#ecfdf5", text: "#064e3b", muted: "#047857", accent: "#047857", qr: "#064e3b", qrBg: "#ffffff", font: "sans", decor: "band" },
  blank: { label: "Blank canvas (start from scratch)", bg: "#ffffff", text: "#111827", muted: "#64748b", accent: "#111827", qr: "#000000", qrBg: "#ffffff", font: "sans", decor: "none" },
  staff_review: { label: "Staff Review Card", bg: "#ffffff", text: "#1e293b", muted: "#475569", accent: "#7c3aed", qr: "#1e293b", qrBg: "#ffffff", font: "sans", decor: "corner", staff: true },
};

export const TEMPLATES = TEMPLATE_KEYS.map((key) => ({ key, label: TEMPLATE_STYLES[key].label }));

function text(name: string, t: string, x: number, y: number, w: number, h: number, size: number, s: Style, extra: Partial<CardElement> = {}): CardElement {
  const el: CardElement = { id: newId(), type: "text", name, text: t, x, y, w, h, size, font: s.font, color: s.text, align: "left", bold: false, lineHeight: 1.15, ...extra };
  return { ...el, role: el.role ?? textRole(el), defaultColor: el.color ?? s.text };
}

/** Compact pill emblem combining the neural brain icon and bold "AI" label in the template's accent colour. */
function aiPill(x: number, y: number, w: number, h: number, s: Style): CardElement[] {
  const iconSize = h * 0.78;
  const iconX = x + h * 0.28;
  const iconY = y + (h - iconSize) / 2;
  const textX = iconX + iconSize + h * 0.02;
  const textW = x + w - textX - h * 0.26;
  const fontSize = h * 1.32;
  const sizeMm = fontSize * (25.4 / 72);
  const textY = y + h / 2 - sizeMm * 0.44;
  return [
    { id: newId(), type: "shape", name: "AI badge", shape: "rect", x, y, w, h, fill: "", stroke: s.accent, strokeWidth: 0.32, radius: h / 2 },
    { id: newId(), type: "ai_brain", name: "AI neural brain", x: iconX, y: iconY, w: iconSize, h: iconSize, color: s.accent },
    text("AI label", "AI", textX, textY, Math.max(2, textW), Math.max(2, sizeMm * 1.15), fontSize, s, { color: s.accent, bold: true, align: "center", role: "other" }),
  ];
}

function decor(s: Style, w: number, h: number, bleed: number): CardElement[] {
  const shape = (name: string, x: number, y: number, ew: number, eh: number, fill: string, extra: Partial<CardElement> = {}): CardElement => ({
    id: newId(), type: "shape", name, shape: "rect", x, y, w: ew, h: eh, fill, bleed: true, locked: false, ...extra,
  });
  switch (s.decor) {
    case "band":
      return [shape("Colour band", -bleed, h - 4, w + bleed * 2, 4 + bleed, s.accent)];
    case "corporate":
      return [
        shape("Top executive band", -bleed, -bleed, w + bleed * 2, 3.2 + bleed, s.text),
        shape("Gold accent rule", -bleed, 3.2, w + bleed * 2, 0.85, "#C9A24B"),
        { id: newId(), type: "shape", name: "Corporate border", shape: "rect", x: 1.8, y: 4.9, w: w - 3.6, h: h - 8.2, fill: "", stroke: "#cbd5e1", strokeWidth: 0.28, radius: 1.2, bleed: true },
        shape("Bottom executive band", -bleed, h - 2.2, w + bleed * 2, 2.2 + bleed, s.text),
      ];
    case "stripe":
      return [shape("Side stripe", -bleed, -bleed, 3 + bleed, h + bleed * 2, s.accent)];
    case "corner":
      return [shape("Top band", -bleed, -bleed, w + bleed * 2, 2.5 + bleed, s.accent)];
    case "frame":
      return [{ id: newId(), type: "shape", name: "Frame", shape: "rect", x: 2, y: 2, w: w - 4, h: h - 4, fill: "", stroke: s.accent, strokeWidth: 0.35, radius: 1.5, bleed: true }];
    case "google": {
      const cols = ["#4285f4", "#ea4335", "#fbbc05", "#34a853"];
      const seg = (w + bleed * 2) / 4;
      return cols.map((c, i) => shape(`Google colour ${i + 1}`, -bleed + seg * i, -bleed, seg, 2 + bleed, c));
    }
    default:
      return [];
  }
}

function background(s: Style): CardSide["background"] {
  return s.bg2 ? { type: "gradient", color: s.bg, color2: s.bg2, direction: "horizontal" } : { type: "solid", color: s.bg };
}

/** Layouts are drawn for card sizes; larger designs (posters, banners) get the same layout scaled up evenly. */
const LAYOUT_LONG_SIDE_MM = 95;

/** Builds a template for a design of w × h mm. Portrait and landscape get their own layouts. */
export function buildTemplate(key: TemplateKey, w: number, h: number, opts: { doubleSided: boolean }): CardDesign {
  const k = Math.max(w, h) / LAYOUT_LONG_SIDE_MM;
  if (k > 1.15) {
    const small = buildTemplateAt(key, w / k, h / k, opts);
    const scaled = scaleDesign(small, k);
    return fitAll({ ...scaled, cornerRadiusMm: 0, bleedMm: DEFAULT_BLEED_MM, safeMm: Math.min(DEFAULT_SAFE_MM * k, 25) }, w, h);
  }
  return buildTemplateAt(key, w, h, opts);
}

function buildTemplateAt(key: TemplateKey, w: number, h: number, opts: { doubleSided: boolean }): CardDesign {
  const s = TEMPLATE_STYLES[key] ?? TEMPLATE_STYLES.minimal_white;
  if (key === "blank") {
    const blank: CardDesign = { version: 1, front: { background: background(s), elements: [] }, back: { background: background(s), elements: [] }, cornerRadiusMm: 0, bleedMm: DEFAULT_BLEED_MM, safeMm: DEFAULT_SAFE_MM };
    return placePlatformLine(blank, w, h, opts.doubleSided, s.muted);
  }
  const safe = DEFAULT_SAFE_MM;
  const bleed = DEFAULT_BLEED_MM;
  const portrait = h > w;
  const front: CardElement[] = [...decor(s, w, h, bleed)];
  const back: CardElement[] = [...decor(s, w, h, bleed)];
  const inner = safe + 1;

  if (!portrait) {
    const qr = Math.min(h - inner * 2, w * 0.42);
    const qx = w - inner - qr;
    const qy = (h - qr) / 2;
    const colW = qx - inner - 3;
    front.push(
      { id: newId(), type: "image", name: "Logo", src: "{{logo}}", x: inner, y: inner, w: Math.min(16, colW), h: 10 },
      ...aiPill(Math.max(inner + 17, qx - 3 - 12.8), inner + 2.6, 12.8, 6, s),
      text("Business name", "{{business_name}}", inner, inner + 11, colW, 8, 10, s, { bold: true }),
      ...(s.staff
        ? [text("Staff name", "{{staff_name}}", inner, inner + 19, colW, 6, 8, s, { color: s.accent, bold: true }), text("Department", "{{department}}", inner, inner + 25, colW, 5, 6, s, { color: s.muted })]
        : [text("Tagline", "{{tagline}}", inner, inner + 19, colW, 6, 6, s, { color: s.muted })]),
      text("Instruction", "{{action}}", inner, h - inner - 9, colW, 9, 7.5, s, { bold: true, color: s.accent }),
      { id: newId(), type: "qr", name: "QR code", qrSource: "primary", x: qx, y: qy, w: qr, h: qr, qrColor: s.qr, qrBg: s.qrBg },
      { id: newId(), type: "nfc", name: "NFC tap icon", x: qx - 8, y: h - inner - 7, w: 6, h: 6, color: s.accent },
    );
    const zone = Math.min(25, h - inner * 2 - 6);
    back.push(
      ...aiPill(inner + (zone - 12.8) / 2, inner + 2.6, 12.8, 6, s),
      { id: newId(), type: "nfc_zone", name: "NFC chip location", x: inner, y: (h - zone) / 2, w: zone, h: zone },
      { id: newId(), type: "nfc", name: "NFC tap icon", x: inner + zone / 2 - 5, y: (h - 10) / 2, w: 10, h: 10, color: s.accent },
      text("Tap text", "TAP YOUR PHONE HERE", inner + zone + 4, inner + 2, w - zone - inner * 2 - 4, 6, 7.5, s, { bold: true, color: s.accent }),
      text("Contact details", "{{website}}\n{{phone}}\n{{email}}", inner + zone + 4, inner + 10, w - zone - inner * 2 - 4, 14, 6.5, s, { color: s.muted, lineHeight: 1.35 }),
      text("Social", "{{instagram}}", inner + zone + 4, inner + 25, w - zone - inner * 2 - 4, 5, 6, s, { color: s.muted }),
      text("Brand tagline", "{{business_name}}", inner + zone + 4, h - inner - 12, w - zone - inner * 2 - 4, 5, 7, s, { bold: true }),
    );
  } else {
    const colW = w - inner * 2;
    const qr = Math.min(colW * 0.78, h * 0.42);
    front.push(
      { id: newId(), type: "image", name: "Logo", src: "{{logo}}", x: (w - 14) / 2, y: inner, w: 14, h: 10 },
      ...aiPill(w - inner - 11.8, inner + 2.2, 11.8, 5.4, s),
      text("Business name", "{{business_name}}", inner, inner + 11, colW, 7, 9, s, { bold: true, align: "center" }),
      ...(s.staff ? [text("Staff name", "{{staff_name}}", inner, inner + 18, colW, 5, 7.5, s, { align: "center", color: s.accent, bold: true })] : []),
      { id: newId(), type: "qr", name: "QR code", qrSource: "primary", x: (w - qr) / 2, y: inner + 25, w: qr, h: qr, qrColor: s.qr, qrBg: s.qrBg },
      text("Instruction", "{{action}}", inner, inner + 27 + qr, colW, 8, 7.5, s, { bold: true, align: "center", color: s.accent }),
      { id: newId(), type: "nfc", name: "NFC tap icon", x: (w - 7) / 2, y: h - inner - 8, w: 7, h: 7, color: s.accent },
    );
    const zone = Math.min(25, colW);
    back.push(
      { id: newId(), type: "nfc_zone", name: "NFC chip location", x: (w - zone) / 2, y: inner + 4, w: zone, h: zone },
      { id: newId(), type: "nfc", name: "NFC tap icon", x: (w - 10) / 2, y: inner + 4 + zone / 2 - 5, w: 10, h: 10, color: s.accent },
      text("Tap text", "TAP YOUR PHONE HERE", inner, inner + zone + 7, colW, 6, 7.5, s, { bold: true, align: "center", color: s.accent }),
      text("Contact details", "{{website}}\n{{phone}}\n{{email}}", inner, inner + zone + 15, colW, 14, 6.5, s, { align: "center", color: s.muted, lineHeight: 1.35 }),
      ...aiPill((w - 12.8) / 2, inner + zone + 31.3, 12.8, 6, s),
      text("Brand tagline", "{{business_name}}", inner, h - inner - 13, colW, 5, 7, s, { align: "center", bold: true }),
    );
  }

  const design: CardDesign = {
    version: 1,
    front: { background: background(s), elements: front },
    back: { background: background(s), elements: back },
    cornerRadiusMm: 3.18,
    bleedMm: bleed,
    safeMm: safe,
  };
  return placePlatformLine(fitAll(design, w, h), w, h, opts.doubleSided, s.muted);
}

function fitAll(d: CardDesign, w: number, h: number): CardDesign {
  const fit = (sd: CardSide): CardSide => ({ ...sd, elements: sd.elements.map((e) => keepInside(e, w, h, d.safeMm, d.bleedMm)) });
  return { ...d, front: fit(d.front), back: fit(d.back) };
}

/**
 * The platform line ("Powered by …") is required on printed QR cards: exactly one, on the back when
 * the card is double-sided, otherwise on the front. It can be moved but never hidden or deleted.
 */
export function placePlatformLine(d: CardDesign, w: number, h: number, doubleSided: boolean, color = "#64748b"): CardDesign {
  const existing = [...d.front.elements, ...d.back.elements].find((e) => e.type === "platform");
  const strip = (sd: CardSide): CardSide => ({ ...sd, elements: sd.elements.filter((e) => e.type !== "platform") });
  const front = strip(d.front);
  const back = strip(d.back);
  const el: CardElement = {
    ...(existing ?? { id: newId("platform"), type: "platform", name: "Platform line", x: d.safeMm, y: h - d.safeMm - 3, w: w - d.safeMm * 2, h: 3, size: 4.5, font: "sans", color, defaultColor: color, role: "platform", align: "center" }),
    hidden: false,
  };
  const target = doubleSided ? back : front;
  const placed = keepInside(el, w, h, d.safeMm, d.bleedMm);
  target.elements = [...target.elements, placed];
  return { ...d, front, back };
}
