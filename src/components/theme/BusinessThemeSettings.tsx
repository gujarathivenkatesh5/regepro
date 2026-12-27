import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Moon, Palette, Sparkles, Sun } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import { PALETTES, type PaletteId } from "@/lib/theme";
import { appearanceFromThemeChoice, THEME_CATALOG, themeById } from "@/lib/theme-catalog";
import { EnterpriseThemePicker } from "@/components/theme/EnterpriseThemePicker";
import { useTheme } from "@/components/theme/ThemeProvider";
import { ThemeStudio } from "@/components/theme/ThemeStudio";
import { deactivateCustomTheme, getThemeStudio } from "@/lib/theme-enterprise.functions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ThemeChoice = { palette: PaletteId | (string & {}); mode: "light" | "dark" };

export function PaletteGrid({
  value,
  onChange,
  disabled,
}: {
  value: ThemeChoice;
  onChange: (c: ThemeChoice) => void;
  disabled?: boolean;
}) {
  const studioMatch = themeById(value.palette);
  const [source, setSource] = useState<"studio" | "classic">(studioMatch ? "studio" : "classic");

  useEffect(() => {
    if (themeById(value.palette)) setSource("studio");
  }, [value.palette]);

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={source === "studio" ? "default" : "outline"}
            onClick={() => setSource("studio")}
          >
            <Sparkles className="size-3.5" /> Enterprise Studio ({THEME_CATALOG.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={source === "classic" ? "default" : "outline"}
            onClick={() => setSource("classic")}
          >
            <Palette className="size-3.5" /> Classic Palettes ({PALETTES.length})
          </Button>
        </div>
        {studioMatch && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: studioMatch.tokens.colors.primary }}
            />
            {studioMatch.name}
          </span>
        )}
      </div>

      {source === "studio" ? (
        <EnterpriseThemePicker
          selectedId={studioMatch?.id ?? null}
          disabled={Boolean(disabled)}
          onSelect={(t) => onChange({ palette: t.id, mode: t.mode })}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={Boolean(disabled)}
              aria-pressed={value.palette === p.id}
              aria-label={`Theme ${p.label}`}
              onClick={() => onChange({ ...value, palette: p.id })}
              className={cn(
                "flex items-center gap-2 rounded-xl border p-2 text-left text-sm disabled:opacity-50",
                value.palette === p.id ? "border-primary ring-2 ring-primary/40" : "border-border",
              )}
            >
              <span className="flex shrink-0">
                {p.swatch.map((c) => (
                  <span
                    key={c}
                    className="size-4 rounded-full border border-border first:ml-0 -ml-1"
                    style={{ background: c }}
                  />
                ))}
              </span>
              <span className="min-w-0 truncate">{p.label}</span>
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

/** Owner picks the theme customers see on this business's pages. Stored per business; never changes another business. */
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
    if (saved.data)
      setChoice(
        saved.data.theme ??
          (saved.data.policy
            ? { palette: saved.data.policy.palette, mode: saved.data.policy.mode }
            : { palette: "default", mode: "dark" }),
      );
  }, [saved.data]);
  const save = useMutation({
    mutationFn: async (c: ThemeChoice) => {
      // Deactivate any previously published custom Studio theme so the newly chosen palette takes effect on customer pages.
      await deactivateFn({ data: { businessId } }).catch(() => undefined);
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
      void qc.invalidateQueries({ queryKey: ["business-theme"] });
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
        booking, shop, order and queue pages. Pick any classic palette or any of the {THEME_CATALOG.length} Enterprise Theme Studio presets.
      </p>
      {enforced && (
        <p className="rounded-xl bg-muted/50 p-3 text-xs">
          The platform currently uses one theme for every business, so your choice is saved but
          customers see the platform theme until that is switched off.
        </p>
      )}
      {!enforced && activeCustomTheme && (
        <p className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-xs text-foreground">
          Custom Enterprise Studio theme <strong>{activeCustomTheme.name}</strong> (v
          {activeCustomTheme.version}) is currently live on your customer pages. Clicking{" "}
          <strong>Save theme</strong> below switches customer pages back to the selected preset.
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
            savePortalTheme(appearanceFromThemeChoice(choice, { density: appearance.density, motion: appearance.motion }));
            toast.success("Applied this theme to your dashboard too");
          }}
        >
          Apply to my dashboard too
        </Button>
      </div>
      <div className="mt-4">
        <ThemeStudio businessId={businessId} />
      </div>
    </div>
  );
}
