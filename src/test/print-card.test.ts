import { describe, expect, it } from "vitest";
import {
  CARD_SIZES, bulkSummary, cardDimensions, customSizeProblem, keepInside, linkProblem, mmToPx, ndefUriBytes, outsideSafeArea, qrPrintProblems, smallestChip, splitDuplicates,
  type CardElement,
} from "@/lib/print-card/model";
import { TEMPLATE_KEYS, buildTemplate, placePlatformLine } from "@/lib/print-card/templates";
import { approxMeasure, pageBox, qrMatrix, renderSideSvg } from "@/lib/print-card/svg";
import type { CardData } from "@/lib/print-card/model";

const data: CardData = {
  businessName: "Pista House", staffName: "Ravi", department: "Front desk", website: "pistahouse.in", phone: "9000000000", email: "", address: "", instagram: "", facebook: "",
  qrLabel: "Staff — Ravi", actionText: "SCAN OR TAP TO REVIEW", tagline: "Hyderabad", logoUrl: "", platformLine: "Powered by Business Growth OS · Call 8885288817",
};

describe("card sizes", () => {
  it("CR80 is 85.60 × 53.98 mm and is the first (default) preset", () => {
    expect(CARD_SIZES[0]).toMatchObject({ key: "cr80", w: 85.6, h: 53.98 });
    expect(cardDimensions("cr80", "landscape")).toEqual({ w: 85.6, h: 53.98 });
    expect(cardDimensions("cr80", "portrait")).toEqual({ w: 53.98, h: 85.6 });
  });
  it("business card presets", () => {
    expect(cardDimensions("bc90x50", "landscape")).toEqual({ w: 90, h: 50 });
    expect(cardDimensions("bc90x55", "landscape")).toEqual({ w: 90, h: 55 });
  });
  it("custom sizes use the given millimetres and are validated", () => {
    expect(cardDimensions("custom", "landscape", { w: 100, h: 60 })).toEqual({ w: 100, h: 60 });
    expect(customSizeProblem(10, 60)).toMatch(/at least/);
    expect(customSizeProblem(100, 60)).toBeNull();
  });
  it("300 DPI pixels match the physical size", () => {
    expect(mmToPx(85.6)).toBe(1011);
    expect(mmToPx(53.98)).toBe(638);
  });
  it("PDF/SVG page is exactly the card size without bleed, and adds 3 mm bleed each side with bleed", () => {
    const d = buildTemplate("minimal_white", 85.6, 53.98, { doubleSided: true });
    expect(pageBox(85.6, 53.98, d, { bleed: false, cropMarks: false })).toMatchObject({ w: 85.6, h: 53.98 });
    expect(pageBox(85.6, 53.98, d, { bleed: true, cropMarks: false })).toMatchObject({ w: 91.6, h: 59.98 });
  });
});

describe("safe area", () => {
  const el: CardElement = { id: "a", type: "text", name: "t", x: -5, y: 50, w: 200, h: 10 };
  it("content is pulled inside the safe area and shrunk to fit", () => {
    const k = keepInside(el, 85.6, 53.98, 3, 3);
    expect(k.x).toBe(3);
    expect(k.w).toBeCloseTo(79.6);
    expect(outsideSafeArea(k, 85.6, 53.98, 3)).toBe(false);
  });
  it("QR codes always stay square", () => {
    const k = keepInside({ id: "q", type: "qr", name: "q", x: 10, y: 5, w: 40, h: 25 }, 85.6, 53.98, 3, 3);
    expect(k.w).toBe(k.h);
  });
  it("every template keeps all content inside the safe area for every size and orientation", () => {
    for (const key of TEMPLATE_KEYS) for (const size of ["cr80", "bc90x50", "bc90x55"] as const) for (const o of ["landscape", "portrait"] as const) {
      const { w, h } = cardDimensions(size, o);
      const d = buildTemplate(key, w, h, { doubleSided: true });
      for (const e of [...d.front.elements, ...d.back.elements]) expect(outsideSafeArea(e, w, h, d.safeMm), `${key} ${size} ${o} ${e.name}`).toBe(false);
    }
  });
});

