import { describe, expect, it } from "vitest";
import {
  exportThemeJson,
  THEME_CATALOG,
  THEME_CATEGORIES,
  themeById,
  themeContrastScore,
  themeToCssVars,
  validateThemeImport,
} from "@/lib/theme-catalog";

describe("Enterprise Global Theme Catalog", () => {
  it("contains all 74 built-in themes across all 7 collections with unique IDs", () => {
    expect(THEME_CATALOG.length).toBe(74);
    expect(new Set(THEME_CATALOG.map((t) => t.id)).size).toBe(74);
    for (const cat of THEME_CATEGORIES) {
      expect(THEME_CATALOG.filter((t) => t.category === cat.id).length).toBeGreaterThanOrEqual(10);
    }
  });

  it("ensures every built-in theme satisfies WCAG 2.2 AA foreground/card contrast (>= 4.5:1)", () => {
    for (const t of THEME_CATALOG) {
      expect(themeContrastScore(t.tokens), `${t.name} (${t.id})`).toBeGreaterThanOrEqual(4.5);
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
});
