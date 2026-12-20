import { useEffect, useState } from "react";
import { Check, Monitor, Moon, Palette, RotateCcw, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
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

const CUSTOM_PRESETS: { label: string; custom: Partial<Record<CustomKey, string>> }[] = [
  {
    label: "Midnight Gold",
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
  const { appearance, save, preview } = useTheme();
  const [draft, setDraft] = useState<Appearance>(appearance);
  const dirty = JSON.stringify(draft) !== JSON.stringify(appearance);

  useEffect(() => {
    setDraft(appearance);
  }, [appearance]);
  useEffect(() => {
    preview(dirty ? draft : null);
  }, [draft, dirty, preview]);
  // Leaving the page without saving drops the preview.
  useEffect(() => () => preview(null), [preview]);

  const set = (patch: Partial<Appearance>) => setDraft((d) => ({ ...d, ...patch }));
  const setCustom = (k: CustomKey, v: string | null) =>
    setDraft((d) => {
      const custom = { ...d.custom };
      if (v) custom[k] = v;
      else delete custom[k];
      return { ...d, custom };
    });
  const warning = contrastWarning(draft.custom);

  return (
    <section id="appearance" className="glass grid scroll-mt-24 gap-5 rounded-2xl p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Palette className="size-5" /> Appearance
        </h2>
        <p className="text-sm text-muted-foreground">
          Changes show straight away. Save to keep them on this device and your account.
        </p>
      </div>

      <Choice
        label="Theme"
        value={draft.mode}
        onChange={(mode) => set({ mode })}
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
              aria-checked={draft.palette === p.id}
              onClick={() => set({ palette: p.id })}
              className={cn(
                "flex items-center gap-2 rounded-lg border p-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                draft.palette === p.id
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
              {draft.palette === p.id && <Check className="ml-auto size-4 text-primary" />}
            </button>
          ))}
        </div>
      </div>

      <details
        className="rounded-lg border border-border p-3"
        open={Object.keys(draft.custom).length > 0}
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
              onClick={() => set({ custom: preset.custom })}
            >
              {preset.label}
            </Button>
          ))}
          {Object.keys(draft.custom).length > 0 && (
            <Button type="button" size="sm" variant="ghost" onClick={() => set({ custom: {} })}>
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
                value={draft.custom[k] ?? "#808080"}
                onChange={(e) => setCustom(k, e.target.value)}
                className="h-8 w-10 shrink-0 cursor-pointer rounded border border-border bg-transparent"
              />
              <Label htmlFor={`c-${k}`} className="flex-1 text-sm font-normal">
                {CUSTOM_LABELS[k]}{" "}
                {!draft.custom[k] && <span className="text-muted-foreground">(theme)</span>}
              </Label>
              {draft.custom[k] && (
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
          <p className="text-sm font-semibold">Live text & contrast preview</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Headings, body text, and buttons stay readable against your selected surface.
          </p>
        </div>
      </details>

      <div className="grid gap-4 sm:grid-cols-2">
        <Choice
          label="Layout density"
          value={draft.density}
          onChange={(density) => set({ density })}
          options={[
            { id: "comfortable", label: "Comfortable" },
            { id: "compact", label: "Compact" },
          ]}
        />
        <Choice
          label="Corners"
          value={draft.radius}
          onChange={(radius) => set({ radius })}
          options={[
            { id: "rounded", label: "Rounded" },
            { id: "standard", label: "Standard" },
            { id: "square", label: "Square" },
          ]}
        />
        <Choice
          label="Side menu"
          value={draft.sidebar}
          onChange={(sidebar) => set({ sidebar })}
          options={[
            { id: "tinted", label: "Tinted" },
            { id: "plain", label: "Plain" },
            { id: "brand", label: "Brand colour" },
          ]}
        />
        <Choice
          label="Motion"
          value={draft.motion}
          onChange={(motion) => set({ motion })}
          options={[
            { id: "system", label: "Follow device" },
            { id: "reduce", label: "Reduce motion" },
          ]}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="hero"
          disabled={!dirty}
          onClick={() => {
            save(draft);
            toast.success("Appearance saved");
          }}
        >
          Save appearance
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!dirty}
          onClick={() => setDraft(appearance)}
        >
          Cancel
        </Button>
        <Button type="button" variant="ghost" onClick={() => setDraft(DEFAULT_APPEARANCE)}>
          <RotateCcw /> Reset to default
        </Button>
      </div>
    </section>
  );
}
