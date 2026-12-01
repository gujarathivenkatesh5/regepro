import { describe, expect, it } from "vitest";
import { dimensionProblem, formatSize, fromMm, rasterDpi, toMm } from "@/lib/print-card/units";
import { cardDimensions, fillTokens, outsideSafeArea, templatePublishProblems, type CardData } from "@/lib/print-card/model";
import { TEMPLATE_KEYS, buildTemplate } from "@/lib/print-card/templates";
import { approxMeasure, layoutText, renderSideSvg } from "@/lib/print-card/svg";
import { categoryDefaults, categoryKey, groupCategories, type DesignCategory } from "@/lib/print-card/categories";
import { snapMove } from "@/components/print-cards/CardCanvas";
import { presetSizeFields } from "@/components/print-cards/card-data";

const data: CardData = {
  businessName: "Vishnu Dental", staffName: "", department: "", website: "", phone: "", email: "", address: "12 MG Road", instagram: "", facebook: "",
  qrLabel: "", actionText: "SCAN", tagline: "", logoUrl: "", platformLine: "Powered by Business Growth OS",
};

describe("units", () => {
  it("converts every unit to millimetres exactly", () => {
    expect(toMm(2, "in")).toBe(50.8);
    expect(toMm(21, "cm")).toBe(210);
    expect(toMm(72, "pt")).toBe(25.4);
    expect(toMm(300, "px", 300)).toBe(25.4);
    expect(toMm(1080, "px", 72)).toBeCloseTo(381);
    expect(fromMm(toMm(3.5, "in"), "in")).toBeCloseTo(3.5, 10);
  });
  it("accepts banners and tiny labels but refuses sizes outside 5 mm – 6 m with a message (never changes them)", () => {
    expect(dimensionProblem(24, 72, "in")).toBeNull(); // 2 × 6 ft banner
    expect(dimensionProblem(841, 1189, "mm")).toBeNull(); // A0
    expect(dimensionProblem(0.5, 3, "cm")).toBeNull();
    expect(dimensionProblem(4, 50, "mm")).toMatch(/at least 5 mm/);
    expect(dimensionProblem(7000, 100, "mm")).toMatch(/at most 6 m/);
    expect(dimensionProblem(100, 100, "mm", 40)).toMatch(/DPI/);
    expect(dimensionProblem(Number.NaN, 10, "mm")).toMatch(/greater than zero/);
  });
  it("shows sizes as entered", () => {
    expect(formatSize(24, 72, "in")).toBe("24 × 72 in");
    expect(formatSize(85.6, 53.98, "mm")).toBe("85.6 × 53.98 mm");
  });
  it("custom millimetre sizes are kept exactly (no rounding or clamping)", () => {
    expect(cardDimensions("custom", "portrait", { w: 88.9, h: 1828.8 })).toEqual({ w: 88.9, h: 1828.8 });
    expect(cardDimensions("a4", "portrait")).toEqual({ w: 210, h: 297 });
    expect(cardDimensions("banner2x6ft", "portrait")).toEqual({ w: 609.6, h: 1828.8 });
  });
  it("presets keep their own unit", () => {
    expect(presetSizeFields("banner2x6ft", 609.6, 1828.8)).toMatchObject({ unit: "in", wValue: 24, hValue: 72 });
    expect(presetSizeFields("a4", 210, 297)).toMatchObject({ unit: "mm", wValue: 210, hValue: 297 });
  });
});

describe("large-format images", () => {
  it("cards keep the chosen DPI", () => {
    expect(rasterDpi(85.6, 53.98, 300)).toBe(300);
    expect(rasterDpi(210, 297, 300)).toBe(300);
  });
  it("very large designs get a lower DPI so the browser can draw them", () => {
    const banner = rasterDpi(609.6, 1828.8, 300);
    expect(banner).toBeLessThan(300);
    expect((1828.8 / 25.4) * banner).toBeLessThanOrEqual(12000);
    const a0 = rasterDpi(841, 1189, 300);
    expect((841 / 25.4) * a0 * (1189 / 25.4) * a0).toBeLessThanOrEqual(64_000_000);
  });
});

