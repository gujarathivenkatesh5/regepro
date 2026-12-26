// One renderer for the editor preview and every export: a card side as SVG in millimetres.
// PNG/JPG draw this SVG at 300 DPI; the PDF export draws the same layout with vector shapes.
import QRCode from "qrcode";
import { type CardData, type CardDesign, type CardElement, type CardSide, CROP_MARK_MM, FONTS, MM_PER_PT, QR_QUIET_MODULES, fillTokens } from "./model";

export type Measure = (text: string, el: Pick<CardElement, "font" | "bold" | "italic">, sizePt: number) => number; // width in mm
export type ResolvedImage = { dataUrl: string; width: number; height: number };
export type Urls = { primary: string; secondary?: string };

export type RenderMode = {
  bleed: boolean;
  cropMarks: boolean;
  /** Editor-only marks: trim line, safe area, NFC chip zone. Never in exports. */
  guides: boolean;
  rounded: boolean;
};

/** Rough width for tests / server use: average glyph ≈ 0.52 em (0.58 em bold). */
export const approxMeasure: Measure = (t, el, size) => t.length * size * MM_PER_PT * (el.font === "mono" ? 0.6 : el.bold ? 0.58 : 0.52);

export function qrMatrix(url: string) {
  const qr = QRCode.create(url || " ", { errorCorrectionLevel: "Q" });
  const size = qr.modules.size;
  let path = "";
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (qr.modules.get(r, c)) {
        let run = 1;
        while (c + run < size && qr.modules.get(r, c + run)) run++;
        path += `M${c + QR_QUIET_MODULES} ${r + QR_QUIET_MODULES}h${run}v1h-${run}z`;
        c += run;
      } else c++;
    }
  }
  return { size, total: size + QR_QUIET_MODULES * 2, path };
}

/** The contactless "tap" symbol in a 24 × 24 box (stroked). */
export const NFC_ICON_PATH = "M6 9.5a3.5 3.5 0 0 1 0 5M9.5 7a7 7 0 0 1 0 10M13 4.5a10.5 10.5 0 0 1 0 15M16.5 2a14 14 0 0 1 0 20";

/** Neural brain emblem in a 24 × 24 box: sculpted left hemisphere + right neural circuit traces with ring nodes. */
export const AI_BRAIN_PATH =
  // Left hemisphere outer contour (rounded top, temporal curve, lower lobe)
  "M12 4.2a3 3 0 0 0-5.4-.4 3.4 3.4 0 0 0-2.6 4.1 3.7 3.7 0 0 0-.4 5.7 3.4 3.4 0 0 0 2.5 5.4 3 3 0 0 0 5.9.8V4.2Z" +
  // Left internal brain folds (sulci)
  "M9.2 8.2c-1.3.2-2.2 1.1-2.2 2.2M6.2 13.8c1.1-.4 2.1-.2 2.9.6M9.4 17.6c-.8.4-1.7.4-2.5 0" +
  // Right neural circuit traces ending cleanly at open ring node edges
  "M12 6.8h3.4l2.1-1.9" +
  "M12 10.6h6.4" +
  "M12 14.3h3.4l2.1 1.7" +
  "M12 17.9h2.2l1.2 1.8" +
  // Vertical neural bus connecting top & lower traces
  "M15.4 6.8v7.5";
export const AI_BRAIN_NODES: [number, number, number][] = [
  [18.8, 3.8, 1.45],
  [20.0, 10.6, 1.45],
  [18.8, 17.1, 1.45],
  [16.3, 21.0, 1.45],
];
export const AI_BRAIN_DOTS: [number, number, number][] = [
  [15.4, 6.8, 0.95],
  [15.4, 14.3, 0.95],
  [12.0, 10.6, 0.95],
];

export type TextLayout = { lines: string[]; sizePt: number; lineMm: number };

/** Text width including letter spacing (em × font size between letters). */
export function textWidth(t: string, el: CardElement, sizePt: number, measure: Measure): number {
  const extra = (el.letterSpacing ?? 0) * sizePt * MM_PER_PT * Math.max(0, [...t].length - 1);
  return measure(t, el, sizePt) + extra;
}

