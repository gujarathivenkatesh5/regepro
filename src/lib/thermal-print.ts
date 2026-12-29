import { formatMoneyIntl } from "./world-locale";

export type ThermalPaperPreset = "pocket_58" | "counter_80" | "a5" | "a4" | "custom";

export type ThermalConnectionMode = "browser_html" | "bluetooth_escpos" | "serial_escpos";

export interface CustomExtraLine {
  label: string;
  value: string;
}

export interface ThermalPrinterConfig {
  preset: ThermalPaperPreset;
  customWidthMm: number;
  charsPerLine: number;
  fontSizePx: number;
  marginMm: number;
  connectionMode: ThermalConnectionMode;
  baudRate: number;
  copies: number;
  feedLines: number;
  autoCut: boolean;
  showHeader: boolean;
  businessNameOverride: string;
  headerNote: string;
  taxId: string;
  showOrderMeta: boolean;
  showCustomer: boolean;
  showItemNotes: boolean;
  showTaxBreakdown: boolean;
  showPaymentStatus: boolean;
  kotShowPrices: boolean;
  upiId: string;
  extraLines: CustomExtraLine[];
  footerNote: string;
}

export interface PaperPresetMeta {
  id: ThermalPaperPreset;
  label: string;
  widthMm: number;
  charsPerLine: number;
  fontSizePx: number;
  marginMm: number;
  lineHeight: number;
}

export const THERMAL_PRESETS: Record<ThermalPaperPreset, PaperPresetMeta> = {
  pocket_58: {
    id: "pocket_58",
    label: "58mm Pocket Thermal",
    widthMm: 58,
    charsPerLine: 32,
    fontSizePx: 11,
    marginMm: 1.5,
    lineHeight: 1.3,
  },
  counter_80: {
    id: "counter_80",
    label: "80mm Counter Thermal",
    widthMm: 80,
    charsPerLine: 48,
    fontSizePx: 12,
    marginMm: 2,
    lineHeight: 1.35,
  },
  a5: {
    id: "a5",
    label: "A5 Slip",
    widthMm: 148,
    charsPerLine: 64,
    fontSizePx: 13,
    marginMm: 6,
    lineHeight: 1.4,
  },
  a4: {
    id: "a4",
    label: "A4 Sheet",
    widthMm: 210,
    charsPerLine: 80,
    fontSizePx: 14,
    marginMm: 10,
    lineHeight: 1.45,
  },
  custom: {
    id: "custom",
    label: "Custom Width",
    widthMm: 58,
    charsPerLine: 32,
    fontSizePx: 11,
    marginMm: 2,
    lineHeight: 1.3,
  },
};

