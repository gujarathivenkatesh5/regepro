import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Moon, Palette, Search, Sun } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import { PALETTES, type PaletteId } from "@/lib/theme";
import { appearanceFromThemeChoice } from "@/lib/theme-catalog";
import { useTheme } from "@/components/theme/ThemeProvider";
import { deactivateCustomTheme, getThemeStudio } from "@/lib/theme-enterprise.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ThemeChoice = { palette: PaletteId | (string & {}); mode: "light" | "dark" };

type PaletteGroup = "all" | "blues" | "purples" | "greens" | "warm" | "neutrals";

const PALETTE_GROUPS: readonly { id: PaletteGroup; label: string }[] = [
  { id: "all", label: "All" },
  { id: "blues", label: "Blues & Ocean" },
  { id: "purples", label: "Purples & Pinks" },
  { id: "greens", label: "Greens & Nature" },
  { id: "warm", label: "Gold, Warm & Red" },
  { id: "neutrals", label: "Neutrals & Earth" },
];

const PALETTE_GROUP_MAP: Record<PaletteId, Exclude<PaletteGroup, "all">> = {
  default: "blues",
  blue: "blues",
  cobalt: "blues",
  navy: "blues",
  indigo: "blues",
  sky: "blues",
  cyan: "blues",
  ocean: "blues",
  arctic: "blues",
  purple: "purples",
  violet: "purples",
  lavender: "purples",
  plum: "purples",
  fuchsia: "purples",
  magenta: "purples",
  pink: "purples",
  berry: "purples",
  green: "greens",
  emerald: "greens",
  jade: "greens",
  forest: "greens",
  sage: "greens",
  teal: "greens",
  mint: "greens",
  olive: "greens",
  lime: "greens",
  gold: "warm",
  amber: "warm",
  bronze: "warm",
  copper: "warm",
  orange: "warm",
  terracotta: "warm",
  espresso: "neutrals",
  coral: "warm",
  rose: "warm",
  red: "warm",
  crimson: "warm",
  slate: "neutrals",
  stone: "neutrals",
  sand: "neutrals",
  charcoal: "neutrals",
  monochrome: "neutrals",
};

