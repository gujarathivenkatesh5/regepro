import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Archive, CheckCircle2, Copy, Eye, EyeOff, Info, Layers, Loader2, Pencil, Plus, RotateCcw, ScanLine, Send, Settings2, Smartphone, Sparkles, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { SimpleSelect } from "@/components/manage/shared";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { readAllPages } from "@/lib/complete-read";
import { friendlyDbError } from "@/lib/db-errors";
import { publicOrigin } from "@/lib/public-origin";
import { INDUSTRY_CATEGORIES } from "@/lib/industry-directory";
import { type CardDesign, missingValues, templatePublishProblems, textContrastIssues, withTextMeta } from "@/lib/print-card/model";
import { TEMPLATES, type TemplateKey, buildTemplate, placePlatformLine } from "@/lib/print-card/templates";
import { type DesignCategory, categoryDefaults, categoryName } from "@/lib/print-card/categories";
import { type Unit, formatSize, fromMm, isUnit } from "@/lib/print-card/units";
import { DesignTypeSelect, SizeControls, type SizeTarget } from "@/components/print-cards/SizeControls";
import { useDesignCategories, useSizePresets } from "@/components/print-cards/studio-data";
import { DesignCategoriesDialog } from "./DesignCategoriesDialog";
import { STATUS_LABELS, TEMPLATE_CATEGORIES, VISIBILITY_OPTIONS, categoryFits, sampleBusiness, sampleSources, templateCategoryLabel } from "@/lib/print-card/official";
import type { QrSource } from "@/lib/print-card/sources";
import { type ScanResult, verifyCardQrs } from "@/lib/print-card/export";
import { CardEditor } from "@/components/print-cards/CardEditor";
import { CardThumb } from "@/components/print-cards/CardThumb";
import { type EditorState, cardDataFor, isDesign } from "@/components/print-cards/card-data";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

type Row = Tables<"qr_design_templates">;
type Version = Pick<Tables<"qr_design_template_versions">, "id" | "template_id" | "version" | "published_at">;

/** Shows the database's own message for rule errors (publish checks, delete safeguards); plain text otherwise. */
function errMsg(e: { code?: string | null; message?: string | null } | null | undefined) {
  if (e?.code === "P0001" && e.message) return e.message;
  return friendlyDbError(e);
}

function sizeOf(r: Pick<Row, "unit" | "width_value" | "height_value" | "width_mm" | "height_mm" | "dpi">): { unit: Unit; wValue: number; hValue: number; dpi: number } {
  const unit: Unit = isUnit(r.unit) ? r.unit : "mm";
  const dpi = r.dpi || 300;
  return { unit, dpi, wValue: r.width_value != null ? Number(r.width_value) : fromMm(Number(r.width_mm), unit, dpi), hValue: r.height_value != null ? Number(r.height_value) : fromMm(Number(r.height_mm), unit, dpi) };
}

function rowDesign(r: Pick<Row, "design" | "width_mm" | "height_mm" | "double_sided">): CardDesign {
  const w = Number(r.width_mm);
  const h = Number(r.height_mm);
  return withTextMeta(isDesign(r.design) ? placePlatformLine(r.design, w, h, r.double_sided) : buildTemplate("minimal_white", w, h, { doubleSided: r.double_sided }));
}

function sourceFor(category: string, sources: QrSource[]): QrSource | null {
  return (category === "any" ? sources.find((s) => s.category === "review") : sources.find((s) => categoryFits(category, s.category))) ?? sources[0] ?? null;
}