export const DEFAULT_THERMAL_CONFIG: ThermalPrinterConfig = {
  preset: "pocket_58",
  customWidthMm: 58,
  charsPerLine: 32,
  fontSizePx: 11,
  marginMm: 1.5,
  connectionMode: "browser_html",
  baudRate: 9600,
  copies: 1,
  feedLines: 4,
  autoCut: true,
  showHeader: true,
  businessNameOverride: "",
  headerNote: "",
  taxId: "",
  showOrderMeta: true,
  showCustomer: true,
  showItemNotes: true,
  showTaxBreakdown: true,
  showPaymentStatus: true,
  kotShowPrices: false,
  upiId: "",
  extraLines: [],
  footerNote: "Thank you! Visit again!",
};

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeThermalConfig(
  raw?: Partial<ThermalPrinterConfig> | null,
): ThermalPrinterConfig {
  const base = DEFAULT_THERMAL_CONFIG;
  if (!raw) return { ...base, extraLines: [] };
  const preset: ThermalPaperPreset =
    raw.preset && raw.preset in THERMAL_PRESETS ? raw.preset : base.preset;
  const presetMeta = THERMAL_PRESETS[preset];
  const connectionMode: ThermalConnectionMode =
    raw.connectionMode === "bluetooth_escpos" ||
    raw.connectionMode === "serial_escpos" ||
    raw.connectionMode === "browser_html"
      ? raw.connectionMode
      : base.connectionMode;
  const extraLines = Array.isArray(raw.extraLines)
    ? raw.extraLines
        .filter((l) => l && (String(l.label ?? "").trim() || String(l.value ?? "").trim()))
        .slice(0, 8)
        .map((l) => ({
          label: String(l.label ?? "").slice(0, 40),
          value: String(l.value ?? "").slice(0, 80),
        }))
    : [];
  return {
    preset,
    customWidthMm: clampNum(raw.customWidthMm, 44, 210, presetMeta.widthMm),
    charsPerLine: Math.round(clampNum(raw.charsPerLine, 24, 80, presetMeta.charsPerLine)),
    fontSizePx: Math.round(clampNum(raw.fontSizePx, 9, 18, presetMeta.fontSizePx)),
    marginMm: clampNum(raw.marginMm, 0, 15, presetMeta.marginMm),
    connectionMode,
    baudRate: [9600, 19200, 38400, 57600, 115200].includes(Number(raw.baudRate))
      ? Number(raw.baudRate)
      : base.baudRate,
    copies: Math.round(clampNum(raw.copies, 1, 5, base.copies)),
    feedLines: Math.round(clampNum(raw.feedLines, 0, 10, base.feedLines)),
    autoCut: raw.autoCut !== undefined ? Boolean(raw.autoCut) : base.autoCut,
    showHeader: raw.showHeader !== undefined ? Boolean(raw.showHeader) : base.showHeader,
    businessNameOverride: String(raw.businessNameOverride ?? "").slice(0, 100),
    headerNote: String(raw.headerNote ?? "").slice(0, 240),
    taxId: String(raw.taxId ?? "").slice(0, 40),
    showOrderMeta:
      raw.showOrderMeta !== undefined ? Boolean(raw.showOrderMeta) : base.showOrderMeta,
    showCustomer: raw.showCustomer !== undefined ? Boolean(raw.showCustomer) : base.showCustomer,
    showItemNotes:
      raw.showItemNotes !== undefined ? Boolean(raw.showItemNotes) : base.showItemNotes,
    showTaxBreakdown:
      raw.showTaxBreakdown !== undefined ? Boolean(raw.showTaxBreakdown) : base.showTaxBreakdown,
    showPaymentStatus:
      raw.showPaymentStatus !== undefined ? Boolean(raw.showPaymentStatus) : base.showPaymentStatus,
    kotShowPrices:
      raw.kotShowPrices !== undefined ? Boolean(raw.kotShowPrices) : base.kotShowPrices,
    upiId: String(raw.upiId ?? "").slice(0, 80),
    extraLines,
    footerNote:
      raw.footerNote !== undefined ? String(raw.footerNote).slice(0, 200) : base.footerNote,
  };
}

export function resolvePaperMetrics(cfg: ThermalPrinterConfig): {
  widthMm: number;
  printableWidthMm: number;
  charsPerLine: number;
  fontSizePx: number;
  marginMm: number;
  lineHeight: number;
  pageSizeCss: string;
} {
  const meta = THERMAL_PRESETS[cfg.preset];
  const widthMm = cfg.preset === "custom" ? cfg.customWidthMm : meta.widthMm;
  const marginMm = cfg.preset === "custom" ? cfg.marginMm : meta.marginMm;
  const charsPerLine = cfg.preset === "custom" ? cfg.charsPerLine : meta.charsPerLine;
  const fontSizePx = cfg.preset === "custom" ? cfg.fontSizePx : meta.fontSizePx;
  const printableWidthMm = Math.max(36, Number((widthMm - marginMm * 2).toFixed(1)));
  const pageSizeCss =
    cfg.preset === "a4"
      ? "A4 portrait"
      : cfg.preset === "a5"
        ? "A5 portrait"
        : `${widthMm}mm auto`;
  return {
    widthMm,
    printableWidthMm,
    charsPerLine,
    fontSizePx,
    marginMm,
    lineHeight: meta.lineHeight,
    pageSizeCss,
  };
}

