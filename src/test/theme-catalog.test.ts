import { describe, expect, it } from "vitest";
import {
  appearanceFromThemeChoice,
  exportThemeJson,
  matchingCatalogThemeId,
  resolveBusinessThemeWithCatalog,
  THEME_CATALOG,
  THEME_CATEGORIES,
  themeById,
  themeContrastScore,
  themeToCssVars,
  validateThemeImport,
} from "@/lib/theme-catalog";
import { adaptCustomColorsForMode, businessThemeHeadScripts, contrastRatio, readableHexOn } from "@/lib/theme";

describe("Enterprise Global Theme Catalog", () => {
  it("contains all 120 built-in themes across all 7 collections with unique IDs", () => {
    expect(THEME_CATALOG.length).toBe(120);
    expect(new Set(THEME_CATALOG.map((t) => t.id)).size).toBe(120);
    for (const cat of THEME_CATEGORIES) {
      expect(THEME_CATALOG.filter((t) => t.category === cat.id).length).toBeGreaterThanOrEqual(10);
    }
  });

  it("ensures every built-in theme satisfies WCAG 2.2 AA contrast (>= 4.5:1) across native and adapted light/dark modes", () => {
    for (const t of THEME_CATALOG) {
      const c = t.tokens.colors;
      expect(themeContrastScore(t.tokens), `${t.id} fg/card`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.foreground, c.background), `${t.id} fg/bg`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.primary, c.card), `${t.id} primary/card`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.primary, c.background), `${t.id} primary/bg`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(readableHexOn(c.primary), c.primary), `${t.id} btnFg/primary`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(readableHexOn(c.accent), c.accent), `${t.id} accentFg/accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(readableHexOn(c.secondary), c.secondary), `${t.id} secFg/secondary`).toBeGreaterThanOrEqual(4.5);

      // Flipping every theme to the opposite Light/Dark mode must remain WCAG AA readable.
      const flippedMode = t.mode === "dark" ? "light" : "dark";
      const alt = adaptCustomColorsForMode(c, flippedMode);
      expect(contrastRatio(alt.foreground!, alt.background!), `${t.id} ${flippedMode} fg/bg`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(alt.foreground!, alt.card!), `${t.id} ${flippedMode} fg/card`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(alt.primary!, alt.card!), `${t.id} ${flippedMode} primary/card`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(readableHexOn(alt.primary!), alt.primary!), `${t.id} ${flippedMode} btnFg/primary`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("exports and re-imports valid theme JSON cleanly", () => {
    const t = themeById("luxury-gold")!;
    const json = exportThemeJson({ name: "My Gold Brand", category: t.category, mode: t.mode, tokens: t.tokens });
    const res = validateThemeImport(json);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.theme.name).toBe("My Gold Brand");
      const vars = themeToCssVars(res.theme.tokens);
      expect(vars["--primary"]).toContain("oklch(");
      expect(vars["--radius"]).toBe("0.5rem");
    }
  });

  it("rejects malicious or invalid theme JSON imports", () => {
    expect(validateThemeImport('{"name":"Bad","tokens":{"colors":{"primary":"javascript:alert(1)"}}}').ok).toBe(false);
    expect(validateThemeImport('{"name":"XSS <script>alert(1)</script>"}').ok).toBe(false);
    expect(validateThemeImport('{"name":"CSS","tokens":{"colors":{"primary":"url(http://evil.com)"}}}').ok).toBe(false);
    expect(validateThemeImport("not json").ok).toBe(false);
  });

  it("resolves Enterprise Theme Studio IDs identically across Admin, Business, and Review pages", () => {
    const corp = themeById("corp-blue")!;
    const resolved = resolveBusinessThemeWithCatalog({
      policy: { palette: "blue", mode: "dark", enforce: false },
      business: { palette: "corp-blue", mode: "light" },
    });
    expect(resolved.palette).toBe("corp-blue");
    expect(resolved.mode).toBe("light");
    expect(resolved.custom).toEqual(corp.tokens.colors);
    expect(resolved.radius).toBe(corp.tokens.radius);
    expect(resolved.sidebar).toBe(corp.tokens.sidebar);

    const [script] = businessThemeHeadScripts(resolved);
    expect(script?.children).toContain("--primary");
    expect(script?.children).toContain("data-radius");
    expect(script?.children).toContain("data-sidebar");

    const portal = appearanceFromThemeChoice({ palette: "corp-blue", mode: "light" }, { density: "compact" });
    expect(portal.density).toBe("compact");
    expect(portal.custom).toEqual(corp.tokens.colors);
    expect(matchingCatalogThemeId(portal.custom)).toBe("corp-blue");

    const enforced = resolveBusinessThemeWithCatalog({
      policy: { palette: "luxury-gold", mode: "dark", enforce: true },
      business: { palette: "corp-blue", mode: "light" },
    });
    expect(enforced.palette).toBe("luxury-gold");
    expect(enforced.mode).toBe("dark");
  });
});
