import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, PALETTES, contrastRatio, contrastWarning, customColorVars, hexToOklch, parseAppearance, resolveMode } from "@/lib/theme";
import { businessThemeHeadScripts, resolveBusinessTheme } from "@/lib/theme";

describe("appearance rules", () => {
  it("keeps the original dark look as the default", () => {
    expect(DEFAULT_APPEARANCE.mode).toBe("dark");
    expect(DEFAULT_APPEARANCE.palette).toBe("default");
  });

  it("offers all 42 classic colour palettes with DB-valid lowercase IDs and no duplicates", () => {
    const ids = PALETTES.map((p) => p.id);
    expect(ids.length).toBe(42);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z]{2,20}$/);
    }
    expect(ids).toEqual(
      expect.arrayContaining([
        "default", "blue", "cobalt", "navy", "indigo", "sky", "cyan", "ocean", "arctic",
        "purple", "violet", "lavender", "plum", "fuchsia", "magenta", "pink", "berry",
        "green", "emerald", "jade", "forest", "sage", "teal", "mint", "olive", "lime",
        "gold", "amber", "bronze", "copper", "orange", "terracotta", "espresso",
        "coral", "rose", "red", "crimson",
        "slate", "stone", "sand", "charcoal", "monochrome",
      ]),
    );
  });

  it("system mode follows the device, light/dark ignore it", () => {
    expect(resolveMode("system", true)).toBe("dark");
    expect(resolveMode("system", false)).toBe("light");
    expect(resolveMode("light", true)).toBe("light");
    expect(resolveMode("dark", false)).toBe("dark");
  });

  it("falls back to defaults for broken or unknown saved values", () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    const a = parseAppearance({ mode: "neon", palette: "neonpink", density: "compact", custom: { primary: "#FF0000", text: "#000000", background: "red" } });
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
    // Primary-only overrides must not clobber host page surfaces.
    expect(customColorVars({ primary: "#1e3a8a" })["--surface-alt"]).toBeUndefined();
    expect(customColorVars({ primary: "#1e3a8a" })["--muted-foreground"]).toBeUndefined();
    expect(customColorVars({ primary: "#1e3a8a" })["--brand-genie"]).toContain("oklch(");
  });

  it("derives coherent surface, muted, sidebar, and status tokens for full palettes and adapts light/dark cleanly", () => {
    const darkFromLight = customColorVars(
      {
        primary: "#2563eb",
        secondary: "#1e3a8a",
        accent: "#dbeafe",
        background: "#f8fafc",
        card: "#ffffff",
        foreground: "#0f172a",
        border: "#e2e8f0",
      },
      "brand",
      "dark",
    );
    expect(darkFromLight["--surface-alt"]).toContain("oklch(");
    expect(darkFromLight["--muted-foreground"]).toContain("oklch(");
    expect(darkFromLight["--brand-2"]).toContain("oklch(");
    expect(darkFromLight["--brand-genie"]).toContain("oklch(");
    expect(darkFromLight["--brand-pro"]).toBe("var(--star)");
    expect(darkFromLight["--sidebar"]).toContain("oklch(");
    expect(darkFromLight["--sidebar-foreground"]).toContain("oklch(");
    expect(darkFromLight["--destructive"]).toContain("oklch(");
    expect(darkFromLight["--success"]).toContain("oklch(");
    expect(darkFromLight["--warning"]).toContain("oklch(");
    expect(darkFromLight["--info"]).toContain("oklch(");
    // Adapted dark background must be genuinely dark (L < 0.3).
    const darkBgL = parseFloat(darkFromLight["--background"]!.match(/oklch\(([0-9.]+)/)![1]!);
    expect(darkBgL).toBeLessThan(0.3);

    const lightFromDark = customColorVars(
      {
        primary: "#60a5fa",
        secondary: "#1e293b",
        accent: "#172554",
        background: "#000000",
        card: "#0e0e11",
        foreground: "#f8fafc",
        border: "#26262b",
      },
      "tinted",
      "light",
    );
    const lightBgL = parseFloat(lightFromDark["--background"]!.match(/oklch\(([0-9.]+)/)![1]!);
    expect(lightBgL).toBeGreaterThan(0.9);
  });

  it("warns when chosen text and background are hard to read", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 0);
    expect(contrastWarning({ foreground: "#777777", background: "#888888" })).toMatch(/hard to read/);
    expect(contrastWarning({ foreground: "#111111", background: "#ffffff" })).toBeNull();
  });
});

describe("resolveBusinessTheme", () => {
  it("uses the business's own saved theme when not enforced", () => {
    expect(resolveBusinessTheme({ policy: { palette: "blue", mode: "dark", enforce: false }, business: { palette: "rose", mode: "light" } })).toEqual({ palette: "rose", mode: "light" });
  });
  it("Master Admin enforcement overrides the business theme", () => {
    expect(resolveBusinessTheme({ policy: { palette: "blue", mode: "dark", enforce: true }, business: { palette: "rose", mode: "light" } })).toEqual({ palette: "blue", mode: "dark" });
  });
  it("falls back to the platform default when the business has not chosen", () => {
    expect(resolveBusinessTheme({ policy: { palette: "teal", mode: "light", enforce: false }, business: null })).toEqual({ palette: "teal", mode: "light" });
  });
  it("unknown values fall back safely", () => {
    expect(resolveBusinessTheme(null)).toEqual({ palette: "default", mode: "dark" });
    expect(resolveBusinessTheme({ business: { palette: "hacker", mode: "x" } })).toEqual({ palette: "default", mode: "dark" });
  });
  it("emits a synchronous head script only when a business theme is preloaded", () => {
    expect(businessThemeHeadScripts(null)).toEqual([]);
    const [script] = businessThemeHeadScripts({ palette: "slate", mode: "light" });
    expect(script?.children).toContain("k=false");
    expect(script?.children).toContain('"slate"');
    expect(script?.children).toContain('removeAttribute("style")');
    const [dark] = businessThemeHeadScripts({ palette: "ocean" as "default", mode: "dark" });
    expect(dark?.children).toContain("k=true");
  });
});
