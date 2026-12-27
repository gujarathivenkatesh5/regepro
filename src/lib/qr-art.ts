// QR artwork for the Public Links tab: one QR matrix drawn as PNG (canvas) or SVG.
// Design changes (colour, logo, message) never change the encoded link.
import QRCode from "qrcode";
import { computeLogoRect, drawRoundedClip, type LogoFit, type LogoShape } from "./logo-adjust";

export type QrDesign = {
  url: string;
  colour: string;
  message: string;
  bid: string;
  businessName: string;
  logoUrl: string;
  showLogo: boolean;
  /** Optional owner logo framing adjustments inside the QR center badge (safe under EC Level H). */
  logoShape?: LogoShape;
  logoFit?: LogoFit;
  /** Fraction of QR matrix width (0.14 .. 0.26, default 0.22). */
  logoScale?: number;
  /** Optional platform attribution ("Powered by … · number") printed at the very bottom; never part of the QR payload. */
  platformLine?: string;
  /** Optional per-text colours. Missing ones keep the defaults; the QR modules always use `colour`. */
  textColors?: QrTextColors;
};

export type QrTextColors = { title?: string; message?: string; bid?: string; platform?: string };

function textColour(design: QrDesign, key: keyof QrTextColors, fallback: string): string {
  const v = design.textColors?.[key];
  return v && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
}

const QUIET = 4;

function matrix(url: string) {
  const qr = QRCode.create(url, { errorCorrectionLevel: "H" });
  const size = qr.modules.size;
  const dark = (r: number, c: number) => !!qr.modules.get(r, c);
  return { size, dark };
}

function escapeXml(v: string) {
  return v.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[ch]!);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Layout in "module" units so PNG and SVG match exactly. */
function layout(size: number, hasMessage: boolean, hasPlatform = false) {
  const qrUnits = size + QUIET * 2;
  const header = 6;
  const footer = (hasMessage ? 10 : 6) + (hasPlatform ? 3 : 0);
  return { qrUnits, header, footer, width: qrUnits, height: header + qrUnits + footer };
}

export async function drawQrPng(canvas: HTMLCanvasElement, design: QrDesign, pxWidth = 1200) {
  const { size, dark } = matrix(design.url);
  const L = layout(size, !!design.message.trim(), !!design.platformLine?.trim());
  const unit = pxWidth / L.width;
  canvas.width = Math.round(L.width * unit);
  canvas.height = Math.round(L.height * unit);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser can't draw images");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = textColour(design, "title", design.colour);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${unit * 2.6}px system-ui, sans-serif`;
  ctx.fillText(design.businessName.slice(0, 40) || "Scan to review", canvas.width / 2, unit * 3.4, canvas.width - unit * 4);

  const top = L.header * unit;
  ctx.fillStyle = design.colour;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (dark(r, c)) ctx.fillRect((c + QUIET) * unit, top + (r + QUIET) * unit, Math.ceil(unit), Math.ceil(unit));
    }
  }

  if (design.showLogo && design.logoUrl) {
    const img = await loadImage(design.logoUrl);
    if (img) {
      const ratio = Math.min(0.26, Math.max(0.14, Number(design.logoScale ?? 0.22) || 0.22));
      const box = size * ratio * unit;
      const cx = canvas.width / 2;
      const cy = top + (L.qrUnits * unit) / 2;
      const shape: LogoShape = design.logoShape ?? "rounded";
      const fit: LogoFit = design.logoFit ?? "contain";
      const pad = Math.max(unit * 0.4, box * 0.08);
      ctx.save();
      drawRoundedClip(ctx, cx - box / 2 - unit, cy - box / 2 - unit, box + unit * 2, box + unit * 2, shape);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.clip();
      const rect = computeLogoRect(img.naturalWidth, img.naturalHeight, Math.max(4, box - pad * 2), Math.max(4, box - pad * 2), fit);
      ctx.drawImage(img, cx - box / 2 + pad + rect.x, cy - box / 2 + pad + rect.y, rect.w, rect.h);
      ctx.restore();
    }
  }

  const footTop = top + L.qrUnits * unit;
  ctx.fillStyle = textColour(design, "message", design.colour);
  if (design.message.trim()) {
    ctx.font = `600 ${unit * 2.2}px system-ui, sans-serif`;
    ctx.fillText(design.message.trim().slice(0, 50), canvas.width / 2, footTop + unit * 2.4, canvas.width - unit * 4);
  }
  ctx.fillStyle = textColour(design, "bid", "#555555");
  ctx.font = `500 ${unit * 1.4}px ui-monospace, monospace`;
  ctx.fillText(design.bid, canvas.width / 2, footTop + unit * (design.message.trim() ? 6.4 : 2.6));
  if (design.platformLine?.trim()) {
    ctx.fillStyle = textColour(design, "platform", "#64748b");
    ctx.font = `600 ${unit * 1.3}px system-ui, sans-serif`;
    ctx.fillText(design.platformLine.trim().slice(0, 70), canvas.width / 2, canvas.height - unit * 1.8, canvas.width - unit * 4);
  }
}

