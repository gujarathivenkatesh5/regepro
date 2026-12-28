import QRCode from "qrcode";

// Print-ready QR sheets. The encoded link is the permanent /s/<code> link, so the print never has to change.
export const SHEET_LAYOUTS = [
  { key: "sticker", label: "Stickers 40 mm (4 per row)", sizeMm: 40, perRow: 4 },
  { key: "label", label: "Labels 50 mm (3 per row)", sizeMm: 50, perRow: 3 },
  { key: "card", label: "Cards 85 × 55 mm (2 per row)", sizeMm: 45, perRow: 2 },
  { key: "poster", label: "Table / counter posters A6 (1 per row)", sizeMm: 90, perRow: 1 },
] as const;
export type SheetLayout = (typeof SHEET_LAYOUTS)[number]["key"];

/** Texts printed under each code on a stock sheet; each has its own colour. QR modules stay black. */
export const SHEET_TEXTS = [
  { key: "caption", label: "Caption", fallback: "#000000" },
  { key: "code", label: "Code ID", fallback: "#000000" },
] as const;
export type SheetText = (typeof SHEET_TEXTS)[number]["key"];
export type SheetColors = Partial<Record<SheetText, string>>;

export function sheetTextColor(colors: SheetColors | undefined, key: SheetText): string {
  const v = colors?.[key]?.trim().toLowerCase();
  return v && /^#[0-9a-f]{6}$/.test(v) ? v : SHEET_TEXTS.find((t) => t.key === key)!.fallback;
}

/** QR readability: printed QR codes under 20 mm are hard to scan from a phone. */
export function readabilityWarning(sizeMm: number): string | null {
  return sizeMm < 20 ? "QR codes smaller than 20 mm may not scan reliably." : null;
}

function esc(v: string) {
    return v.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

/** Reserve during the click, before QR generation or fetching can lose browser activation. */
export function reservePrintWindow(): Window {
  const w = window.open("", "_blank");
  if (!w) throw new Error("Allow pop-ups to open the print sheet");
  w.opener = null;
  w.document.write("<!doctype html><title>Preparing QR print sheet</title><p>Preparing print sheet…</p>");
  w.document.close();
  return w;
}

export async function openPrintSheet(items: { code: string; url: string; caption: string }[], layoutKey: SheetLayout, title: string, reserved?: Window, colors?: SheetColors) {
  if (!items.length) { reserved?.close(); throw new Error("No printable codes selected"); }
  const w = reserved ?? reservePrintWindow();
  try {
    const layout = SHEET_LAYOUTS.find((l) => l.key === layoutKey) ?? SHEET_LAYOUTS[0];
    const svgs = await Promise.all(items.map((i) => QRCode.toString(i.url, { type: "svg", errorCorrectionLevel: "M", margin: 2 })));
    if (w.closed) throw new Error("The print window was closed");
    const cells = items.map((i, n) => `<div class="cell"><div class="qr">${svgs[n] ?? ""}</div><div class="cap">${esc(i.caption)}</div><div class="code">${esc(i.code)}</div></div>`).join("");
    w.document.open();
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:A4;margin:10mm}body{font-family:system-ui,sans-serif;margin:0}
.grid{display:grid;grid-template-columns:repeat(${layout.perRow},1fr);gap:3mm}
.cell{box-sizing:border-box;border:0.2mm dashed #999;padding:1mm;text-align:center;break-inside:avoid}
.qr svg{width:${layout.sizeMm}mm;height:${layout.sizeMm}mm}
.cap{font-size:9pt;margin-top:1mm;color:${sheetTextColor(colors, "caption")}}.code{font:bold 10pt monospace;letter-spacing:0;color:${sheetTextColor(colors, "code")}}
</style></head><body><div class="grid">${cells}</div></body></html>`);
    w.document.close();
    w.setTimeout(() => { if (!w.closed) w.print(); }, 300);
  } catch (error) { w.close(); throw error; }
}

/** CSV text for code lists. Typed text that starts like a spreadsheet formula (=, +, -, @, tab, CR) is neutralised. */
export function smartCsv(rows: (string | number | null)[][]): string {
  return rows.map((r) => r.map((c) => {
    const raw = String(c ?? "");
    const safe = typeof c === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  }).join(",")).join("\n");
}

export function downloadCsv(name: string, rows: (string | number | null)[][]) {
  const csv = `\uFEFF${smartCsv(rows).replace(/\n/g, "\r\n")}`;
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
