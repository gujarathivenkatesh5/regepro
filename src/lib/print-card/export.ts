// Browser-only exports for print cards: 300 DPI PNG/JPG, SVG, vector PDF (exact mm, optional bleed,
// crop marks and CMYK colours), ZIP bundles, and a QR scan check that decodes the rendered artwork.
import { LineCapStyle, PDFDocument, StandardFonts, cmyk, concatTransformationMatrix, popGraphicsState, pushGraphicsState, rgb, setGraphicsState, type PDFFont, type PDFPage, type Color } from "pdf-lib";
import jsQR from "jsqr";
import { type CardData, type CardDesign, type CardElement, type CardSide, FONTS, MM_PER_PT, PRINT_DPI, PT_PER_MM, hexToCmyk, hexToRgb, mmToPx, normaliseUrl } from "./model";
import { type Measure, type ResolvedImage, type Urls, AI_BRAIN_DOTS, AI_BRAIN_NODES, AI_BRAIN_PATH, NFC_ICON_PATH, cropMarkLines, elementTransform, elementUrl, imageSrc, layoutText, pageBox, qrMatrix, renderElementSvg, renderSideSvg, resolvedText, shadowOffset, textBaselines } from "./svg";
import { assetUrl, isAssetSrc } from "./assets";
import { rasterDpi } from "./units";

export type PrintCard = {
  name: string;
  design: CardDesign;
  w: number;
  h: number;
  doubleSided: boolean;
  data: CardData;
  urls: Urls;
  /** Print resolution for PNG/JPG (300 by default); very large designs are lowered automatically. */
  dpi?: number;
};

// ---------- text measuring (matches the SVG font stacks) ----------

let measureCtx: CanvasRenderingContext2D | null = null;
export const browserMeasure: Measure = (t, el, sizePt) => {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  if (!measureCtx) return t.length * sizePt * MM_PER_PT * 0.55;
  const css = (FONTS.find((f) => f.key === el.font) ?? FONTS[0]!).css;
  measureCtx.font = `${el.italic ? "italic " : ""}${el.bold ? 700 : 400} 100px ${css}`;
  return (measureCtx.measureText(t).width / 100) * sizePt * MM_PER_PT;
};

// ---------- images ----------

const imageCache = new Map<string, Promise<ResolvedImage | null>>();

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = src;
  });
}

/** Turns a logo/data URL or https image into a PNG data URL the SVG, canvas and PDF can all use. */
export function resolveImage(src: string): Promise<ResolvedImage | null> {
  if (!src) return Promise.resolve(null);
  let p = imageCache.get(src);
  if (!p) {
    p = (async () => {
      try {
        const real = isAssetSrc(src) ? await assetUrl(src) : src;
        if (!real) return null;
        const img = await loadImg(real);
        const max = 2400;
        const scale = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round((img.naturalWidth || 300) * scale));
        c.height = Math.max(1, Math.round((img.naturalHeight || 300) * scale));
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        return { dataUrl: c.toDataURL("image/png"), width: c.width, height: c.height };
      } catch {
        return null; // blocked or broken image: the card is still produced without it
      }
    })();
    imageCache.set(src, p);
  }
  return p;
}

export async function resolveCardImages(card: Pick<PrintCard, "design" | "data">): Promise<Record<string, ResolvedImage>> {
  const srcs = new Set<string>();
  for (const sd of [card.design.front, card.design.back]) for (const el of sd.elements) if (el.type === "image" && !el.hidden) srcs.add(imageSrc(el, card.data));
  const out: Record<string, ResolvedImage> = {};
  await Promise.all([...srcs].map(async (s) => {
    const r = await resolveImage(s);
    if (r) out[s] = r;
  }));
  return out;
}

/** Resizes an uploaded image file to a PNG/JPEG data URL small enough to save with the design. */
export async function fileToDataUrl(file: File, max = 900): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return file.type === "image/jpeg" ? c.toDataURL("image/jpeg", 0.9) : c.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- raster ----------

