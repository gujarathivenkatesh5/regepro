import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, PALETTES, contrastRatio, contrastWarning, customColorVars, hexToOklch, parseAppearance, resolveMode } from "@/lib/theme";

describe("appearance rules", () => {
  it("keeps the original dark look as the default", () => {
    expect(DEFAULT_APPEARANCE.mode).toBe("dark");
    expect(DEFAULT_APPEARANCE.palette).toBe("default");
  });

  it("offers all 17 colour palettes including the extended set", () => {
    expect(PALETTES.map((p) => p.id)).toEqual([
      "default", "blue", "indigo", "sky", "purple", "violet",
      "green", "emerald", "forest", "teal", "amber", "orange",
      "rose", "red", "crimson", "slate", "monochrome",
    ]);
  });

  it("system mode follows the device, light/dark ignore it", () => {
    expect(resolveMode("system", true)).toBe("dark");
    expect(resolveMode("system", false)).toBe("light");
    expect(resolveMode("light", true)).toBe("light");
    expect(resolveMode("dark", false)).toBe("dark");
  });

  it("falls back to defaults for broken or unknown saved values", () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    const a = parseAppearance({ mode: "neon", palette: "gold", density: "compact", custom: { primary: "#FF0000", text: "#000000", background: "red" } });
    expect(a.mode).toBe("dark");
    expect(a.palette).toBe("default");
    expect(a.density).toBe("compact");
    expect(a.custom).toEqual({ primary: "#ff0000" });
  });

  it("converts hex colours to oklch", () => {
    expect(hexToOklch("#ffffff")).toBe("oklch(1 0 0)");
    expect(hexToOklch("#000000")).toBe("oklch(0 0 0)");
    expect(hexToOklch("#ff0000")).toBe("oklch(0.628 0.258 29.2)");
    expect(hexToOklch("red")).toBeNull();
  });

  it("own primary colour also sets readable button text", () => {
    expect(customColorVars({ primary: "#ffff00" })["--primary-foreground"]).toContain("0.17");
    expect(customColorVars({ primary: "#1e3a8a" })["--primary-foreground"]).toContain("0.98");
    expect(customColorVars({})).toEqual({});
  });

  it("warns when chosen text and background are hard to read", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 0);
    expect(contrastWarning({ foreground: "#777777", background: "#888888" })).toMatch(/hard to read/);
    expect(contrastWarning({ foreground: "#111111", background: "#ffffff" })).toBeNull();
  });
});