/** Wraps text to the element width and shrinks it (to 4 pt) until it fits the box height. */
export function layoutText(raw: string, el: CardElement, measure: Measure): TextLayout {
  const lh = el.lineHeight ?? 1.15;
  let size = el.size ?? 8;
  const paragraphs = raw.split("\n");
  for (;;) {
    const lines: string[] = [];
    for (const p of paragraphs) {
      const words = p.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push("");
        continue;
      }
      let cur = "";
      for (const word of words) {
        const next = cur ? `${cur} ${word}` : word;
        if (textWidth(next, el, size, measure) <= el.w || !cur) cur = next;
        else {
          lines.push(cur);
          cur = word;
        }
      }
      lines.push(cur);
    }
    const sizeMm = size * MM_PER_PT;
    const height = sizeMm + (lines.length - 1) * sizeMm * lh;
    const widest = Math.max(0, ...lines.map((l) => textWidth(l, el, size, measure)));
    if ((height <= el.h + 0.01 && widest <= el.w + 0.01) || size <= 4) return { lines, sizePt: size, lineMm: sizeMm * lh };
    size = Math.max(4, Math.round((size - 0.25) * 100) / 100);
  }
}

export function resolvedText(el: CardElement, data: CardData): string {
  if (el.type === "platform") return data.platformLine;
  return fillTokens(el.text ?? "", data);
}

export function imageSrc(el: CardElement, data: CardData): string {
  return el.src === "{{logo}}" || el.src === "{{business_logo}}" ? data.logoUrl : el.src ?? "";
}

export function elementUrl(el: CardElement, urls: Urls): string {
  return el.qrSource === "secondary" ? urls.secondary ?? "" : urls.primary;
}

function esc(v: string) {
  return v.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[ch]!);
}

function fontCss(el: CardElement) {
  return (FONTS.find((f) => f.key === el.font) ?? FONTS[0]!).css;
}

export function textBaselines(layout: TextLayout, el: CardElement) {
  const sizeMm = layout.sizePt * MM_PER_PT;
  // Button text sits in the middle of its button.
  const top = el.bgColor ? el.y + Math.max(0, (el.h - (sizeMm + (layout.lines.length - 1) * layout.lineMm)) / 2) : el.y;
  return layout.lines.map((_, i) => top + sizeMm * 0.8 + i * layout.lineMm);
}

type ElCtx = { data: CardData; urls: Urls; images: Record<string, ResolvedImage>; measure: Measure; guides: boolean };

/** Rotation (around the centre) and opacity applied the same way for every element type. */
export function elementTransform(el: CardElement): { rotate: number; opacity: number } {
  const rotate = Number.isFinite(el.rotation) ? ((el.rotation! % 360) + 360) % 360 : 0;
  const opacity = el.opacity === undefined || !Number.isFinite(el.opacity) ? 1 : Math.min(1, Math.max(0, el.opacity));
  return { rotate, opacity };
}

export function renderElementSvg(el: CardElement, ctx: ElCtx): string {
  const inner = renderElementBody(el, ctx);
  if (!inner) return "";
  const { rotate, opacity } = elementTransform(el);
  if (!rotate && opacity === 1) return inner;
  const attrs = `${rotate ? ` transform="rotate(${rotate} ${el.x + el.w / 2} ${el.y + el.h / 2})"` : ""}${opacity !== 1 ? ` opacity="${opacity}"` : ""}`;
  return `<g${attrs}>${inner}</g>`;
}