export type SideKey = "front" | "back";
export type ExportOpts = { bleed: boolean; cropMarks: boolean };

export function sideOf(card: PrintCard, side: SideKey): CardSide {
  return side === "front" ? card.design.front : card.design.back;
}

export function cardSvg(card: PrintCard, side: SideKey, images: Record<string, ResolvedImage>, opts: ExportOpts, pxWidth?: number): string {
  return renderSideSvg({
    design: card.design, side: sideOf(card, side), w: card.w, h: card.h, data: card.data, urls: card.urls, images, measure: browserMeasure,
    mode: { bleed: opts.bleed, cropMarks: opts.cropMarks, guides: false, rounded: false },
    ...(pxWidth ? { pxWidth } : {}),
  });
}

async function svgToCanvas(svg: string, pxW: number, pxH: number, background?: string): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = await loadImg(url);
    const c = document.createElement("canvas");
    c.width = pxW;
    c.height = pxH;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Your browser can't draw images");
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, pxW, pxH);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, pxW, pxH);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Renders a side at a DPI (300 by default) to a canvas whose pixels match the physical size. */
export async function renderSideCanvas(card: PrintCard, side: SideKey, opts: ExportOpts, dpi = PRINT_DPI, background?: string) {
  const images = await resolveCardImages(card);
  const box = pageBox(card.w, card.h, card.design, opts);
  const pxW = mmToPx(box.w, dpi);
  const pxH = mmToPx(box.h, dpi);
  const svg = cardSvg(card, side, images, opts, pxW);
  return { canvas: await svgToCanvas(svg, pxW, pxH, background), box };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Writes the physical resolution (pHYs) into a PNG so print software opens it at the right size. */
export function withPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const ihdrEnd = 8 + 25; // signature + IHDR chunk
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, ihdrEnd), 0);
  out.set(chunk, ihdrEnd);
  out.set(png.subarray(ihdrEnd), ihdrEnd + chunk.length);
  return out;
}

/** Sets the JFIF density of a JPEG to the given DPI. */
export function withJpegDpi(jpg: Uint8Array, dpi: number): Uint8Array {
  const out = new Uint8Array(jpg);
  if (out[2] === 0xff && out[3] === 0xe0 && String.fromCharCode(...out.subarray(6, 10)) === "JFIF") {
    out[13] = 1;
    out[14] = dpi >> 8;
    out[15] = dpi & 0xff;
    out[16] = dpi >> 8;
    out[17] = dpi & 0xff;
  }
  return out;
}

function canvasBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("This size is too large for your device."))), type, quality));
}

/** DPI a PNG/JPG of this card will really use (chosen DPI, lowered only for very large designs). */
export function exportDpi(card: Pick<PrintCard, "w" | "h" | "dpi" | "design">, opts: ExportOpts): number {
  const box = pageBox(card.w, card.h, card.design, opts);
  return rasterDpi(box.w, box.h, card.dpi ?? PRINT_DPI);
}

/** Renders and encodes; if the browser can't hold the image, retries at a lower DPI (never below 72). */
async function rasterBlob(card: PrintCard, side: SideKey, opts: ExportOpts, type: "image/png" | "image/jpeg"): Promise<{ blob: Blob; dpi: number }> {
  let dpi = exportDpi(card, opts);
  for (;;) {
    try {
      const { canvas } = await renderSideCanvas(card, side, opts, dpi, type === "image/jpeg" ? "#ffffff" : undefined);
      const blob = await canvasBlob(canvas, type, type === "image/jpeg" ? 0.95 : undefined);
      return { blob, dpi };
    } catch (e) {
      if (dpi <= 72) throw e;
      dpi = Math.max(72, Math.floor(dpi / 1.5));
    }
  }
}

export async function exportPng(card: PrintCard, side: SideKey, opts: ExportOpts): Promise<Blob> {
  const { blob, dpi } = await rasterBlob(card, side, opts, "image/png");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new Blob([withPngDpi(bytes, dpi) as BlobPart], { type: "image/png" });
}

