// Draws the printable review poster on a canvas. Layout is designed at 1200×1800 and scaled.
import QRCode from "qrcode";
import { computeLogoRect, drawRoundedClip, type LogoFit, type LogoShape } from "./logo-adjust";

export const POSTER_SIZES = [
  { label: "Business card", w: 1200, h: 1800 },
  { label: "Flyer / brochure", w: 2400, h: 3600 },
  { label: "Table stand / menu", w: 3200, h: 4800 },
  { label: "Poster", w: 4000, h: 6000 },
  { label: "Wall sign / banner", w: 4800, h: 7200 },
  { label: "Outdoor sign", w: 8000, h: 12000 },
] as const;

export type PosterOptions = {
  url: string;
  name: string;
  location: string;
  logoUrl: string;
  message: string;
  primary: string;
  secondary: string;
  showLogo: boolean;
  showGoogle: boolean;
  /** Optional owner logo framing adjustments (never stretches non-square logos). */
  logoShape?: LogoShape;
  logoFit?: LogoFit;
  /** Logo size multiplier (0.65 .. 1.4, default 1). */
  logoSize?: number;
  /** Inner safe margin percentage inside the logo frame (0 .. 28). */
  logoPadding?: number;
  /** Optional logo background fill hex (or "transparent" / "white" / "dark"). */
  logoBg?: string;
  /** Platform attribution line, e.g. "Powered by ReviewGeniePro · +91 88852 88817". Empty = plain "Powered by". */
  platformLine?: string;
  /** Per-text colours; anything missing uses the poster default. Never changes the QR or background colours. */
  textColors?: Partial<Record<PosterText, string>>;
};

export const POSTER_TEXTS = [
  { key: "name", label: "Business name", fallback: "#0f172a" },
  { key: "location", label: "Location / subtitle", fallback: "#475569" },
  { key: "heading", label: "Main heading", fallback: "#0f172a" },
  { key: "message", label: "CTA message", fallback: "" },
  { key: "footer", label: "Footer text", fallback: "#94a3b8" },
] as const;
export type PosterText = (typeof POSTER_TEXTS)[number]["key"];

