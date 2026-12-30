// Appearance rules (pure, no browser access): modes, palettes, custom colours and how they become CSS variables.
// The CSS side lives in src/styles.css (light :root, .dark, data-palette / data-density / data-radius / data-sidebar / data-motion).

export type ThemeMode = "light" | "dark" | "system";
export type Density = "comfortable" | "compact";
export type Radius = "rounded" | "standard" | "square";
export type SidebarStyle = "tinted" | "plain" | "brand";
export type Motion = "system" | "reduce";
export const CUSTOM_KEYS = ["primary", "secondary", "accent", "background", "card", "foreground", "border"] as const;
export type CustomKey = (typeof CUSTOM_KEYS)[number];
export type CustomColors = Partial<Record<CustomKey, string>>;

export interface Appearance {
  mode: ThemeMode;
  palette: PaletteId;
  custom: CustomColors;
  density: Density;
  radius: Radius;
  sidebar: SidebarStyle;
  motion: Motion;
}

export const PALETTES = [
  // Core & Blues
  { id: "default", label: "ReviewGeniePro", swatch: ["#26D9E8", "#5574FF", "#101827"] },
  { id: "blue", label: "Blue", swatch: ["#3b82f6", "#0f172a", "#93c5fd"] },
  { id: "cobalt", label: "Royal Cobalt", swatch: ["#1d4ed8", "#0b1636", "#bfdbfe"] },
  { id: "navy", label: "Midnight Navy", swatch: ["#1e3a8a", "#091326", "#93c5fd"] },
  { id: "indigo", label: "Indigo", swatch: ["#6366f1", "#121530", "#c7d2fe"] },
  { id: "sky", label: "Sky", swatch: ["#0ea5e9", "#0c1b2a", "#bae6fd"] },
  { id: "cyan", label: "Electric Cyan", swatch: ["#06b6d4", "#081c24", "#a5f3fc"] },
  { id: "ocean", label: "Deep Ocean", swatch: ["#0284c7", "#091926", "#7dd3fc"] },
  { id: "arctic", label: "Arctic Ice", swatch: ["#38bdf8", "#0c1a24", "#e0f2fe"] },
  // Purples, Pinks & Berries
  { id: "purple", label: "Purple", swatch: ["#a855f7", "#1a1028", "#e9d5ff"] },
  { id: "violet", label: "Violet", swatch: ["#7c5cff", "#15122b", "#c4b5fd"] },
  { id: "lavender", label: "Soft Lavender", swatch: ["#8b5cf6", "#181329", "#ddd6fe"] },
  { id: "plum", label: "Imperial Plum", swatch: ["#9333ea", "#1d0f29", "#e9d5ff"] },
  { id: "fuchsia", label: "Vivid Fuchsia", swatch: ["#d946ef", "#210e26", "#f5d0fe"] },
  { id: "magenta", label: "Magenta Pop", swatch: ["#db2777", "#220d1a", "#fbcfe8"] },
  { id: "pink", label: "Blush Pink", swatch: ["#ec4899", "#22101a", "#fce7f3"] },
  { id: "berry", label: "Velvet Berry", swatch: ["#9d174d", "#1f0b14", "#f9a8d4"] },
  // Greens, Teal & Botanical
  { id: "green", label: "Green", swatch: ["#22c55e", "#0f1d15", "#bbf7d0"] },
  { id: "emerald", label: "Emerald", swatch: ["#10b981", "#0d1d19", "#a7f3d0"] },
  { id: "jade", label: "Jade Stone", swatch: ["#059669", "#0b1d17", "#a7f3d0"] },
  { id: "forest", label: "Forest", swatch: ["#15803d", "#0c1a12", "#86efac"] },
  { id: "sage", label: "Botanical Sage", swatch: ["#4d7c5c", "#101914", "#cfe0d3"] },
  { id: "teal", label: "Teal", swatch: ["#14b8a6", "#0e1c1d", "#99f6e4"] },
  { id: "mint", label: "Fresh Mint", swatch: ["#2dd4bf", "#0b1c1a", "#ccfbf1"] },
  { id: "olive", label: "Olive Grove", swatch: ["#65a30d", "#161b0c", "#d9f99d"] },
  { id: "lime", label: "Citrus Lime", swatch: ["#84cc16", "#151b0b", "#ecfccb"] },
  // Golds, Warm Earth & Luxury
  { id: "gold", label: "Champagne Gold", swatch: ["#ca8a04", "#1d1709", "#fef08a"] },
  { id: "amber", label: "Amber Gold", swatch: ["#f59e0b", "#1e170a", "#fde68a"] },
  { id: "bronze", label: "Warm Bronze", swatch: ["#b45309", "#1f140b", "#fde68a"] },
  { id: "copper", label: "Burnished Copper", swatch: ["#c2410c", "#21120c", "#fed7aa"] },
  { id: "orange", label: "Orange", swatch: ["#f97316", "#1f140d", "#fed7aa"] },
  { id: "terracotta", label: "Terracotta", swatch: ["#d95d39", "#22120d", "#fdba74"] },
  { id: "espresso", label: "Espresso Cafe", swatch: ["#7c4a2d", "#1b120d", "#e7d3c3"] },
  // Reds & Corals
  { id: "coral", label: "Sunset Coral", swatch: ["#fb7185", "#221114", "#ffe4e6"] },
  { id: "rose", label: "Rose", swatch: ["#f43f5e", "#1f1015", "#fecdd3"] },
  { id: "red", label: "Red", swatch: ["#ef4444", "#1f1111", "#fecaca"] },
  { id: "crimson", label: "Crimson", swatch: ["#dc2626", "#1c0e11", "#fca5a5"] },
  // Neutrals & Minimal
  { id: "slate", label: "Slate", swatch: ["#64748b", "#0f172a", "#cbd5e1"] },
  { id: "stone", label: "Warm Stone", swatch: ["#78716c", "#171514", "#e7e5e4"] },
  { id: "sand", label: "Desert Sand", swatch: ["#a88b68", "#1a1611", "#efe4d4"] },
  { id: "charcoal", label: "Charcoal Ink", swatch: ["#3f3f46", "#111113", "#d4d4d8"] },
  { id: "monochrome", label: "Monochrome", swatch: ["#e5e5e5", "#171717", "#737373"] },
] as const;
export type PaletteId = (typeof PALETTES)[number]["id"];

