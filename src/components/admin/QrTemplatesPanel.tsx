import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Archive, CheckCircle2, Copy, Eye, EyeOff, Info, Loader2, Pencil, Plus, RotateCcw, ScanLine, Send, Settings2, Smartphone, Sparkles, Star, Trash2 } from "lucide-react";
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
import { type CardDesign, type SizeKey, CARD_SIZES, cardDimensions, missingValues, templatePublishProblems, textContrastIssues, withTextMeta } from "@/lib/print-card/model";
import { TEMPLATES, type TemplateKey, buildTemplate, placePlatformLine } from "@/lib/print-card/templates";
import { STATUS_LABELS, TEMPLATE_CATEGORIES, VISIBILITY_OPTIONS, categoryFits, sampleBusiness, sampleSources, templateCategoryLabel } from "@/lib/print-card/official";
import type { QrSource } from "@/lib/print-card/sources";
import { type ScanResult, verifyCardQrs } from "@/lib/print-card/export";
import { CardEditor } from "@/components/print-cards/CardEditor";
import { CardThumb } from "@/components/print-cards/CardThumb";
import { type EditorState, cardDataFor, isDesign } from "@/components/print-cards/card-data";

type Row = Tables<"qr_design_templates">;
type Version = Pick<Tables<"qr_design_template_versions">, "id" | "template_id" | "version" | "published_at">;

/** Shows the database's own message for rule errors (publish checks, delete safeguards); plain text otherwise. */
function errMsg(e: { code?: string | null; message?: string | null } | null | undefined) {
  if (e?.code === "P0001" && e.message) return e.message;
  return friendlyDbError(e);
}

