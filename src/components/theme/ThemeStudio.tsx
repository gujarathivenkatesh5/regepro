import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Check,
  Download,
  Loader2,
  Monitor,
  Palette,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  contrastRatio,
} from "@/lib/theme";
import {
  ConfirmActionDialog,
} from "@/components/ui/confirm-dialog";
import {
  exportThemeJson,
  SAFE_FONTS,
  THEME_CATALOG,
  THEME_CATEGORIES,
  themeContrastScore,
  type ThemeCategory,
  type ThemeTokens,
  type VisualEffect,
} from "@/lib/theme-catalog";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  deleteCustomTheme,
  getThemeStudio,
  importCustomThemeJson,
  publishCustomTheme,
  restoreThemeVersion,
  saveCustomThemeDraft,
} from "@/lib/theme-enterprise.functions";

const DEFAULT_TOKENS: ThemeTokens = THEME_CATALOG[0]!.tokens;

export function ThemeStudio({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { appearance, save: savePortalTheme } = useTheme();
  const loadFn = useServerFn(getThemeStudio);
  const saveFn = useServerFn(saveCustomThemeDraft);
  const pubFn = useServerFn(publishCustomTheme);
  const restoreFn = useServerFn(restoreThemeVersion);
  const delFn = useServerFn(deleteCustomTheme);
  const importFn = useServerFn(importCustomThemeJson);

  const q = useQuery({
    queryKey: ["theme-studio", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const [cat, setCat] = useState<ThemeCategory | "all">("all");
  const [search, setSearch] = useState("");
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("Custom Brand Theme");
  const [mode, setMode] = useState<"light" | "dark">("dark");
  const [category, setCategory] = useState<ThemeCategory>("saas");
  const [surfaceTarget, setSurfaceTarget] = useState<"all" | "dashboard" | "customer_portal">(
    "all",
  );
  const [tokens, setTokens] = useState<ThemeTokens>(DEFAULT_TOKENS);
  const [branding, setBranding] = useState({
    logoLightUrl: "",
    logoDarkUrl: "",
    faviconUrl: "",
    welcomeMessage: "Welcome to our loyalty club!",
  });
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return THEME_CATALOG.filter(
      (t) =>
        (cat === "all" || t.category === cat) &&
        (!s || t.name.toLowerCase().includes(s) || (t.industry ?? "").toLowerCase().includes(s)),
    );
  }, [cat, search]);

  const contrast = themeContrastScore(tokens);
  const aaOk = contrast >= 4.5;

  function applyPreset(t: (typeof THEME_CATALOG)[number]) {
    setEditingId(null);
    setName(`${t.name} (Custom)`);
    setCategory(t.category);
    setMode(t.mode);
    setTokens(t.tokens);
    toast.success(`Loaded "${t.name}" into live preview`);
  }

  async function run(fn: () => Promise<void>, ok?: string) {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      await Promise.all([
        q.refetch(),
        qc.invalidateQueries({ queryKey: ["business-theme"] }),
        qc.invalidateQueries({ queryKey: ["business-theme-settings", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Theme action failed");
    } finally {
      setBusy(false);
    }
  }

  function exportCurrent() {
    const json = exportThemeJson({ name, category, mode, tokens });
    const blob = new Blob([json], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "theme"}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    toast.success("Theme exported as JSON");
  }

  const previewLogo =
    mode === "dark"
      ? branding.logoDarkUrl || branding.logoLightUrl
      : branding.logoLightUrl || branding.logoDarkUrl;

  return (
    <div className="grid gap-5 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg bg-primary/15 text-primary">
            <Palette className="size-4" />
          </div>
          <div>
            <h3 className="font-semibold">
              Enterprise Theme Studio ({THEME_CATALOG.length} Built-In Themes)
            </h3>
            <p className="text-xs text-muted-foreground">
              Browse 7 collections, edit live, save drafts without changing live pages, publish,
              rollback, or import/export JSON.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant={aaOk ? "default" : "destructive"} className="tabular-nums">
            WCAG Contrast {contrast}:1 ({aaOk ? "AA Pass" : "Low"})
          </Badge>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              savePortalTheme({
                mode,
                palette: "default",
                custom: { ...tokens.colors },
                density: appearance.density,
                radius: tokens.radius,
                sidebar: tokens.sidebar,
                motion: appearance.motion,
              });
              toast.success("Applied preview theme to your dashboard");
            }}
          >
            <Sparkles className="size-3.5" /> Apply to dashboard
          </Button>
          <Button size="sm" variant="outline" onClick={exportCurrent}>
            <Download className="size-3.5" /> Export JSON
          </Button>
          <Button size="sm" variant="outline" onClick={() => setShowImport((v) => !v)}>
            <Upload className="size-3.5" /> Import JSON
          </Button>
        </div>
      </div>

      {showImport && (
        <div className="grid gap-2 rounded-xl border border-border bg-surface-alt/70 p-4">
          <Label htmlFor="theme-import-json">Paste Theme JSON (strictly validated — unsafe CSS/scripts rejected)</Label>
          <Textarea
            id="theme-import-json"
            rows={4}
            placeholder='{"name":"My Theme","mode":"dark","tokens":{"colors":{...}}}'
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
          />
          <Button
            size="sm"
            variant="hero"
            className="w-fit"
            disabled={busy || !importText.trim()}
            onClick={() =>
              void run(
                () =>
                  importFn({ data: { businessId, jsonText: importText } }).then(() => {
                    setImportText("");
                    setShowImport(false);
                  }),
                "Theme JSON validated & saved as draft!",
              )
            }
          >
            Validate &amp; Import Draft
          </Button>
        </div>
      )}

      {/* Collection Filters + Gallery */}
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCat("all")}
            className={`rounded-full border px-3 py-1 text-xs ${cat === "all" ? "border-primary bg-primary/15 font-semibold text-primary" : "border-border text-muted-foreground"}`}
          >
            All ({THEME_CATALOG.length})
          </button>
          {THEME_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCat(c.id)}
              className={`rounded-full border px-3 py-1 text-xs ${cat === c.id ? "border-primary bg-primary/15 font-semibold text-primary" : "border-border text-muted-foreground"}`}
            >
              {c.label} ({THEME_CATALOG.filter((t) => t.category === c.id).length})
            </button>
          ))}
          <Input
            placeholder="Search themes…"
            className="ml-auto h-8 w-44"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {filtered.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            No preset themes match your filter.
          </p>
        ) : (
        <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-5">
          {filtered.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => applyPreset(t)}
              className="flex flex-col gap-1.5 rounded-xl border border-border bg-surface-alt/60 p-2.5 text-left transition-colors hover:border-primary/60"
            >
              <div className="flex items-center gap-1">
                {[
                  t.tokens.colors.primary,
                  t.tokens.colors.secondary,
                  t.tokens.colors.background,
                  t.tokens.colors.card,
                ].map((c, idx) => (
                  <span
                    key={`${t.id}-${idx}`}
                    className="size-3.5 rounded-full border border-border"
                    style={{ background: c }}
                  />
                ))}
              </div>
              <span className="truncate text-xs font-medium">{t.name}</span>
              <span className="text-[10px] capitalize text-muted-foreground">
                {t.industry ?? t.category} · {t.mode}
              </span>
            </button>
          ))}
        </div>
        )}
      </div>

      {/* Live Editor + Device Preview */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/60 p-4 lg:col-span-5">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-1">
              <Label className="text-xs">Theme name</Label>
              <Input className="h-8" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="ts-surface" className="text-xs">Apply to surface</Label>
              <select
                id="ts-surface"
                className="h-8 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
                value={surfaceTarget}
                onChange={(e) =>
                  setSurfaceTarget(e.target.value as "all" | "dashboard" | "customer_portal")
                }
              >
                <option value="all">Dashboard + Customer Portal</option>
                <option value="customer_portal">Customer Loyalty &amp; QR only</option>
                <option value="dashboard">Dashboard only</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                "primary",
                "secondary",
                "accent",
                "background",
                "card",
                "foreground",
                "border",
              ] as const
            ).map((k) => (
              <label key={k} className="grid gap-1 text-[11px] capitalize">
                {k}
                <div className="flex items-center gap-1">
                  <input
                    type="color"
                    className="h-7 w-7 cursor-pointer rounded border border-border bg-card p-0.5"
                    value={tokens.colors[k]}
                    onChange={(e) =>
                      setTokens({ ...tokens, colors: { ...tokens.colors, [k]: e.target.value } })
                    }
                  />
                  <Input
                    className="h-7 px-1.5 font-mono text-[10px]"
                    value={tokens.colors[k]}
                    onChange={(e) =>
                      setTokens({ ...tokens, colors: { ...tokens.colors, [k]: e.target.value } })
                    }
                  />
                </div>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <select
              aria-label="Font family"
              className="h-8 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
              value={(SAFE_FONTS as readonly string[]).includes(tokens.fontFamily) ? tokens.fontFamily : SAFE_FONTS[0]}
              onChange={(e) =>
                setTokens({ ...tokens, fontFamily: e.target.value, headingFont: e.target.value })
              }
            >
              {SAFE_FONTS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <select
              aria-label="Corner radius"
              className="h-8 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
              value={tokens.radius}
              onChange={(e) =>
                setTokens({
                  ...tokens,
                  radius: e.target.value as "rounded" | "standard" | "square",
                })
              }
            >
              <option value="rounded">Rounded</option>
              <option value="standard">Standard</option>
              <option value="square">Square</option>
            </select>
            <select
              aria-label="Visual surface effect"
              className="h-8 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
              value={tokens.effect}
              onChange={(e) => setTokens({ ...tokens, effect: e.target.value as VisualEffect })}
            >
              <option value="glass">Glass</option>
              <option value="elevated">Elevated</option>
              <option value="shadow">Soft shadow</option>
              <option value="gradient">Gradient</option>
              <option value="flat">Flat</option>
              <option value="minimal">Minimal</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Input
              className="h-8 text-xs"
              placeholder="Light-mode logo URL"
              value={branding.logoLightUrl}
              onChange={(e) => setBranding({ ...branding, logoLightUrl: e.target.value })}
            />
            <Input
              className="h-8 text-xs"
              placeholder="Dark-mode logo URL"
              value={branding.logoDarkUrl}
              onChange={(e) => setBranding({ ...branding, logoDarkUrl: e.target.value })}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    saveFn({
                      data: {
                        id: editingId,
                        businessId,
                        name,
                        category,
                        surfaceTarget,
                        mode,
                        tokens,
                        branding,
                      },
                    }).then((r) => {
                      if (r) setEditingId(r.id);
                    }),
                  "Saved as draft (live theme unchanged)",
                )
              }
            >
              <Save className="size-3.5" /> Save draft
            </Button>
            {editingId && (
              <Button
                size="sm"
                variant="hero"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => pubFn({ data: { businessId, themeId: editingId } }).then(() => undefined),
                    "Theme published!",
                  )
                }
              >
                <Sparkles className="size-3.5" /> Publish live
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setTokens(DEFAULT_TOKENS)}>
              <RotateCcw className="size-3.5" /> Reset
            </Button>
          </div>
        </div>

        {/* Live Responsive Preview */}
        <div className="grid gap-2 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Live Interactive Preview ({mode} mode)
            </span>
            <div className="flex gap-1">
              <Button
                size="sm"
                variant={mode === "light" ? "default" : "outline"}
                onClick={() => setMode("light")}
              >
                Light
              </Button>
              <Button
                size="sm"
                variant={mode === "dark" ? "default" : "outline"}
                onClick={() => setMode("dark")}
              >
                Dark
              </Button>
              <Button
                size="icon"
                variant={previewDevice === "desktop" ? "default" : "outline"}
                aria-label="Desktop preview"
                onClick={() => setPreviewDevice("desktop")}
              >
                <Monitor className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant={previewDevice === "tablet" ? "default" : "outline"}
                aria-label="Tablet preview"
                onClick={() => setPreviewDevice("tablet")}
              >
                <Tablet className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant={previewDevice === "mobile" ? "default" : "outline"}
                aria-label="Mobile preview"
                onClick={() => setPreviewDevice("mobile")}
              >
                <Smartphone className="size-3.5" />
              </Button>
            </div>
          </div>
          <div className="grid place-items-center rounded-xl border border-dashed border-border bg-muted/30 p-4">
            <div
              style={{
                background: tokens.colors.background,
                color: tokens.colors.foreground,
                borderColor: tokens.colors.border,
                fontFamily: `"${tokens.fontFamily}", sans-serif`,
                borderRadius:
                  tokens.radius === "square" ? 4 : tokens.radius === "standard" ? 10 : 16,
              }}
              className={`w-full border p-4 transition-all ${previewDevice === "mobile" ? "max-w-[320px]" : previewDevice === "tablet" ? "max-w-[520px]" : "max-w-full"}`}
            >
              <div
                className="mb-3 flex items-center justify-between border-b pb-2"
                style={{ borderColor: tokens.colors.border }}
              >
                <div className="flex items-center gap-2">
                  {previewLogo ? (
                    <img src={previewLogo} alt="" className="h-6 max-w-[96px] object-contain" />
                  ) : (
                    <span
                      className="size-5 rounded-md"
                      style={{ background: tokens.colors.primary }}
                    />
                  )}
                  <span className="text-sm font-semibold">{name || "Your Brand"}</span>
                </div>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{ background: tokens.colors.accent, color: tokens.colors.foreground }}
                >
                  Live Preview
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div
                  className="rounded-xl border p-3"
                  style={{ background: tokens.colors.card, borderColor: tokens.colors.border }}
                >
                  <p className="text-[11px] opacity-70">Verified Visits</p>
                  <p className="text-2xl font-bold tabular-nums">1,248</p>
                  <button
                    type="button"
                    className="mt-2 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    style={{
                      background: tokens.colors.primary,
                      color:
                        contrastRatio(tokens.colors.primary, "#ffffff") >=
                        contrastRatio(tokens.colors.primary, "#111318")
                          ? "#ffffff"
                          : "#111318",
                    }}
                  >
                    Primary Action
                  </button>
                </div>
                <div
                  className="rounded-xl border p-3"
                  style={{ background: tokens.colors.card, borderColor: tokens.colors.border }}
                >
                  <p className="text-xs font-semibold">Digital Stamp Card</p>
                  <div className="mt-2 grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <span
                        key={i}
                        className="grid aspect-square place-items-center rounded-full text-[10px]"
                        style={
                          i <= 3
                            ? {
                                background: tokens.colors.primary,
                                color:
                                  contrastRatio(tokens.colors.primary, "#ffffff") >=
                                  contrastRatio(tokens.colors.primary, "#111318")
                                    ? "#ffffff"
                                    : "#111318",
                              }
                            : { border: `1px solid ${tokens.colors.border}` }
                        }
                      >
                        {i <= 3 ? <Check className="size-3" /> : i}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Custom Themes & Version History */}
      {q.isLoading && <Loader2 className="size-4 animate-spin text-primary" />}
      {q.isError && (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
          <span>Saved themes could not be loaded.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {(q.data?.themes ?? []).length > 0 && (
        <div className="grid gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Saved Business Themes
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {q.data!.themes.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/60 p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">{t.name}</p>
                  <p className="text-muted-foreground capitalize">
                    {t.status} · v{t.version} {t.is_active ? "· Active" : ""}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingId(t.id);
                      setName(t.name);
                      setCategory((t.category as ThemeCategory) || "custom");
                      setSurfaceTarget(t.surface_target || "all");
                      setMode(t.mode === "light" ? "light" : "dark");
                      if (t.tokens?.colors) setTokens(t.tokens);
                      if (t.branding && typeof t.branding === "object") {
                        setBranding({
                          logoLightUrl: t.branding["logoLightUrl"] ?? "",
                          logoDarkUrl: t.branding["logoDarkUrl"] ?? "",
                          faviconUrl: t.branding["faviconUrl"] ?? "",
                          welcomeMessage: t.branding["welcomeMessage"] ?? "",
                        });
                      }
                    }}
                  >
                    Edit
                  </Button>
                  {!t.is_active && (
                    <Button
                      size="sm"
                      variant="hero"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            pubFn({ data: { businessId, themeId: t.id } }).then(() => undefined),
                          "Published!",
                        )
                      }
                    >
                      Publish
                    </Button>
                  )}
                  {!t.is_active && (
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Delete ${t.name}`}
                      onClick={() => setConfirmDeleteId(t.id)}
                    >
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(q.data?.versions ?? []).length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Published Version History (Rollback)
          </p>
          <div className="flex flex-wrap gap-2">
            {q.data!.versions.slice(0, 6).map((v) => (
              <Button
                key={v.id}
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      restoreFn({ data: { businessId, versionId: v.id } }).then(() => undefined),
                    `Restored ${v.name} v${v.version}`,
                  )
                }
              >
                <RotateCcw className="size-3" /> {v.name} v{v.version}
              </Button>
            ))}
          </div>
        </div>
      )}

      <ConfirmActionDialog
        open={confirmDeleteId !== null}
        onOpenChange={(next) => !next && setConfirmDeleteId(null)}
        title="Delete saved theme?"
        description="This removes the draft theme from this business. You can still restore published versions below."
        confirmLabel="Delete theme"
        destructive
        busy={busy}
        onConfirm={async () => {
          const id = confirmDeleteId;
          if (!id) return;
          await run(() => delFn({ data: { businessId, themeId: id } }).then(() => undefined), "Deleted");
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
}