export type ThermalLineKind =
  | { type: "center"; text: string; bold?: boolean; large?: boolean }
  | { type: "text"; text: string; bold?: boolean; large?: boolean; indent?: number }
  | { type: "pair"; left: string; right: string; bold?: boolean; large?: boolean }
  | { type: "divider"; char?: "-" | "=" };

export interface ThermalDocument {
  title: string;
  lines: ThermalLineKind[];
}

export interface ThermalOrderItemInput {
  name: string;
  qty: number;
  price?: number | undefined;
  customizations?: string | undefined;
  specialNote?: string | undefined;
}

export interface ThermalOrderInput {
  orderNo: number | string;
  businessName?: string | undefined;
  tableLabel?: string | undefined;
  orderType?: string | undefined;
  customerName?: string | undefined;
  customerPhone?: string | undefined;
  createdAt?: string | undefined;
  status?: string | undefined;
  paymentStatus?: string | undefined;
  items: ThermalOrderItemInput[];
  subtotal?: number | undefined;
  discount?: number | undefined;
  serviceCharge?: number | undefined;
  taxTotal?: number | undefined;
  grandTotal: number;
  taxLabel?: string | undefined;
  taxId?: string | undefined;
  paidAmount?: number | undefined;
  note?: string | undefined;
  currency?: string | undefined;
  locale?: string | undefined;
}

export interface ThermalKotItemInput {
  name: string;
  qty: number;
  customizations?: string | undefined;
  specialNote?: string | undefined;
  status?: string | undefined;
  price?: number | undefined;
}

export interface ThermalKotInput {
  ticketNo: string;
  ticketKind?: "kot" | "bot" | undefined;
  stationName?: string | undefined;
  businessName?: string | undefined;
  tableLabel?: string | undefined;
  orderType?: string | undefined;
  waiterName?: string | undefined;
  priority?: "normal" | "rush" | "vip" | undefined;
  isModification?: boolean | undefined;
  isCancellation?: boolean | undefined;
  reprintCount?: number | undefined;
  createdAt?: string | undefined;
  note?: string | undefined;
  items: ThermalKotItemInput[];
  currency?: string | undefined;
  locale?: string | undefined;
}

export function wrapText(text: string, width: number): string[] {
  const clean = text.replace(/\r/g, "").trim();
  if (!clean) return [];
  const safeWidth = Math.max(12, width);
  const out: string[] = [];
  for (const para of clean.split("\n")) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let cur = "";
    for (const word of words) {
      if (word.length > safeWidth) {
        if (cur) {
          out.push(cur);
          cur = "";
        }
        for (let i = 0; i < word.length; i += safeWidth) {
          out.push(word.slice(i, i + safeWidth));
        }
        continue;
      }
      const next = cur ? `${cur} ${word}` : word;
      if (next.length <= safeWidth) {
        cur = next;
      } else {
        out.push(cur);
        cur = word;
      }
    }
    if (cur) out.push(cur);
  }
  return out;
}

export function formatKeyValueLine(left: string, right: string, width: number): string {
  const safeW = Math.max(16, width);
  const r = right.trim();
  const maxLeft = Math.max(4, safeW - r.length - 1);
  const l =
    left.trim().length > maxLeft ? `${left.trim().slice(0, Math.max(1, maxLeft - 1))}.` : left.trim();
  const spaces = Math.max(1, safeW - l.length - r.length);
  return `${l}${" ".repeat(spaces)}${r}`;
}

function fmtMoney(n: number, currency = "USD", locale = "en-US"): string {
  return formatMoneyIntl(Number(n) || 0, currency, locale);
}