export function buildQrSvg(design: QrDesign): string {
  const { size, dark } = matrix(design.url);
  const msg = design.message.trim().slice(0, 50);
  const L = layout(size, !!msg, !!design.platformLine?.trim());
  let path = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (dark(r, c)) path += `M${c + QUIET} ${L.header + r + QUIET}h1v1h-1z`;
    }
  }
  const ratio = Math.min(0.26, Math.max(0.14, Number(design.logoScale ?? 0.22) || 0.22));
  const box = size * ratio;
  const cx = L.width / 2;
  const cy = L.header + L.qrUnits / 2;
  const shape: LogoShape = design.logoShape ?? "rounded";
  const preserve = design.logoFit === "cover" ? "xMidYMid slice" : "xMidYMid meet";
  const frameR = shape === "circle" ? (box + 2) / 2 : shape === "rounded" ? (box + 2) * 0.2 : 0;
  const imgR = shape === "circle" ? box / 2 : shape === "rounded" ? box * 0.2 : 0;
  const defs =
    design.showLogo && design.logoUrl && shape !== "square"
      ? `<defs><clipPath id="qr-logo-clip"><rect x="${cx - box / 2}" y="${cy - box / 2}" width="${box}" height="${box}" rx="${imgR}"/></clipPath></defs>`
      : "";
  const logo =
    design.showLogo && design.logoUrl
      ? `<rect x="${cx - box / 2 - 1}" y="${cy - box / 2 - 1}" width="${box + 2}" height="${box + 2}" rx="${frameR}" fill="#ffffff"/>` +
        `<image href="${escapeXml(design.logoUrl)}" x="${cx - box / 2}" y="${cy - box / 2}" width="${box}" height="${box}" preserveAspectRatio="${preserve}"${shape !== "square" ? ` clip-path="url(#qr-logo-clip)"` : ""}/>`
      : "";
  const footTop = L.header + L.qrUnits;
  const colour = escapeXml(design.colour);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.width} ${L.height}" width="${L.width * 20}" height="${L.height * 20}" shape-rendering="crispEdges">`,
    defs,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<text x="${cx}" y="3.4" font-family="system-ui, sans-serif" font-weight="700" font-size="2.6" fill="${textColour(design, "title", colour)}" text-anchor="middle" dominant-baseline="middle">${escapeXml(design.businessName.slice(0, 40) || "Scan to review")}</text>`,
    `<path d="${path}" fill="${colour}"/>`,
    logo,
    msg ? `<text x="${cx}" y="${footTop + 2.4}" font-family="system-ui, sans-serif" font-weight="600" font-size="2.2" fill="${textColour(design, "message", colour)}" text-anchor="middle" dominant-baseline="middle">${escapeXml(msg)}</text>` : "",
    `<text x="${cx}" y="${footTop + (msg ? 6.4 : 2.6)}" font-family="ui-monospace, monospace" font-size="1.4" fill="${textColour(design, "bid", "#555555")}" text-anchor="middle" dominant-baseline="middle">${escapeXml(design.bid)}</text>`,
    design.platformLine?.trim() ? `<text x="${cx}" y="${L.height - 1.8}" font-family="system-ui, sans-serif" font-weight="600" font-size="1.3" fill="${textColour(design, "platform", "#64748b")}" text-anchor="middle" dominant-baseline="middle">${escapeXml(design.platformLine.trim().slice(0, 70))}</text>` : "",
    `</svg>`,
  ].join("");
}