function sizeKeyOf(v: string): SizeKey {
  return (CARD_SIZES.find((s) => s.key === v)?.key ?? "custom") as SizeKey;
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
      (!t || `${r.name} ${r.description} ${r.collection}`.toLowerCase().includes(t)),
    );
  }, [list.data, status, category, q]);

  async function setStatusOf(r: Row, next: "draft" | "unpublished" | "archived") {
    const { error } = await supabase.from("qr_design_templates").update({ status: next }).eq("id", r.id);
    if (error) { toast.error(errMsg(error)); return; }
    refresh();
    toast.success(next === "unpublished" ? "Unpublished — businesses no longer see it" : next === "archived" ? "Archived" : "Restored as a draft");
  }
  async function duplicate(r: Row) {
    const { error } = await supabase.from("qr_design_templates").insert({
      name: `${r.name} (copy)`.slice(0, 120), description: r.description, category: r.category, collection: r.collection, visibility: "private",
      industries: r.industries, subcategories: r.subcategories, size_preset: r.size_preset, width_mm: r.width_mm, height_mm: r.height_mm,
      orientation: r.orientation, double_sided: r.double_sided, design: r.design,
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

  if (list.error || versions.error) {
    return (
      <div role="alert" className="glass space-y-2 rounded-2xl p-5">
        <p className="text-destructive">QR templates could not be loaded.</p>
        <Button variant="outline" onClick={refresh}>Retry</Button>
      </div>
    );
  }
  if (!list.data || !versions.data || !origin) return <p className="text-sm text-muted-foreground">Loading…</p>;

  if (editing) {
    const src = sourceFor(editing.category, sources);
    const w = Number(editing.width_mm);
    const h = Number(editing.height_mm);
    const initial: EditorState = {
      id: editing.id, name: editing.name, source: src, qrUrl: src?.url ?? "", nfcMode: "same", nfcUrl: "",
      sizePreset: sizeKeyOf(editing.size_preset), w, h, orientation: editing.orientation === "portrait" ? "portrait" : "landscape",
      doubleSided: editing.double_sided, templateKey: null, design: rowDesign(editing),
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
              double_sided: s.doubleSided, design: s.design as unknown as NonNullable<Json>,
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
    <div className="space-y-4">
      <div className="glass space-y-3 rounded-2xl p-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">QR Template Management</h2>
            <p className="text-sm text-muted-foreground">Official card designs for every business. Businesses see only published templates meant for them, use them as their own copies, and can never change these originals.</p>
          </div>
          <Button variant="hero" className="shrink-0" onClick={() => setCreating(true)}><Plus /> New template</Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <Input placeholder="Search templates…" aria-label="Search templates" value={q} onChange={(e) => setQ(e.target.value)} />
          <SimpleSelect id="tpl-status" value={status} onChange={setStatus} options={[{ value: "active", label: "All except archived" }, { value: "all", label: "All statuses" }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))]} />
          <SimpleSelect id="tpl-cat" value={category} onChange={setCategory} options={[{ value: "all", label: "All QR categories" }, ...TEMPLATE_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))]} />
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
                  <p className="truncate text-xs text-muted-foreground">{templateCategoryLabel(r.category)}{r.collection ? ` · ${r.collection}` : ""} · {VISIBILITY_OPTIONS.find((v) => v.key === r.visibility)?.label}</p>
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

      {creating && <CreateDialog onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); refresh(); setEditing(r); }} />}
      {settings && <SettingsDialog row={settings} onClose={() => setSettings(null)} onSaved={() => { setSettings(null); refresh(); }} />}
      {preview && <PreviewDialog row={preview} sources={sources} business={business} platformLine={platformLine} versions={versions.data.filter((v) => v.template_id === preview.id)} onClose={() => setPreview(null)} onPublished={() => { setPreview(null); refresh(); }} />}
      {deleting && <DeleteDialog row={deleting} onClose={() => setDeleting(null)} onConfirm={() => remove(deleting)} />}
    </div>
  );
}

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (r: Row) => void }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("any");
  const [style, setStyle] = useState<TemplateKey>("minimal_white");
  const [size, setSize] = useState<SizeKey>("cr80");
  const [orientation, setOrientation] = useState<"landscape" | "portrait">("landscape");
  const [busy, setBusy] = useState(false);
  async function create() {
    if (!name.trim()) { toast.error("Give the template a name"); return; }
    setBusy(true);
    const dim = cardDimensions(size, orientation);
    const design = buildTemplate(style, dim.w, dim.h, { doubleSided: true });
    const { data, error } = await supabase.from("qr_design_templates").insert({
      name: name.trim().slice(0, 120), category, visibility: "private", size_preset: size, width_mm: dim.w, height_mm: dim.h, orientation, double_sided: true, design: design as unknown as NonNullable<Json>,
    }).select("*").single();
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Draft created");
    onCreated(data);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New official template</DialogTitle>
          <DialogDescription>Starts as a private draft. Nothing reaches businesses until you publish it.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="new-tpl-name">Name</Label><Input id="new-tpl-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <SimpleSelect id="new-tpl-cat" label="QR category" value={category} onChange={setCategory} options={TEMPLATE_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))} />
          <SimpleSelect id="new-tpl-style" label="Start from" value={style} onChange={(v) => setStyle(v as TemplateKey)} options={TEMPLATES.map((t) => ({ value: t.key, label: t.label }))} />
          <div className="grid grid-cols-2 gap-2">
            <SimpleSelect id="new-tpl-size" label="Card size" value={size} onChange={(v) => setSize(v as SizeKey)} options={CARD_SIZES.filter((c) => c.key !== "custom").map((c) => ({ value: c.key, label: c.label }))} />
            <SimpleSelect id="new-tpl-orient" label="Orientation" value={orientation} onChange={(v) => setOrientation(v as "landscape" | "portrait")} options={[{ value: "landscape", label: "Landscape" }, { value: "portrait", label: "Portrait" }]} />
          </div>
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
    industries: row.industries, subcategories: row.subcategories, featured: row.featured, is_default: row.is_default,
  });
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (key: "industries" | "subcategories", id: string, on: boolean) => setF((c) => ({ ...c, [key]: on ? [...new Set([...c[key], id])] : c[key].filter((x) => x !== id) }));
  const t = find.trim().toLowerCase();
  const cats = INDUSTRY_CATEGORIES.filter((c) => !t || c.label.toLowerCase().includes(t) || c.subcategories.some((s) => s.label.toLowerCase().includes(t)));
  async function save() {
    if (f.visibility === "industry" && !f.industries.length) { toast.error("Choose at least one industry"); return; }
    if (f.visibility === "subcategory" && !f.subcategories.length) { toast.error("Choose at least one subcategory"); return; }
    setBusy(true);
    const { data, error } = await supabase.from("qr_design_templates").update({ ...f, name: f.name.trim().slice(0, 120) }).eq("id", row.id).select("*").single();
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Settings saved");
    onSaved(data);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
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
          <SimpleSelect id="tpl-visibility" label="Who can use it" value={f.visibility} onChange={(v) => setF({ ...f, visibility: v })} options={VISIBILITY_OPTIONS.map((o) => ({ value: o.key, label: o.label }))} />
          {(f.visibility === "industry" || f.visibility === "subcategory") && (
            <div className="grid gap-2 rounded-xl border border-border p-3">
              <Input placeholder={f.visibility === "industry" ? "Search industries…" : "Search subcategories…"} aria-label="Search industries" value={find} onChange={(e) => setFind(e.target.value)} />
              <p className="text-xs text-muted-foreground">{f.visibility === "industry" ? `${f.industries.length} industries selected` : `${f.subcategories.length} subcategories selected`}</p>
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {cats.map((c) => f.visibility === "industry" ? (
                  <label key={c.id} className="flex items-center gap-2 text-sm"><Checkbox checked={f.industries.includes(c.id)} onCheckedChange={(v) => toggle("industries", c.id, v === true)} /> {c.icon} {c.label}</label>
                ) : (
                  <div key={c.id}>
                    <p className="text-xs font-semibold text-muted-foreground">{c.icon} {c.label}</p>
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
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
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
            <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="size-4" /> Placeholders valid and the QR is large and dark-on-light enough to publish.</p>
          )}
          {contrast.map((c) => <p key={c.id} className="flex gap-2 text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{c.side === "front" ? "Front" : "Back"}: “{c.name}” text contrast {c.ratio}:1 (needs {c.needed}:1).</p>)}
          {missing.length > 0 && <p className="flex gap-2 text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" />With this sample, {missing.join(", ")} {missing.length === 1 ? "is" : "are"} empty and simply left out (add a fallback with {"{{name|Fallback}}"} to show text instead).</p>}
          <Button size="sm" variant="glass" disabled={!!busy} onClick={runScan}>{busy === "scan" ? <Loader2 className="animate-spin" /> : <ScanLine />} Test QR scanning</Button>
          {scan && (
            <ul className="space-y-1" data-testid="template-scan">
              {scan.map((r) => <li key={`${r.side}-${r.element}`} className={r.ok ? "text-emerald-700 dark:text-emerald-300" : "text-destructive"}>{r.side === "front" ? "Front" : "Back"} — {r.element}: {r.ok ? "scans correctly" : "could not be read"}</li>)}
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
