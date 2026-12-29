import { describe, expect, it } from "vitest";
import {
  buildEscPosBytes,
  buildPrintableHtml,
  buildThermalKotDocument,
  buildThermalOrderDocument,
  DEFAULT_THERMAL_CONFIG,
  formatKeyValueLine,
  normalizeThermalConfig,
  resolvePaperMetrics,
  wrapText,
} from "@/lib/thermal-print";

describe("pocket thermal & custom additional print engine", () => {
  it("resolves 58mm pocket paper metrics with 32 columns by default", () => {
    const cfg = normalizeThermalConfig();
    const metrics = resolvePaperMetrics(cfg);
    expect(cfg.preset).toBe("pocket_58");
    expect(metrics.widthMm).toBe(58);
    expect(metrics.charsPerLine).toBe(32);
    expect(metrics.pageSizeCss).toBe("58mm auto");
  });

  it("clamps custom width, copies, feed lines, and chars per line safely", () => {
    const cfg = normalizeThermalConfig({
      preset: "custom",
      customWidthMm: 72,
      charsPerLine: 42,
      copies: 9,
      feedLines: 25,
      extraLines: [
        { label: "Wi-Fi", value: "Guest2026" },
        { label: "Counter", value: "Desk 2" },
      ],
    });
    const metrics = resolvePaperMetrics(cfg);
    expect(metrics.widthMm).toBe(72);
    expect(metrics.charsPerLine).toBe(42);
    expect(metrics.pageSizeCss).toBe("72mm auto");
    expect(cfg.copies).toBe(5);
    expect(cfg.feedLines).toBe(10);
    expect(cfg.extraLines).toHaveLength(2);
  });

  it("wraps long lines and formats right-aligned columns cleanly for 32-col pocket roll", () => {
    const wrapped = wrapText("Paneer Butter Masala With Garlic Naan Combo", 32);
    expect(wrapped.length).toBe(2);
    expect(wrapped.every((l) => l.length <= 32)).toBe(true);

    const line = formatKeyValueLine("TOTAL", "Rs.1,250.00", 32);
    expect(line).toHaveLength(32);
    expect(line.startsWith("TOTAL")).toBe(true);
    expect(line.endsWith("Rs.1,250.00")).toBe(true);
  });

  it("includes custom additional header, extra lines, UPI pay, and footer on order receipt", () => {
    const doc = buildThermalOrderDocument(
      {
        orderNo: 42,
        businessName: "Udipi's Upahar",
        tableLabel: "T5",
        customerName: "Asha",
        paymentStatus: "paid",
        currency: "INR",
        locale: "en-IN",
        items: [{ name: "Masala Dosa", qty: 2, price: 90 }],
        subtotal: 180,
        taxTotal: 9,
        grandTotal: 189,
      },
      {
        ...DEFAULT_THERMAL_CONFIG,
        preset: "pocket_58",
        businessNameOverride: "Udipi Express Branch",
        headerNote: "FSSAI 1029384756 · Main Road",
        taxId: "37ABCDE1234F1Z5",
        upiId: "udipi@upi",
        extraLines: [{ label: "Token", value: "A-19" }],
        footerNote: "Come back soon!",
      },
    );

    const flat = doc.lines
      .map((l) => (l.type === "pair" ? `${l.left} ${l.right}` : l.type === "divider" ? "---" : l.text))
      .join("\n");
    expect(flat).toContain("Udipi Express Branch");
    expect(flat).toContain("FSSAI 1029384756");
    expect(flat).toContain("37ABCDE1234F1Z5");
    expect(flat).toContain("Order #42");
    expect(flat).toContain("Token A-19");
    expect(flat).toContain("UPI Pay: udipi@upi");
    expect(flat).toContain("Come back soon!");
  });

  it("omits prices on KOT by default unless kotShowPrices is enabled", () => {
    const kotNoPrice = buildThermalKotDocument(
      {
        ticketNo: "KOT-1-1",
        ticketKind: "kot",
        stationName: "Main Kitchen",
        tableLabel: "T1",
        priority: "rush",
        items: [{ name: "Tiffin", qty: 1, price: 120 }],
        currency: "INR",
        locale: "en-IN",
      },
      { kotShowPrices: false },
    );
    expect(kotNoPrice.lines.some((l) => l.type === "pair" && l.left.includes("Tiffin"))).toBe(false);

    const kotWithPrice = buildThermalKotDocument(
      {
        ticketNo: "KOT-1-1",
        ticketKind: "kot",
        items: [{ name: "Tiffin", qty: 1, price: 120 }],
        currency: "INR",
        locale: "en-IN",
      },
      { kotShowPrices: true },
    );
    expect(kotWithPrice.lines.some((l) => l.type === "pair" && l.left.includes("Tiffin"))).toBe(true);
  });

  it("renders isolated HTML with exact @page size, escaped user text, and multi-copy breaks", () => {
    const doc = buildThermalKotDocument(
      {
        ticketNo: "KOT-9",
        items: [{ name: "<Spicy> Wings", qty: 1 }],
      },
      { preset: "pocket_58", copies: 2 },
    );
    const html = buildPrintableHtml(doc, { preset: "pocket_58", copies: 2 });
    expect(html).toContain("@page { size: 58mm auto; margin: 1.5mm; }");
    expect(html).toContain("&lt;Spicy&gt; Wings");
    expect(html).toContain("page-break");
    expect(html.match(/class="[^"]*ticket-copy/g)?.length).toBe(2);
  });

  it("emits valid ESC/POS init, text, feed, and cut commands", () => {
    const doc = buildThermalOrderDocument(
      {
        orderNo: 7,
        currency: "INR",
        locale: "en-IN",
        items: [{ name: "Tea", qty: 1, price: 20 }],
        grandTotal: 20,
      },
      { preset: "pocket_58", feedLines: 3, autoCut: true },
    );
    const bytes = buildEscPosBytes(doc, { preset: "pocket_58", feedLines: 3, autoCut: true });
    expect(bytes[0]).toBe(0x1b);
    expect(bytes[1]).toBe(0x40);
    // Partial cut GS V 66 0 at end
    expect(bytes.slice(-4)).toEqual(new Uint8Array([0x1d, 0x56, 0x42, 0x00]));
    const ascii = new TextDecoder().decode(bytes);
    expect(ascii).toContain("Order #7");
    expect(ascii).toContain("Rs.");
  });
});
