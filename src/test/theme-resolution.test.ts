import { describe, expect, it } from "vitest";
import { businessThemeHeadScripts, safeThemeFontVar } from "@/lib/theme";
import { expandBusinessThemeChoice, resolveEnterpriseBusinessTheme } from "@/lib/theme-catalog";

describe("Enterprise Theme Studio resolution & head scripts", () => {
  it("applies active published custom business themes (all or customer_portal) with full tokens", () => {
    const resolved = resolveEnterpriseBusinessTheme({
      policy: { palette: "default", mode: "dark", enforce: false },
      businessTheme: { palette: "default", mode: "dark" },
      customTheme: {
        status: "published",
        is_active: true,
        surface_target: "all",
        mode: "light",
        tokens: {
          colors: {
            primary: "#7c3aed",
            secondary: "#ede9fe",
            accent: "#f5f3ff",
            background: "#fcfbfe",
            card: "#ffffff",
            foreground: "#1e1b2e",
            border: "#ddd6fe",
          },
          radius: "square",
          sidebar: "brand",
          fontFamily: "Poppins",
          headingFont: "Playfair Display",
          effect: "elevated",
        },
      },
    });

    expect(resolved.mode).toBe("light");
    expect(resolved.custom?.primary).toBe("#7c3aed");
    expect(resolved.radius).toBe("square");
    expect(resolved.sidebar).toBe("brand");
    expect(resolved.fontFamily).toBe("Poppins");
    expect(resolved.headingFont).toBe("Playfair Display");
    expect(resolved.effect).toBe("elevated");
  });

  it("ignores draft or dashboard-only custom themes on customer pages", () => {
    const draft = resolveEnterpriseBusinessTheme({
      policy: { palette: "default", mode: "dark", enforce: false },
      businessTheme: { palette: "indigo", mode: "light" },
      customTheme: {
        status: "draft",
        is_active: true,
        surface_target: "all",
        mode: "dark",
        tokens: { colors: { primary: "#ff0000" } as never },
      },
    });
    expect(draft.palette).toBe("indigo");
    expect(draft.custom).toBeUndefined();

    const dashboardOnly = resolveEnterpriseBusinessTheme({
      policy: { palette: "default", mode: "dark", enforce: false },
      businessTheme: { palette: "emerald", mode: "dark" },
      customTheme: {
        status: "published",
        is_active: true,
        surface_target: "dashboard",
        mode: "light",
        tokens: { colors: { primary: "#ff0000" } as never },
      },
    });
    expect(dashboardOnly.palette).toBe("emerald");
    expect(dashboardOnly.custom).toBeUndefined();
  });

  it("lets Master Admin enforce policy override custom themes and business presets", () => {
    const resolved = resolveEnterpriseBusinessTheme({
      policy: { palette: "luxury-gold", mode: "dark", enforce: true },
      businessTheme: { palette: "blue", mode: "light" },
      customTheme: {
        status: "published",
        is_active: true,
        surface_target: "all",
        mode: "light",
        tokens: { colors: { primary: "#ff0000" } as never },
      },
    });
    expect(resolved.palette).toBe("luxury-gold");
    expect(resolved.mode).toBe("dark");
    expect(resolved.custom?.primary).toBe("#d4af37");
    expect(resolved.headingFont).toBe("Playfair Display");
  });

  it("expands built-in Enterprise Studio catalog IDs with fonts and effects", () => {
    const expanded = expandBusinessThemeChoice("luxury-gold", "dark");
    expect(expanded.palette).toBe("luxury-gold");
    expect(expanded.custom?.primary).toBe("#d4af37");
    expect(expanded.effect).toBe("elevated");
    expect(expanded.headingFont).toBe("Playfair Display");
  });

  it("rejects unsafe font names and injects safe font/effect tokens into head scripts", () => {
    expect(safeThemeFontVar('Inter";}</style><script>alert(1)')).toBeNull();
    expect(safeThemeFontVar("Poppins")).toContain('"Poppins"');
    const scripts = businessThemeHeadScripts(expandBusinessThemeChoice("luxury-gold", "dark"));
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.children).toContain('data-effect');
    expect(scripts[0]?.children).toContain("elevated");
    expect(scripts[0]?.children).toContain("--font-display");
  });
});
