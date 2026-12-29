import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import { SimpleSelect } from "@/components/manage/shared";
import { CATEGORY_GROUPS, type DesignCategory, categoryKey, groupCategories } from "@/lib/print-card/categories";
import { UNITS, type Unit, dimensionProblem, formatSize, isUnit } from "@/lib/print-card/units";
import { useSizePresets } from "@/components/print-cards/studio-data";

function errMsg(e: { code?: string | null; message?: string | null } | null | undefined) {
  if (e?.code === "P0001" && e.message) return e.message;
  return friendlyDbError(e);
}

type Draft = { key: string; label: string; group_key: string; unit: Unit; w: string; h: string; dpi: string; double_sided: boolean; is_digital: boolean; isNew: boolean };

/** Master Admin: add, rename, reorder, hide or remove design types, and see official size presets. */
export function DesignCategoriesDialog({ categories, onClose }: { categories: DesignCategory[]; onClose: () => void }) {
  const qc = useQueryClient();
  const presets = useSizePresets(null);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["design-categories"] });
  const groups = useMemo(() => groupCategories(categories.filter((c) => !q.trim() || c.label.toLowerCase().includes(q.trim().toLowerCase()))), [categories, q]);

  function edit(c: DesignCategory) {
    setDraft({ key: c.key, label: c.label, group_key: c.group_key, unit: isUnit(c.default_unit) ? c.default_unit : "mm", w: String(Number(c.default_width)), h: String(Number(c.default_height)), dpi: String(c.default_dpi), double_sided: c.double_sided, is_digital: c.is_digital, isNew: false });
  }
  async function save() {
    if (!draft) return;
    const label = draft.label.trim();
    if (!label) { toast.error("Name the design type"); return; }
    const problem = dimensionProblem(Number(draft.w), Number(draft.h), draft.unit, Number(draft.dpi));
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    const values = { label: label.slice(0, 80), group_key: draft.group_key, default_unit: draft.unit, default_width: Number(draft.w), default_height: Number(draft.h), default_dpi: Number(draft.dpi), double_sided: draft.double_sided, is_digital: draft.is_digital };
    let error;
    if (draft.isNew) {
      let key = categoryKey(label);
      for (let n = 2; categories.some((c) => c.key === key); n++) key = `${categoryKey(label).slice(0, 36)}_${n}`;
      const sort = Math.max(0, ...categories.filter((c) => c.group_key === draft.group_key).map((c) => c.sort)) + 10;
      ({ error } = await supabase.from("design_categories").insert({ key, sort, ...values }));
    } else {
      ({ error } = await supabase.from("design_categories").update(values).eq("key", draft.key));
    }
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(draft.isNew ? "Design type added — businesses can use it now" : "Design type saved");
    setDraft(null);
    refresh();
  }
  async function toggle(c: DesignCategory) {
    const { error } = await supabase.from("design_categories").update({ active: !c.active }).eq("key", c.key);
    if (error) { toast.error(errMsg(error)); return; }
    refresh();
  }
  async function move(c: DesignCategory, dir: -1 | 1) {
    const sibs = categories.filter((x) => x.group_key === c.group_key).sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
    const i = sibs.findIndex((x) => x.key === c.key);
    const other = sibs[i + dir];
    if (!other) return;
    const a = await supabase.from("design_categories").update({ sort: other.sort === c.sort ? c.sort + dir : other.sort }).eq("key", c.key);
    const b = await supabase.from("design_categories").update({ sort: c.sort }).eq("key", other.key);
    if (a.error || b.error) toast.error(errMsg(a.error ?? b.error));
    refresh();
  }
  async function remove(c: DesignCategory) {
    if (!window.confirm(`Remove the design type “${c.label}”? If any design, template or preset uses it, it will be kept — hide it instead.`)) return;
    const { error } = await supabase.from("design_categories").delete().eq("key", c.key);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Design type removed");
    refresh();
  }
  async function removePreset(id: string) {
    const { error } = await supabase.from("design_size_presets").delete().eq("id", id);
    if (error) { toast.error(errMsg(error)); return; }
    void qc.invalidateQueries({ queryKey: ["design-size-presets"] });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Design types & sizes</DialogTitle>
          <DialogDescription>Design types appear in every business's Design Studio. Hidden types stay on designs already made but can't be picked for new ones. A type in use can be hidden, not removed.</DialogDescription>
        </DialogHeader>
        {draft ? (
          <div className="grid gap-3 rounded-xl border border-border p-3" data-testid="category-form">
            <div className="grid gap-1.5"><Label htmlFor="cat-label">Name</Label><Input id="cat-label" maxLength={80} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="e.g. Wedding invitation" /></div>
            <SimpleSelect id="cat-group" label="Group" value={draft.group_key} onChange={(v) => setDraft({ ...draft, group_key: v })} options={CATEGORY_GROUPS.map((g) => ({ value: g.key, label: g.label }))} />
            <p className="text-sm font-medium">Suggested size</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="grid gap-1"><Label htmlFor="cat-w">Width</Label><Input id="cat-w" type="number" min={0} value={draft.w} onChange={(e) => setDraft({ ...draft, w: e.target.value })} /></div>
              <div className="grid gap-1"><Label htmlFor="cat-h">Height</Label><Input id="cat-h" type="number" min={0} value={draft.h} onChange={(e) => setDraft({ ...draft, h: e.target.value })} /></div>
              <SimpleSelect id="cat-unit" label="Unit" value={draft.unit} onChange={(v) => setDraft({ ...draft, unit: v as Unit })} options={UNITS.map((u) => ({ value: u.key, label: u.label }))} />
              <div className="grid gap-1"><Label htmlFor="cat-dpi">DPI</Label><Input id="cat-dpi" type="number" min={72} max={1200} value={draft.dpi} onChange={(e) => setDraft({ ...draft, dpi: e.target.value })} /></div>
            </div>
            <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">Front and back by default <Switch checked={draft.double_sided} onCheckedChange={(v) => setDraft({ ...draft, double_sided: v })} /></label>
            <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">Digital design (screen, not print) <Switch checked={draft.is_digital} onCheckedChange={(v) => setDraft({ ...draft, is_digital: v })} /></label>
            <div className="flex gap-2">
              <Button variant="hero" disabled={busy} onClick={save}>{busy && <Loader2 className="animate-spin" />} {draft.isNew ? "Add design type" : "Save"}</Button>
              <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <Input placeholder="Search design types…" aria-label="Search design types" value={q} onChange={(e) => setQ(e.target.value)} />
            <Button variant="hero" onClick={() => setDraft({ key: "", label: "", group_key: "custom", unit: "mm", w: "210", h: "297", dpi: "300", double_sided: false, is_digital: false, isNew: true })}><Plus /> New design type</Button>
          </div>
        )}
        <div className="space-y-4" data-testid="category-list">
          {groups.map((g) => (
            <div key={g.key}>
              <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{g.label}</p>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {g.items.map((c) => (
                  <li key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-1.5 text-sm">
                    <span className="min-w-0 truncate">{c.label} <span className="text-muted-foreground">· {formatSize(Number(c.default_width), Number(c.default_height), isUnit(c.default_unit) ? c.default_unit : "mm")}</span> {!c.active && <Badge variant="outline">Hidden</Badge>}</span>
                    <span className="flex shrink-0 gap-0.5">
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Move ${c.label} up`} onClick={() => move(c, -1)}><ArrowUp /></Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Move ${c.label} down`} onClick={() => move(c, 1)}><ArrowDown /></Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Edit ${c.label}`} onClick={() => edit(c)}><Pencil /></Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={c.active ? `Hide ${c.label}` : `Show ${c.label}`} onClick={() => toggle(c)}>{c.active ? <EyeOff /> : <Eye />}</Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Remove ${c.label}`} onClick={() => remove(c)}><Trash2 /></Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium">Official size presets</p>
          <p className="text-xs text-muted-foreground">Every business sees these presets. Create them from “Save preset” in any template's size settings.</p>
          {presets.error ? <p className="text-sm text-destructive">Presets could not be loaded.</p> : !presets.data ? <p className="text-sm text-muted-foreground">Loading…</p> : !presets.data.length ? <p className="text-sm text-muted-foreground">No official presets yet.</p> : (
            <ul className="divide-y divide-border text-sm">
              {presets.data.map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1.5">
                  <span className="min-w-0 truncate">{p.name} <span className="text-muted-foreground">· {formatSize(Number(p.width_value), Number(p.height_value), isUnit(p.unit) ? p.unit : "mm")} · {p.dpi} DPI</span></span>
                  <Button size="icon" variant="ghost" className="size-7" aria-label={`Delete preset ${p.name}`} onClick={() => removePreset(p.id)}><Trash2 /></Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