function renderElementBody(el: CardElement, ctx: ElCtx): string {
  if (el.hidden) return "";
  switch (el.type) {
    case "shape": {
      const fill = el.fill ? esc(el.fill) : "none";
      const stroke = el.stroke ? ` stroke="${esc(el.stroke)}" stroke-width="${el.strokeWidth ?? 0.3}"` : "";
      if (el.shape === "ellipse") return `<ellipse cx="${el.x + el.w / 2}" cy="${el.y + el.h / 2}" rx="${el.w / 2}" ry="${el.h / 2}" fill="${fill}"${stroke}/>`;
      if (el.shape === "line") return `<line x1="${el.x}" y1="${el.y}" x2="${el.x + el.w}" y2="${el.y + el.h}" stroke="${esc(el.stroke || el.fill || "#000")}" stroke-width="${el.strokeWidth ?? 0.3}"/>`;
      return `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${el.radius ?? 0}" fill="${fill}"${stroke}/>`;
    }
    case "qr": {
      const url = elementUrl(el, ctx.urls);
      if (!url) return ctx.guides ? `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" fill="#f1f5f9" stroke="#94a3b8" stroke-dasharray="1 1" stroke-width="0.2"/>` : "";
      const m = qrMatrix(url);
      const unit = el.w / m.total;
      return `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.w}" fill="${esc(el.qrBg || "#ffffff")}"/><g transform="translate(${el.x} ${el.y}) scale(${unit})" shape-rendering="crispEdges"><path d="${m.path}" fill="${esc(el.qrColor || "#000000")}"/></g>`;
    }
    case "nfc": {
      const s = el.w / 24;
      return `<g transform="translate(${el.x} ${el.y}) scale(${s})"><path d="${NFC_ICON_PATH}" fill="none" stroke="${esc(el.color || "#000")}" stroke-width="2" stroke-linecap="round"/></g>`;
    }
    case "ai_brain": {
      const s = el.w / 24;
      const col = esc(el.color || "#000");
      const rings = AI_BRAIN_NODES.map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${col}" stroke-width="1.35"/>`).join("");
      const dots = AI_BRAIN_DOTS.map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"/>`).join("");
      return `<g transform="translate(${el.x} ${el.y}) scale(${s})"><path d="${AI_BRAIN_PATH}" fill="none" stroke="${col}" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>${rings}${dots}</g>`;
    }
    case "nfc_zone": {
      if (!ctx.guides) return "";
      return `<g><circle cx="${el.x + el.w / 2}" cy="${el.y + el.h / 2}" r="${el.w / 2}" fill="rgba(14,165,233,0.08)" stroke="#0ea5e9" stroke-width="0.25" stroke-dasharray="1 0.8"/><text x="${el.x + el.w / 2}" y="${el.y + el.h + 2.4}" font-family="Helvetica, Arial, sans-serif" font-size="1.8" fill="#0369a1" text-anchor="middle">NFC chip here (not printed)</text></g>`;
    }
    case "image": {
      const src = imageSrc(el, ctx.data);
      const img = src ? ctx.images[src] : undefined;
      if (!img) return ctx.guides && !src ? `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" fill="none" stroke="#cbd5e1" stroke-dasharray="1 1" stroke-width="0.2"/>` : "";
      return `<image href="${esc(img.dataUrl)}" x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" preserveAspectRatio="xMidYMid meet"/>`;
    }
    case "text":
    case "platform": {
      const t = resolvedText(el, ctx.data);
      const button = el.type === "text" && el.bgColor ? `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${Math.min(el.radius ?? 1.5, el.w / 2, el.h / 2)}" fill="${esc(el.bgColor)}"/>` : "";
      if (!t) return button;
      const lay = layoutText(t, el, ctx.measure);
      const anchor = el.align === "center" ? "middle" : el.align === "right" ? "end" : "start";
      const x = el.align === "center" ? el.x + el.w / 2 : el.align === "right" ? el.x + el.w : el.x;
      const sizeMm = lay.sizePt * MM_PER_PT;
      const base = textBaselines(lay, el);
      const spans = (dx: number, dy: number) => lay.lines.map((l, i) => `<tspan x="${x + dx}" y="${base[i]! + dy}">${esc(l)}</tspan>`).join("");
      const spacing = el.letterSpacing ? ` letter-spacing="${el.letterSpacing * sizeMm}"` : "";
      const deco = el.underline ? ` text-decoration="underline"` : "";
      const attrs = (fill: string) => `font-family="${esc(fontCss(el))}" font-size="${sizeMm}" font-weight="${el.bold ? 700 : 400}" font-style="${el.italic ? "italic" : "normal"}" fill="${esc(fill)}" text-anchor="${anchor}"${spacing}${deco} xml:space="preserve"`;
      const off = shadowOffset(sizeMm);
      const shadow = el.shadowColor ? `<text ${attrs(el.shadowColor)} opacity="0.45">${spans(off, off)}</text>` : "";
      return `${button}${shadow}<text ${attrs(el.color || "#000")}>${spans(0, 0)}</text>`;
    }
  }
}

