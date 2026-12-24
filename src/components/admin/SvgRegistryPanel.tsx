import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { AppIcon } from "@/components/icons/AppIcon";
import {
  ICON_CATEGORIES, ICON_SIZES, UNIVERSAL_ICONS, detectDuplicateKeys, sanitizeSvg,
  type IconCategory, type IconSize, type IconStyle,
} from "@/lib/icon-registry";
import { deleteCustomSvgAsset, getPlatformIntegrationStats, listCustomSvgAssets, saveCustomSvgAsset } from "@/lib/svg-registry.functions";
import { errorMessage } from "@/lib/db";

/** Admin SVG Asset Management & Platform Integration Overview panel. */
export function SvgRegistryPanel() {
  const qc = useQueryClient();
  const listAssets = useServerFn(listCustomSvgAssets);
  const saveAsset = useServerFn(saveCustomSvgAsset);
  const removeAsset = useServerFn(deleteCustomSvgAsset);
  const fetchStats = useServerFn(getPlatformIntegrationStats);

  const [q, setQ] = useState("");
  const [cat, setCat] = useState<"" | IconCategory>("");
  const [previewSize, setPreviewSize] = useState<IconSize>(24);
  const [darkPreview, setDarkPreview] = useState(false);

  const [iconKey, setIconKey] = useState("");
  const [label, setLabel] = useState("");
  const [newCat, setNewCat] = useState<IconCategory>("business");
  const [newStyle, setNewStyle] = useState<IconStyle>("outline");
  const [targets, setTargets] = useState("");
  const [svgMarkup, setSvgMarkup] = useState("");

  const customQ = useQuery({ queryKey: ["custom-svg-assets"], queryFn: () => listAssets() });
  const statsQ = useQuery({ queryKey: ["platform-integration-stats"], queryFn: () => fetchStats() });

  const saveMut = useMutation({
    mutationFn: () => saveAsset({
      data: {
        iconKey, label, category: newCat, style: newStyle, svgMarkup,
        mappedTargets: targets.split(",").map((t) => t.trim()).filter(Boolean),
      },
    }),
    onSuccess: () => {
      toast.success("Custom SVG icon saved");
      qc.invalidateQueries({ queryKey: ["custom-svg-assets"] });
      setIconKey(""); setLabel(""); setTargets(""); setSvgMarkup("");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => removeAsset({ data: { id } }),
    onSuccess: () => {
      toast.success("Custom SVG icon removed");
      qc.invalidateQueries({ queryKey: ["custom-svg-assets"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return UNIVERSAL_ICONS.filter((i) => {
      if (cat && i.category !== cat) return false;
      if (!s) return true;
      return `${i.id} ${i.label} ${i.category} ${i.keywords.join(" ")}`.toLowerCase().includes(s);
    });
  }, [q, cat]);

  const dupes = useMemo(() => detectDuplicateKeys([...UNIVERSAL_ICONS.map((i) => i.id), ...(customQ.data ?? []).map((c) => c.icon_key)]), [customQ.data]);
  const svgCheck = useMemo(() => (svgMarkup.trim() ? sanitizeSvg(svgMarkup) : null), [svgMarkup]);

  return (
    <div className="space-y-4">
      <SectionCard title="Platform integration overview" description="Live platform-wide integration metrics. Business owners' private credentials and tokens are never shown here.">
        {statsQ.error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>{errorMessage(statsQ.error)}</span>
            <Button size="sm" variant="outline" onClick={() => void statsQ.refetch()}>Retry</Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">Linked Google profiles</p><p className="mt-1 text-2xl font-semibold tabular-nums">{statsQ.isLoading ? "…" : (statsQ.data?.linkedGoogleProfiles ?? "—")}</p></div>
            <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">Active webhooks</p><p className="mt-1 text-2xl font-semibold tabular-nums">{statsQ.isLoading ? "…" : (statsQ.data?.activeWebhooks ?? "—")}</p></div>
            <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">Active business API keys</p><p className="mt-1 text-2xl font-semibold tabular-nums">{statsQ.isLoading ? "…" : (statsQ.data?.activeApiKeys ?? "—")}</p></div>
            <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">Tracked listings</p><p className="mt-1 text-2xl font-semibold tabular-nums">{statsQ.isLoading ? "…" : (statsQ.data?.trackedListings ?? "—")}</p></div>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Universal SVG icon registry"
        description={`${UNIVERSAL_ICONS.length} built-in vector icons + ${customQ.data?.length ?? 0} custom sanitized SVG assets. Zero emoji icons.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Preview size" className="h-9 rounded-md border border-input bg-background px-2 text-xs" value={previewSize} onChange={(e) => setPreviewSize(Number(e.target.value) as IconSize)}>
              {ICON_SIZES.map((s) => <option key={s} value={s}>{s}px</option>)}
            </select>
            <Button size="sm" variant="glass" onClick={() => setDarkPreview((v) => !v)}>{darkPreview ? "Light preview" : "Dark preview"}</Button>
          </div>
        }
      >
        {dupes.length > 0 && (
          <div role="alert" className="alert-clear-error mb-3 flex items-center gap-2 rounded-xl border p-3 text-xs">
            <AlertTriangle className="size-4 text-destructive" /> Duplicate icon keys detected: {dupes.join(", ")}
          </div>
        )}
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="relative min-w-56 flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search by icon ID, industry, cuisine, dish, service, platform..." value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select aria-label="Category" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={cat} onChange={(e) => setCat(e.target.value as "" | IconCategory)}>
            <option value="">All categories ({UNIVERSAL_ICONS.length})</option>
            {ICON_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div className={`grid max-h-[420px] grid-cols-2 gap-2.5 overflow-y-auto rounded-xl border border-border p-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 ${darkPreview ? "bg-zinc-950 text-zinc-100" : "bg-background text-foreground"}`}>
          {filtered.map((icon) => (
            <div key={icon.id} className="flex flex-col items-center justify-center rounded-lg border border-border/60 p-3 text-center gap-1.5">
              <AppIcon id={icon.id} size={previewSize} />
              <p className="text-xs font-medium leading-tight">{icon.label}</p>
              <span className="font-mono text-[10px] opacity-60">{icon.id}</span>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Upload custom sanitized SVG" description="Add custom vector icons for new categories or services. Scripts, event handlers, and external links are automatically rejected.">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="svg-key">Unique icon key</Label><Input id="svg-key" value={iconKey} onChange={(e) => setIconKey(e.target.value)} placeholder="e.g. food.hyderabadi-haleem" /></div>
          <div className="space-y-1"><Label htmlFor="svg-label">Display label</Label><Input id="svg-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Service or product icon" /></div>
          <div className="space-y-1">
            <Label htmlFor="svg-cat">Category</Label>
            <select id="svg-cat" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={newCat} onChange={(e) => setNewCat(e.target.value as IconCategory)}>
              {ICON_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="svg-style">Style</Label>
            <select id="svg-style" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={newStyle} onChange={(e) => setNewStyle(e.target.value as IconStyle)}>
              <option value="outline">Outline</option><option value="filled">Filled</option><option value="duotone">Duotone</option><option value="monochrome">Monochrome</option><option value="brand">Brand</option>
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="svg-targets">Mapped targets (comma-separated)</Label><Input id="svg-targets" value={targets} onChange={(e) => setTargets(e.target.value)} placeholder="e.g. haleem, ramzan-special" /></div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="svg-code">SVG markup</Label>
            <Textarea id="svg-code" rows={4} className="font-mono text-xs" value={svgMarkup} onChange={(e) => setSvgMarkup(e.target.value)} placeholder='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">...</svg>' />
            {svgCheck && (
              <p className={`text-xs flex items-center gap-1 ${svgCheck.ok ? "text-success" : "text-destructive"}`}>
                {svgCheck.ok ? <><CheckCircle2 className="size-3.5" /> Valid sanitized SVG</> : <><AlertTriangle className="size-3.5" /> {svgCheck.error}</>}
              </p>
            )}
          </div>
        </div>
        <div className="mt-3 flex justify-end">
          <Button disabled={!iconKey.trim() || !svgCheck?.ok || saveMut.isPending} onClick={() => saveMut.mutate()}>
            {saveMut.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Save SVG asset
          </Button>
        </div>

        {customQ.isLoading ? (
          <div className="mt-4 flex items-center gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Loading custom SVG assets…
          </div>
        ) : customQ.error ? (
          <div role="alert" className="alert-clear-error mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
            <span>{errorMessage(customQ.error)}</span>
            <Button size="sm" variant="outline" onClick={() => void customQ.refetch()}>Retry</Button>
          </div>
        ) : (customQ.data?.length ?? 0) > 0 && (
          <div className="mt-4 border-t border-border pt-4 space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Saved custom SVG assets</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {customQ.data?.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2 rounded-xl border border-border p-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{a.label}</p>
                    <p className="font-mono text-[11px] text-muted-foreground truncate">{a.icon_key} · v{a.version}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">{a.category}</Badge>
                    <Button size="icon" variant="ghost" className="size-7 text-destructive" onClick={() => delMut.mutate(a.id)} aria-label="Delete SVG asset"><Trash2 className="size-3.5" /></Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}