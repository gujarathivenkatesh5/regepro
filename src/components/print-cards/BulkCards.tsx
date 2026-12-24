import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Download, Eye, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { friendlyDbError } from "@/lib/db-errors";
import { BULK_LIMIT, type CardDesign, type Orientation, type SizeKey, CARD_SIZES, bulkSummary, cardDimensions, normaliseUrl, rescaleDesign, splitDuplicates } from "@/lib/print-card/model";
import { TEMPLATES, type TemplateKey, buildTemplate, placePlatformLine } from "@/lib/print-card/templates";
import { OFFICIAL_PREFIX, type OfficialTemplate, designFromOfficial } from "@/lib/print-card/official";
import { type QrSource, SOURCE_CATEGORIES } from "@/lib/print-card/sources";
import { EXPORT_FORMATS, type ExportFormat, type PrintCard, buildExport, downloadBlob } from "@/lib/print-card/export";
import { type DesignRow, cardDataFor, isDesign, presetSizeFields, rowFromState } from "./card-data";
import { CardThumb } from "./CardThumb";

export function BulkCards({ business, sources, templates, official = [], existing, onClose }: { business: Tables<"businesses">; sources: QrSource[]; templates: DesignRow[]; official?: OfficialTemplate[]; existing: DesignRow[]; onClose: () => void }) {
  const qc = useQueryClient();
  const platformLine = platformQrLine(useBrand().settings);
  const [cat, setCat] = useState<string>("staff");
  const [picked, setPicked] = useState<string[]>([]);
  const [template, setTemplate] = useState<string>("staff_review");
  const [size, setSize] = useState<SizeKey>("cr80");
  const [orientation, setOrientation] = useState<Orientation>("landscape");
  const [doubleSided, setDoubleSided] = useState(true);
  const [copies, setCopies] = useState("1");
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [skipDupes, setSkipDupes] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const visible = sources.filter((s) => cat === "all" || s.category === cat);
  const selected = picked.map((k) => sources.find((s) => s.key === k)).filter((s): s is QrSource => !!s);
  const { unique, duplicates } = useMemo(() => splitDuplicates(selected.map((s) => ({ ...s, key: s.key }))), [selected]);
  const finalList = skipDupes ? unique : selected;
  const saved = new Set(existing.map((e) => normaliseUrl(e.qr_url ?? "")));
  const alreadySaved = finalList.filter((s) => saved.has(normaliseUrl(s.url)));
  const dim = cardDimensions(size, orientation);
  const summary = bulkSummary(finalList.length, doubleSided, Number(copies));

  const design = useMemo<CardDesign>(() => {
    const off = official.find((t) => `${OFFICIAL_PREFIX}${t.id}` === template);
    if (off) return designFromOfficial(off, dim.w, dim.h, doubleSided);
    const mine = templates.find((t) => t.id === template);
    if (mine && isDesign(mine.design)) return placePlatformLine(rescaleDesign(mine.design, { w: Number(mine.width_mm), h: Number(mine.height_mm) }, dim), dim.w, dim.h, doubleSided);
    return buildTemplate((TEMPLATES.some((t) => t.key === template) ? template : "minimal_white") as TemplateKey, dim.w, dim.h, { doubleSided });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template, templates, official, dim.w, dim.h, doubleSided]);
  const off = official.find((t) => `${OFFICIAL_PREFIX}${t.id}` === template);

  const toCard = (s: QrSource): PrintCard => ({ name: s.label, design, w: dim.w, h: dim.h, doubleSided, data: cardDataFor(business, s, platformLine, { design, qrUrl: s.url }), urls: { primary: s.url } });
  const previewSource = finalList.find((s) => s.key === preview) ?? finalList[0] ?? null;

  function toggle(key: string, on: boolean) {
    setPicked((cur) => (on ? (cur.includes(key) ? cur : [...cur, key].slice(0, BULK_LIMIT)) : cur.filter((k) => k !== key)));
  }

  async function download() {
    if (!finalList.length) return;
    setProgress("Preparing…");
    try {
      const { blob, filename } = await buildExport(finalList.map(toCard), format, { cmyk: false, bleed: false }, (d, t) => setProgress(`Preparing ${d} of ${t}…`));
      downloadBlob(blob, filename);
      toast.success(`${finalList.length} cards ready`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the files");
    } finally {
      setProgress(null);
    }
  }

  async function saveAll() {
    const list = finalList.filter((s) => !saved.has(normaliseUrl(s.url)));
    if (!list.length) { toast.info("Every selected QR already has a saved card"); return; }
    setProgress("Saving…");
    try {
      for (let i = 0; i < list.length; i += 100) {
        const rows = list.slice(i, i + 100).map((s) => rowFromState({
          id: null, name: s.label, source: { key: s.key, category: s.category, label: s.label, url: s.url, staffName: s.staffName, department: s.department, actionText: s.actionText },
          qrUrl: s.url, nfcMode: "same", nfcUrl: "", sizePreset: size, w: dim.w, h: dim.h, orientation, doubleSided, templateKey: template, design, globalTemplateId: off?.id ?? null, globalTemplateVersion: off?.version ?? null,
          category: off?.design_category ?? "nfc_card", ...presetSizeFields(size, dim.w, dim.h),
        }, business.id, "card"));
        const { error } = await supabase.from("print_card_designs").insert(rows);
        if (error) throw error;
        setProgress(`Saved ${Math.min(i + 100, list.length)} of ${list.length}…`);
      }
      void qc.invalidateQueries({ queryKey: ["print-cards", business.id] });
      toast.success(`${list.length} card designs saved`);
    } catch (e) {
      toast.error(friendlyDbError(e as { message: string }));
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" onClick={onClose}><ArrowLeft /> All cards</Button>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <SectionCard title="1. Choose QR codes" description={`Each card uses its own QR link, names and details. Up to ${BULK_LIMIT} per run.`}>
          <div className="mb-3 flex flex-wrap gap-2">
            {[{ key: "all", label: "All" }, ...SOURCE_CATEGORIES.filter((c) => sources.some((s) => s.category === c.key))].map((c) => (
              <Button key={c.key} size="sm" variant={cat === c.key ? "secondary" : "ghost"} onClick={() => setCat(c.key)}>{c.label}</Button>
            ))}
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <Button size="sm" variant="glass" disabled={!visible.length} onClick={() => setPicked((cur) => [...new Set([...cur, ...visible.map((v) => v.key)])].slice(0, BULK_LIMIT))}>Select all shown</Button>
            <Button size="sm" variant="ghost" disabled={!picked.length} onClick={() => setPicked([])}>Clear</Button>
            <span className="text-muted-foreground">{picked.length} selected</span>
          </div>
          {!visible.length ? <p className="text-sm text-muted-foreground">No QR codes in this group.</p> : (
            <ul className="max-h-[420px] divide-y divide-border overflow-auto rounded-xl border border-border">
              {visible.map((s) => (
                <li key={s.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-sm">
                  <Checkbox checked={picked.includes(s.key)} onCheckedChange={(v) => toggle(s.key, !!v)} aria-label={`Select ${s.label}`} />
                  <span className="min-w-0">
                    <span className="block truncate">{s.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{s.url}</span>
                  </span>
                  {saved.has(normaliseUrl(s.url)) && <span className="shrink-0 text-xs text-muted-foreground">has a saved card</span>}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="2. Design">
            <div className="grid gap-3">
              <SimpleSelect id="bulk-template" label="Template" value={template} onChange={setTemplate} options={[...official.map((t) => ({ value: `${OFFICIAL_PREFIX}${t.id}`, label: `Official — ${t.name}` })), ...TEMPLATES.map((t) => ({ value: t.key, label: t.label })), ...templates.map((t) => ({ value: t.id, label: `My template — ${t.name}` }))]} />
              <SimpleSelect id="bulk-size" label="Card size" value={size} onChange={(v) => setSize(v as SizeKey)} options={CARD_SIZES.filter((c) => c.key !== "custom" && c.group === "Cards").map((c) => ({ value: c.key, label: c.label }))} />
              <SimpleSelect id="bulk-orientation" label="Orientation" value={orientation} onChange={(v) => setOrientation(v as Orientation)} options={[{ value: "landscape", label: "Landscape" }, { value: "portrait", label: "Portrait" }]} />
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">Double-sided <Switch className="shrink-0" checked={doubleSided} onCheckedChange={setDoubleSided} /></label>
              <div className="grid gap-1"><Label htmlFor="bulk-copies">Copies of each card (for your printer order)</Label><Input id="bulk-copies" type="number" min={1} max={10000} value={copies} onChange={(e) => setCopies(e.target.value)} /></div>
            </div>
          </SectionCard>

          <SectionCard title="3. Check & download">
            <dl className="grid grid-cols-2 gap-1 text-sm" data-testid="bulk-summary">
              <dt className="text-muted-foreground">Card designs</dt><dd>{summary.designs}</dd>
              <dt className="text-muted-foreground">PDF pages</dt><dd>{summary.pages}</dd>
              <dt className="text-muted-foreground">Cards to print</dt><dd>{summary.printQuantity}</dd>
              <dt className="text-muted-foreground">Size</dt><dd>{dim.w} × {dim.h} mm</dd>
            </dl>
            {duplicates.length > 0 && (
              <div className="alert-clear-warning mt-3 rounded-lg p-2.5 text-xs">
                <p className="flex gap-2"><AlertTriangle className="size-4 shrink-0" /> {duplicates.length} selected QR {duplicates.length === 1 ? "has" : "have"} the same link as another: {duplicates.map((d) => d.label).join(", ")}.</p>
                <label className="mt-1.5 flex items-center gap-2"><Switch className="shrink-0" checked={skipDupes} onCheckedChange={setSkipDupes} /> Skip duplicates</label>
              </div>
            )}
            {alreadySaved.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{alreadySaved.length} of these already have a saved card; “Save designs” skips them.</p>}
            <div className="mt-3 grid gap-2">
              <SimpleSelect id="bulk-format" label="File type" value={format} onChange={(v) => setFormat(v as ExportFormat)} options={EXPORT_FORMATS.map((f) => ({ value: f.key, label: f.key.startsWith("pdf") ? `${f.label} (one file)` : `${f.label} (ZIP)` }))} />
              <Button variant="hero" disabled={!finalList.length || !!progress} onClick={download}>{progress ? <Loader2 className="animate-spin" /> : <Download />} Download {finalList.length} cards</Button>
              <Button variant="glass" disabled={!finalList.length || !!progress} onClick={saveAll}><Save /> Save designs</Button>
              {progress && <p className="text-xs text-muted-foreground" aria-live="polite">{progress}</p>}
            </div>
          </SectionCard>
        </div>
      </div>

      {previewSource && (
        <SectionCard title="Preview" description="Each card's own QR and names. Pick a card to preview it.">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Eye className="size-4 text-muted-foreground" />
            <SimpleSelect id="bulk-preview" value={previewSource.key} onChange={setPreview} options={finalList.map((s) => ({ value: s.key, label: s.label }))} className="min-w-64" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <CardThumb design={design} w={dim.w} h={dim.h} data={cardDataFor(business, previewSource, platformLine, { design, qrUrl: previewSource.url })} urls={{ primary: previewSource.url }} label="Bulk front preview" />
            {doubleSided && <CardThumb design={design} w={dim.w} h={dim.h} side="back" data={cardDataFor(business, previewSource, platformLine, { design, qrUrl: previewSource.url })} urls={{ primary: previewSource.url }} label="Bulk back preview" />}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
