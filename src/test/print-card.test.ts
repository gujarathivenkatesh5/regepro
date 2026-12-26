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
    expect(customSizeProblem(4, 60)).toMatch(/at least/);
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

describe("placeholders", () => {
  it("fills aliases and uses the fallback when a value is missing", async () => {
    const { fillTokens } = await import("@/lib/print-card/model");
    expect(fillTokens("{{business_phone}} · {{department_name}}", data)).toBe("9000000000 · Front desk");
    expect(fillTokens("{{email|Write to us}}", data)).toBe("Write to us");
  });
  it("never shows unknown or broken placeholder text", async () => {
    const { fillTokens } = await import("@/lib/print-card/model");
    expect(fillTokens("Hi {{nope}} there", data)).toBe("Hi  there");
    expect(fillTokens("Broken {{business_name", data)).not.toContain("{{");
  });
});

describe("official template publishing rules", () => {
  it("every built-in template can be published", async () => {
    const { templatePublishProblems } = await import("@/lib/print-card/model");
    for (const key of TEMPLATE_KEYS) expect(templatePublishProblems(buildTemplate(key, 85.6, 53.98, { doubleSided: true }), true), key).toEqual([]);
  });
  it("refuses unknown placeholders and unreadable QR colours; a design without a QR (letterhead) can be published", async () => {
    const { templatePublishProblems } = await import("@/lib/print-card/model");
    const d = buildTemplate("minimal_white", 85.6, 53.98, { doubleSided: true });
    const withText = { ...d, front: { ...d.front, elements: [...d.front.elements, { id: "x", type: "text" as const, name: "Bad", text: "{{unknown_field}}", x: 5, y: 5, w: 20, h: 5 }] } };
    expect(templatePublishProblems(withText, true).join(" ")).toMatch(/unknown placeholder/);
    const noQr = { ...d, front: { ...d.front, elements: d.front.elements.filter((e) => e.type !== "qr") } };
    expect(templatePublishProblems(noQr, true)).toEqual([]);
    const pale = { ...d, front: { ...d.front, elements: d.front.elements.map((e) => (e.type === "qr" ? { ...e, qrColor: "#dddddd" } : e)) } };
    expect(templatePublishProblems(pale, true).join(" ")).toMatch(/too similar/);
    const inverted = { ...d, front: { ...d.front, elements: d.front.elements.map((e) => (e.type === "qr" ? { ...e, qrColor: "#ffffff", qrBg: "#000000" } : e)) } };
    expect(templatePublishProblems(inverted, true).join(" ")).toMatch(/light on dark/);
  });
});

describe("text colours", () => {
  it("templates give each text a role and a default colour to reset to", () => {
    const d = buildTemplate("staff_review", 85.6, 53.98, { doubleSided: true });
    const texts = [...d.front.elements, ...d.back.elements].filter((e) => e.type === "text" || e.type === "platform");
    expect(texts.every((e) => e.role && e.defaultColor)).toBe(true);
    expect(texts.find((e) => e.name === "Staff name")?.role).toBe("staff_name");
  });
  it("older saved designs get roles and keep their colour as the reset colour", async () => {
    const { withTextMeta } = await import("@/lib/print-card/model");
    const d = buildTemplate("minimal_white", 85.6, 53.98, { doubleSided: false });
    const old = { ...d, front: { ...d.front, elements: d.front.elements.map(({ role: _r, defaultColor: _d, ...e }) => (e.type === "text" ? { ...e, color: "#123456" } : e)) } };
    const fixed = withTextMeta(old);
    const name = fixed.front.elements.find((e) => e.name === "Business name")!;
    expect(name.role).toBe("business_name");
    expect(name.defaultColor).toBe("#123456");
  });
  it("built-in templates have readable text", async () => {
    const { textContrastIssues } = await import("@/lib/print-card/model");
    for (const key of TEMPLATE_KEYS) expect(textContrastIssues(buildTemplate(key, 85.6, 53.98, { doubleSided: true }), 85.6, 53.98, true), key).toEqual([]);
  });
  it("warns about hard-to-read text and measures it against its own button", async () => {
    const { textContrastIssues } = await import("@/lib/print-card/model");
    const d = buildTemplate("minimal_white", 85.6, 53.98, { doubleSided: false });
    const pale = { ...d, front: { ...d.front, elements: d.front.elements.map((e) => (e.name === "Business name" ? { ...e, color: "#f5f5f5" } : e)) } };
    expect(textContrastIssues(pale, 85.6, 53.98, false).map((i) => i.name)).toContain("Business name");
    const onButton = { ...d, front: { ...d.front, elements: d.front.elements.map((e) => (e.name === "Business name" ? { ...e, color: "#ffffff", bgColor: "#1d4ed8" } : e)) } };
    expect(textContrastIssues(onButton, 85.6, 53.98, false)).toEqual([]);
  });
  it("text colour changes leave QR and background colours alone in the printed SVG", () => {
    const d = buildTemplate("modern_corporate", 85.6, 53.98, { doubleSided: false });
    const recolored = { ...d, front: { ...d.front, elements: d.front.elements.map((e) => (e.type === "text" ? { ...e, color: "#ff0000" } : e)) } };
    const svg = renderSideSvg({ design: recolored, side: recolored.front, w: 85.6, h: 53.98, data, urls: { primary: "https://reviewgeniepro.in/r/1" }, images: {}, measure: approxMeasure, mode: { bleed: false, cropMarks: false, guides: false, rounded: false } });
    expect(svg).toContain('fill="#ff0000"');
    const qr = d.front.elements.find((e) => e.type === "qr")!;
    expect(svg).toContain(`fill="${qr.qrColor}"`);
    expect(svg).toContain(`fill="${d.front.background.color}"`);
  });
});

