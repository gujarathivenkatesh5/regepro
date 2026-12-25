import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, CreditCard, Download, ExternalLink, Layers, Loader2, Pencil, Plus, Sparkles, Star, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/manage/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { SectionCard } from "@/components/manage/shared";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { readAllPages } from "@/lib/complete-read";
import { friendlyDbError } from "@/lib/db-errors";
import { publicOrigin } from "@/lib/public-origin";
import { cardDimensions } from "@/lib/print-card/model";
import { TEMPLATES, type TemplateKey, buildTemplate } from "@/lib/print-card/templates";
import { type DesignCategory, categoryDefaults, categoryName } from "@/lib/print-card/categories";
import { type Unit, formatSize, isUnit, toMm } from "@/lib/print-card/units";
import { OFFICIAL_PREFIX, type OfficialTemplate, categoryFits, designFromOfficial, hasNewerVersion, sortLibrary, templateCategoryLabel } from "@/lib/print-card/official";
import { type TeamMember, categoryLabel, loadQrSources } from "@/lib/print-card/sources";
import { buildExport, downloadBlob } from "@/lib/print-card/export";
import { type DesignRow, type EditorState, cardDataFor, isDesign, presetSizeFields, stateFromRow } from "./card-data";
import { DesignTypeSelect, SizeControls, type SizeTarget } from "./SizeControls";
import { useDesignCategories, useSizePresets } from "./studio-data";
import { CardEditor } from "./CardEditor";
import { CardThumb } from "./CardThumb";
import { BulkCards } from "./BulkCards";

type Mode = { kind: "list" } | { kind: "edit"; state: EditorState } | { kind: "bulk" };

export type NewDesignStart = { category: string; size: SizeTarget; templateKey: TemplateKey; name?: string; doubleSided: boolean };

export function newCardState(business: Tables<"businesses">, source: EditorState["source"], start?: NewDesignStart): EditorState {
  void business;
  if (start) {
    const { size } = start;
    return {
      id: null, name: (start.name?.trim() || (source ? source.label : "New design")).slice(0, 120), source, qrUrl: source?.url ?? "", nfcMode: start.category.includes("nfc") ? "same" : "none", nfcUrl: "",
      sizePreset: size.sizePreset, w: size.w, h: size.h, orientation: size.orientation, doubleSided: start.doubleSided, templateKey: start.templateKey,
      design: buildTemplate(start.templateKey, size.w, size.h, { doubleSided: start.doubleSided }),
      category: start.category, unit: size.unit, wValue: size.wValue, hValue: size.hValue, dpi: size.dpi,
    };
  }
  const dim = cardDimensions("cr80", "landscape");
  const key: TemplateKey = source?.category === "staff" ? "staff_review" : source?.category === "google" ? "google_review" : "nfc_smart_tap";
  return {
    id: null, name: source ? source.label.slice(0, 120) : "New card", source, qrUrl: source?.url ?? "", nfcMode: "same", nfcUrl: "",
    sizePreset: "cr80", w: dim.w, h: dim.h, orientation: "landscape", doubleSided: true, templateKey: key,
    design: buildTemplate(key, dim.w, dim.h, { doubleSided: true }),
    category: "nfc_card", ...presetSizeFields("cr80", dim.w, dim.h),
  };
}