// The original app look (deep navy, cyan, gold) stays the default for everyone.
export const DEFAULT_APPEARANCE: Appearance = {
  mode: "dark",
  palette: "default",
  custom: {},
  density: "comfortable",
  radius: "rounded",
  sidebar: "tinted",
  motion: "system",
};

export const STORAGE_KEY = "bgos-appearance";
export const BOOT_KEY = "bgos-appearance-boot";

const HEX = /^#[0-9a-f]{6}$/i;
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

/** Turns anything (stored JSON, database value) into a safe Appearance; unknown values fall back to defaults. */
export function parseAppearance(raw: unknown): Appearance {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const c = o["custom"] && typeof o["custom"] === "object" ? (o["custom"] as Record<string, unknown>) : {};
  const custom: CustomColors = {};
  for (const k of CUSTOM_KEYS) {
    const v = c[k];
    if (typeof v === "string" && HEX.test(v)) custom[k] = v.toLowerCase();
  }
  return {
    mode: pick(o["mode"], ["light", "dark", "system"] as const, DEFAULT_APPEARANCE.mode),
    palette: pick(o["palette"], PALETTES.map((p) => p.id), DEFAULT_APPEARANCE.palette),
    custom,
    density: pick(o["density"], ["comfortable", "compact"] as const, DEFAULT_APPEARANCE.density),
    radius: pick(o["radius"], ["rounded", "standard", "square"] as const, DEFAULT_APPEARANCE.radius),
    sidebar: pick(o["sidebar"], ["tinted", "plain", "brand"] as const, DEFAULT_APPEARANCE.sidebar),
    motion: pick(o["motion"], ["system", "reduce"] as const, DEFAULT_APPEARANCE.motion),
  };
}

export function resolveMode(mode: ThemeMode, systemPrefersDark: boolean): "light" | "dark" {
  return mode === "system" ? (systemPrefersDark ? "dark" : "light") : mode;
}