describe("official template copies", () => {
  it("a newer version is offered only when one exists", async () => {
    const { hasNewerVersion, categoryFits } = await import("@/lib/print-card/official");
    expect(hasNewerVersion(1, 2)).toBe(true);
    expect(hasNewerVersion(2, 2)).toBe(false);
    expect(hasNewerVersion(null, 2)).toBe(false);
    expect(categoryFits("any", "staff")).toBe(true);
    expect(categoryFits("google", "staff")).toBe(false);
  });
  it("a business copy keeps the template's text colours and is a separate object", async () => {
    const { designFromOfficial } = await import("@/lib/print-card/official");
    const d = buildTemplate("black_gold", 85.6, 53.98, { doubleSided: true });
    const copy = designFromOfficial({ design: d, width_mm: 85.6, height_mm: 53.98 }, 85.6, 53.98, true);
    expect(copy.front.elements.find((e) => e.name === "Business name")?.color).toBe(d.front.elements.find((e) => e.name === "Business name")?.color);
    copy.front.elements[0]!.name = "changed";
    expect(d.front.elements[0]!.name).not.toBe("changed");
  });
});

describe("AI neural brain badge on templates", () => {
  it("adds an ai_brain icon and unbracketed AI label to every non-blank template (landscape & portrait)", async () => {
    const { TEMPLATE_KEYS, buildTemplate } = await import("@/lib/print-card/templates");
    for (const key of TEMPLATE_KEYS) {
      const land = buildTemplate(key, 85.6, 53.98, { doubleSided: true });
      const port = buildTemplate(key, 53.98, 85.6, { doubleSided: true });
      if (key === "blank") {
        expect(land.front.elements.some((e) => e.type === "ai_brain")).toBe(false);
        continue;
      }
      for (const d of [land, port]) {
        for (const side of [d.front, d.back]) {
          expect(side.elements.some((e) => e.type === "ai_brain")).toBe(true);
          expect(side.elements.find((e) => e.name === "AI label")?.text).toBe("AI");
        }
      }
    }
  });
});

describe("review poster text colours", () => {
  it("uses the owner's colour per text and otherwise the defaults (CTA follows the main colour)", async () => {
    const { posterTextColor } = await import("@/lib/poster");
    expect(posterTextColor({ primary: "#0891b2" }, "message")).toBe("#0891b2");
    expect(posterTextColor({ primary: "#0891b2" }, "name")).toBe("#0f172a");
    expect(posterTextColor({ primary: "#0891b2", textColors: { name: "#b91c1c" } }, "name")).toBe("#b91c1c");
    expect(posterTextColor({ primary: "#0891b2", textColors: { name: "#b91c1c" } }, "location")).toBe("#475569");
  });
});