export function PrintCardsTab({
  business,
  team,
  embedded = false,
}: {
  business: Tables<"businesses">;
  team: TeamMember[];
  embedded?: boolean;
}) {
  const qc = useQueryClient();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(publicOrigin()), []);
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [confirmDelete, setConfirmDelete] = useState<DesignRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState("all");
  const [renaming, setRenaming] = useState<DesignRow | null>(null);
  const platformLine = platformQrLine(useBrand().settings);
  const categories = useDesignCategories();
  const presets = useSizePresets(business.id);

  const sources = useQuery({
    queryKey: ["print-cards", business.id, "sources", origin, team.map((t) => `${t.id}:${t.name}`).join("|")],
    enabled: !!origin,
    queryFn: () => loadQrSources(business, team, origin),
  });
  const official = useQuery({
    queryKey: ["print-cards", business.id, "official"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("qr_templates_for_business", { _business_id: business.id });
      if (error) throw error;
      return (data ?? []).filter((t) => isDesign(t.design)).map((t) => ({ ...t, width_mm: Number(t.width_mm), height_mm: Number(t.height_mm), design: t.design as unknown as OfficialTemplate["design"] })) as OfficialTemplate[];
    },
  });
  const designs = useQuery({
    queryKey: ["print-cards", business.id, "designs"],
    queryFn: () => readAllPages((f, t) => supabase.from("print_card_designs").select("*").eq("business_id", business.id).order("updated_at", { ascending: false }).order("id").range(f, t)),
  });
  const cards = useMemo(() => (designs.data ?? []).filter((d) => d.kind === "card"), [designs.data]);
  const templates = useMemo(() => (designs.data ?? []).filter((d) => d.kind === "template"), [designs.data]);

  if (sources.error || designs.error || official.error || categories.error || presets.error) {
    return (
      <div role="alert" className="glass space-y-2 rounded-2xl p-5">
        <p className="text-destructive">Your QR codes or saved cards could not be loaded.</p>
        <Button variant="outline" onClick={() => { void sources.refetch(); void designs.refetch(); void official.refetch(); void categories.refetch(); void presets.refetch(); }}>Retry</Button>
      </div>
    );
  }
  if (!sources.data || !designs.data || !official.data || !categories.data || !presets.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const cats = categories.data;
  const allSources = sources.data;
  const library = sortLibrary(official.data);
  const latest = new Map(library.map((t) => [t.id, t.version]));

  if (mode.kind === "edit") return <CardEditor key={mode.state.id ?? "new"} business={business} sources={allSources} templates={templates} official={library} initial={mode.state} onClose={() => setMode({ kind: "list" })} />;
  if (mode.kind === "bulk") return <BulkCards business={business} sources={allSources} templates={templates} official={library} existing={cards} onClose={() => setMode({ kind: "list" })} />;

  const shownCards = filter === "all" ? cards : cards.filter((c) => c.design_category === filter);
  const usedCategories = [...new Set(designs.data.map((d) => d.design_category))];
  const fallback = (row: DesignRow) => buildTemplate("minimal_white", Number(row.width_mm), Number(row.height_mm), { doubleSided: row.double_sided });

  async function duplicate(row: DesignRow) {
    const { id: _id, created_at: _c, updated_at: _u, created_by: _b, ...rest } = row;
    const { error } = await supabase.from("print_card_designs").insert({ ...rest, name: `${row.name} (copy)`.slice(0, 120) });
    if (error) { toast.error(friendlyDbError(error)); return; }
    void qc.invalidateQueries({ queryKey: ["print-cards", business.id] });
    toast.success("Copy saved");
  }
  async function remove(row: DesignRow) {
    const { error } = await supabase.from("print_card_designs").delete().eq("id", row.id);
    setConfirmDelete(null);
    if (error) { toast.error(friendlyDbError(error)); return; }
    void qc.invalidateQueries({ queryKey: ["print-cards", business.id] });
    toast.success(row.kind === "template" ? "Template deleted" : "Card design deleted (the QR code itself is unchanged)");
  }
  async function quickPdf(row: DesignRow) {
    const st = stateFromRow(row, fallback(row));
    setBusy(row.id);
    try {
      const { blob, filename } = await buildExport([{ name: st.name, dpi: st.dpi, design: st.design, w: st.w, h: st.h, doubleSided: st.doubleSided, data: cardDataFor(business, st.source, platformLine, { design: st.design, qrUrl: st.qrUrl }), urls: { primary: st.qrUrl, ...(st.design.secondaryUrl ? { secondary: st.design.secondaryUrl } : {}) } }], "pdf", { cmyk: false, bleed: false });
      downloadBlob(blob, filename);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the PDF");
    } finally {
      setBusy(null);
    }
  }

  const reviewSource = allSources.find((x) => x.key === "page:review") ?? allSources[0] ?? null;

  function startFromOfficial(t: OfficialTemplate) {
    const source = t.category === "any" ? reviewSource : allSources.find((x) => categoryFits(t.category, x.category)) ?? reviewSource;
    const base = newCardState(business, source);
    const dim = { w: Number(t.width_mm), h: Number(t.height_mm) };
    const unit: Unit = isUnit(t.unit) ? t.unit : "mm";
    setMode({
      kind: "edit",
      state: {
        ...base,
        sizePreset: t.size_preset || "custom",
        category: t.design_category || "nfc_card", unit, dpi: t.dpi || 300,
        wValue: t.width_value != null ? Number(t.width_value) : presetSizeFields(t.size_preset, dim.w, dim.h).wValue,
        hValue: t.height_value != null ? Number(t.height_value) : presetSizeFields(t.size_preset, dim.w, dim.h).hValue,
        w: dim.w, h: dim.h, orientation: t.orientation === "portrait" ? "portrait" : "landscape", doubleSided: t.double_sided,
        templateKey: `${OFFICIAL_PREFIX}${t.id}`, globalTemplateId: t.id, globalTemplateVersion: t.version,
        design: designFromOfficial(t, dim.w, dim.h, t.double_sided),
      },
    });
  }

  return (
    <div className="space-y-5">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
          <p className="text-sm text-muted-foreground">
            Create NFC &amp; business cards, QR stands, posters, banners, labels &amp; social graphics ·{" "}
            <span className="font-medium text-foreground">{cats.filter((c) => c.active).length}</span> design types ·{" "}
            <span className="font-medium text-foreground">{allSources.length}</span> linked QR &amp; page sources.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setMode({ kind: "bulk" })}><Layers /> Bulk cards</Button>
            <Button variant="hero" size="sm" onClick={() => setCreating(true)}><Plus /> New design</Button>
          </div>
        </div>
      ) : (
        <SectionCard
          title="Design Studio"
          description="Create any design — NFC and business cards, QR stands, posters, banners, labels, letterheads, social media graphics — at any size, from scratch or from a template. QR codes keep their own links."
          actions={
            <>
              <Button variant="glass" onClick={() => setMode({ kind: "bulk" })}><Layers /> Bulk cards</Button>
              <Button variant="hero" onClick={() => setCreating(true)}><Plus /> New design</Button>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">{cats.filter((c) => c.active).length} design types · {allSources.length} QR codes and pages can be added: {[...new Set(allSources.map((s) => categoryLabel(s.category)))].join(", ")}.</p>
        </SectionCard>
      )}

      <SectionCard title={`Saved designs (${cards.length})`} actions={usedCategories.length > 1 ? <SimpleSelect id="design-filter" value={filter} onChange={setFilter} options={[{ value: "all", label: "All design types" }, ...usedCategories.map((k) => ({ value: k, label: categoryName(cats, k) }))]} /> : undefined}>
        {!shownCards.length ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground">
            <CreditCard className="size-8" />
            <p>{cards.length ? "No saved designs of this type." : "No saved designs yet. Start a new design from scratch or a template."}</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shownCards.map((row) => {
              const st = stateFromRow(row, fallback(row));
              const data = cardDataFor(business, st.source, platformLine, { design: st.design, qrUrl: st.qrUrl });
              const newer = hasNewerVersion(st.globalTemplateVersion, st.globalTemplateId ? latest.get(st.globalTemplateId) : null);
              return (
                <div key={row.id} className="space-y-2 rounded-xl border border-border p-3">
                  <CardThumb design={st.design} w={st.w} h={st.h} data={data} urls={{ primary: st.qrUrl, ...(st.design.secondaryUrl ? { secondary: st.design.secondaryUrl } : {}) }} label={`${row.name} preview`} />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{row.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{categoryName(cats, st.category)} · {formatSize(st.wValue, st.hValue, st.unit)} · {st.doubleSided ? "2 sides" : "1 side"}{st.source ? ` · ${categoryLabel(st.source.category)}` : ""}</p>
                    {st.globalTemplateId && <p className="truncate text-xs text-muted-foreground"><Sparkles className="mr-1 inline size-3" />Your copy of an official template{st.globalTemplateVersion ? ` (v${st.globalTemplateVersion})` : ""}{newer ? " · newer version available" : ""}</p>}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="glass" onClick={() => setMode({ kind: "edit", state: st })} aria-label={`Edit ${row.name}`}><Pencil /> Edit</Button>
                    <Button size="sm" variant="glass" disabled={busy === row.id} onClick={() => quickPdf(row)} aria-label={`Download PDF ${row.name}`}>{busy === row.id ? <Loader2 className="animate-spin" /> : <Download />} PDF</Button>
                    <Button size="icon" variant="ghost" onClick={() => duplicate(row)} aria-label={`Duplicate ${row.name}`}><Copy /></Button>
                    {st.qrUrl && <Button size="icon" variant="ghost" asChild aria-label={`Open QR link of ${row.name}`}><a href={st.qrUrl} target="_blank" rel="noreferrer"><ExternalLink /></a></Button>}
                    <Button size="icon" variant="ghost" onClick={() => setConfirmDelete(row)} aria-label={`Delete ${row.name}`}><Trash2 /></Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <SectionCard title={`Official templates (${library.length})`} description="Ready-made designs from ReviewGeniePro. Using one makes your own copy — your QR link stays the same, and your changes never affect the official design.">
        {!library.length ? <p className="text-sm text-muted-foreground">No official templates are available for your business yet.</p> : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="official-library">
            {library.map((t) => {
              const sample = allSources.find((x) => categoryFits(t.category, x.category)) ?? reviewSource;
              const design = designFromOfficial(t, t.width_mm, t.height_mm, t.double_sided);
              return (
                <div key={t.id} className="space-y-2 rounded-xl border border-border p-3">
                  <CardThumb design={design} w={t.width_mm} h={t.height_mm} data={cardDataFor(business, sample, platformLine, { design, qrUrl: sample?.url ?? "" })} urls={{ primary: sample?.url || "https://reviewgeniepro.in" }} label={`${t.name} preview`} />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{t.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{categoryName(cats, t.design_category)} · {templateCategoryLabel(t.category)}{t.collection ? ` · ${t.collection}` : ""} · v{t.version}</p>
                    {t.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.description}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Badge variant="secondary"><Sparkles className="mr-1 size-3" />Official</Badge>
                    {t.featured && <Badge variant="outline"><Star className="mr-1 size-3" />Featured</Badge>}
                    {t.is_default && <Badge variant="outline">Recommended</Badge>}
                    <Button size="sm" variant="glass" className="ml-auto" onClick={() => startFromOfficial(t)} aria-label={`Use official template ${t.name}`}>Use</Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <SectionCard title={`My templates (${templates.length})`} description="Your business's own reusable templates — private to your business. Save any design as a template from the designer, then reuse it for new or bulk designs.">
        {!templates.length ? <p className="text-sm text-muted-foreground">No saved templates yet.</p> : (
          <ul className="divide-y divide-border">
            {templates.map((t) => (
              <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm">
                <span className="min-w-0 truncate">{t.name} <span className="text-muted-foreground">· {categoryName(cats, t.design_category)} · {(() => { const st = stateFromRow(t, fallback(t)); return formatSize(st.wValue, st.hValue, st.unit); })()}</span></span>
                <span className="flex shrink-0 gap-1">
                  <Button size="sm" variant="glass" onClick={() => {
                    const base = newCardState(business, reviewSource);
                    const st = stateFromRow({ ...t, source: base.source as never, qr_url: base.qrUrl, kind: "card" }, base.design);
                    setMode({ kind: "edit", state: { ...st, id: null, name: base.name, templateKey: t.id, design: isDesign(t.design) ? st.design : base.design } });
                  }} aria-label={`Use template ${t.name}`}>Use</Button>
                  <Button size="icon" variant="ghost" aria-label={`Edit template ${t.name}`} onClick={() => setMode({ kind: "edit", state: { ...stateFromRow(t, fallback(t)), isTemplate: true } })}><Pencil /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Rename template ${t.name}`} onClick={() => setRenaming(t)}><span className="text-xs font-semibold">Aa</span></Button>
                  <Button size="icon" variant="ghost" aria-label={`Duplicate template ${t.name}`} onClick={() => duplicate(t)}><Copy /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete template ${t.name}`} onClick={() => setConfirmDelete(t)}><Trash2 /></Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {creating && (
        <NewDesignDialog
          categories={cats}
          presets={presets.data}
          businessId={business.id}
          onClose={() => setCreating(false)}
          onStart={(start, withQr) => { setCreating(false); setMode({ kind: "edit", state: newCardState(business, withQr ? reviewSource : null, start) }); }}
        />
      )}
      {renaming && <RenameDialog row={renaming} onClose={() => setRenaming(null)} onDone={() => { setRenaming(null); void qc.invalidateQueries({ queryKey: ["print-cards", business.id] }); }} />}

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{confirmDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>Only this {confirmDelete?.kind === "template" ? "template" : "card design"} is deleted. Your QR code, its link and printed cards keep working.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmDelete && remove(confirmDelete)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function NewDesignDialog({ categories, presets, businessId, onClose, onStart }: {
  categories: DesignCategory[];
  presets: import("./studio-data").SizePresetRow[];
  businessId: string;
  onClose: () => void;
  onStart: (start: NewDesignStart, withQr: boolean) => void;
}) {
  const first = categories.find((c) => c.key === "nfc_card" && c.active) ?? categories.find((c) => c.active) ?? null;
  const [category, setCategory] = useState(first?.key ?? "custom_print");
  const sizeFor = (key: string): SizeTarget => {
    const c = categories.find((x) => x.key === key);
    if (!c) return { sizePreset: "custom", unit: "mm", wValue: 85.6, hValue: 53.98, dpi: 300, w: 85.6, h: 53.98, orientation: "landscape", doubleSided: true };
    const d = categoryDefaults(c);
    return { sizePreset: "custom", unit: d.unit, wValue: d.wValue, hValue: d.hValue, dpi: d.dpi, w: d.w, h: d.h, orientation: d.orientation, doubleSided: d.doubleSided };
  };
  const [size, setSize] = useState<SizeTarget>(() => sizeFor(first?.key ?? ""));
  const [doubleSided, setDoubleSided] = useState(!!size.doubleSided);
  const defaultTemplateFor = (catKey: string): TemplateKey =>
    catKey.includes("nfc") ? "nfc_smart_tap" : "minimal_white";
  const [template, setTemplate] = useState<TemplateKey>(() =>
    defaultTemplateFor(first?.key ?? ""),
  );
  const [name, setName] = useState("");
  const [withQr, setWithQr] = useState(true);
  function pickCategory(key: string) {
    setCategory(key);
    const next = sizeFor(key);
    setSize(next);
    setDoubleSided(!!next.doubleSided);
    setTemplate((cur) => (cur === "blank" ? cur : defaultTemplateFor(key)));
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New design</DialogTitle>
          <DialogDescription>Pick what you're making and its size. Any width and height works — the suggested size is only a starting point.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="new-design-name">Name (optional)</Label><Input id="new-design-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Seasonal offer poster" /></div>
          <DesignTypeSelect id="new-design-type" categories={categories} value={category} onChange={pickCategory} />
          <SizeControls value={size} category={category} categories={categories} presets={presets} businessId={businessId} onApply={(t) => { setSize(t); if (t.doubleSided !== undefined) setDoubleSided(t.doubleSided); }} />
          <p className="text-xs text-muted-foreground" data-testid="new-design-size">Size: {formatSize(size.wValue, size.hValue, size.unit)}{size.unit !== "mm" ? ` (${Number(toMm(size.wValue, size.unit, size.dpi).toFixed(2))} × ${Number(toMm(size.hValue, size.unit, size.dpi).toFixed(2))} mm)` : ""} · {size.dpi} DPI</p>
          <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">Front and back <input type="checkbox" className="size-4" checked={doubleSided} onChange={(e) => setDoubleSided(e.target.checked)} aria-label="Front and back" /></label>
          <SimpleSelect id="new-design-template" label="Start from" value={template} onChange={(v) => setTemplate(v as TemplateKey)} options={[...TEMPLATES.filter((t) => t.key !== "blank"), TEMPLATES.find((t) => t.key === "blank")!].map((t) => ({ value: t.key, label: t.label }))} />
          <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">Link my review QR code to start (you can change or remove it) <input type="checkbox" className="size-4" checked={withQr} onChange={(e) => setWithQr(e.target.checked)} aria-label="Link my review QR code" /></label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="hero" onClick={() => onStart({ category, size, templateKey: template, doubleSided, name }, withQr)}><Plus /> Start designing</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ row, onClose, onDone }: { row: DesignRow; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(row.name);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await supabase.from("print_card_designs").update({ name: name.trim().slice(0, 120) }).eq("id", row.id);
    setBusy(false);
    if (error) { toast.error(friendlyDbError(error)); return; }
    toast.success("Renamed");
    onDone();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Rename “{row.name}”</DialogTitle><DialogDescription>Only the name changes.</DialogDescription></DialogHeader>
        <Input aria-label="New name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={busy || !name.trim()} onClick={save}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
