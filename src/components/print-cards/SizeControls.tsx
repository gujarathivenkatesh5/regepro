import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight, BookmarkPlus, Copy, Link2, Link2Off, Pencil, Ruler, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { friendlyDbError } from "@/lib/db-errors";
import { CARD_SIZES, type Orientation } from "@/lib/print-card/model";
import { type DesignCategory, categoryDefaults, categoryName, groupCategories } from "@/lib/print-card/categories";
import { UNITS, type Unit, dimensionProblem, formatSize, fromMm, isUnit, toMm } from "@/lib/print-card/units";
import type { SizePresetRow } from "./studio-data";

export type SizeTarget = { sizePreset: string; unit: Unit; wValue: number; hValue: number; dpi: number; w: number; h: number; orientation: Orientation; doubleSided?: boolean };

const PRESET_PREFIX = "preset:";

/** Design type picker, grouped (Cards & NFC, QR displays, Marketing…). */
export function DesignTypeSelect({ id = "design-type", categories, value, onChange, label = "Design type" }: { id?: string; categories: DesignCategory[]; value: string; onChange: (key: string) => void; label?: string }) {
  const groups = useMemo(() => groupCategories(categories.filter((c) => c.active || c.key === value)), [categories, value]);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} aria-label={label}><SelectValue placeholder="Choose a design type">{categoryName(categories, value)}</SelectValue></SelectTrigger>
        <SelectContent className="max-h-80">
          {groups.map((g) => (
            <SelectGroup key={g.key}>
              <SelectLabel>{g.label}</SelectLabel>
              {g.items.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Size: built-in, official and own presets, or any custom width × height in any unit, plus DPI. */
export function SizeControls({ value, category, categories, presets, businessId, canSaveOfficial = false, onApply }: {
  value: SizeTarget;
  category: string;
  categories: DesignCategory[];
  presets: SizePresetRow[];
  /** Business that owns new presets; null saves official presets (Master Admin). */
  businessId: string | null;
  canSaveOfficial?: boolean;
  onApply: (t: SizeTarget) => void;
}) {
  const qc = useQueryClient();
  const [unit, setUnit] = useState<Unit>(value.unit);
  const [w, setW] = useState(String(value.wValue));
  const [h, setH] = useState(String(value.hValue));
  const [dpi, setDpi] = useState(String(value.dpi));
  const [lock, setLock] = useState(false);
  const [saving, setSaving] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [manage, setManage] = useState(false);
  useEffect(() => {
    setUnit(value.unit); setW(String(value.wValue)); setH(String(value.hValue)); setDpi(String(value.dpi));
  }, [value.unit, value.wValue, value.hValue, value.dpi]);

  const official = presets.filter((p) => !p.business_id);
  const mine = presets.filter((p) => !!p.business_id);
  const nW = Number(w), nH = Number(h), nDpi = Number(dpi);
  const problem = dimensionProblem(nW, nH, unit, nDpi);
  const cat = categories.find((c) => c.key === category);

  function target(sizePreset: string, u: Unit, wv: number, hv: number, d: number, doubleSided?: boolean): SizeTarget {
    const wm = toMm(wv, u, d), hm = toMm(hv, u, d);
    return { sizePreset, unit: u, wValue: wv, hValue: hv, dpi: d, w: wm, h: hm, orientation: wm >= hm ? "landscape" : "portrait", ...(doubleSided !== undefined ? { doubleSided } : {}) };
  }
  function choosePreset(key: string) {
    if (key.startsWith(PRESET_PREFIX)) {
      const p = presets.find((x) => x.id === key.slice(PRESET_PREFIX.length));
      if (!p) return;
      const u: Unit = isUnit(p.unit) ? p.unit : "mm";
      onApply(target(key, u, Number(p.width_value), Number(p.height_value), p.dpi, p.double_sided));
      return;
    }
    const p = CARD_SIZES.find((c) => c.key === key);
    if (!p || key === "custom") { onApply({ ...value, sizePreset: "custom" }); return; }
    const u: Unit = isUnit(p.unit) ? p.unit : "mm";
    const portrait = value.orientation === "portrait";
    const long = Math.max(p.w, p.h), short = Math.min(p.w, p.h);
    const wm = portrait ? short : long, hm = portrait ? long : short;
    const d = Number.isFinite(nDpi) && nDpi >= 72 ? nDpi : 300;
    onApply(target(key, u, Number(fromMm(wm, u, d).toFixed(4)), Number(fromMm(hm, u, d).toFixed(4)), d));
  }
  function changeUnit(next: Unit) {
    // Converting keeps the same physical size; the user sees the exact converted numbers.
    const d = Number.isFinite(nDpi) && nDpi >= 72 ? nDpi : 300;
    if (Number.isFinite(nW)) setW(String(Number(fromMm(toMm(nW, unit, d), next, d).toFixed(4))));
    if (Number.isFinite(nH)) setH(String(Number(fromMm(toMm(nH, unit, d), next, d).toFixed(4))));
    setUnit(next);
  }
  function changeW(v: string) {
    setW(v);
    if (lock && Number(v) > 0 && nW > 0) setH(String(Number(((Number(v) * nH) / nW).toFixed(4))));
  }
  function changeH(v: string) {
    setH(v);
    if (lock && Number(v) > 0 && nH > 0) setW(String(Number(((Number(v) * nW) / nH).toFixed(4))));
  }
  function apply() {
    if (problem) { toast.error(problem); return; }
    onApply(target("custom", unit, nW, nH, nDpi));
  }
  function swap() {
    if (problem) return;
    onApply(target(value.sizePreset, unit, nH, nW, nDpi));
  }
  async function savePreset() {
    if (problem) { toast.error(problem); return; }
    if (!presetName.trim()) { toast.error("Name the preset"); return; }
    const owner = businessId ?? (canSaveOfficial ? null : undefined);
    if (owner === undefined) return;
    setSaving(true);
    const t = target("custom", unit, nW, nH, nDpi);
    const { error } = await supabase.from("design_size_presets").insert({
      business_id: owner, name: presetName.trim().slice(0, 80), design_category: category || null, unit, width_value: nW, height_value: nH,
      width_mm: t.w, height_mm: t.h, orientation: t.orientation, dpi: nDpi, double_sided: !!value.doubleSided,
    });
    setSaving(false);
    if (error) { toast.error(friendlyDbError(error)); return; }
    setPresetName("");
    void qc.invalidateQueries({ queryKey: ["design-size-presets"] });
    toast.success("Size preset saved");
  }

  const selectValue = value.sizePreset.startsWith(PRESET_PREFIX) || CARD_SIZES.some((c) => c.key === value.sizePreset) ? value.sizePreset : "custom";
  const builtInGroups = [...new Set(CARD_SIZES.map((c) => c.group))];
  return (
    <div className="space-y-3" data-testid="size-controls">
      <div className="grid gap-1.5">
        <Label htmlFor="size-preset">Size preset</Label>
        <Select value={selectValue} onValueChange={choosePreset}>
          <SelectTrigger id="size-preset" aria-label="Size preset"><SelectValue /></SelectTrigger>
          <SelectContent className="max-h-80">
            {builtInGroups.map((g) => (
              <SelectGroup key={g}>
                <SelectLabel>{g}</SelectLabel>
                {CARD_SIZES.filter((c) => c.group === g).map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
              </SelectGroup>
            ))}
            {official.length > 0 && (
              <SelectGroup>
                <SelectLabel>Official presets</SelectLabel>
                {official.map((p) => <SelectItem key={p.id} value={`${PRESET_PREFIX}${p.id}`}>{p.name} · {formatSize(Number(p.width_value), Number(p.height_value), isUnit(p.unit) ? p.unit : "mm")}</SelectItem>)}
              </SelectGroup>
            )}
            {mine.length > 0 && (
              <SelectGroup>
                <SelectLabel>My presets</SelectLabel>
                {mine.map((p) => <SelectItem key={p.id} value={`${PRESET_PREFIX}${p.id}`}>{p.name} · {formatSize(Number(p.width_value), Number(p.height_value), isUnit(p.unit) ? p.unit : "mm")}</SelectItem>)}
              </SelectGroup>
            )}
          </SelectContent>
        </Select>
      </div>
      {cat && (
        <Button size="sm" variant="link" className="h-auto p-0 text-left" onClick={() => { const d = categoryDefaults(cat); onApply({ sizePreset: "custom", unit: d.unit, wValue: d.wValue, hValue: d.hValue, dpi: d.dpi, w: d.w, h: d.h, orientation: d.orientation, doubleSided: d.doubleSided }); }}>
          <Ruler className="size-3.5" /> Use the usual {cat.label.toLowerCase()} size ({formatSize(Number(cat.default_width), Number(cat.default_height), isUnit(cat.default_unit) ? cat.default_unit : "mm")})
        </Button>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
        <div className="grid gap-1"><Label htmlFor="size-w">Width</Label><Input id="size-w" type="number" min={0} step={UNITS.find((u) => u.key === unit)?.step} value={w} onChange={(e) => changeW(e.target.value)} /></div>
        <div className="grid gap-1"><Label htmlFor="size-h">Height</Label><Input id="size-h" type="number" min={0} step={UNITS.find((u) => u.key === unit)?.step} value={h} onChange={(e) => changeH(e.target.value)} /></div>
        <Button size="icon" variant="ghost" aria-label={lock ? "Unlock aspect ratio" : "Lock aspect ratio"} title={lock ? "Aspect ratio locked" : "Lock aspect ratio"} onClick={() => setLock((v) => !v)}>{lock ? <Link2 /> : <Link2Off />}</Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="grid gap-1">
          <Label htmlFor="size-unit">Unit</Label>
          <Select value={unit} onValueChange={(v) => changeUnit(v as Unit)}>
            <SelectTrigger id="size-unit" aria-label="Unit"><SelectValue /></SelectTrigger>
            <SelectContent>{UNITS.map((u) => <SelectItem key={u.key} value={u.key}>{u.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid gap-1"><Label htmlFor="size-dpi">DPI (print resolution)</Label><Input id="size-dpi" type="number" min={72} max={1200} step={1} value={dpi} onChange={(e) => setDpi(e.target.value)} /></div>
      </div>
      {problem && <p className="text-xs text-destructive" role="alert">{problem}</p>}
      {!problem && Number.isFinite(nW) && <p className="text-xs text-muted-foreground">= {Number(toMm(nW, unit, nDpi).toFixed(2))} × {Number(toMm(nH, unit, nDpi).toFixed(2))} mm{nW > 0 && nH > 0 ? ` · aspect ratio ${Number((nW / nH).toFixed(3))}:1` : ""}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="glass" onClick={apply} disabled={!!problem}>Apply size</Button>
        <Button size="sm" variant="ghost" onClick={swap} disabled={!!problem}><ArrowLeftRight /> Swap width / height</Button>
      </div>
      {(businessId || canSaveOfficial) && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input aria-label="New preset name" placeholder={businessId ? "Save this size as… (e.g. Shop window)" : "Official preset name…"} maxLength={80} value={presetName} onChange={(e) => setPresetName(e.target.value)} />
          <Button size="sm" variant="glass" className="min-h-9" disabled={saving || !!problem} onClick={savePreset}><BookmarkPlus /> Save preset</Button>
        </div>
      )}
      {(businessId ? mine.length : canSaveOfficial ? official.length : 0) > 0 && (
        <Button size="sm" variant="link" className="h-auto p-0" onClick={() => setManage(true)}>Manage {businessId ? "my" : "official"} presets</Button>
      )}
      {manage && <PresetManager presets={businessId ? mine : official} onClose={() => setManage(false)} />}
    </div>
  );
}

function PresetManager({ presets, onClose }: { presets: SizePresetRow[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["design-size-presets"] });
  const list = presets.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));
  async function rename() {
    if (!renaming?.name.trim()) return;
    const { error } = await supabase.from("design_size_presets").update({ name: renaming.name.trim().slice(0, 80) }).eq("id", renaming.id);
    if (error) { toast.error(friendlyDbError(error)); return; }
    setRenaming(null); refresh(); toast.success("Preset renamed");
  }
  async function duplicate(p: SizePresetRow) {
    const { id: _i, created_at: _c, updated_at: _u, created_by: _b, ...rest } = p;
    let name = `${p.name} (copy)`.slice(0, 80);
    for (let n = 2; presets.some((x) => x.name.toLowerCase() === name.toLowerCase()); n++) name = `${p.name} (copy ${n})`.slice(0, 80);
    const { error } = await supabase.from("design_size_presets").insert({ ...rest, name });
    if (error) { toast.error(friendlyDbError(error)); return; }
    refresh(); toast.success("Preset duplicated");
  }
  async function remove(p: SizePresetRow) {
    const { error } = await supabase.from("design_size_presets").delete().eq("id", p.id);
    if (error) { toast.error(friendlyDbError(error)); return; }
    refresh(); toast.success("Preset deleted. Designs already made with it keep their size.");
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Size presets</DialogTitle>
          <DialogDescription>Presets are shortcuts. You can always type any other size.</DialogDescription>
        </DialogHeader>
        <Input placeholder="Search presets…" aria-label="Search presets" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="divide-y divide-border text-sm">
          {list.map((p) => (
            <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
              {renaming?.id === p.id ? (
                <Input aria-label="Preset name" value={renaming.name} maxLength={80} autoFocus onChange={(e) => setRenaming({ id: p.id, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && rename()} />
              ) : (
                <span className="min-w-0 truncate">{p.name} <span className="text-muted-foreground">· {formatSize(Number(p.width_value), Number(p.height_value), isUnit(p.unit) ? p.unit : "mm")} · {p.dpi} DPI</span></span>
              )}
              <span className="flex shrink-0 gap-1">
                {renaming?.id === p.id ? <Button size="sm" variant="glass" onClick={rename}>Save</Button> : <Button size="icon" variant="ghost" aria-label={`Rename ${p.name}`} onClick={() => setRenaming({ id: p.id, name: p.name })}><Pencil /></Button>}
                <Button size="icon" variant="ghost" aria-label={`Duplicate ${p.name}`} onClick={() => duplicate(p)}><Copy /></Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${p.name}`} onClick={() => remove(p)}><Trash2 /></Button>
              </span>
            </li>
          ))}
          {!list.length && <li className="py-3 text-muted-foreground">No presets match.</li>}
        </ul>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