describe("templates on any size", () => {
  it("every template fits inside the safe area on posters, banners and labels too", () => {
    for (const key of TEMPLATE_KEYS) for (const [w, h] of [[297, 420], [609.6, 1828.8], [1828.8, 609.6], [100, 150], [50, 50]] as const) {
      const d = buildTemplate(key, w, h, { doubleSided: true });
      for (const e of [...d.front.elements, ...d.back.elements]) expect(outsideSafeArea(e, w, h, d.safeMm), `${key} ${w}×${h} ${e.name}`).toBe(false);
      expect(templatePublishProblems(d, true), `${key} ${w}×${h}`).toEqual([]);
    }
  });
  it("text is scaled up on large formats", () => {
    const poster = buildTemplate("minimal_white", 297, 420, { doubleSided: false });
    const name = poster.front.elements.find((e) => e.name === "Business name");
    expect(name?.size ?? 0).toBeGreaterThan(20);
  });
  it("the blank canvas only has the required platform line", () => {
    const d = buildTemplate("blank", 210, 297, { doubleSided: false });
    expect(d.front.elements.map((e) => e.type)).toEqual(["platform"]);
  });
});

describe("element styles", () => {
  it("rotation and opacity wrap the element; transparent background draws no fill", () => {
    const d = buildTemplate("blank", 100, 100, { doubleSided: false });
    d.front.background = { type: "none", color: "#ffffff" };
    d.front.elements.push({ id: "t", type: "text", name: "T", text: "Hello", x: 10, y: 10, w: 40, h: 10, rotation: 30, opacity: 0.5, underline: true, letterSpacing: 0.1, shadowColor: "#000000" });
    const svg = renderSideSvg({ design: d, side: d.front, w: 100, h: 100, data, urls: { primary: "" }, images: {}, measure: approxMeasure, mode: { bleed: false, cropMarks: false, guides: false, rounded: false } });
    expect(svg).toContain('transform="rotate(30 30 15)"');
    expect(svg).toContain('opacity="0.5"');
    expect(svg).toContain('text-decoration="underline"');
    expect(svg).toContain("letter-spacing=");
    expect(svg).not.toContain('fill="#ffffff"/>');
  });
  it("letter spacing makes text wrap sooner", () => {
    const el = { id: "a", type: "text" as const, name: "a", x: 0, y: 0, w: 30, h: 20, size: 10 };
    const plain = layoutText("Grand opening offer today", el, approxMeasure);
    const spaced = layoutText("Grand opening offer today", { ...el, letterSpacing: 0.3 }, approxMeasure);
    expect(spaced.lines.length).toBeGreaterThanOrEqual(plain.lines.length);
    expect(spaced.lines.length + (spaced.sizePt < plain.sizePt ? 1 : 0)).toBeGreaterThan(plain.lines.length);
  });
  it("{{business_address}} fills from the business address", () => {
    expect(fillTokens("{{business_address}}", data)).toBe("12 MG Road");
  });
});

describe("snapping", () => {
  it("snaps to the grid and to the centre line", () => {
    const el = { id: "a", type: "text" as const, name: "a", x: 10.3, y: 20.7, w: 20, h: 5 };
    expect(snapMove(el, 85.6, 53.98, true)).toMatchObject({ x: 10.5, y: 20.5 });
    expect(snapMove({ ...el, x: 32.4 }, 85.6, 53.98, true).x).toBeCloseTo(32.8);
    expect(snapMove(el, 85.6, 53.98, false)).toEqual(el);
  });
});

describe("design types", () => {
  const cat = (o: Partial<DesignCategory>): DesignCategory => ({ key: "k", label: "L", group_key: "cards", sort: 0, active: true, default_unit: "mm", default_width: 10, default_height: 10, default_dpi: 300, double_sided: false, is_digital: false, ...o });
  it("suggested size keeps its unit and works out orientation", () => {
    const d = categoryDefaults(cat({ default_unit: "in", default_width: 24, default_height: 72, default_dpi: 150 }));
    expect(d).toMatchObject({ unit: "in", wValue: 24, hValue: 72, orientation: "portrait", dpi: 150 });
    expect(d.w).toBeCloseTo(609.6, 9);
    expect(d.h).toBeCloseTo(1828.8, 9);
  });
  it("groups follow the standard order and admin-made groups come last", () => {
    const g = groupCategories([cat({ key: "z", group_key: "zines" }), cat({ key: "p", group_key: "marketing" }), cat({ key: "n", group_key: "cards" })]);
    expect(g.map((x) => x.key)).toEqual(["cards", "marketing", "zines"]);
  });
  it("new keys are made from the name", () => {
    expect(categoryKey("Wedding Invitations!")).toBe("wedding_invitations");
  });
});
