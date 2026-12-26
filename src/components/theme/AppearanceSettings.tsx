import { useEffect, useState } from "react";
import { Check, Monitor, Moon, Palette, RotateCcw, Sparkles, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { EnterpriseThemePicker } from "@/components/theme/EnterpriseThemePicker";
import {
  appearanceFromCatalogTheme,
  matchingCatalogThemeId,
  THEME_CATALOG,
} from "@/lib/theme-catalog";
import {
  CUSTOM_KEYS,
  DEFAULT_APPEARANCE,
  PALETTES,
  contrastWarning,
  type Appearance,
  type CustomKey,
} from "@/lib/theme";

const CUSTOM_LABELS: Record<CustomKey, string> = {
  primary: "Primary (buttons, links)",
  secondary: "Secondary buttons",
  accent: "Accent (highlights)",
  background: "Page background",
  card: "Cards & panels",
  foreground: "Text",
  border: "Borders",
};

const CUSTOM_PRESETS: { label: string; mode: "light" | "dark"; custom: Partial<Record<CustomKey, string>> }[] = [
  {
    label: "Midnight Gold",
    mode: "dark",
    custom: {
      primary: "#eab308",
      background: "#0b1120",
      card: "#111827",
      foreground: "#f8fafc",
      border: "#1f2937",
    },
  },
  {
    label: "Warm Paper",
    mode: "light",
    custom: {
      primary: "#b45309",
      background: "#faf7f2",
      card: "#ffffff",
      foreground: "#1c1917",
      border: "#e7e5e4",
    },
  },
  {
    label: "High Contrast Dark",
    mode: "dark",
    custom: {
      primary: "#38bdf8",
      background: "#05070b",
      card: "#0f172a",
      foreground: "#ffffff",
      border: "#334155",
    },
  },
  {
    label: "Crisp Daylight",
    mode: "light",
    custom: {
      primary: "#2563eb",
      background: "#f8fafc",
      card: "#ffffff",
      foreground: "#0f172a",
      border: "#cbd5e1",
    },
  },
];

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string; Icon?: typeof Sun }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map(({ id, label: l, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            onClick={() => onChange(id)}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value === id
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border text-muted-foreground hover:bg-accent/50 hover:text-foreground",
            )}
          >
            {Icon && <Icon className="size-4" />} {l}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Account → Appearance: changes show straight away as a preview; Save keeps them, Cancel goes back. */
export function AppearanceSettings() {
  const { appearance, save } = useTheme();
  const warning = contrastWarning(appearance.custom);

  const apply = (patch: Partial<Appearance>) => {
    save({ ...appearance, ...patch });
  };

  const setCustom = (k: CustomKey, v: string | null) => {
    const custom = { ...appearance.custom };
    if (v) custom[k] = v;
    else delete custom[k];
    save({ ...appearance, custom });
  };

  return (
    <section id="appearance" className="grid scroll-mt-24 gap-5 rounded-xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Palette className="size-5 text-primary" /> Appearance
          </h2>
          <p className="text-sm text-muted-foreground">
            Changes apply across the whole app and save automatically to this device and your account.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-pill bg-success-container px-2.5 py-1 text-xs font-medium text-success">
          <Check className="size-3.5" /> Auto-saved
        </span>
      </div>

      {/* Live Preview Mini-Workspace (shows Side Menu, Corners, Density & Motion directly on /account) */}
      <div className="rounded-xl border border-border bg-surface-alt p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-semibold uppercase tracking-wider">Live workspace preview</span>
          <span className="font-mono">
            {appearance.density} · {appearance.radius} · {appearance.sidebar} sidebar ·{" "}
            {appearance.motion === "reduce" ? "reduced motion" : "standard motion"}
          </span>
        </div>
        <div className="grid overflow-hidden rounded-xl border border-border bg-background sm:grid-cols-[170px_minmax(0,1fr)]">
          <div className="border-b border-sidebar-border bg-sidebar p-3 text-sidebar-foreground sm:border-b-0 sm:border-r">
            <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/65">
              Side menu ({appearance.sidebar})
            </p>
            <div className="space-y-1 text-xs">
              <div className="rounded-lg bg-sidebar-accent px-2.5 py-1.5 font-medium text-sidebar-accent-foreground">
                Overview
              </div>
              <div className="rounded-lg px-2.5 py-1.5 text-sidebar-foreground/80">
                Loyalty &amp; Wallet
              </div>
              <div className="rounded-lg px-2.5 py-1.5 text-sidebar-foreground/80">
                Review Insights
              </div>
            </div>
          </div>
          <div className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground">Sample Workspace Card</span>
              <span className="inline-flex items-center gap-1.5 rounded-pill bg-success-container px-2 py-0.5 text-[11px] font-medium text-success">
                <span
                  className={cn(
                    "size-1.5 rounded-full bg-success",
                    appearance.motion !== "reduce" && "animate-pulse",
                  )}
                />
                {appearance.motion === "reduce" ? "Motion off" : "Live pulse"}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-[11px] text-muted-foreground">Corner radius &amp; density</p>
                <p className="mt-0.5 font-display text-lg tabular-nums text-foreground">1,284</p>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-3">
                <Button type="button" size="sm">Primary action</Button>
                <Button type="button" size="sm" variant="outline">Outline</Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Choice
        label="Theme"
        value={appearance.mode}
        onChange={(mode) => apply({ mode })}
        options={[
          { id: "light", label: "Light", Icon: Sun },
          { id: "dark", label: "Dark", Icon: Moon },
          { id: "system", label: "System", Icon: Monitor },
        ]}
      />

      <div className="grid gap-2">
        <p className="text-sm font-medium">Colour theme</p>
        <div
          role="radiogroup"
          aria-label="Colour theme"
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={appearance.palette === p.id}
              onClick={() => apply({ palette: p.id, custom: {} })}
              className={cn(
                "flex items-center gap-2 rounded-lg border p-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                appearance.palette === p.id
                  ? "border-primary bg-primary/10"
                  : "border-border hover:bg-accent/50",
              )}
            >
              <span
                className="flex shrink-0 overflow-hidden rounded-md border border-border"
                aria-hidden
              >
                {/* Preview swatches are fixed sample colours of each palette, not app colours. */}
                {p.swatch.map((c) => (
                  <span key={c} className="size-4" style={{ backgroundColor: c }} />
                ))}
              </span>
              <span className="truncate">{p.label}</span>
              {appearance.palette === p.id && <Check className="ml-auto size-4 text-primary" />}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-2.5 rounded-xl border border-border bg-surface-alt/40 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Sparkles className="size-4 text-primary" aria-hidden /> Enterprise Theme Studio ({THEME_CATALOG.length} Themes)
            </p>
            <p className="text-xs text-muted-foreground">
              The exact same {THEME_CATALOG.length} curated themes available for Admin, Business dashboards, and customer review pages.
            </p>
          </div>
        </div>
        <EnterpriseThemePicker
          selectedId={matchingCatalogThemeId(appearance.custom)}
          onSelect={(t) => {
            apply(
              appearanceFromCatalogTheme(t, {
                density: appearance.density,
                motion: appearance.motion,
              }),
            );
            toast.success(`Applied "${t.name}" theme`);
          }}
        />
      </div>

      <details
        className="rounded-lg border border-border p-3"
        open={Object.keys(appearance.custom).length > 0}
      >
        <summary className="cursor-pointer text-sm font-medium">
          Your own colours (optional)
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          These override the colour theme in both light and dark mode. Leave empty to follow the
          theme.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {CUSTOM_PRESETS.map((preset) => (
            <Button
              key={preset.label}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => apply({ mode: preset.mode, custom: preset.custom })}
            >
              {preset.label}
            </Button>
          ))}
          {Object.keys(appearance.custom).length > 0 && (
            <Button type="button" size="sm" variant="ghost" onClick={() => apply({ custom: {} })}>
              Clear all
            </Button>
          )}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {CUSTOM_KEYS.map((k) => (
            <div key={k} className="flex items-center gap-2">
              <input
                id={`c-${k}`}
                type="color"
                value={appearance.custom[k] ?? "#808080"}
                onChange={(e) => setCustom(k, e.target.value)}
                className="h-8 w-10 shrink-0 cursor-pointer rounded border border-border bg-transparent"
              />
              <Label htmlFor={`c-${k}`} className="flex-1 text-sm font-normal">
                {CUSTOM_LABELS[k]}{" "}
                {!appearance.custom[k] && <span className="text-muted-foreground">(theme)</span>}
              </Label>
              {appearance.custom[k] && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCustom(k, null)}
                  aria-label={`Use theme colour for ${CUSTOM_LABELS[k]}`}
                >
                  Clear
                </Button>
              )}
            </div>
          ))}
        </div>
        {warning && (
          <p
            role="alert"
            className="alert-clear-warning mt-3 rounded-md border p-2.5 text-xs font-medium"
          >
            {warning}
          </p>
        )}
        <div className="mt-3 rounded-xl border border-border bg-card p-3 text-card-foreground">
          <p className="text-sm font-semibold">Live text &amp; contrast preview</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Headings, body text, and buttons stay readable against your selected surface.
          </p>
        </div>
      </details>

      <div className="grid gap-4 sm:grid-cols-2">
        <Choice
          label="Layout density"
          value={appearance.density}
          onChange={(density) => apply({ density })}
          options={[
            { id: "comfortable", label: "Comfortable" },
            { id: "compact", label: "Compact" },
          ]}
        />
        <Choice
          label="Corners"
          value={appearance.radius}
          onChange={(radius) => apply({ radius })}
          options={[
            { id: "rounded", label: "Rounded" },
            { id: "standard", label: "Standard" },
            { id: "square", label: "Square" },
          ]}
        />
        <Choice
          label="Side menu"
          value={appearance.sidebar}
          onChange={(sidebar) => apply({ sidebar })}
          options={[
            { id: "tinted", label: "Tinted" },
            { id: "plain", label: "Plain" },
            { id: "brand", label: "Brand colour" },
          ]}
        />
        <Choice
          label="Motion"
          value={appearance.motion}
          onChange={(motion) => apply({ motion })}
          options={[
            { id: "system", label: "Follow device" },
            { id: "reduce", label: "Reduce motion" },
          ]}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
        <p className="text-xs text-muted-foreground">
          Saved automatically across all portals and signed-in browsers.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            save(DEFAULT_APPEARANCE);
            toast.success("Appearance reset to default");
          }}
        >
          <RotateCcw /> Reset to default
        </Button>
      </div>
    </section>
  );
}
