import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import { appearanceFromThemeChoice } from "@/lib/theme-catalog";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PaletteGrid, type ThemeChoice } from "@/components/theme/BusinessThemeSettings";
import { THEME_CATALOG, THEME_CATEGORIES } from "@/lib/theme-catalog";
import { adminToggleCatalogTheme } from "@/lib/theme-enterprise.functions";
import { useServerFn } from "@tanstack/react-start";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

type Policy = ThemeChoice & { enforce: boolean };

/** Master Admin: platform default theme for business customer pages, optionally enforced on every business. */
export function PlatformThemePolicyCard() {
  const qc = useQueryClient();
  const { appearance, save: savePortalTheme } = useTheme();
  const toggleTheme = useServerFn(adminToggleCatalogTheme);
  const catalogQ = useQuery({
    queryKey: ["platform-theme-catalog"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_theme_catalog_settings" as never)
        .select("theme_id, enabled, min_plan");
      if (error) throw error;
      return new Map<string, { enabled: boolean; min_plan: string }>(
        ((data ?? []) as { theme_id: string; enabled: boolean; min_plan: string | null }[]).map(
          (r) => [r.theme_id, { enabled: !!r.enabled, min_plan: String(r.min_plan ?? "trial") }],
        ),
      );
    },
  });
  const q = useQuery({
    queryKey: ["platform-theme-policy"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_theme_policy")
        .select("palette, mode, enforce")
        .maybeSingle();
      if (error) throw error;
      return ((data as Policy | null) ?? {
        palette: "default",
        mode: "dark",
        enforce: false,
      }) as Policy;
    },
  });
  const [p, setP] = useState<Policy>({ palette: "default", mode: "dark", enforce: false });
  useEffect(() => {
    if (q.data) setP(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: async (v: Policy) => {
      const { data, error } = await supabase
        .from("platform_theme_policy")
        .update({
          palette: v.palette,
          mode: v.mode,
          enforce: v.enforce,
          updated_at: new Date().toISOString(),
        })
        .eq("id", true)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Only the Master Admin can change this.");
    },
    onSuccess: () => {
      toast.success("Platform theme saved");
      void qc.invalidateQueries({ queryKey: ["platform-theme-policy"] });
      void qc.invalidateQueries({ queryKey: ["business-theme"] });
      void qc.invalidateQueries({ queryKey: ["theme-studio"] });
    },
    onError: (e) =>
      toast.error(friendlyDbError(e as { message?: string }, "Couldn't save the platform theme.")),
  });
  return (
    <section className="grid gap-3 rounded-2xl border border-border bg-card p-4">
      <div>
        <h3 className="text-lg font-semibold">Business page theme</h3>
        <p className="text-sm text-muted-foreground">
          Default theme for businesses that haven't picked one. Switch on "Use for every business"
          to override every business's own choice.
        </p>
      </div>
      {q.error ? (
        <div role="alert">
          <p className="text-destructive text-sm">Couldn't load the platform theme.</p>
          <Button variant="outline" size="sm" onClick={() => void q.refetch()}>
            Retry
          </Button>
        </div>
      ) : q.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <PaletteGrid value={p} onChange={(c) => setP({ ...p, ...c })} disabled={save.isPending} />
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm">
            <span className="min-w-0">
              <span className="font-medium">Use for every business</span>
              <span className="block text-xs text-muted-foreground">
                When on, owners can't override it; their saved themes return when you switch it off.
              </span>
            </span>
            <Switch
              checked={p.enforce}
              onCheckedChange={(v) => setP({ ...p, enforce: v })}
              aria-label="Use for every business"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={save.isPending} onClick={() => save.mutate(p)}>
              Save platform theme
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={() => {
                savePortalTheme(appearanceFromThemeChoice(p, { density: appearance.density, motion: appearance.motion }));
                toast.success("Applied this theme to your Admin portal too");
              }}
            >
              Apply to my Admin portal too
            </Button>
          </div>
          <div className="mt-4 grid gap-2 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">
                Global Theme Gallery Control ({THEME_CATALOG.length} themes)
              </h4>
              <div className="flex flex-wrap gap-1">
                {THEME_CATEGORIES.map((c) => (
                  <Badge key={c.id} variant="outline" className="text-[10px]">
                    {c.label}
                  </Badge>
                ))}
              </div>
            </div>
            {catalogQ.isError && (
              <p className="text-xs text-destructive">
                Could not load global theme toggles.{" "}
                <button type="button" className="underline" onClick={() => void catalogQ.refetch()}>
                  Retry
                </button>
              </p>
            )}
            <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {THEME_CATALOG.map((t) => {
                const st = catalogQ.data?.get(t.id);
                const enabled = st ? st.enabled : true;
                return (
                  <label
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-alt/50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="size-3 shrink-0 rounded-full border border-border"
                        style={{ background: t.tokens.colors.primary }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                    <Switch
                      checked={enabled}
                      onCheckedChange={(v) =>
                        void toggleTheme({
                          data: { themeId: t.id, enabled: v, minPlan: st?.min_plan ?? "trial" },
                        })
                          .then(() => {
                            toast.success(`${t.name} ${v ? "enabled" : "disabled"}`);
                            void catalogQ.refetch();
                          })
                          .catch((e) => toast.error(e instanceof Error ? e.message : "Failed"))
                      }
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