/** Master Admin: official QR card templates for every business. The database allows these changes only for the Master Admin. */
export function QrTemplatesPanel() {
  const qc = useQueryClient();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(publicOrigin()), []);
  const sources = useMemo(() => sampleSources(origin), [origin]);
  const business = useMemo(() => sampleBusiness(true), []);
  const platformLine = platformQrLine(useBrand().settings);
  const [status, setStatus] = useState("active");
  const [category, setCategory] = useState("all");
  const [designType, setDesignType] = useState("all");
  const [managingTypes, setManagingTypes] = useState(false);
  const categories = useDesignCategories();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const [settings, setSettings] = useState<Row | null>(null);
  const [preview, setPreview] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Row | null>(null);

  const list = useQuery({
    queryKey: ["qr-templates"],
    queryFn: () => readAllPages<Row>((f, t) => supabase.from("qr_design_templates").select("*").order("updated_at", { ascending: false }).order("id").range(f, t)),
  });
  const versions = useQuery({
    queryKey: ["qr-templates", "versions"],
    queryFn: () => readAllPages<Version>((f, t) => supabase.from("qr_design_template_versions").select("id, template_id, version, published_at").order("published_at", { ascending: false }).order("id").range(f, t)),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["qr-templates"] });

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (list.data ?? []).filter((r) =>
      (status === "all" || (status === "active" ? r.status !== "archived" : r.status === status)) &&
      (category === "all" || r.category === category) &&
      (designType === "all" || r.design_category === designType) &&
      (!t || `${r.name} ${r.description} ${r.collection}`.toLowerCase().includes(t)),
    );
  }, [list.data, status, category, designType, q]);

  async function setStatusOf(r: Row, next: "draft" | "unpublished" | "archived") {
    const { error } = await supabase.from("qr_design_templates").update({ status: next }).eq("id", r.id);
    if (error) { toast.error(errMsg(error)); return; }
    refresh();
    toast.success(next === "unpublished" ? "Unpublished — businesses no longer see it" : next === "archived" ? "Archived" : "Restored as a draft");
  }
  async function duplicate(r: Row) {
    const { error } = await supabase.from("qr_design_templates").insert({
      name: `${r.name} (copy)`.slice(0, 120), description: r.description, category: r.category, collection: r.collection, visibility: "private",
      industries: r.industries, subcategories: r.subcategories, business_ids: r.business_ids, size_preset: r.size_preset, width_mm: r.width_mm, height_mm: r.height_mm,
      orientation: r.orientation, double_sided: r.double_sided, design: r.design, design_category: r.design_category, unit: r.unit, width_value: r.width_value, height_value: r.height_value, dpi: r.dpi,
    });
    if (error) { toast.error(errMsg(error)); return; }
    refresh();
    toast.success("Copy saved as a private draft");
  }
  async function remove(r: Row) {
    const { error } = await supabase.from("qr_design_templates").delete().eq("id", r.id);
    setDeleting(null);
    if (error) { toast.error(errMsg(error)); return; }
    refresh();
    toast.success("Template deleted. Business copies made from it keep working.");
  }

  if (list.error || versions.error || categories.error) {
    return (
      <div role="alert" className="glass space-y-2 rounded-2xl p-5">
        <p className="text-destructive">QR templates could not be loaded.</p>
        <Button variant="outline" onClick={refresh}>Retry</Button>
      </div>
    );
  }
  if (!list.data || !versions.data || !origin || !categories.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const cats = categories.data;

  if (editing) {
    const src = sourceFor(editing.category, sources);
    const w = Number(editing.width_mm);
    const h = Number(editing.height_mm);
    const initial: EditorState = {
      id: editing.id, name: editing.name, source: src, qrUrl: src?.url ?? "", nfcMode: "same", nfcUrl: "",
      sizePreset: editing.size_preset || "custom", w, h, orientation: editing.orientation === "portrait" ? "portrait" : "landscape",
      doubleSided: editing.double_sided, templateKey: null, design: rowDesign(editing), category: editing.design_category, ...sizeOf(editing),
    };
    return (
      <div className="space-y-3">
        <div className="glass rounded-2xl p-3 text-sm">
          <div className="font-medium">Editing official template “{editing.name}” <Badge variant="outline" className="ml-1">{STATUS_LABELS[editing.status]}</Badge></div>
          <p className="text-xs text-muted-foreground">Previewed with a sample business. Saving updates the draft only — businesses see changes after you publish a new version.</p>
        </div>
        <CardEditor
          key={editing.id}
          business={business}
          sources={sources}
          templates={[]}
          initial={initial}
          onClose={() => { setEditing(null); refresh(); }}
          headerExtra={
            <>
              <Button size="sm" variant="glass" onClick={() => setSettings(editing)}><Settings2 /> Settings</Button>
              <Button size="sm" variant="glass" onClick={() => { const latest = list.data.find((x) => x.id === editing.id); if (latest) setPreview(latest); }}><Eye /> Preview & publish</Button>
            </>
          }
          saveOverride={async (s) => {
            const { data, error } = await supabase.from("qr_design_templates").update({
              name: s.name.trim().slice(0, 120) || editing.name, size_preset: s.sizePreset, width_mm: s.w, height_mm: s.h, orientation: s.orientation,
              double_sided: s.doubleSided, design: s.design as unknown as NonNullable<Json>, design_category: s.category, unit: s.unit, width_value: s.wValue, height_value: s.hValue, dpi: s.dpi,
            }).eq("id", editing.id).select("*").single();
            if (error) { toast.error(errMsg(error)); return false; }
            setEditing(data);
            refresh();
            toast.success(editing.status === "published" ? "Saved. Publish again to send this version to businesses." : "Template saved");
            return true;
          }}
        />
        {settings && <SettingsDialog row={settings} onClose={() => setSettings(null)} onSaved={(r) => { setSettings(null); setEditing(r); refresh(); }} />}
        {preview && <PreviewDialog row={preview} sources={sources} business={business} platformLine={platformLine} versions={versions.data.filter((v) => v.template_id === preview.id)} onClose={() => setPreview(null)} onPublished={(r) => { setPreview(null); setEditing(r); refresh(); }} />}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="glass min-w-0 space-y-3 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">Universal Design Template Management</h2>
            <p className="text-sm text-muted-foreground">Official templates for every design type and size — cards, QR stands, posters, banners, labels, stationery and digital graphics. Businesses see only published templates meant for them, use them as their own copies, and can never change these originals.</p>
          </div>
          <div className="flex flex-wrap gap-2 sm:shrink-0">
            <Button variant="glass" onClick={() => setManagingTypes(true)}><Layers /> Design types & sizes</Button>
            <Button variant="hero" onClick={() => setCreating(true)}><Plus /> New template</Button>
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Input placeholder="Search templates…" aria-label="Search templates" value={q} onChange={(e) => setQ(e.target.value)} />
          <SimpleSelect id="tpl-status" value={status} onChange={setStatus} options={[{ value: "active", label: "All except archived" }, { value: "all", label: "All statuses" }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))]} />
          <SimpleSelect id="tpl-cat" value={category} onChange={setCategory} options={[{ value: "all", label: "All QR categories" }, ...TEMPLATE_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))]} />
          <SimpleSelect id="tpl-type" value={designType} onChange={setDesignType} options={[{ value: "all", label: "All design types" }, ...[...new Set(list.data.map((r) => r.design_category))].map((k) => ({ value: k, label: categoryName(cats, k) }))]} />
        </div>
      </div>

      {!rows.length ? (
        <p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">{list.data.length ? "No templates match these filters." : "No official templates yet. Create the first one."}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="qr-template-list">
          {rows.map((r) => {
            const d = rowDesign(r);
            const src = sourceFor(r.category, sources);
            const edited = r.status === "published" && r.published_at && new Date(r.updated_at).getTime() - new Date(r.published_at).getTime() > 2000;
            return (
              <div key={r.id} className="glass space-y-2 rounded-2xl p-3">
                <CardThumb design={d} w={Number(r.width_mm)} h={Number(r.height_mm)} data={cardDataFor(business, src, platformLine, { design: d, qrUrl: src?.url ?? "" })} urls={{ primary: src?.url ?? "https://reviewgeniepro.in" }} label={`${r.name} preview`} />
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{categoryName(cats, r.design_category)} · {(() => { const z = sizeOf(r); return formatSize(z.wValue, z.hValue, z.unit); })()} · {templateCategoryLabel(r.category)}{r.collection ? ` · ${r.collection}` : ""}</p>
                  <p className="truncate text-xs text-muted-foreground">{VISIBILITY_OPTIONS.find((v) => v.key === r.visibility)?.label}{r.visibility === "businesses" ? ` (${r.business_ids.length})` : ""}</p>
                  <p className="truncate text-xs text-muted-foreground">{r.published_version ? `Published v${r.published_version}` : "Never published"}{edited ? " · edited since last publish" : ""} · updated {new Date(r.updated_at).toLocaleDateString()}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Badge variant={r.status === "published" ? "default" : "outline"}>{STATUS_LABELS[r.status]}</Badge>
                  {r.featured && <Badge variant="outline"><Star className="mr-1 size-3" />Featured</Badge>}
                  {r.is_default && <Badge variant="outline">Default</Badge>}
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="glass" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}><Pencil /> Edit</Button>
                  <Button size="sm" variant="glass" onClick={() => setPreview(r)} aria-label={`Preview ${r.name}`}><Eye /> Preview</Button>
                  <Button size="icon" variant="ghost" onClick={() => setSettings(r)} aria-label={`Settings for ${r.name}`}><Settings2 /></Button>
                  <Button size="icon" variant="ghost" onClick={() => duplicate(r)} aria-label={`Duplicate ${r.name}`}><Copy /></Button>
                  {r.status === "published" && <Button size="icon" variant="ghost" onClick={() => setStatusOf(r, "unpublished")} aria-label={`Unpublish ${r.name}`}><EyeOff /></Button>}
                  {r.status !== "archived" ? (
                    <Button size="icon" variant="ghost" onClick={() => setStatusOf(r, "archived")} aria-label={`Archive ${r.name}`}><Archive /></Button>
                  ) : (
                    <Button size="icon" variant="ghost" onClick={() => setStatusOf(r, "draft")} aria-label={`Restore ${r.name}`}><RotateCcw /></Button>
                  )}
                  {r.status !== "published" && <Button size="icon" variant="ghost" onClick={() => setDeleting(r)} aria-label={`Delete ${r.name}`}><Trash2 /></Button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {creating && <CreateDialog categories={cats} onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); refresh(); setEditing(r); }} />}
      {managingTypes && <DesignCategoriesDialog categories={cats} onClose={() => setManagingTypes(false)} />}
      {settings && <SettingsDialog row={settings} onClose={() => setSettings(null)} onSaved={() => { setSettings(null); refresh(); }} />}
      {preview && <PreviewDialog row={preview} sources={sources} business={business} platformLine={platformLine} versions={versions.data.filter((v) => v.template_id === preview.id)} onClose={() => setPreview(null)} onPublished={() => { setPreview(null); refresh(); }} />}
      {deleting && <DeleteDialog row={deleting} onClose={() => setDeleting(null)} onConfirm={() => remove(deleting)} />}
    </div>
  );
}

function CreateDialog({ categories, onClose, onCreated }: { categories: DesignCategory[]; onClose: () => void; onCreated: (r: Row) => void }) {
  const presets = useSizePresets(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("any");
  const [designType, setDesignType] = useState(categories.find((c) => c.key === "nfc_card")?.key ?? categories[0]?.key ?? "custom_print");
  const [style, setStyle] = useState<TemplateKey>("minimal_white");
  const initialSize = (key: string): SizeTarget => {
    const c = categories.find((x) => x.key === key);
    if (!c) return { sizePreset: "cr80", unit: "mm", wValue: 85.6, hValue: 53.98, dpi: 300, w: 85.6, h: 53.98, orientation: "landscape", doubleSided: true };
    const d = categoryDefaults(c);
    return { sizePreset: "custom", unit: d.unit, wValue: d.wValue, hValue: d.hValue, dpi: d.dpi, w: d.w, h: d.h, orientation: d.orientation, doubleSided: d.doubleSided };
  };
  const [size, setSize] = useState<SizeTarget>(() => initialSize(designType));
  const [busy, setBusy] = useState(false);
  async function create() {
    if (!name.trim()) { toast.error("Give the template a name"); return; }
    setBusy(true);
    const doubleSided = size.doubleSided ?? true;
    const design = buildTemplate(style, size.w, size.h, { doubleSided });
    const { data, error } = await supabase.from("qr_design_templates").insert({
      name: name.trim().slice(0, 120), category, visibility: "private", size_preset: size.sizePreset, width_mm: size.w, height_mm: size.h, orientation: size.orientation, double_sided: doubleSided,
      design: design as unknown as NonNullable<Json>, design_category: designType, unit: size.unit, width_value: size.wValue, height_value: size.hValue, dpi: size.dpi,
    }).select("*").single();
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Draft created");
    onCreated(data);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New official template</DialogTitle>
          <DialogDescription>Starts as a private draft. Nothing reaches businesses until you publish it. Any design type and any size work.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="new-tpl-name">Name</Label><Input id="new-tpl-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <DesignTypeSelect id="new-tpl-type" categories={categories} value={designType} onChange={(v) => { setDesignType(v); setSize(initialSize(v)); }} />
          <SimpleSelect id="new-tpl-cat" label="QR category (which QR it is meant for)" value={category} onChange={setCategory} options={TEMPLATE_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))} />
          <SimpleSelect id="new-tpl-style" label="Start from" value={style} onChange={(v) => setStyle(v as TemplateKey)} options={TEMPLATES.map((t) => ({ value: t.key, label: t.label }))} />
          {presets.data ? (
            <SizeControls value={size} category={designType} categories={categories} presets={presets.data} businessId={null} canSaveOfficial onApply={setSize} />
          ) : <p className="text-xs text-muted-foreground">Loading sizes…</p>}
          <p className="text-xs text-muted-foreground" data-testid="new-tpl-size">Size: {formatSize(size.wValue, size.hValue, size.unit)} · {size.dpi} DPI · {size.orientation}</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="hero" disabled={busy} onClick={create}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} Create draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SettingsDialog({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: (r: Row) => void }) {
  const [f, setF] = useState({
    name: row.name, description: row.description, category: row.category, collection: row.collection, visibility: row.visibility,
    industries: row.industries, subcategories: row.subcategories, featured: row.featured, is_default: row.is_default, business_ids: row.business_ids, design_category: row.design_category,
  });
  const categories = useDesignCategories();
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (key: "industries" | "subcategories", id: string, on: boolean) => setF((c) => ({ ...c, [key]: on ? [...new Set([...c[key], id])] : c[key].filter((x) => x !== id) }));
  const t = find.trim().toLowerCase();
  const cats = INDUSTRY_CATEGORIES.filter((c) => !t || c.label.toLowerCase().includes(t) || c.subcategories.some((s) => s.label.toLowerCase().includes(t)));
  async function save() {
    if (f.visibility === "industry" && !f.industries.length) { toast.error("Choose at least one industry"); return; }
    if (f.visibility === "subcategory" && !f.subcategories.length) { toast.error("Choose at least one subcategory"); return; }
    if (f.visibility === "businesses" && !f.business_ids.length) { toast.error("Choose at least one business"); return; }
    setBusy(true);
    const { data, error } = await supabase.from("qr_design_templates").update({ ...f, name: f.name.trim().slice(0, 120) }).eq("id", row.id).select("*").single();
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Settings saved");
    onSaved(data);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Template settings</DialogTitle>
          <DialogDescription>Who can use this template and where it appears in business libraries.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="tpl-name">Name</Label><Input id="tpl-name" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="tpl-desc">Description</Label><Textarea id="tpl-desc" rows={2} maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div className="grid gap-2 sm:grid-cols-2">
            <SimpleSelect id="tpl-category" label="QR category" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={TEMPLATE_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))} />
            <div className="grid gap-1.5"><Label htmlFor="tpl-collection">Collection (e.g. Restaurants, Salons)</Label><Input id="tpl-collection" maxLength={60} value={f.collection} onChange={(e) => setF({ ...f, collection: e.target.value })} /></div>
          </div>
          {categories.data && <DesignTypeSelect id="tpl-design-type" categories={categories.data} value={f.design_category} onChange={(v) => setF({ ...f, design_category: v })} />}
          <SimpleSelect id="tpl-visibility" label="Who can use it" value={f.visibility} onChange={(v) => setF({ ...f, visibility: v })} options={VISIBILITY_OPTIONS.map((o) => ({ value: o.key, label: o.label }))} />
          {f.visibility === "businesses" && <BusinessPicker value={f.business_ids} onChange={(ids) => setF({ ...f, business_ids: ids })} />}
          {(f.visibility === "industry" || f.visibility === "subcategory") && (
            <div className="grid gap-2 rounded-xl border border-border p-3">
              <Input placeholder={f.visibility === "industry" ? "Search industries…" : "Search subcategories…"} aria-label="Search industries" value={find} onChange={(e) => setFind(e.target.value)} />
              <p className="text-xs text-muted-foreground">{f.visibility === "industry" ? `${f.industries.length} industries selected` : `${f.subcategories.length} subcategories selected`}</p>
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {cats.map((c) => f.visibility === "industry" ? (
                  <label key={c.id} className="flex items-center gap-2 text-sm"><Checkbox checked={f.industries.includes(c.id)} onCheckedChange={(v) => toggle("industries", c.id, v === true)} /> <CategoryIcon id={c.id} className="size-4 shrink-0" /> {c.label}</label>
                ) : (
                  <div key={c.id}>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><CategoryIcon id={c.id} className="size-3.5" /> {c.label}</p>
                    <div className="grid gap-1 pl-2 sm:grid-cols-2">
                      {c.subcategories.filter((s) => !t || s.label.toLowerCase().includes(t) || c.label.toLowerCase().includes(t)).map((s) => (
                        <label key={s.id} className="flex items-center gap-2 text-sm"><Checkbox checked={f.subcategories.includes(s.id)} onCheckedChange={(v) => toggle("subcategories", s.id, v === true)} /> {s.label}</label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">Featured in business libraries <Switch checked={f.featured} onCheckedChange={(v) => setF({ ...f, featured: v })} /></label>
          <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">Default (recommended) for this QR category <Switch checked={f.is_default} onCheckedChange={(v) => setF({ ...f, is_default: v })} /></label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="hero" disabled={busy} onClick={save}>{busy && <Loader2 className="animate-spin" />} Save settings</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewDialog({ row, sources, business, platformLine, versions, onClose, onPublished }: {
  row: Row; sources: QrSource[]; business: Tables<"businesses">; platformLine: string; versions: Version[]; onClose: () => void; onPublished: (r: Row) => void;
}) {
  const [cat, setCat] = useState(row.category === "any" ? "review" : row.category);
  const [full, setFull] = useState(true);
  const [phone, setPhone] = useState(false);
  const [scan, setScan] = useState<ScanResult[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const w = Number(row.width_mm);
  const h = Number(row.height_mm);
  const design = useMemo(() => rowDesign(row), [row]);
  const src = sources.find((s) => s.category === cat) ?? sources[0] ?? null;
  const biz = full ? business : sampleBusiness(false);
  const source = src && !full ? { ...src, staffName: "", department: "" } : src;
  const data = cardDataFor(biz, source, platformLine, { design, qrUrl: src?.url ?? "" });
  const urls = { primary: src?.url ?? "https://reviewgeniepro.in" };
  const problems = templatePublishProblems(design, row.double_sided);
  const contrast = textContrastIssues(design, w, h, row.double_sided);
  const missing = missingValues(design, data, row.double_sided);

  async function runScan() {
    setBusy("scan");
    try {
      const r = await verifyCardQrs({ name: row.name, design, w, h, doubleSided: row.double_sided, data, urls });
      setScan(r);
    } catch {
      toast.error("Couldn't run the scan check in this browser");
    } finally {
      setBusy(null);
    }
  }
  async function publish() {
    setBusy("publish");
    const { data: v, error } = await supabase.rpc("publish_qr_template", { _id: row.id });
    if (error) { setBusy(null); toast.error(errMsg(error)); return; }
    const { data: fresh } = await supabase.from("qr_design_templates").select("*").eq("id", row.id).single();
    setBusy(null);
    toast.success(`Published version ${v}. Existing business copies are unchanged.`);
    onPublished(fresh ?? row);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Preview & publish — {row.name}</DialogTitle>
          <DialogDescription>Check the card with sample business data before businesses can use it.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <SimpleSelect id="pv-cat" label="Preview as" value={cat} onChange={setCat} options={sources.map((s) => ({ value: s.category, label: templateCategoryLabel(s.category) }))} />
          <label className="flex items-center gap-2 self-end text-sm"><Switch checked={full} onCheckedChange={setFull} /> Full sample data</label>
          <label className="flex items-center gap-2 self-end text-sm"><Switch checked={phone} onCheckedChange={setPhone} /> <Smartphone className="size-4" /> Phone view</label>
        </div>
        <div className={phone ? "mx-auto w-full max-w-[360px] space-y-2" : "grid gap-3 sm:grid-cols-2"} data-testid="template-preview">
          <CardThumb design={design} w={w} h={h} data={data} urls={urls} label="Template front preview" />
          {row.double_sided && <CardThumb design={design} w={w} h={h} side="back" data={data} urls={urls} label="Template back preview" />}
        </div>

        <div className="space-y-2 text-sm" aria-live="polite">
          <p className="font-medium">Quality checks</p>
          {problems.length ? (
            <ul className="space-y-1" data-testid="publish-problems">{problems.map((p) => <li key={p} className="flex gap-2 text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{p}</li>)}</ul>
          ) : (
            <p className="flex items-center gap-2 text-success"><CheckCircle2 className="size-4" /> Placeholders valid and the QR is large and dark-on-light enough to publish.</p>
          )}
          {contrast.map((c) => <p key={c.id} className="flex gap-2 text-warning"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{c.side === "front" ? "Front" : "Back"}: “{c.name}” text contrast {c.ratio}:1 (needs {c.needed}:1).</p>)}
          {missing.length > 0 && <p className="flex gap-2 text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" />With this sample, {missing.join(", ")} {missing.length === 1 ? "is" : "are"} empty and simply left out (add a fallback with {"{{name|Fallback}}"} to show text instead).</p>}
          <Button size="sm" variant="glass" disabled={!!busy} onClick={runScan}>{busy === "scan" ? <Loader2 className="animate-spin" /> : <ScanLine />} Test QR scanning</Button>
          {scan && (
            <ul className="space-y-1" data-testid="template-scan">
              {scan.map((r) => <li key={`${r.side}-${r.element}`} className={r.ok ? "text-success" : "text-destructive"}>{r.side === "front" ? "Front" : "Back"} — {r.element}: {r.ok ? "scans correctly" : "could not be read"}</li>)}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">Print/export quality: downloads use the same drawing as this preview (vector PDF, 300 DPI PNG/JPG, SVG). Use “Download print file” in the editor to inspect a file.</p>
        </div>

        {versions.length > 0 && (
          <div className="text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Published versions</p>
            <ul>{versions.map((v) => <li key={v.id}>Version {v.version} · {new Date(v.published_at).toLocaleString()}</li>)}</ul>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant="hero" disabled={!!busy || problems.length > 0 || row.status === "archived"} onClick={publish}>
            {busy === "publish" ? <Loader2 className="animate-spin" /> : row.published_version ? <Sparkles /> : <Send />} {row.published_version ? `Publish version ${row.published_version + 1}` : "Publish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ row, onClose, onConfirm }: { row: Row; onClose: () => void; onConfirm: () => void }) {
  const [typed, setTyped] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete “{row.name}”?</DialogTitle>
          <DialogDescription>This removes the official template and its version history. Cards businesses already made from it are their own copies and keep working.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="del-tpl">Type the template name to confirm</Label>
          <Input id="del-tpl" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={typed.trim() !== row.name.trim()} onClick={onConfirm}><Trash2 /> Delete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Master Admin: choose the businesses a template is shared with (search by name or Business ID). */
function BusinessPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState("");
  const list = useQuery({
    queryKey: ["qr-templates", "businesses"],
    queryFn: () => readAllPages<{ id: string; name: string; bid: string }>((f, t) => supabase.from("businesses").select("id, name, bid").is("deleted_at", null).is("archived_at", null).neq("account_status", "archived").order("name").order("id").range(f, t)),
  });
  if (list.error) return <p className="text-sm text-destructive">Businesses could not be loaded. <Button size="sm" variant="link" className="h-auto p-0" onClick={() => void list.refetch()}>Retry</Button></p>;
  if (!list.data) return <p className="text-sm text-muted-foreground">Loading businesses…</p>;
  const t = q.trim().toLowerCase();
  const shown = list.data.filter((b) => !t || `${b.name} ${b.bid}`.toLowerCase().includes(t)).slice(0, 200);
  const chosen = list.data.filter((b) => value.includes(b.id));
  return (
    <div className="grid gap-2 rounded-xl border border-border p-3" data-testid="business-picker">
      <Input placeholder="Search businesses by name or Business ID…" aria-label="Search businesses" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="text-xs text-muted-foreground">{value.length} {value.length === 1 ? "business" : "businesses"} selected{chosen.length ? `: ${chosen.slice(0, 5).map((b) => b.name).join(", ")}${chosen.length > 5 ? "…" : ""}` : ""}</p>
      <div className="max-h-56 space-y-1 overflow-y-auto">
        {shown.map((b) => (
          <label key={b.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={value.includes(b.id)} onCheckedChange={(v) => onChange(v === true ? [...new Set([...value, b.id])].slice(0, 500) : value.filter((x) => x !== b.id))} />
            <span className="min-w-0 truncate">{b.name} <span className="text-muted-foreground">· {b.bid}</span></span>
          </label>
        ))}
        {!shown.length && <p className="text-sm text-muted-foreground">No businesses match.</p>}
      </div>
    </div>
  );
}