export async function exportJpg(card: PrintCard, side: SideKey, opts: ExportOpts): Promise<Blob> {
  const { blob, dpi } = await rasterBlob(card, side, opts, "image/jpeg");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new Blob([withJpegDpi(bytes, dpi) as BlobPart], { type: "image/jpeg" });
}

export async function exportSvg(card: PrintCard, side: SideKey, opts: ExportOpts): Promise<Blob> {
  const images = await resolveCardImages(card);
  const box = pageBox(card.w, card.h, card.design, opts);
  let svg = cardSvg(card, side, images, opts);
  // Physical size in millimetres so design software opens it at the real card size.
  svg = svg.replace(/width="\d+" height="\d+"/, `width="${box.w}mm" height="${box.h}mm"`);
  return new Blob([svg], { type: "image/svg+xml" });
}

// ---------- PDF ----------

type Fonts = Record<string, PDFFont>;
async function loadFonts(doc: PDFDocument): Promise<Fonts> {
  const f = StandardFonts;
  const map: [string, StandardFonts][] = [
    ["sans", f.Helvetica], ["sans-b", f.HelveticaBold], ["sans-i", f.HelveticaOblique], ["sans-bi", f.HelveticaBoldOblique],
    ["serif", f.TimesRoman], ["serif-b", f.TimesRomanBold], ["serif-i", f.TimesRomanItalic], ["serif-bi", f.TimesRomanBoldItalic],
    ["mono", f.Courier], ["mono-b", f.CourierBold], ["mono-i", f.CourierOblique], ["mono-bi", f.CourierBoldOblique],
  ];
  const out: Fonts = {};
  for (const [k, v] of map) out[k] = await doc.embedFont(v);
  return out;
}
function fontFor(fonts: Fonts, el: CardElement) {
  return fonts[`${el.font ?? "sans"}${el.bold || el.italic ? "-" : ""}${el.bold ? "b" : ""}${el.italic ? "i" : ""}`] ?? fonts["sans"]!;
}

function canEncode(font: PDFFont, t: string) {
  try {
    font.encodeText(t);
    return true;
  } catch {
    return false;
  }
}

export async function exportPdf(cards: PrintCard[], opts: ExportOpts & { cmyk: boolean }, onProgress?: (done: number, total: number) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(cards.length === 1 ? cards[0]!.name : `${cards.length} print cards`);
  doc.setCreator("ReviewGeniePro");
  doc.setProducer("ReviewGeniePro card designer");
  const fonts = await loadFonts(doc);
  const colour = (hex: string): Color => {
    if (opts.cmyk) {
      const [c, m, y, k] = hexToCmyk(hex);
      return cmyk(c, m, y, k);
    }
    const [r, g, b] = hexToRgb(hex);
    return rgb(r / 255, g / 255, b / 255);
  };
  const embedded = new Map<string, Awaited<ReturnType<PDFDocument["embedPng"]>>>();
  let i = 0;
  for (const card of cards) {
    const images = await resolveCardImages(card);
    for (const sk of card.doubleSided ? (["front", "back"] as const) : (["front"] as const)) {
      await drawPdfSide(doc, card, sk, images, fonts, colour, embedded, opts);
    }
    i += 1;
    onProgress?.(i, cards.length);
    if (i % 5 === 0) await new Promise((r) => setTimeout(r, 0)); // keep the page responsive during bulk exports
  }
  return doc.save();
}