function fmtDateTime(iso?: string, locale?: string): string {
  if (!iso) return new Date().toLocaleString(locale || undefined);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(locale || undefined, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function appendCustomAdditionalLines(
  lines: ThermalLineKind[],
  cfg: ThermalPrinterConfig,
  cols: number,
  fallbackTaxId?: string,
) {
  const activeExtras = cfg.extraLines.filter((l) => l.label.trim() || l.value.trim());
  const upi = cfg.upiId.trim();
  const footer = cfg.footerNote.trim();
  const effTaxId = cfg.taxId.trim() || (fallbackTaxId ?? "").trim();

  if (activeExtras.length > 0 || upi || (effTaxId && !cfg.showHeader)) {
    lines.push({ type: "divider", char: "-" });
    for (const ex of activeExtras) {
      const k = ex.label.trim();
      const v = ex.value.trim();
      if (k && v) {
        if (k.length + v.length + 1 <= cols) {
          lines.push({ type: "pair", left: k, right: v });
        } else {
          lines.push({ type: "text", text: `${k}: ${v}` });
        }
      } else {
        lines.push({ type: "text", text: k || v });
      }
    }
    if (upi) {
      lines.push({ type: "center", text: `UPI Pay: ${upi}`, bold: true });
    }
    if (effTaxId && !cfg.showHeader) {
      lines.push({ type: "text", text: `Tax ID: ${effTaxId}` });
    }
  }
  if (footer) {
    lines.push({ type: "divider", char: "-" });
    for (const row of wrapText(footer, cols)) {
      lines.push({ type: "center", text: row });
    }
  }
}

export function buildThermalOrderDocument(
  order: ThermalOrderInput,
  rawCfg?: Partial<ThermalPrinterConfig>,
): ThermalDocument {
  const cfg = normalizeThermalConfig(rawCfg);
  const { charsPerLine: cols } = resolvePaperMetrics(cfg);
  const currency = order.currency || "USD";
  const locale = order.locale || "en-US";
  const lines: ThermalLineKind[] = [];
  const bizTitle = cfg.businessNameOverride.trim() || (order.businessName ?? "").trim() || "RECEIPT";
  const taxId = cfg.taxId.trim() || (order.taxId ?? "").trim();

  if (cfg.showHeader) {
    for (const row of wrapText(bizTitle, cols)) {
      lines.push({ type: "center", text: row, bold: true, large: true });
    }
    if (cfg.headerNote.trim()) {
      for (const row of wrapText(cfg.headerNote, cols)) {
        lines.push({ type: "center", text: row });
      }
    }
    if (taxId) {
      lines.push({ type: "center", text: `${order.taxLabel || "Tax"} ID: ${taxId}` });
    }
    lines.push({ type: "divider", char: "=" });
  }

  if (cfg.showOrderMeta) {
    const channel = order.tableLabel
      ? `Table ${order.tableLabel}`
      : (order.orderType || "Order").replace(/_/g, " ").toUpperCase();
    lines.push({ type: "pair", left: `Order #${order.orderNo}`, right: channel, bold: true });
    lines.push({ type: "pair", left: "Time", right: fmtDateTime(order.createdAt, locale) });
    if (order.status) {
      lines.push({ type: "pair", left: "Status", right: order.status.toUpperCase() });
    }
  }

  if (cfg.showCustomer && (order.customerName?.trim() || order.customerPhone?.trim())) {
    lines.push({
      type: "text",
      text: `Guest: ${order.customerName?.trim() || "Walk-in"}${order.customerPhone ? ` (${order.customerPhone})` : ""}`,
    });
  }

  lines.push({ type: "divider", char: "-" });
  lines.push({ type: "pair", left: "ITEM", right: "AMT", bold: true });
  lines.push({ type: "divider", char: "-" });

  for (const item of order.items) {
    const qtyPrefix = `${item.qty}x `;
    const lineAmt =
      item.price !== undefined ? fmtMoney((Number(item.price) || 0) * item.qty, currency, locale) : "";
    if (lineAmt) {
      lines.push({ type: "pair", left: `${qtyPrefix}${item.name}`, right: lineAmt, bold: true });
    } else {
      lines.push({ type: "text", text: `${qtyPrefix}${item.name}`, bold: true });
    }
    if (cfg.showItemNotes) {
      if (item.customizations?.trim()) {
        for (const r of wrapText(`+ ${item.customizations}`, cols - 2)) {
          lines.push({ type: "text", text: r, indent: 2 });
        }
      }
      if (item.specialNote?.trim()) {
        for (const r of wrapText(`Note: ${item.specialNote}`, cols - 2)) {
          lines.push({ type: "text", text: r, indent: 2 });
        }
      }
    }
  }

  if (order.note?.trim()) {
    lines.push({ type: "divider", char: "-" });
    for (const r of wrapText(`Order Note: ${order.note}`, cols)) {
      lines.push({ type: "text", text: r });
    }
  }

  lines.push({ type: "divider", char: "-" });
  if (cfg.showTaxBreakdown) {
    if (order.subtotal !== undefined && order.subtotal !== order.grandTotal) {
      lines.push({
        type: "pair",
        left: "Subtotal",
        right: fmtMoney(order.subtotal, currency, locale),
      });
    }
    if (Number(order.discount ?? 0) > 0) {
      lines.push({
        type: "pair",
        left: "Discount",
        right: `-${fmtMoney(Number(order.discount ?? 0), currency, locale)}`,
      });
    }
    if (Number(order.serviceCharge ?? 0) > 0) {
      lines.push({
        type: "pair",
        left: "Service Charge",
        right: fmtMoney(Number(order.serviceCharge ?? 0), currency, locale),
      });
    }
    if (Number(order.taxTotal ?? 0) > 0) {
      lines.push({
        type: "pair",
        left: order.taxLabel || "Tax",
        right: fmtMoney(Number(order.taxTotal ?? 0), currency, locale),
      });
    }
  }

  lines.push({
    type: "pair",
    left: "TOTAL",
    right: fmtMoney(order.grandTotal, currency, locale),
    bold: true,
    large: true,
  });

  if (cfg.showPaymentStatus && order.paymentStatus) {
    const paidTxt =
      order.paidAmount !== undefined && order.paidAmount > 0 && order.paidAmount < order.grandTotal
        ? `${order.paymentStatus.toUpperCase()} (${fmtMoney(order.paidAmount, currency, locale)})`
        : order.paymentStatus.toUpperCase();
    lines.push({ type: "pair", left: "Payment", right: paidTxt });
  }

  appendCustomAdditionalLines(lines, cfg, cols, order.taxId);
  return { title: `Order #${order.orderNo}`, lines };
}

export function buildThermalKotDocument(
  ticket: ThermalKotInput,
  rawCfg?: Partial<ThermalPrinterConfig>,
): ThermalDocument {
  const cfg = normalizeThermalConfig(rawCfg);
  const { charsPerLine: cols } = resolvePaperMetrics(cfg);
  const currency = ticket.currency || "USD";
  const locale = ticket.locale || "en-US";
  const lines: ThermalLineKind[] = [];
  const kindLabel = ticket.ticketKind === "bot" ? "BAR ORDER (BOT)" : "KITCHEN ORDER (KOT)";
  const bizTitle = cfg.businessNameOverride.trim() || (ticket.businessName ?? "").trim();

  if (cfg.showHeader && bizTitle) {
    for (const row of wrapText(bizTitle, cols)) {
      lines.push({ type: "center", text: row, bold: true });
    }
  }
  lines.push({ type: "center", text: kindLabel, bold: true });
  lines.push({ type: "center", text: ticket.ticketNo, bold: true, large: true });
  if (ticket.stationName?.trim()) {
    lines.push({ type: "center", text: `[${ticket.stationName.trim()}]`, bold: true });
  }
  if (ticket.priority && ticket.priority !== "normal") {
    lines.push({ type: "center", text: `*** ${ticket.priority.toUpperCase()} ***`, bold: true });
  }
  if (ticket.isCancellation) {
    lines.push({ type: "center", text: "*** CANCELLED TICKET ***", bold: true });
  } else if (ticket.isModification) {
    lines.push({ type: "center", text: "*** MODIFICATION ***", bold: true });
  }
  if ((ticket.reprintCount ?? 0) > 0) {
    lines.push({ type: "center", text: `REPRINT #${(ticket.reprintCount ?? 0) + 1}` });
  }
  lines.push({ type: "divider", char: "=" });

  if (cfg.showOrderMeta) {
    const channel = ticket.tableLabel
      ? `Table ${ticket.tableLabel}`
      : (ticket.orderType || "Order").replace(/_/g, " ").toUpperCase();
    lines.push({ type: "pair", left: channel, right: fmtDateTime(ticket.createdAt, locale), bold: true });
    if (ticket.waiterName?.trim()) {
      lines.push({ type: "text", text: `Staff: ${ticket.waiterName.trim()}` });
    }
    lines.push({ type: "divider", char: "-" });
  }

  for (const item of ticket.items) {
    if (item.status === "cancelled" || item.status === "rejected") continue;
    const label = `${item.qty}x ${item.name}`;
    if (cfg.kotShowPrices && item.price !== undefined) {
      lines.push({
        type: "pair",
        left: label,
        right: fmtMoney(item.price * item.qty, currency, locale),
        bold: true,
        large: true,
      });
    } else {
      for (const row of wrapText(label, cols)) {
        lines.push({ type: "text", text: row, bold: true, large: true });
      }
    }
    if (cfg.showItemNotes) {
      if (item.customizations?.trim()) {
        for (const r of wrapText(`+ ${item.customizations}`, cols - 2)) {
          lines.push({ type: "text", text: r, indent: 2 });
        }
      }
      if (item.specialNote?.trim()) {
        for (const r of wrapText(`NOTE: ${item.specialNote}`, cols - 2)) {
          lines.push({ type: "text", text: r, bold: true, indent: 2 });
        }
      }
    }
  }

  if (ticket.note?.trim()) {
    lines.push({ type: "divider", char: "-" });
    for (const row of wrapText(`NOTE: ${ticket.note}`, cols)) {
      lines.push({ type: "text", text: row, bold: true });
    }
  }

  appendCustomAdditionalLines(lines, cfg, cols);
  return { title: `${kindLabel} ${ticket.ticketNo}`, lines };
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderDocumentBodyHtml(
  doc: ThermalDocument,
  cols: number,
): string {
  const parts: string[] = [];
  for (const line of doc.lines) {
    if (line.type === "divider") {
      parts.push(`<div class="div">${escapeHtml((line.char ?? "-").repeat(Math.min(cols, 48)))}</div>`);
    } else if (line.type === "center") {
      const cls = ["row", "center", line.bold ? "bold" : "", line.large ? "large" : ""]
        .filter(Boolean)
        .join(" ");
      parts.push(`<div class="${cls}">${escapeHtml(line.text)}</div>`);
    } else if (line.type === "pair") {
      const cls = ["pair", line.bold ? "bold" : "", line.large ? "large" : ""]
        .filter(Boolean)
        .join(" ");
      parts.push(
        `<div class="${cls}"><span class="l">${escapeHtml(line.left)}</span><span class="r">${escapeHtml(line.right)}</span></div>`,
      );
    } else {
      const cls = ["row", line.bold ? "bold" : "", line.large ? "large" : ""]
        .filter(Boolean)
        .join(" ");
      const pad = line.indent ? ` style="padding-left:${line.indent * 4}px"` : "";
      parts.push(`<div class="${cls}"${pad}>${escapeHtml(line.text)}</div>`);
    }
  }
  return parts.join("");
}

export function buildPrintableHtml(
  doc: ThermalDocument,
  rawCfg?: Partial<ThermalPrinterConfig>,
): string {
  const cfg = normalizeThermalConfig(rawCfg);
  const m = resolvePaperMetrics(cfg);
  const bodyInner = renderDocumentBodyHtml(doc, m.charsPerLine);
  const copiesHtml = Array.from({ length: cfg.copies }, (_, idx) => {
    const breakCls = idx < cfg.copies - 1 ? " ticket-copy page-break" : " ticket-copy";
    return `<section class="${breakCls}">${bodyInner}</section>`;
  }).join("");
  const bottomFeedPad = Math.max(0, cfg.feedLines * 3);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(doc.title)}</title>
<style>
@page { size: ${m.pageSizeCss}; margin: ${m.marginMm}mm; }
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: ${m.printableWidthMm}mm;
  background: #ffffff;
  color: #000000;
  font-family: ui-monospace, "SF Mono", "Courier New", Menlo, Consolas, monospace;
  font-size: ${m.fontSizePx}px;
  line-height: ${m.lineHeight};
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.ticket-copy {
  width: 100%;
  padding-bottom: ${bottomFeedPad}mm;
}
.page-break {
  page-break-after: always;
  break-after: page;
}
.row {
  word-break: break-word;
  white-space: pre-wrap;
}
.center { text-align: center; }
.bold { font-weight: 700; }
.large { font-size: ${Math.round(m.fontSizePx * 1.28)}px; line-height: 1.25; }
.div {
  overflow: hidden;
  white-space: nowrap;
  margin: 3px 0;
  letter-spacing: -0.3px;
}
.pair {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 6px;
}
.pair .l { flex: 1 1 auto; word-break: break-word; }
.pair .r { flex: 0 0 auto; white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums; }
@media print {
  html, body { width: ${m.printableWidthMm}mm; }
}
</style>
</head>
<body>${copiesHtml}</body>
</html>`;
}

function toAsciiEscPos(s: string): string {
  return s
    .replaceAll("₹", "Rs.")
    .replaceAll("€", "EUR ")
    .replaceAll("£", "GBP ")
    .replaceAll("×", "x")
    .replaceAll("—", "-")
    .replaceAll("–", "-")
    .replaceAll("·", ".")
    .replaceAll("•", "*")
    .replace(/[^\x20-\x7E\n]/g, " ");
}

export function buildEscPosBytes(
  doc: ThermalDocument,
  rawCfg?: Partial<ThermalPrinterConfig>,
): Uint8Array {
  const cfg = normalizeThermalConfig(rawCfg);
  const { charsPerLine: cols } = resolvePaperMetrics(cfg);
  const bytes: number[] = [];

  const pushStr = (s: string) => {
    const clean = toAsciiEscPos(s);
    for (let i = 0; i < clean.length; i++) {
      bytes.push(clean.charCodeAt(i) & 0x7f);
    }
  };
  const cmd = (...vals: number[]) => {
    for (const v of vals) bytes.push(v & 0xff);
  };

  for (let copy = 0; copy < cfg.copies; copy++) {
    // ESC @ (Initialize printer)
    cmd(0x1b, 0x40);
    for (const line of doc.lines) {
      if (line.type === "divider") {
        cmd(0x1b, 0x61, 0x00, 0x1b, 0x45, 0x00, 0x1d, 0x21, 0x00);
        pushStr((line.char ?? "-").repeat(cols));
        cmd(0x0a);
        continue;
      }
      if (line.type === "center") {
        cmd(0x1b, 0x61, 0x01);
        cmd(0x1b, 0x45, line.bold ? 0x01 : 0x00);
        cmd(0x1d, 0x21, line.large ? 0x11 : 0x00);
        const effCols = line.large ? Math.max(12, Math.floor(cols / 2)) : cols;
        for (const r of wrapText(line.text, effCols)) {
          pushStr(r);
          cmd(0x0a);
        }
        continue;
      }
      cmd(0x1b, 0x61, 0x00);
      cmd(0x1b, 0x45, line.bold ? 0x01 : 0x00);
      cmd(0x1d, 0x21, line.large ? 0x01 : 0x00);
      if (line.type === "pair") {
        pushStr(formatKeyValueLine(toAsciiEscPos(line.left), toAsciiEscPos(line.right), cols));
        cmd(0x0a);
      } else {
        const pad = line.indent ? " ".repeat(line.indent) : "";
        for (const r of wrapText(`${pad}${line.text}`, cols)) {
          pushStr(`${pad}${r}`.slice(0, cols));
          cmd(0x0a);
        }
      }
    }
    // Reset formatting and feed paper
    cmd(0x1b, 0x61, 0x00, 0x1b, 0x45, 0x00, 0x1d, 0x21, 0x00);
    if (cfg.feedLines > 0) {
      cmd(0x1b, 0x64, cfg.feedLines);
    }
    if (cfg.autoCut) {
      // GS V 66 0 (partial cut with feed)
      cmd(0x1d, 0x56, 0x42, 0x00);
    }
  }

  return new Uint8Array(bytes);
}
