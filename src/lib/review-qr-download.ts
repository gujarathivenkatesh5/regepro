// Review QR artwork: PNG, SVG and print-ready PDF. Every file is built from the saved permanent link and the QR is
// read back before the file is offered, so a download can never carry a different or broken destination.
// Browser only: call from click handlers.
import QRCode from "qrcode";
import jsQR from "jsqr";
import { downloadBlob } from "./qr-share";

export type QrArt = { url: string; title: string; subtitle?: string; footer?: string };
const QR_OPTS = { margin: 4, errorCorrectionLevel: "M" as const };
export const fileSafe = (s: string) => s.replace(/[^\w]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "QR";

/** Reads the QR back from the drawn picture. */
export function decodeQrCanvas(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(img.data, img.width, img.height)?.data ?? null;
}

/** QR with a quiet zone, the name underneath and the platform line; nothing is ever drawn over the code itself. */
export async function drawQrCard(art: QrArt, size = 1000): Promise<HTMLCanvasElement> {
  const qr = document.createElement("canvas");
  await QRCode.toCanvas(qr, art.url, { ...QR_OPTS, width: size });
  if (decodeQrCanvas(qr) !== art.url) throw new Error("This QR could not be checked against its link, so it was not downloaded. Please try again.");
  const lines = [art.subtitle, art.footer].filter(Boolean).length;
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = Math.round(size * (1.1 + lines * 0.055));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn't draw the QR.");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(qr, 0, 0, size, size);
  ctx.textAlign = "center"; ctx.fillStyle = "#0f172a"; ctx.font = `700 ${Math.round(size * 0.044)}px system-ui, sans-serif`;
  let y = size + Math.round(size * 0.045);
  ctx.fillText(art.title.slice(0, 48), size / 2, y, size * 0.94);
  if (art.subtitle) { y += Math.round(size * 0.055); ctx.fillStyle = "#334155"; ctx.font = `600 ${Math.round(size * 0.034)}px system-ui, sans-serif`; ctx.fillText(art.subtitle.slice(0, 60), size / 2, y, size * 0.94); }
  if (art.footer) { y += Math.round(size * 0.055); ctx.fillStyle = "#64748b"; ctx.font = `600 ${Math.round(size * 0.028)}px system-ui, sans-serif`; ctx.fillText(art.footer.slice(0, 80), size / 2, y, size * 0.94); }
  return canvas;
}

const pngBytes = (canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve, reject) => canvas.toBlob(async (b) => (b ? resolve(new Uint8Array(await b.arrayBuffer())) : reject(new Error("Couldn't create the image."))), "image/png"));

export async function downloadQrPng(art: QrArt, name: string) {
  const bytes = await pngBytes(await drawQrCard(art));
  downloadBlob(new Blob([bytes as BlobPart], { type: "image/png" }), `${fileSafe(name)}_QR.png`);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
/** Vector QR for printers: the code is pure black on white with its quiet zone, text sits below it. */
export async function qrSvg(art: QrArt): Promise<string> {
  await drawQrCard(art, 600); // same link, checked by reading it back
  const raw = await QRCode.toString(art.url, { ...QR_OPTS, type: "svg" });
  const box = /viewBox="([^"]+)"/.exec(raw)?.[1];
  const inner = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(raw)?.[1];
  if (!box || !inner) throw new Error("Couldn't create the vector QR.");
  const extra = [art.subtitle, art.footer].filter((x): x is string => !!x);
  const h = 1100 + extra.length * 55;
  const text = [`<text x="500" y="1050" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="700" font-size="44" fill="#0f172a">${esc(art.title.slice(0, 48))}</text>`,
    ...extra.map((t, i) => `<text x="500" y="${1105 + i * 55}" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="600" font-size="${i === 0 && art.subtitle ? 34 : 28}" fill="#475569">${esc(t.slice(0, 80))}</text>`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 ${h}" width="1000" height="${h}"><rect width="1000" height="${h}" fill="#ffffff"/><svg x="0" y="0" width="1000" height="1000" viewBox="${box}" shape-rendering="crispEdges">${inner}</svg>${text.join("")}</svg>`;
}
export async function downloadQrSvg(art: QrArt, name: string) {
  downloadBlob(new Blob([await qrSvg(art)], { type: "image/svg+xml" }), `${fileSafe(name)}_QR.svg`);
}

/** A4 PDF: one large QR per page, or a sheet of six per page. Each QR is at least 60 mm wide on the sheet. */
export async function qrPdf(items: QrArt[], layout: "single" | "sheet"): Promise<Uint8Array> {
  if (!items.length) throw new Error("Choose at least one QR code.");
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const W = 595.28, H = 841.89;
  const perPage = layout === "sheet" ? 6 : 1;
  for (let i = 0; i < items.length; i += perPage) {
    const page = pdf.addPage([W, H]);
    const group = items.slice(i, i + perPage);
    for (let n = 0; n < group.length; n++) {
      const art = group[n];
      if (!art) continue;
      const canvas = await drawQrCard(art, 900);
      const img = await pdf.embedPng(await pngBytes(canvas));
      const ratio = canvas.height / canvas.width;
      if (layout === "single") {
        const w = 400;
        page.drawImage(img, { x: (W - w) / 2, y: (H - w * ratio) / 2, width: w, height: w * ratio });
      } else {
        const w = 215, col = n % 2, row = Math.floor(n / 2);
        const cellW = W / 2, cellH = (H - 40) / 3;
        page.drawImage(img, { x: col * cellW + (cellW - w) / 2, y: H - 20 - (row + 1) * cellH + (cellH - w * ratio) / 2, width: w, height: w * ratio });
      }
    }
  }
  return pdf.save();
}
export async function downloadQrPdf(items: QrArt[], layout: "single" | "sheet", name: string) {
  downloadBlob(new Blob([(await qrPdf(items, layout)) as BlobPart], { type: "application/pdf" }), `${fileSafe(name)}_QR.pdf`);
}