async function drawPdfSide(
  doc: PDFDocument,
  card: PrintCard,
  sk: SideKey,
  images: Record<string, ResolvedImage>,
  fonts: Fonts,
  colour: (hex: string) => Color,
  embedded: Map<string, Awaited<ReturnType<PDFDocument["embedPng"]>>>,
  opts: ExportOpts,
) {
  const box = pageBox(card.w, card.h, card.design, opts);
  const page = doc.addPage([box.w * PT_PER_MM, box.h * PT_PER_MM]);
  const P = (mm: number) => mm * PT_PER_MM;
  const X = (mm: number) => P(mm - box.x);
  const Y = (mm: number) => P(box.h - (mm - box.y)); // PDF origin is bottom-left
  const b = box.bleed;
  // Trim/bleed boxes tell print software where the card edge is.
  page.setTrimBox(X(0), Y(card.h), P(card.w), P(card.h));
  page.setBleedBox(X(-b), Y(card.h + b), P(card.w + b * 2), P(card.h + b * 2));
  const side = sideOf(card, sk);
  const bg = side.background;
  const left = X(-b);
  const bottom = Y(card.h + b);
  const bw = P(card.w + b * 2);
  const bh = P(card.h + b * 2);
  if (bg.type === "gradient" && bg.color2) {
    // Vector gradient as 200 thin colour steps (pdf-lib has no gradient fill).
    const steps = 200;
    const a = hexToRgb(bg.color);
    const z = hexToRgb(bg.color2);
    for (let s = 0; s < steps; s++) {
      const t = s / (steps - 1);
      const mix = a.map((v, k) => Math.round(v + (z[k]! - v) * t));
      const hex = `#${mix.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
      if (bg.direction === "vertical") page.drawRectangle({ x: left, y: bottom + bh - (bh * (s + 1)) / steps, width: bw, height: bh / steps + 0.05, color: colour(hex) });
      else page.drawRectangle({ x: left + (bw * s) / steps, y: bottom, width: bw / steps + 0.05, height: bh, color: colour(hex) });
    }
  } else if (bg.type !== "none") page.drawRectangle({ x: left, y: bottom, width: bw, height: bh, color: colour(bg.color) });

  for (const el of side.elements) {
    if (el.hidden || el.type === "nfc_zone") continue;
    // Rotation (around the centre) and opacity, applied to whatever the element draws.
    const { rotate, opacity } = elementTransform(el);
    const wrapped = rotate !== 0 || opacity !== 1;
    if (wrapped) {
      const ops = [pushGraphicsState()];
      if (opacity !== 1) {
        const gs = page.node.newExtGState("GS", doc.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity }));
        ops.push(setGraphicsState(gs));
      }
      if (rotate) {
        const phi = (-rotate * Math.PI) / 180; // PDF angles turn anticlockwise
        const cx = X(el.x + el.w / 2);
        const cy = Y(el.y + el.h / 2);
        const c = Math.cos(phi);
        const sn = Math.sin(phi);
        ops.push(concatTransformationMatrix(c, sn, -sn, c, cx - cx * c + cy * sn, cy - cx * sn - cy * c));
      }
      page.pushOperators(...ops);
    }
    await drawPdfElement(doc, page, el, card, images, fonts, colour, embedded, X, Y, P);
    if (wrapped) page.pushOperators(popGraphicsState());
  }
  if (opts.cropMarks) {
    for (const [x1, y1, x2, y2] of cropMarkLines(card.w, card.h, b)) page.drawLine({ start: { x: X(x1), y: Y(y1) }, end: { x: X(x2), y: Y(y2) }, thickness: 0.25, color: colour("#000000") });
  }
}

async function drawPdfElement(
  doc: PDFDocument,
  page: PDFPage,
  el: CardElement,
  card: PrintCard,
  images: Record<string, ResolvedImage>,
  fonts: Fonts,
  colour: (hex: string) => Color,
  embedded: Map<string, Awaited<ReturnType<PDFDocument["embedPng"]>>>,
  X: (mm: number) => number,
  Y: (mm: number) => number,
  P: (mm: number) => number,
) {
  {
    if (el.type === "shape") {
      const fill = el.fill ? colour(el.fill) : undefined;
      const border = el.stroke ? colour(el.stroke) : undefined;
      const bwid = el.stroke ? P(el.strokeWidth ?? 0.3) : 0;
      if (el.shape === "ellipse") page.drawEllipse({ x: X(el.x + el.w / 2), y: Y(el.y + el.h / 2), xScale: P(el.w / 2), yScale: P(el.h / 2), ...(fill ? { color: fill } : {}), ...(border ? { borderColor: border, borderWidth: bwid } : {}) });
      else if (el.shape === "line") page.drawLine({ start: { x: X(el.x), y: Y(el.y) }, end: { x: X(el.x + el.w), y: Y(el.y + el.h) }, thickness: P(el.strokeWidth ?? 0.3), color: colour(el.stroke || el.fill || "#000000") });
      else {
        const r = Math.min(el.radius ?? 0, el.w / 2, el.h / 2);
        const path = r > 0
          ? `M${r} 0H${el.w - r}A${r} ${r} 0 0 1 ${el.w} ${r}V${el.h - r}A${r} ${r} 0 0 1 ${el.w - r} ${el.h}H${r}A${r} ${r} 0 0 1 0 ${el.h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`
          : `M0 0H${el.w}V${el.h}H0Z`;
        page.drawSvgPath(path, { x: X(el.x), y: Y(el.y), scale: PT_PER_MM, ...(fill ? { color: fill } : {}), ...(border ? { borderColor: border, borderWidth: bwid / PT_PER_MM } : {}) });
      }
    } else if (el.type === "qr") {
      const url = elementUrl(el, card.urls);
      if (!url) return;
      const m = qrMatrix(url);
      const unit = el.w / m.total;
      page.drawRectangle({ x: X(el.x), y: Y(el.y + el.w), width: P(el.w), height: P(el.w), color: colour(el.qrBg || "#ffffff") });
      page.drawSvgPath(m.path, { x: X(el.x), y: Y(el.y), scale: P(unit), color: colour(el.qrColor || "#000000") });
    } else if (el.type === "nfc") {
      page.drawSvgPath(NFC_ICON_PATH, { x: X(el.x), y: Y(el.y), scale: P(el.w / 24), borderColor: colour(el.color || "#000000"), borderWidth: 2, borderLineCap: LineCapStyle.Round });
    } else if (el.type === "ai_brain") {
      const col = colour(el.color || "#000000");
      const scale = P(el.w / 24);
      page.drawSvgPath(AI_BRAIN_PATH, { x: X(el.x), y: Y(el.y), scale, borderColor: col, borderWidth: Math.max(0.45, scale * 1.45), borderLineCap: LineCapStyle.Round });
      for (const [cx, cy, r] of AI_BRAIN_NODES) {
        page.drawCircle({ x: X(el.x + (cx / 24) * el.w), y: Y(el.y + (cy / 24) * el.h), size: P((r / 24) * el.w), borderColor: col, borderWidth: Math.max(0.4, scale * 1.35) });
      }
      for (const [cx, cy, r] of AI_BRAIN_DOTS) {
        page.drawCircle({ x: X(el.x + (cx / 24) * el.w), y: Y(el.y + (cy / 24) * el.h), size: P((r / 24) * el.w), color: col });
      }
    } else if (el.type === "image") {
      const src = imageSrc(el, card.data);
      const img = images[src];
      if (!img) return;
      let pdfImg = embedded.get(img.dataUrl);
      if (!pdfImg) {
        pdfImg = await doc.embedPng(img.dataUrl);
        embedded.set(img.dataUrl, pdfImg);
      }
      const scale = Math.min(el.w / img.width, el.h / img.height);
      const iw = img.width * scale;
      const ih = img.height * scale;
      const ix = el.x + (el.w - iw) / 2;
      const iy = el.y + (el.h - ih) / 2;
      page.drawImage(pdfImg, { x: X(ix), y: Y(iy + ih), width: P(iw), height: P(ih) });
    } else {
      await drawPdfText(doc, page, el, card, fonts, colour, X, Y, P);
    }
  }
}

async function drawPdfText(
  doc: PDFDocument,
  page: PDFPage,
  el: CardElement,
  card: PrintCard,
  fonts: Fonts,
  colour: (hex: string) => Color,
  X: (mm: number) => number,
  Y: (mm: number) => number,
  P: (mm: number) => number,
) {
  const t = resolvedText(el, card.data);
  const font = fontFor(fonts, el);
  const lay = t ? layoutText(t, el, browserMeasure) : null;
  const vector = !lay || lay.lines.every((l) => canEncode(font, l));
  if (vector && el.type === "text" && el.bgColor) {
    // Button background, drawn as a vector rounded rectangle under the text.
    const r = Math.min(el.radius ?? 1.5, el.w / 2, el.h / 2);
    const path = r > 0
      ? `M${r} 0H${el.w - r}A${r} ${r} 0 0 1 ${el.w} ${r}V${el.h - r}A${r} ${r} 0 0 1 ${el.w - r} ${el.h}H${r}A${r} ${r} 0 0 1 0 ${el.h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`
      : `M0 0H${el.w}V${el.h}H0Z`;
    page.drawSvgPath(path, { x: X(el.x), y: Y(el.y), scale: PT_PER_MM, color: colour(el.bgColor) });
  }
  if (!t || !lay) return;
  if (vector) {
    const base = textBaselines(lay, el);
    const sizeMm = lay.sizePt * MM_PER_PT;
    const spacingMm = (el.letterSpacing ?? 0) * sizeMm;
    const drawLine = (line: string, x: number, y: number, hex: string, opacity?: number) => {
      if (!spacingMm) {
        page.drawText(line, { x: X(x), y: Y(y), size: lay.sizePt, font, color: colour(hex), ...(opacity !== undefined ? { opacity } : {}) });
        return;
      }
      let cx = x;
      for (const ch of [...line]) {
        page.drawText(ch, { x: X(cx), y: Y(y), size: lay.sizePt, font, color: colour(hex), ...(opacity !== undefined ? { opacity } : {}) });
        cx += font.widthOfTextAtSize(ch, lay.sizePt) / PT_PER_MM + spacingMm;
      }
    };
    lay.lines.forEach((line, i) => {
      const width = font.widthOfTextAtSize(line, lay.sizePt) / PT_PER_MM + spacingMm * Math.max(0, [...line].length - 1);
      const x = el.align === "center" ? el.x + (el.w - width) / 2 : el.align === "right" ? el.x + el.w - width : el.x;
      const y = base[i]!;
      if (el.shadowColor) {
        const off = shadowOffset(sizeMm);
        drawLine(line, x + off, y + off, el.shadowColor, 0.45);
      }
      drawLine(line, x, y, el.color || "#000000");
      if (el.underline && line) {
        const uy = y + sizeMm * 0.12;
        page.drawLine({ start: { x: X(x), y: Y(uy) }, end: { x: X(x + width), y: Y(uy) }, thickness: Math.max(0.3, lay.sizePt * 0.06), color: colour(el.color || "#000000") });
      }
    });
    return;
  }
  // Scripts the built-in PDF fonts can't hold (Telugu, Hindi, emoji…) are drawn as a 600 DPI image of the text.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${el.x} ${el.y} ${el.w} ${el.h}" width="${mmToPx(el.w, 600)}" height="${mmToPx(el.h, 600)}">${renderElementSvg(el, { data: card.data, urls: card.urls, images: {}, measure: browserMeasure, guides: false })}</svg>`;
  const c = await svgToCanvas(svg, mmToPx(el.w, 600), mmToPx(el.h, 600));
  const img = await doc.embedPng(c.toDataURL("image/png"));
  page.drawImage(img, { x: X(el.x), y: Y(el.y + el.h), width: P(el.w), height: P(el.h) });
}

// ---------- QR scan check ----------

export type ScanResult = { side: SideKey; element: string; expected: string; decoded: string | null; ok: boolean };

/** Renders each side at 300 DPI, decodes every QR in it and checks it opens the expected link. */
export async function verifyCardQrs(card: PrintCard): Promise<ScanResult[]> {
  const out: ScanResult[] = [];
  for (const sk of card.doubleSided ? (["front", "back"] as const) : (["front"] as const)) {
    const qrs = sideOf(card, sk).elements.filter((e) => e.type === "qr" && !e.hidden);
    if (!qrs.length) continue;
    const dpi = exportDpi({ ...card, dpi: PRINT_DPI }, { bleed: false, cropMarks: false });
    const { canvas, box } = await renderSideCanvas(card, sk, { bleed: false, cropMarks: false }, dpi, "#ffffff");
    const ctx = canvas.getContext("2d")!;
    const px = (mm: number) => mmToPx(mm, dpi);
    for (const el of qrs) {
      const expected = elementUrl(el, card.urls);
      const pad = 1;
      const sx = Math.max(0, px(el.x - pad - box.x));
      const sy = Math.max(0, px(el.y - pad - box.y));
      const sw = Math.min(canvas.width - sx, px(el.w + pad * 2));
      const sh = Math.min(canvas.height - sy, px(el.h + pad * 2));
      const data = ctx.getImageData(sx, sy, sw, sh);
      const code = jsQR(data.data, data.width, data.height, { inversionAttempts: "attemptBoth" });
      const decoded = code?.data ?? null;
      out.push({ side: sk, element: el.name, expected, decoded, ok: !!decoded && normaliseUrl(decoded) === normaliseUrl(expected) });
    }
  }
  return out;
}

// ---------- files ----------

export function safeFileName(v: string) {
  return (v || "card").replace(/[^\w-]+/g, "_").replace(/_+/g, "_").slice(0, 60);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export type ExportFormat = "pdf" | "pdf_bleed" | "png" | "jpg" | "svg";
export const EXPORT_FORMATS: { key: ExportFormat; label: string; hint: string }[] = [
  { key: "pdf", label: "PDF — exact size", hint: "Vector PDF at the real physical size, front then back. Works for banners and flex prints too." },
  { key: "pdf_bleed", label: "PDF with bleed & crop marks", hint: "Adds bleed around the design and corner crop marks for the printer." },
  { key: "png", label: "PNG — print resolution", hint: "High-resolution image of each side at the design's DPI (transparent where the background is transparent)." },
  { key: "jpg", label: "JPG — print resolution", hint: "High-quality JPG of each side at the design's DPI, on white." },
  { key: "svg", label: "SVG — scalable", hint: "Vector file for design software." },
];

/** Builds the files for one or many cards. One file downloads as is; several go in a ZIP. */
export async function buildExport(cards: PrintCard[], format: ExportFormat, opts: { cmyk: boolean; bleed: boolean }, onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; filename: string }> {
  const base = cards.length === 1 ? safeFileName(cards[0]!.name) : `print_cards_${cards.length}`;
  if (format === "pdf" || format === "pdf_bleed") {
    const bytes = await exportPdf(cards, { bleed: format === "pdf_bleed", cropMarks: format === "pdf_bleed", cmyk: opts.cmyk }, onProgress);
    return { blob: new Blob([bytes as BlobPart], { type: "application/pdf" }), filename: `${base}${format === "pdf_bleed" ? "_bleed" : ""}.pdf` };
  }
  const files: { name: string; blob: Blob }[] = [];
  const eo = { bleed: opts.bleed, cropMarks: false };
  let done = 0;
  const names = new Set<string>();
  for (const card of cards) {
    let stem = safeFileName(card.name);
    for (let n = 2; names.has(stem); n++) stem = `${safeFileName(card.name)}_${n}`;
    names.add(stem);
    for (const sk of card.doubleSided ? (["front", "back"] as const) : (["front"] as const)) {
      const blob = format === "png" ? await exportPng(card, sk, eo) : format === "jpg" ? await exportJpg(card, sk, eo) : await exportSvg(card, sk, eo);
      files.push({ name: `${stem}_${sk}.${format}`, blob });
    }
    done += 1;
    onProgress?.(done, cards.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  if (files.length === 1) return { blob: files[0]!.blob, filename: files[0]!.name };
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.blob);
  return { blob: await zip.generateAsync({ type: "blob", compression: format === "svg" ? "DEFLATE" : "STORE" }), filename: `${base}_${format}.zip` };
}