/** Converts #rrggbb to a CSS oklch() string (the design system's colour format). */
export function hexToOklch(hex: string): string | null {
  if (!HEX.test(hex)) return null;
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const r = lin(1), g = lin(3), b = lin(5);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(A * A + B * B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  // Greys have no hue.
  if (C < 0.0005) return `oklch(${r3(L)} 0 0)`;
  return `oklch(${r3(L)} ${r3(C)} ${Math.round(H * 10) / 10})`;
}

/** Relative luminance (WCAG) of #rrggbb, 0..1. */
export function luminance(hex: string): number {
  const ch = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const DARK_TEXT = "oklch(0.17 0.02 255)";
const LIGHT_TEXT = "oklch(0.98 0.005 255)";
const DARK_INK_HEX = "#111318";
const LIGHT_INK_HEX = "#ffffff";

/** Blends two #rrggbb colours linearly in sRGB space (t=0 -> a, t=1 -> b). */
export function mixHex(a: string, b: string, t: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const k = Math.max(0, Math.min(1, t));
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const hex2 = (n: number) => clamp(n).toString(16).padStart(2, "0");
  return `#${hex2(ch(a, 1) + (ch(b, 1) - ch(a, 1)) * k)}${hex2(ch(a, 3) + (ch(b, 3) - ch(a, 3)) * k)}${hex2(ch(a, 5) + (ch(b, 5) - ch(a, 5)) * k)}`;
}

/** Returns the #rrggbb ink (#ffffff or #111318) with stronger WCAG contrast against `hex`. */
export function readableHexOn(hex: string): string {
  return contrastRatio(hex, LIGHT_INK_HEX) >= contrastRatio(hex, DARK_INK_HEX)
    ? LIGHT_INK_HEX
    : DARK_INK_HEX;
}

/** Text colour that stays readable on the given background. */
export function readableTextOn(hex: string): string {
  return readableHexOn(hex) === LIGHT_INK_HEX ? LIGHT_TEXT : DARK_TEXT;
}

/** Nudges `fg` toward `target` (#ffffff or #111318) until contrast against `bg` hits `minRatio`. */
export function ensureReadableHex(fg: string, bg: string, minRatio = 4.5): string {
  if (!HEX.test(fg) || !HEX.test(bg)) return fg;
  if (contrastRatio(fg, bg) >= minRatio) return fg;
  const target = readableHexOn(bg);
  for (let step = 1; step <= 20; step++) {
    const cand = mixHex(fg, target, step / 20);
    if (contrastRatio(cand, bg) >= minRatio) return cand;
  }
  return target;
}

/** Determines true light/dark mode from custom background/card luminance so CSS tokens and color-scheme never clash. */
export function effectiveModeForCustom(
  fallbackMode: "light" | "dark",
  custom?: CustomColors | null,
): "light" | "dark" {
  const ref = custom?.background ?? custom?.card;
  if (ref && HEX.test(ref)) return luminance(ref) < 0.35 ? "dark" : "light";
  return fallbackMode;
}

/** Adapts a custom palette (e.g. a Studio theme) cleanly into the requested Light or Dark mode, preserving brand identity. */
export function adaptCustomColorsForMode(
  custom: CustomColors,
  targetMode: "light" | "dark",
): CustomColors {
  const ref = custom.background ?? custom.card;
  if (!ref || !HEX.test(ref)) return custom;
  const srcIsDark = luminance(ref) < 0.35;
  const wantDark = targetMode === "dark";
  if (srcIsDark === wantDark) return custom;

  const brandSeed = custom.primary && HEX.test(custom.primary) ? custom.primary : wantDark ? "#818cf8" : "#4f46e5";
  const background = wantDark ? mixHex("#0b0f19", brandSeed, 0.06) : mixHex("#f8fafc", brandSeed, 0.035);
  const card = wantDark ? mixHex("#141926", brandSeed, 0.075) : "#ffffff";
  const foreground = wantDark ? mixHex("#f1f5f9", brandSeed, 0.04) : mixHex("#0f172a", brandSeed, 0.05);
  const border = mixHex(card, foreground, wantDark ? 0.18 : 0.15);
  const primary = ensureReadableHex(brandSeed, card, 4.5);
  const accent = wantDark ? mixHex(card, brandSeed, 0.24) : mixHex("#ffffff", brandSeed, 0.12);
  const secondary = mixHex(card, foreground, wantDark ? 0.14 : 0.08);
  return {
    ...custom,
    primary,
    secondary,
    accent,
    background,
    card,
    foreground,
    border,
  };
}

/** CSS variables set inline for the person's own colours; derives complete accessible surface, muted, sidebar, and status tokens. */
export function customColorVars(
  rawCustom: CustomColors,
  sidebarStyle?: SidebarStyle,
  targetMode?: "light" | "dark",
): Record<string, string> {
  const custom = targetMode ? adaptCustomColorsForMode(rawCustom, targetMode) : rawCustom;
  const vars: Record<string, string> = {};
  const col = (k: CustomKey) => (custom[k] ? hexToOklch(custom[k]) : null);
  const bgHex = custom.background && HEX.test(custom.background) ? custom.background : null;
  const cardHex = custom.card && HEX.test(custom.card) ? custom.card : null;
  const surfaceRef = bgHex ?? cardHex;
  const isDark = surfaceRef ? luminance(surfaceRef) < 0.35 : targetMode ? targetMode === "dark" : null;

  const p = col("primary");
  if (p && custom.primary) {
    const fg = readableTextOn(custom.primary);
    const hoverTarget = isDark === true ? "#ffffff" : isDark === false ? "#000000" : readableHexOn(custom.primary) === "#ffffff" ? "#000000" : "#ffffff";
    const brand2 = hexToOklch(mixHex(custom.primary, hoverTarget, 0.14)) ?? p;
    Object.assign(vars, {
      "--primary": p,
      "--primary-foreground": fg,
      "--brand-2": brand2,
      "--brand-genie": p,
      "--ring": p,
      "--sidebar-primary": p,
      "--sidebar-primary-foreground": fg,
      "--chart-1": p,
      "--gradient-brand": `linear-gradient(120deg, ${p}, ${brand2})`,
    });
  }
  const s = col("secondary");
  if (s && custom.secondary) {
    Object.assign(vars, { "--secondary": s, "--secondary-foreground": readableTextOn(custom.secondary) });
  }
  const a = col("accent");
  if (a && custom.accent) {
    const afg = readableTextOn(custom.accent);
    Object.assign(vars, {
      "--accent": a,
      "--accent-foreground": afg,
      "--sidebar-accent": a,
      "--sidebar-accent-foreground": afg,
    });
  }
  const bg = col("background");
  if (bg && custom.background) {
    vars["--background"] = bg;
    if (!custom.foreground) vars["--foreground"] = readableTextOn(custom.background);
  }
  const card = col("card");
  if (card && custom.card) {
    Object.assign(vars, { "--card": card, "--popover": card });
    if (!custom.foreground) {
      const cardFg = readableTextOn(custom.card);
      Object.assign(vars, { "--card-foreground": cardFg, "--popover-foreground": cardFg });
    }
  }
  const fg = col("foreground");
  if (fg) Object.assign(vars, { "--foreground": fg, "--card-foreground": fg, "--popover-foreground": fg });
  const border = col("border");
  if (border) Object.assign(vars, { "--border": border, "--input": border, "--sidebar-border": border });

  // When a full surface palette (background/card) is provided, derive every supporting surface,
  // muted ink, sidebar, and status token so nothing can stay stuck in the opposite mode.
  if (surfaceRef && isDark !== null) {
    const baseBg = bgHex ?? mixHex(surfaceRef, isDark ? "#000000" : "#808080", 0.04);
    const baseCard = cardHex ?? mixHex(surfaceRef, isDark ? "#ffffff" : "#ffffff", isDark ? 0.06 : 0);
    const baseFg =
      custom.foreground && HEX.test(custom.foreground)
        ? custom.foreground
        : readableHexOn(baseCard);

    const surfaceAltHex = mixHex(baseBg, isDark ? "#ffffff" : "#000000", isDark ? 0.04 : 0.035);
    const surfaceContainerHex = mixHex(baseCard, isDark ? "#ffffff" : "#000000", isDark ? 0.055 : 0.05);
    const surfaceHighHex = mixHex(baseCard, isDark ? "#ffffff" : "#000000", isDark ? 0.1 : 0.085);
    const mutedHex = surfaceAltHex;
    const rawMutedFg = mixHex(baseFg, baseCard, isDark ? 0.28 : 0.32);
    const mutedFgOnCard = ensureReadableHex(rawMutedFg, baseCard, 4.5);
    const mutedFgHex = ensureReadableHex(mutedFgOnCard, baseBg, 4.5);

    const setOklch = (name: string, hex: string) => {
      const o = hexToOklch(hex);
      if (o) vars[name] = o;
    };

    setOklch("--surface-alt", surfaceAltHex);
    setOklch("--surface-container", surfaceContainerHex);
    setOklch("--surface-high", surfaceHighHex);
    setOklch("--muted", mutedHex);
    setOklch("--muted-foreground", mutedFgHex);
    if (custom.primary) {
      vars["--brand-genie"] =
        hexToOklch(ensureReadableHex(custom.primary, baseCard, 4.5)) ?? vars["--primary"]!;
      vars["--brand-pro"] = isDark
        ? "var(--star)"
        : "color-mix(in oklch, var(--star) 68%, var(--foreground))";
    }

    if (!custom.border) {
      const derivedBorder = mixHex(baseCard, baseFg, isDark ? 0.18 : 0.16);
      setOklch("--border", derivedBorder);
      setOklch("--input", derivedBorder);
      setOklch("--sidebar-border", derivedBorder);
    }

    // Semantic status tokens matched to the actual surface luminance
    if (isDark) {
      Object.assign(vars, {
        "--destructive": "oklch(0.76 0.15 24)",
        "--destructive-foreground": "oklch(0.18 0.06 24)",
        "--success": "oklch(0.78 0.145 162)",
        "--success-foreground": "oklch(0.18 0.05 162)",
        "--warning": "oklch(0.83 0.15 78)",
        "--warning-foreground": "oklch(0.20 0.05 78)",
        "--success-container": "oklch(0.24 0.05 162)",
        "--warning-container": "oklch(0.27 0.06 72)",
        "--destructive-container": "oklch(0.26 0.08 22)",
        "--star": "oklch(0.84 0.16 82)",
      });
    } else {
      Object.assign(vars, {
        "--destructive": "oklch(0.506 0.193 27.7)",
        "--destructive-foreground": "oklch(1 0 0)",
        "--success": "oklch(0.45 0.105 164.0)",
        "--success-foreground": "oklch(1 0 0)",
        "--warning": "oklch(0.45 0.125 46.2)",
        "--warning-foreground": "oklch(1 0 0)",
        "--success-container": "oklch(0.95 0.051 163.1)",
        "--warning-container": "oklch(0.962 0.058 95.6)",
        "--destructive-container": "oklch(0.925 0.045 25.2)",
        "--star": "oklch(0.72 0.16 78)",
      });
    }

    if (custom.primary && HEX.test(custom.primary)) {
      const adjPrimary = ensureReadableHex(custom.primary, baseCard, 4.5);
      const infoHex = adjPrimary;
      const infoContainerHex = mixHex(baseCard, custom.primary, isDark ? 0.22 : 0.12);
      setOklch("--info", infoHex);
      vars["--info-foreground"] = readableTextOn(infoHex);
      setOklch("--info-container", infoContainerHex);
      setOklch("--primary", adjPrimary);
      vars["--primary-foreground"] = readableTextOn(adjPrimary);
      vars["--sidebar-primary"] = vars["--primary"]!;
      vars["--sidebar-primary-foreground"] = vars["--primary-foreground"]!;
      vars["--ring"] = vars["--primary"]!;
      vars["--sidebar-ring"] = vars["--primary"]!;
      vars["--chart-1"] = vars["--primary"]!;
      setOklch("--brand-2", mixHex(adjPrimary, isDark ? "#ffffff" : "#000000", 0.14));
      vars["--gradient-brand"] = `linear-gradient(120deg, ${vars["--primary"]}, ${vars["--brand-2"]})`;
    }

    // Sidebar tokens synchronized with sidebarStyle and surface luminance
    if (sidebarStyle === "plain") {
      setOklch("--sidebar", baseCard);
      setOklch("--sidebar-foreground", baseFg);
      setOklch("--sidebar-accent", surfaceAltHex);
      setOklch("--sidebar-accent-foreground", baseFg);
    } else if (sidebarStyle === "brand" && custom.primary && HEX.test(custom.primary)) {
      const brandSbHex = mixHex(custom.primary, "#000000", isDark ? 0.55 : 0.35);
      const brandSbFg = readableHexOn(brandSbHex);
      const brandAccentHex = mixHex(brandSbHex, brandSbFg, 0.18);
      setOklch("--sidebar", brandSbHex);
      setOklch("--sidebar-foreground", brandSbFg);
      setOklch("--sidebar-accent", brandAccentHex);
      setOklch("--sidebar-accent-foreground", readableHexOn(brandAccentHex));
      setOklch("--sidebar-border", mixHex(brandSbHex, brandSbFg, 0.18));
    } else {
      setOklch("--sidebar", surfaceAltHex);
      setOklch("--sidebar-foreground", baseFg);
      if (custom.accent && HEX.test(custom.accent)) {
        const safeAccentFg = ensureReadableHex(readableHexOn(custom.accent), custom.accent, 4.5);
        setOklch("--sidebar-accent", custom.accent);
        setOklch("--sidebar-accent-foreground", safeAccentFg);
      } else {
        setOklch("--sidebar-accent", surfaceContainerHex);
        setOklch("--sidebar-accent-foreground", baseFg);
      }
    }
  } else if (sidebarStyle === "brand" && custom.primary && HEX.test(custom.primary)) {
    const brandSbHex = mixHex(custom.primary, "#000000", 0.42);
    const brandSbFg = readableHexOn(brandSbHex);
    const brandAccentHex = mixHex(brandSbHex, brandSbFg, 0.18);
    const oSb = hexToOklch(brandSbHex);
    const oFg = hexToOklch(brandSbFg);
    const oAc = hexToOklch(brandAccentHex);
    const oBd = hexToOklch(mixHex(brandSbHex, brandSbFg, 0.18));
    if (oSb) vars["--sidebar"] = oSb;
    if (oFg) vars["--sidebar-foreground"] = oFg;
    if (oAc) {
      vars["--sidebar-accent"] = oAc;
      vars["--sidebar-accent-foreground"] = readableTextOn(brandAccentHex);
    }
    if (oBd) vars["--sidebar-border"] = oBd;
  }

  return vars;
}

/** data-* attributes placed on <html>; the CSS reads them. */
export function appearanceAttrs(a: Appearance): Record<string, string> {
  return { palette: a.palette, density: a.density, radius: a.radius, sidebar: a.sidebar, motion: a.motion };
}

/** Warns when chosen text and background colours are hard to read together. */
export function contrastWarning(custom: CustomColors): string | null {
  const pairs: [CustomKey, CustomKey, string][] = [["foreground", "background", "Text on background"], ["foreground", "card", "Text on cards"]];
  for (const [f, b, label] of pairs) {
    const fv = custom[f], bv = custom[b];
    if (fv && bv && contrastRatio(fv, bv) < 4.5) return `${label} is hard to read (contrast ${contrastRatio(fv, bv).toFixed(1)}:1, aim for 4.5:1 or more).`;
  }
  return null;
}

/** Tiny script run in <head> before the page paints, so a saved theme never flashes the wrong colours. */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,s=JSON.parse(localStorage.getItem(${JSON.stringify(BOOT_KEY)})||"null"),m=s&&s.mode||${JSON.stringify(DEFAULT_APPEARANCE.mode)},k=m==="system"?matchMedia("(prefers-color-scheme: dark)").matches:m!=="light";d.classList.toggle("dark",k);d.classList.toggle("light",!k);d.style.colorScheme=k?"dark":"light";if(s){for(var a in s.attrs)d.setAttribute("data-"+a,s.attrs[a]);var vs=(k?s.varsDark:s.varsLight)||s.vars;for(var v in vs)d.style.setProperty(v,vs[v]);}var bg=k?"#12131B":"#FBF8FF";d.style.backgroundColor=bg;var mt=document.querySelector('meta[name="theme-color"]');if(mt)mt.setAttribute("content",bg);}catch(e){}})();`;

export type BusinessThemeChoice = {
  palette: PaletteId | (string & {});
  mode: "light" | "dark";
  custom?: CustomColors;
  radius?: Radius;
  sidebar?: SidebarStyle;
  fontFamily?: string;
  headingFont?: string;
  effect?: string;
};

const SAFE_FONT_NAMES = new Set([
  "Inter",
  "Plus Jakarta Sans",
  "DM Sans",
  "Poppins",
  "Playfair Display",
  "Space Grotesk",
  "Sora",
  "JetBrains Mono",
]);

const SAFE_EFFECTS = new Set(["flat", "shadow", "elevated", "glass", "gradient", "minimal"]);

export function safeThemeFontVar(font: string | undefined | null): string | null {
  if (!font || !SAFE_FONT_NAMES.has(font)) return null;
  return `"${font}", ui-sans-serif, system-ui, sans-serif`;
}

/** Synchronous <head> script for SSR business pages so the owner/admin theme (including Enterprise Studio tokens) paints on frame 0 with no flash. */
export function businessThemeHeadScripts(bt: BusinessThemeChoice | null | undefined) {
  if (!bt) return [];
  const vars = bt.custom ? { ...customColorVars(bt.custom, bt.sidebar, bt.mode) } : {};
  const sans = safeThemeFontVar(bt.fontFamily);
  const display = safeThemeFontVar(bt.headingFont);
  if (sans) vars["--font-sans"] = sans;
  if (display) vars["--font-display"] = display;
  const attrs: Record<string, string> = { palette: bt.palette };
  if (bt.radius) attrs["radius"] = bt.radius;
  if (bt.sidebar) attrs["sidebar"] = bt.sidebar;
  if (bt.effect && SAFE_EFFECTS.has(bt.effect)) attrs["effect"] = bt.effect;
  const attrsCode = Object.entries(attrs)
    .map(([k, v]) => `d.setAttribute(${JSON.stringify(`data-${k}`)},${JSON.stringify(v)});`)
    .join("");
  const varsCode = Object.entries(vars)
    .map(([k, v]) => `d.style.setProperty(${JSON.stringify(k)},${JSON.stringify(v)});`)
    .join("");
  return [
    {
      children: `(function(){try{var d=document.documentElement,k=${JSON.stringify(bt.mode !== "light")};d.classList.toggle("dark",k);d.classList.toggle("light",!k);d.removeAttribute("style");d.removeAttribute("data-effect");d.style.colorScheme=k?"dark":"light";${attrsCode}${varsCode}var bg=k?"#12131B":"#FBF8FF";d.style.backgroundColor=bg;var mt=document.querySelector('meta[name="theme-color"]');if(mt)mt.setAttribute("content",bg);}catch(e){}})();`,
    },
  ];
}
/**
 * Theme for a business's customer pages. Master Admin enforcement wins; otherwise the business's own saved theme;
 * otherwise the platform default. Never another business's theme (each call is for one business's data only).
 */
export function resolveBusinessTheme(raw: unknown): BusinessThemeChoice {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const clean = (v: unknown): BusinessThemeChoice | null => {
    if (!v || typeof v !== "object") return null;
    const r = v as Record<string, unknown>;
    return {
      palette: pick(r["palette"], PALETTES.map((p) => p.id), DEFAULT_APPEARANCE.palette),
      mode: pick(r["mode"], ["light", "dark"] as const, "dark"),
    };
  };
  const policy = clean(o["policy"]);
  const enforce = !!(o["policy"] && typeof o["policy"] === "object" && (o["policy"] as Record<string, unknown>)["enforce"] === true);
  if (policy && enforce) return policy;
  return clean(o["business"]) ?? policy ?? { palette: DEFAULT_APPEARANCE.palette, mode: "dark" };
}