describe("platform line", () => {
  it("is on the back when double-sided and on the front when single-sided, exactly once", () => {
    const d = buildTemplate("minimal_white", 85.6, 53.98, { doubleSided: true });
    expect(d.back.elements.filter((e) => e.type === "platform")).toHaveLength(1);
    expect(d.front.elements.some((e) => e.type === "platform")).toBe(false);
    const single = placePlatformLine(d, 85.6, 53.98, false);
    expect(single.front.elements.filter((e) => e.type === "platform")).toHaveLength(1);
    expect(single.back.elements.some((e) => e.type === "platform")).toBe(false);
  });
  it("cannot be hidden", () => {
    const d = buildTemplate("minimal_white", 85.6, 53.98, { doubleSided: true });
    d.back.elements = d.back.elements.map((e) => (e.type === "platform" ? { ...e, hidden: true } : e));
    const fixed = placePlatformLine(d, 85.6, 53.98, true);
    expect(fixed.back.elements.find((e) => e.type === "platform")?.hidden).toBe(false);
  });
});

describe("QR print checks", () => {
  const url = "https://reviewgeniepro.in/review/BIZ-ABCD1234?src=qr";
  it("a 30 mm dark-on-white QR is fine", () => {
    expect(qrPrintProblems({ url, sizeMm: 30, color: "#000000", bg: "#ffffff" })).toEqual([]);
  });
  it("too small, low contrast and inverted QR codes are flagged", () => {
    expect(qrPrintProblems({ url, sizeMm: 10, color: "#000000", bg: "#ffffff" }).join(" ")).toMatch(/at least 15 mm/);
    expect(qrPrintProblems({ url, sizeMm: 30, color: "#cccccc", bg: "#ffffff" }).join(" ")).toMatch(/too similar/);
    expect(qrPrintProblems({ url, sizeMm: 30, color: "#ffffff", bg: "#000000" }).join(" ")).toMatch(/inverted/);
  });
  it("the SVG encodes the card's own link (QR drawn from the stored URL)", () => {
    const d = buildTemplate("minimal_white", 85.6, 53.98, { doubleSided: false });
    const svg = renderSideSvg({ design: d, side: d.front, w: 85.6, h: 53.98, data, urls: { primary: url }, images: {}, measure: approxMeasure, mode: { bleed: false, cropMarks: false, guides: false, rounded: false } });
    expect(svg).toContain(qrMatrix(url).path);
    expect(svg).toContain('viewBox="0 0 85.6 53.98"');
    expect(svg).toContain("Pista House");
  });
});

describe("links and NFC", () => {
  it("only https links are accepted", () => {
    expect(linkProblem("http://x.com")).toMatch(/secure/);
    expect(linkProblem("javascript:alert(1)")).toBeTruthy();
    expect(linkProblem("https://reviewgeniepro.in/s/ABC")).toBeNull();
  });
  it("NDEF size uses the https:// prefix byte and picks the smallest chip", () => {
    // record: header + type length + payload length + "U" + (prefix byte + "a.in") = 9; + TLV (2) + terminator (1)
    expect(ndefUriBytes("https://a.in")).toBe(12);
    expect(smallestChip("https://reviewgeniepro.in/review/BIZ-ABCD1234")).toBe("NTAG213");
    expect(smallestChip(`https://x.in/${"a".repeat(400)}`)).toBe("NTAG215");
  });
});

describe("bulk", () => {
  it("duplicates are cards with the same printed link", () => {
    const r = splitDuplicates([
      { key: "1", url: "https://a.in/r/1?src=x", label: "A" },
      { key: "2", url: "https://a.in/r/1?src=x#top", label: "B" },
      { key: "3", url: "https://a.in/r/1?src=y", label: "C" },
    ]);
    expect(r.unique.map((x) => x.key)).toEqual(["1", "3"]);
    expect(r.duplicates.map((x) => x.key)).toEqual(["2"]);
  });
  it("summary counts pages and print quantity", () => {
    expect(bulkSummary(10, true, 50)).toEqual({ designs: 10, sides: 2, pages: 20, printQuantity: 500 });
    expect(bulkSummary(3, false, 0)).toEqual({ designs: 3, sides: 1, pages: 3, printQuantity: 3 });
  });
});