/** Shadow offset for text of a given size (mm). */
export function shadowOffset(sizeMm: number) {
  return Math.max(0.15, sizeMm * 0.06);
}

export function pageBox(w: number, h: number, design: CardDesign, mode: Pick<RenderMode, "bleed" | "cropMarks">) {
  const b = mode.bleed || mode.cropMarks ? design.bleedMm : 0;
  const m = mode.cropMarks ? CROP_MARK_MM : 0;
  return { x: -(b + m), y: -(b + m), w: w + (b + m) * 2, h: h + (b + m) * 2, bleed: b, marks: m };
}

/** Crop marks: short lines at each trim corner, kept outside the bleed. */
export function cropMarkLines(w: number, h: number, bleed: number): [number, number, number, number][] {
  const gap = bleed + 1;
  const len = CROP_MARK_MM - 1;
  const out: [number, number, number, number][] = [];
  for (const x of [0, w]) {
    out.push([x, -gap, x, -gap - len], [x, h + gap, x, h + gap + len]);
  }
  for (const y of [0, h]) {
    out.push([-gap, y, -gap - len, y], [w + gap, y, w + gap + len, y]);
  }
  return out;
}

export function renderSideSvg(input: {
  design: CardDesign;
  side: CardSide;
  w: number;
  h: number;
  data: CardData;
  urls: Urls;
  images: Record<string, ResolvedImage>;
  measure: Measure;
  mode: RenderMode;
  pxWidth?: number;
}): string {
  const { design, side, w, h, mode } = input;
  const box = pageBox(w, h, design, mode);
  const b = box.bleed;
  const bg = side.background;
  const grad =
    bg.type === "gradient"
      ? `<linearGradient id="bg" x1="0" y1="0" x2="${bg.direction === "vertical" ? 0 : 1}" y2="${bg.direction === "vertical" ? 1 : 0}"><stop offset="0" stop-color="${esc(bg.color)}"/><stop offset="1" stop-color="${esc(bg.color2 || bg.color)}"/></linearGradient>`
      : "";
  const clipR = mode.rounded ? design.cornerRadiusMm : 0;
  const clip = mode.rounded ? `<clipPath id="cut"><rect x="0" y="0" width="${w}" height="${h}" rx="${clipR}"/></clipPath>` : `<clipPath id="cut"><rect x="${-b}" y="${-b}" width="${w + b * 2}" height="${h + b * 2}"/></clipPath>`;
  const ctx = { data: input.data, urls: input.urls, images: input.images, measure: input.measure, guides: mode.guides };
  const body = side.elements.map((el) => renderElementSvg(el, ctx)).join("");
  const g = Math.max(1, Math.max(w, h) / 90); // guide lines stay visible on large formats
  const guides = mode.guides
    ? `<rect x="0" y="0" width="${w}" height="${h}" rx="${design.cornerRadiusMm}" fill="none" stroke="#ef4444" stroke-width="${0.2 * g}"/>` +
      `<rect x="${design.safeMm}" y="${design.safeMm}" width="${w - design.safeMm * 2}" height="${h - design.safeMm * 2}" fill="none" stroke="#22c55e" stroke-width="${0.15 * g}" stroke-dasharray="${0.8 * g} ${0.6 * g}"/>`
    : "";
  const marks = mode.cropMarks ? cropMarkLines(w, h, b).map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="0.1"/>`).join("") : "";
  const pxW = input.pxWidth ?? Math.round(box.w * 10);
  const pxH = Math.round((pxW * box.h) / box.w);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" width="${pxW}" height="${pxH}">`,
    `<defs>${grad}${clip}</defs>`,
    mode.cropMarks ? `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="#ffffff"/>` : "",
    `<g clip-path="url(#cut)">`,
    bg.type === "none" ? "" : `<rect x="${-b}" y="${-b}" width="${w + b * 2}" height="${h + b * 2}" fill="${bg.type === "gradient" ? "url(#bg)" : esc(bg.color)}"/>`,
    body,
    `</g>`,
    guides,
    marks,
    `</svg>`,
  ].join("");
}