export function PaletteGrid({
  value,
  onChange,
  disabled,
}: {
  value: ThemeChoice;
  onChange: (c: ThemeChoice) => void;
  disabled?: boolean;
}) {
  const [group, setGroup] = useState<PaletteGroup>("all");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PALETTES.filter((p) => {
      if (group !== "all" && PALETTE_GROUP_MAP[p.id] !== group) return false;
      if (q && !p.label.toLowerCase().includes(q) && !p.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [group, query]);

  const activePalette = PALETTES.find((p) => p.id === value.palette);

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Palette className="size-4 text-primary" aria-hidden />
          <span>Classic Palettes ({PALETTES.length})</span>
        </div>
        {activePalette && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
            <span className="flex shrink-0">
              {activePalette.swatch.map((c) => (
                <span
                  key={c}
                  className="-ml-1 size-2.5 rounded-full border border-background first:ml-0"
                  style={{ backgroundColor: c }}
                />
              ))}
            </span>
            {activePalette.label}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5">
          {PALETTE_GROUPS.map((g) => {
            const count =
              g.id === "all"
                ? PALETTES.length
                : PALETTES.filter((p) => PALETTE_GROUP_MAP[p.id] === g.id).length;
            return (
              <Button
                key={g.id}
                type="button"
                size="sm"
                variant={group === g.id ? "default" : "outline"}
                className="min-h-7 shrink-0 px-2.5 text-xs"
                onClick={() => setGroup(g.id)}
              >
                {g.label} ({count})
              </Button>
            );
          })}
        </div>
        <div className="relative w-full sm:w-48">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search palettes…"
            aria-label="Search classic palettes"
            className="h-8 bg-background pl-8 text-xs"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
          No palettes match &ldquo;{query}&rdquo;.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {filtered.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={Boolean(disabled)}
              aria-pressed={value.palette === p.id}
              aria-label={`Theme ${p.label}`}
              onClick={() => onChange({ ...value, palette: p.id })}
              className={cn(
                "flex items-center gap-2 rounded-xl border p-2.5 text-left text-sm transition-colors disabled:opacity-50",
                value.palette === p.id
                  ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                  : "border-border bg-background hover:border-primary/40 hover:bg-primary/5",
              )}
            >
              <span className="flex shrink-0">
                {p.swatch.map((c) => (
                  <span
                    key={c}
                    className="-ml-1 size-4 rounded-full border border-border first:ml-0"
                    style={{ background: c }}
                  />
                ))}
              </span>
              <span className="min-w-0 truncate text-xs font-medium text-foreground">
                {p.label}
              </span>
              {value.palette === p.id && <Check className="ml-auto size-4 shrink-0 text-primary" />}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={Boolean(disabled)}
          variant={value.mode === "light" ? "default" : "outline"}
          onClick={() => onChange({ ...value, mode: "light" })}
        >
          <Sun /> Light
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={Boolean(disabled)}
          variant={value.mode === "dark" ? "default" : "outline"}
          onClick={() => onChange({ ...value, mode: "dark" })}
        >
          <Moon /> Dark
        </Button>
      </div>
    </div>
  );
}

/** Owner picks the Classic Palette customers see on this business's pages. Stored per business; never changes another business. */
export function BusinessThemeSettings({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { appearance, save: savePortalTheme } = useTheme();
  const deactivateFn = useServerFn(deactivateCustomTheme);
  const studioFn = useServerFn(getThemeStudio);
  const studioMeta = useQuery({
    queryKey: ["theme-studio", businessId],
    queryFn: () => studioFn({ data: { businessId } }),
  });
  const activeCustomTheme = studioMeta.data?.themes.find(
    (t) => t.is_active && t.status === "published" && t.surface_target !== "dashboard",
  );
  const saved = useQuery({
    queryKey: ["business-theme-settings", businessId],
    queryFn: async () => {
      const [t, p] = await Promise.all([
        supabase
          .from("business_themes")
          .select("palette, mode")
          .eq("business_id", businessId)
          .maybeSingle(),
        supabase.from("platform_theme_policy").select("palette, mode, enforce").maybeSingle(),
      ]);
      if (t.error) throw t.error;
      if (p.error) throw p.error;
      return {
        theme: t.data as ThemeChoice | null,
        policy: p.data as (ThemeChoice & { enforce: boolean }) | null,
      };
    },
  });
  const [choice, setChoice] = useState<ThemeChoice>({ palette: "default", mode: "dark" });
  useEffect(() => {
    if (saved.data) {
      const raw =
        saved.data.theme ??
        (saved.data.policy
          ? { palette: saved.data.policy.palette, mode: saved.data.policy.mode }
          : { palette: "default", mode: "dark" });
      const valid = PALETTES.some((p) => p.id === raw.palette);
      setChoice({ palette: valid ? raw.palette : "default", mode: raw.mode });
    }
  }, [saved.data]);
  const save = useMutation({
    mutationFn: async (c: ThemeChoice) => {
      // Deactivate any legacy published custom theme so the chosen Classic Palette applies to customer pages.
      await deactivateFn({ data: { businessId } });
      const { error } = await supabase
        .from("business_themes")
        .upsert(
          { business_id: businessId, palette: c.palette, mode: c.mode },
          { onConflict: "business_id" },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Theme saved. Your customer & review pages now use it.");
      void qc.invalidateQueries({ queryKey: ["business-theme-settings", businessId] });
      void qc.invalidateQueries({ queryKey: ["theme-studio", businessId] });
      void qc.invalidateQueries({ queryKey: ["business-theme", businessId] });
    },
    onError: (e) =>
      toast.error(friendlyDbError(e as { message?: string }, "Couldn't save the theme.")),
  });
  if (saved.error)
    return (
      <div role="alert" className="text-sm">
        <p className="text-destructive">The theme could not be loaded.</p>
        <Button variant="outline" size="sm" onClick={() => void saved.refetch()}>
          Retry
        </Button>
      </div>
    );
  if (saved.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const enforced = !!saved.data?.policy?.enforce;
  return (
    <div className="grid gap-3">
      <p className="text-xs text-muted-foreground">
        Customers see this theme on your review page, QR pages, business card, landing pages,
        booking, shop, order and queue pages. Pick any of the {PALETTES.length} Classic Palettes
        below in Light or Dark mode.
      </p>
      {enforced && (
        <p className="rounded-xl bg-muted/50 p-3 text-xs">
          The platform currently uses one theme for every business, so your choice is saved but
          customers see the platform theme until that is switched off.
        </p>
      )}
      {!enforced && activeCustomTheme && (
        <p className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-xs text-foreground">
          A previous custom theme (<strong>{activeCustomTheme.name}</strong>) is currently active on
          your customer pages. Click <strong>Save theme</strong> below to switch customer pages to
          your chosen Classic Palette.
        </p>
      )}
      <PaletteGrid value={choice} onChange={setChoice} disabled={save.isPending} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={save.isPending} onClick={() => save.mutate(choice)}>
          Save theme
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={save.isPending}
          onClick={() => {
            savePortalTheme(
              appearanceFromThemeChoice(choice, {
                density: appearance.density,
                motion: appearance.motion,
              }),
            );
            toast.success("Applied this theme to your dashboard too");
          }}
        >
          Apply to my dashboard too
        </Button>
      </div>
    </div>
  );
}
