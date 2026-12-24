import { describe, expect, it } from "vitest";
import {
  computeLogoRect,
  DEFAULT_LOGO_ADJUST,
  DEFAULT_LOGO_DISPLAY,
  logoBgStyle,
  logoFrameClasses,
  logoImageStyle,
  normalizeLogoBg,
  parseLogoAdjust,
  resolveLogoBgHex,
} from "@/lib/logo-adjust";
import { parsePageDesign } from "@/lib/review-page-styles";
import { buildQrSvg } from "@/lib/qr-art";

describe("logo adjustment rules", () => {
  it("preserves aspect ratio for contain and cover without stretching", () => {
    // 2:1 landscape inside 100x100 square
    expect(computeLogoRect(400, 200, 100, 100, "contain")).toEqual({ x: 0, y: 25, w: 100, h: 50 });
    expect(computeLogoRect(400, 200, 100, 100, "cover")).toEqual({ x: -50, y: 0, w: 200, h: 100 });
    // 1:2 portrait inside 100x100 square
    expect(computeLogoRect(200, 400, 100, 100, "contain")).toEqual({ x: 25, y: 0, w: 50, h: 100 });
    expect(computeLogoRect(200, 400, 100, 100, "cover")).toEqual({ x: 0, y: -50, w: 100, h: 200 });
    // Safe fallback for invalid dimensions
    expect(computeLogoRect(0, 100, 100, 100, "contain")).toEqual({ x: 0, y: 0, w: 100, h: 100 });
  });

  it("clamps invalid adjustment values safely", () => {
    const parsed = parseLogoAdjust({
      zoom: 99,
      offsetX: -500,
      offsetY: 250,
      rotation: 720,
      padding: 80,
      bg: "#FF00AA",
      shape: "circle",
      fit: "cover",
      outputSize: 768,
    });
    expect(parsed.zoom).toBe(3);
    expect(parsed.offsetX).toBe(-100);
    expect(parsed.offsetY).toBe(100);
    expect(parsed.rotation).toBe(180);
    expect(parsed.padding).toBe(35);
    expect(parsed.bg).toBe("#ff00aa");
    expect(parsed.shape).toBe("circle");
    expect(parsed.fit).toBe("cover");
    expect(parsed.outputSize).toBe(768);

    expect(parseLogoAdjust(null)).toEqual(DEFAULT_LOGO_ADJUST);
    expect(normalizeLogoBg("not-a-color")).toBe("transparent");
    expect(resolveLogoBgHex("white")).toBe("#ffffff");
    expect(resolveLogoBgHex("dark")).toBe("#0f172a");
    expect(resolveLogoBgHex("transparent")).toBeNull();
  });

  it("round-trips live logo display settings safely in parsePageDesign", () => {
    const legacy = parsePageDesign({});
    expect(legacy.custom.logoShape).toBe("rounded");
    expect(legacy.custom.logoFit).toBe("contain");
    expect(legacy.custom.logoSize).toBe("md");
    expect(legacy.custom.logoZoom).toBe(100);

    const custom = parsePageDesign({
      custom: {
        logoShape: "circle",
        logoFit: "cover",
        logoSize: "xl",
        logoPadding: "md",
        logoBg: "white",
        logoBorder: false,
        logoShadow: false,
        logoZoom: 125,
        logoOffsetX: -10,
        logoOffsetY: 12,
      },
    });
    expect(custom.custom.logoShape).toBe("circle");
    expect(custom.custom.logoFit).toBe("cover");
    expect(custom.custom.logoSize).toBe("xl");
    expect(custom.custom.logoPadding).toBe("md");
    expect(custom.custom.logoBg).toBe("white");
    expect(custom.custom.logoBorder).toBe(false);
    expect(custom.custom.logoShadow).toBe(false);
    expect(custom.custom.logoZoom).toBe(125);
    expect(custom.custom.logoOffsetX).toBe(-10);
    expect(custom.custom.logoOffsetY).toBe(12);

    expect(logoFrameClasses(custom.custom)).toContain("rounded-full");
    expect(logoFrameClasses(custom.custom)).toContain("p-2.5");
    expect(logoBgStyle("white")).toEqual({ backgroundColor: "#ffffff" });
    expect(logoBgStyle("dark")).toEqual({ backgroundColor: "#0f172a" });
    expect(logoImageStyle(custom.custom)).toEqual({
      objectFit: "cover",
      transform: "translate(-10%, 12%) scale(1.25)",
    });

    expect(logoFrameClasses(DEFAULT_LOGO_DISPLAY)).toContain("rounded-3xl");
  });

  it("applies shape and aspect-ratio fit settings inside QR SVG artwork", () => {
    const svg = buildQrSvg({
      url: "https://reviewgeniepro.in/r/BIZ12345",
      colour: "#111827",
      message: "Scan me",
      bid: "BIZ12345",
      businessName: "Test Studio",
      logoUrl: "https://example.com/logo.png",
      showLogo: true,
      logoShape: "circle",
      logoFit: "cover",
      logoScale: 0.24,
    });
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(svg).toMatch(/<rect [^>]*rx="[^"]+"/);
  });
});