/** The colour a poster text is drawn in: the owner's choice, else the default (the CTA follows the main colour). */
export function posterTextColor(o: Pick<PosterOptions, "textColors" | "primary">, key: PosterText): string {
  const chosen = o.textColors?.[key];
  if (chosen) return chosen;
  return key === "message" ? o.primary : POSTER_TEXTS.find((t) => t.key === key)!.fallback;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const i = new Image();
    if (!src.startsWith("data:")) i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    ctx.lineTo(cx + rad * Math.cos(a), cy + rad * Math.sin(a));
  }
  ctx.closePath();
  ctx.fill();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 800, family = "Inter") {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px ${family}, sans-serif`;
    s -= 4;
  } while (ctx.measureText(text).width > maxW && s > 20);
}

export async function drawPoster(canvas: HTMLCanvasElement, w: number, h: number, o: PosterOptions) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  const k = w / 1200;
  ctx.scale(k, k);
  const W = 1200;
  const H = 1800;

  // Executive navy-to-indigo architectural background
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, o.primary);
  grad.addColorStop(1, o.secondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle corner diagonal sheen for executive depth
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.04)";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, 420);
  ctx.lineTo(0, 180);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Outer crisp white corporate card
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, 64, 64, W - 128, H - 128, 44);
  ctx.fill();

  // Subtle hairline frame inside card
  ctx.save();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 3;
  roundRect(ctx, 88, 88, W - 176, H - 176, 30);
  ctx.stroke();
  ctx.restore();

  // Top executive accent bar + champagne-gold hairline
  ctx.save();
  roundRect(ctx, 64, 64, W - 128, H - 128, 44);
  ctx.clip();
  ctx.fillStyle = o.primary;
  ctx.fillRect(64, 64, W - 128, 22);
  ctx.fillStyle = "#C9A24B";
  ctx.fillRect(64, 86, W - 128, 7);
  ctx.restore();

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  let y = 148;

  if (o.showLogo && o.logoUrl) {
    const img = await loadImage(o.logoUrl);
    if (img) {
      const mult = Math.min(1.4, Math.max(0.65, Number(o.logoSize ?? 1) || 1));
      const s = Math.round(188 * mult);
      const lx = W / 2 - s / 2;
      const shape: LogoShape = o.logoShape ?? "rounded";
      const fit: LogoFit = o.logoFit ?? "contain";
      const pad = Math.min(28, Math.max(0, Number(o.logoPadding ?? 0) || 0)) / 100 * s;
      const bgHex =
        o.logoBg === "dark" ? "#0f172a" : o.logoBg === "white" ? "#ffffff" : o.logoBg && /^#[0-9a-f]{6}$/i.test(o.logoBg) ? o.logoBg : null;
      ctx.save();
      drawRoundedClip(ctx, lx, y, s, s, shape);
      ctx.clip();
      if (bgHex) {
        ctx.fillStyle = bgHex;
        ctx.fillRect(lx, y, s, s);
      }
      const rect = computeLogoRect(img.naturalWidth, img.naturalHeight, Math.max(8, s - pad * 2), Math.max(8, s - pad * 2), fit);
      ctx.drawImage(img, lx + pad + rect.x, y + pad + rect.y, rect.w, rect.h);
      ctx.restore();
      y += s + 34;
    }
  }

  // Refined corporate eyebrow
  ctx.fillStyle = "#8a6d2b";
  ctx.font = `700 24px Inter, sans-serif`;
  y += 28;
  ctx.fillText("VERIFIED CUSTOMER FEEDBACK", W / 2, y);

  ctx.fillStyle = posterTextColor(o, "name");
  fitText(ctx, o.name || "Our Business", W - 260, 88);
  y += 92;
  ctx.fillText(o.name || "Our Business", W / 2, y);
  if (o.location) {
    ctx.fillStyle = posterTextColor(o, "location");
    ctx.font = `500 38px Inter, sans-serif`;
    y += 56;
    ctx.fillText(o.location, W / 2, y);
  }

  // Champagne-gold centered divider
  y += 42;
  ctx.fillStyle = "#C9A24B";
  ctx.fillRect(W / 2 - 70, y, 140, 4);

  // Executive gold star row
  y += 52;
  ctx.fillStyle = "#C9A24B";
  for (let i = 0; i < 5; i++) star(ctx, W / 2 - 184 + i * 92, y + 12, 34);
  y += 92;
  ctx.fillStyle = posterTextColor(o, "heading");
  ctx.font = `700 54px Inter, sans-serif`;
  ctx.fillText(o.showGoogle ? "Review us on Google" : "Review us", W / 2, y);

  // Crisp high-contrast QR plinth
  const qrSize = 560;
  const plinth = qrSize + 52;
  const py = y + 40;
  ctx.save();
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 3;
  roundRect(ctx, W / 2 - plinth / 2, py, plinth, plinth, 28);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  const qr = document.createElement("canvas");
  await QRCode.toCanvas(qr, o.url, { width: qrSize, margin: 1, errorCorrectionLevel: "H", color: { dark: "#0f172a", light: "#ffffff" } });
  ctx.drawImage(qr, W / 2 - qrSize / 2, py + 26, qrSize, qrSize);
  y = py + plinth + 68;

  ctx.fillStyle = posterTextColor(o, "message");
  fitText(ctx, o.message || "Scan to leave a review!", W - 260, 52, 700);
  ctx.fillText(o.message || "Scan to leave a review!", W / 2, y);

  // Footer hairline + executive attribution
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(140, H - 186, W - 280, 2);
  ctx.fillStyle = posterTextColor(o, "footer");
  ctx.font = `600 28px Inter, sans-serif`;
  ctx.fillText(o.platformLine?.trim() || "Powered by ReviewGeniePro", W / 2, H - 128);
}
