// Master Admin: every directory sub-category / specific type with the icon it shows, items that fall back to
// the category icon ("needs review"), and one place to assign or reset icons for any item or name.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { ItemIcon } from "@/components/icons/ItemIcon";
import { ALL_GLYPH_KEYS, glyphComponent } from "@/components/icons/item-glyphs";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { INDUSTRY_CATEGORIES } from "@/lib/industry-directory";
import { directoryCoverage, ITEM_ICON_RULES, nameKey, type CoverageEntry } from "@/lib/item-icons";
import { ICON_ASSIGNMENTS_KEY, useIconAssignments } from "@/hooks/use-icon-assignments";
import { clearIconAssignment, listCustomSvgAssets, setIconAssignment } from "@/lib/svg-registry.functions";
import { errorMessage } from "@/lib/db";

type Status = "all" | "category" | "assigned" | "matched";
const STATUS_LABEL: Record<Exclude<Status, "all">, string> = { category: "Needs review", assigned: "Set by admin", matched: "Own icon" };

const GLYPH_LABEL = new Map<string, string>();
for (const r of ITEM_ICON_RULES) if (!GLYPH_LABEL.has(r.glyph)) GLYPH_LABEL.set(r.glyph, r.label);
const glyphLabel = (k: string) => GLYPH_LABEL.get(k) ?? k.replace(/^custom\./, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");

export function IconCoveragePanel() {
  const qc = useQueryClient();
  const { data: assigned } = useIconAssignments();
  const listAssets = useServerFn(listCustomSvgAssets);
  const save = useServerFn(setIconAssignment);
  const clear = useServerFn(clearIconAssignment);
  const customQ = useQuery({ queryKey: ["custom-svg-assets"], queryFn: () => listAssets() });

  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [limit, setLimit] = useState(120);
  const [editing, setEditing] = useState<{ key: string; label: string; categoryId: string | null } | null>(null);
  const [freeName, setFreeName] = useState("");

  const coverage = useMemo(() => directoryCoverage(INDUSTRY_CATEGORIES, assigned?.map ?? null), [assigned]);
  const stats = useMemo(() => {
    const by = { matched: 0, assigned: 0, category: 0 };
    for (const e of coverage) by[e.source] += 1;
    return { ...by, total: coverage.length, distinct: new Set(coverage.map((e) => e.glyph).filter(Boolean)).size };
  }, [coverage]);
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of coverage) if (e.glyph) m.set(e.glyph, (m.get(e.glyph) ?? 0) + 1);
    return m;
  }, [coverage]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return coverage.filter((e) => (!cat || e.categoryId === cat) && (status === "all" || e.source === status)
      && (!s || `${e.label} ${e.parent ?? ""} ${e.ruleId ?? ""} ${e.glyph ?? ""}`.toLowerCase().includes(s)));
  }, [coverage, q, cat, status]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ICON_ASSIGNMENTS_KEY });
  const saveMut = useMutation({
    mutationFn: (v: { entityKey: string; iconKey: string; label: string }) => save({ data: v }),
    onSuccess: () => { toast.success("Icon updated everywhere this item appears"); setEditing(null); void invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const clearMut = useMutation({
    mutationFn: (entityKey: string) => clear({ data: { entityKey } }),
    onSuccess: () => { toast.success("Back to the automatic icon"); setEditing(null); void invalidate(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function exportJson() {
    const payload = { exported_at: new Date().toISOString(), stats, assignments: Object.fromEntries(assigned?.map ?? []), coverage };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "icon-coverage.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const catLabel = (id: string) => INDUSTRY_CATEGORIES.find((c) => c.id === id)?.label ?? id;

  return (
    <SectionCard
      title="Item icons & coverage"
      description="Every sub-category and specific type in Business Setup, with the icon it shows. Changes apply on every screen that shows the item."
      actions={<Button size="sm" variant="outline" onClick={exportJson}><Download className="size-4" /> Export</Button>}
    >
      <div className="mb-4 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-5">
        {[["Items", stats.total], ["Own icon", stats.matched], ["Set by admin", stats.assigned], ["Needs review", stats.category], ["Different icons in use", stats.distinct]].map(([l, v]) => (
          <div key={l} className="min-w-0 rounded-xl border border-border p-3"><p className="truncate text-xs text-muted-foreground">{l}</p><p className="mt-1 text-xl font-semibold tabular-nums">{v}</p></div>
        ))}
      </div>

      <div className="mb-4 min-w-0 rounded-xl border border-dashed border-border p-3">
        <p className="mb-2 text-sm font-medium">Any product, service or menu item name</p>
        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <span className="grid size-9 shrink-0 place-items-center rounded-md border border-border text-primary">{freeName.trim() ? <ItemIcon name={freeName} className="size-5" /> : <Search className="size-4 text-muted-foreground" />}</span>
          <Input className="min-w-0 flex-1" placeholder="e.g. Gold Ring, Masala Dosa, Root Canal" maxLength={120} value={freeName} onChange={(e) => setFreeName(e.target.value)} aria-label="Item name" />
          <Button size="sm" className="w-full sm:w-auto sm:shrink-0" disabled={!freeName.trim()} onClick={() => setEditing({ key: nameKey(freeName), label: freeName.trim(), categoryId: null })}>Change icon</Button>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">Applies wherever this exact name is used: services, items, shop listings and the review page.</p>
      </div>

      <div className="mb-3 grid min-w-0 grid-cols-1 gap-2 sm:flex sm:flex-wrap">
        <div className="relative min-w-0 sm:min-w-56 sm:flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search items or icons" value={q} onChange={(e) => { setQ(e.target.value); setLimit(120); }} aria-label="Search items" />
        </div>
        <select aria-label="Business category" className="h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-3 text-sm sm:w-auto sm:max-w-[260px]" value={cat} onChange={(e) => { setCat(e.target.value); setLimit(120); }}>
          <option value="">All categories</option>
          {INDUSTRY_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <select aria-label="Icon status" className="h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-3 text-sm sm:w-auto" value={status} onChange={(e) => { setStatus(e.target.value as Status); setLimit(120); }}>
          <option value="all">All ({stats.total})</option>
          <option value="category">Needs review ({stats.category})</option>
          <option value="assigned">Set by admin ({stats.assigned})</option>
          <option value="matched">Own icon ({stats.matched})</option>
        </select>
      </div>

      <ul className="divide-y divide-border rounded-xl border border-border">
        {rows.slice(0, limit).map((e: CoverageEntry) => (
          <li key={e.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2">
            <span className="grid size-8 place-items-center rounded-md bg-secondary/50 text-primary">
              {e.source === "category" ? <CategoryIcon id={e.categoryId} className="size-4 opacity-60" /> : <ItemIcon name={e.label} categoryId={e.categoryId} keys={[e.key]} className="size-4" />}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{e.label}</p>
              <p className="truncate text-xs text-muted-foreground">{catLabel(e.categoryId)}{e.parent ? ` › ${e.parent}` : ""}</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={e.source === "category" ? "destructive" : "secondary"} className="hidden sm:inline-flex">{STATUS_LABEL[e.source]}</Badge>
              <Button size="sm" variant="outline" onClick={() => setEditing({ key: e.key, label: e.label, categoryId: e.categoryId })}>Change</Button>
            </div>
          </li>
        ))}
        {rows.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No items match.</li>}
      </ul>
      {rows.length > limit && <div className="mt-3 text-center"><Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + 200)}>Show more ({rows.length - limit} left)</Button></div>}

      {editing && (
        <IconPicker
          editing={editing}
          usage={usage}
          custom={(customQ.data ?? []).map((c) => ({ key: c.icon_key, label: c.label }))}
          customSvg={assigned?.custom ?? new Map()}
          hasOverride={Boolean(assigned?.map.get(editing.key))}
          busy={saveMut.isPending || clearMut.isPending}
          onClose={() => setEditing(null)}
          onPick={(iconKey) => saveMut.mutate({ entityKey: editing.key, iconKey, label: editing.label })}
          onReset={() => clearMut.mutate(editing.key)}
        />
      )}
    </SectionCard>
  );
}

function IconPicker({ editing, usage, custom, customSvg, hasOverride, busy, onClose, onPick, onReset }: {
  editing: { key: string; label: string; categoryId: string | null };
  usage: Map<string, number>;
  custom: { key: string; label: string }[];
  customSvg: Map<string, string>;
  hasOverride: boolean; busy: boolean;
  onClose: () => void; onPick: (k: string) => void; onReset: () => void;
}) {
  const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  const glyphs = ALL_GLYPH_KEYS.filter((k) => !s || `${k} ${glyphLabel(k)}`.toLowerCase().includes(s)).sort((x, y) => glyphLabel(x).localeCompare(glyphLabel(y)));
  const customs = custom.filter((c) => !s || `${c.key} ${c.label}`.toLowerCase().includes(s));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ItemIcon name={editing.label} categoryId={editing.categoryId} keys={[editing.key]} className="size-5 text-primary" /> {editing.label}</DialogTitle>
          <DialogDescription>Pick the icon for this item. It changes on every screen that shows it.</DialogDescription>
        </DialogHeader>
        <Input placeholder="Search icons (ring, dosa, tooth, car…)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search icons" className="text-base md:text-sm" />
        <div className="grid max-h-[50vh] grid-cols-3 gap-1.5 overflow-y-auto sm:grid-cols-5">
          {customs.map((c) => {
            const svg = customSvg.get(c.key);
            return (
              <button key={`c-${c.key}`} type="button" disabled={busy} onClick={() => onPick(`custom:${c.key}`)} className="flex flex-col items-center gap-1 rounded-lg border border-border p-2 text-center text-[11px] hover:border-primary hover:bg-accent">
                {svg ? <img className="size-6" alt="" aria-hidden src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} /> : <span className="size-6" />}
                <span className="line-clamp-2">{c.label} <span className="text-muted-foreground">(custom)</span></span>
              </button>
            );
          })}
          {glyphs.map((k) => {
            const G = glyphComponent(k);
            if (!G) return null;
            return (
              <button key={k} type="button" disabled={busy} onClick={() => onPick(k)} className="flex flex-col items-center gap-1 rounded-lg border border-border p-2 text-center text-[11px] hover:border-primary hover:bg-accent">
                <G className="size-6 text-primary" aria-hidden />
                <span className="line-clamp-2">{glyphLabel(k)}</span>
                {usage.get(k) ? <span className="text-muted-foreground">used {usage.get(k)}×</span> : null}
              </button>
            );
          })}
        </div>
        {hasOverride && <Button variant="ghost" size="sm" disabled={busy} onClick={onReset}><RotateCcw className="size-4" /> Back to automatic icon</Button>}
      </DialogContent>
    </Dialog>
  );
}
