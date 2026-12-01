import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, CheckCircle2, Copy, Download, Eye, EyeOff, Image as ImageIcon, Loader2, Lock, Nfc, QrCode,
  Redo2, RefreshCw, RotateCw, Save, ScanLine, Shapes, Sparkles, Trash2, Type, Undo2, Unlock, Wand2, RectangleHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { SimpleSelect } from "@/components/manage/shared";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { friendlyDbError } from "@/lib/db-errors";
import {
  type CardDesign, type CardElement, type CardSide, type FontKey, type SizeKey, type TextRole, CARD_SIZES, FONTS, NFC_CHIPS, TEXT_ROLES, TOKENS,
  cardDimensions, customSizeProblem, keepInside, linkProblem, newId, ndefUriBytes, outsideSafeArea, qrPrintProblems, rescaleDesign, smallestChip, textContrastIssues, textRole, withTextMeta,
} from "@/lib/print-card/model";
import { OFFICIAL_PREFIX, type OfficialTemplate, designFromOfficial, hasNewerVersion } from "@/lib/print-card/official";
import { ColorField, TextColorsPanel } from "./TextColors";
import { TEMPLATES, type TemplateKey, buildTemplate, placePlatformLine } from "@/lib/print-card/templates";
import { type QrSource, categoryLabel } from "@/lib/print-card/sources";
import { type ResolvedImage } from "@/lib/print-card/svg";
import { EXPORT_FORMATS, type ExportFormat, type PrintCard, type ScanResult, buildExport, downloadBlob, fileToDataUrl, resolveCardImages, verifyCardQrs } from "@/lib/print-card/export";
import { CardCanvas } from "./CardCanvas";
import { CUSTOM_KEY, SourcePicker } from "./SourcePicker";
import { type DesignRow, type EditorState, cardDataFor, isDesign, nfcLink, rowFromState } from "./card-data";
import { NfcGuide } from "./NfcGuide";

type Props = {
  business: Tables<"businesses">;
  sources: QrSource[];
  templates: DesignRow[];
  initial: EditorState;
  onClose: () => void;
  /** Published official templates this business may use. */
  official?: OfficialTemplate[];
  /** Master Admin template editing: saves through this instead of the business's saved cards. */
  saveOverride?: (s: EditorState) => Promise<boolean>;
  headerExtra?: ReactNode;
};

export function CardEditor({ business, sources, templates, initial, onClose, official = [], saveOverride, headerExtra }: Props) {
  const qc = useQueryClient();
  const platformLine = platformQrLine(useBrand().settings);
  const [s, setS] = useState<EditorState>(initial);
  const [past, setPast] = useState<CardDesign[]>([]);
  const [future, setFuture] = useState<CardDesign[]>([]);
  const [side, setSide] = useState<"front" | "back">("front");
  const [selected, setSelected] = useState<string | null>(null);
  const [guides, setGuides] = useState(true);
  const [rounded, setRounded] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [actual, setActual] = useState(false);
  const [rotate, setRotate] = useState(0);
  const [images, setImages] = useState<Record<string, ResolvedImage>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [cmyk, setCmyk] = useState(false);
  const [scan, setScan] = useState<ScanResult[] | null>(null);
  const [customW, setCustomW] = useState(String(initial.w));
  const [customH, setCustomH] = useState(String(initial.h));

  const source = s.source;
  const data = useMemo(() => cardDataFor(business, source, platformLine, { design: s.design, qrUrl: s.qrUrl }), [business, source, platformLine, s.design, s.qrUrl]);
  const urls = useMemo(() => ({ primary: s.qrUrl, ...(s.design.secondaryUrl ? { secondary: s.design.secondaryUrl } : {}) }), [s.qrUrl, s.design.secondaryUrl]);
  const card: PrintCard = useMemo(() => ({ name: s.name, design: s.design, w: s.w, h: s.h, doubleSided: s.doubleSided, data, urls }), [s, data, urls]);
  const sideData: CardSide = side === "front" ? s.design.front : s.design.back;
  const sel = sideData.elements.find((e) => e.id === selected) ?? null;
  const liveSource = source ? sources.find((x) => x.key === source.key) : null;
  const linkChanged = !!liveSource && liveSource.url !== s.qrUrl;

  useEffect(() => {
    let alive = true;
    void resolveCardImages(card).then((r) => alive && setImages(r));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.design, data.logoUrl]);

  useEffect(() => setScan(null), [s.design, s.qrUrl, s.w, s.h]);

  // ---------- history ----------
  function setDesign(next: CardDesign, commit = true) {
    setS((cur) => {
      if (commit) {
        setPast((p) => [...p.slice(-49), cur.design]);
        setFuture([]);
      }
      return { ...cur, design: next };
    });
  }
  function undo() {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [s.design, ...f]);
    setS((cur) => ({ ...cur, design: prev }));
  }
  function redo() {
    const next = future[0];
    if (!next) return;
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, s.design]);
    setS((cur) => ({ ...cur, design: next }));
  }
  const [dragBase, setDragBase] = useState<CardDesign | null>(null);
  function patchSide(fn: (sd: CardSide) => CardSide, commit = true) {
    const next = { ...s.design, [side]: fn(sideData) } as CardDesign;
    setDesign(next, commit);
  }
  function updateEl(el: CardElement, commit = true) {
    patchSide((sd) => ({ ...sd, elements: sd.elements.map((e) => (e.id === el.id ? el : e)) }), commit);
  }
  function onCanvasChange(el: CardElement, commit: boolean) {
    if (!commit) {
      if (!dragBase) setDragBase(s.design);
      setS((cur) => ({ ...cur, design: { ...cur.design, [side]: { ...sideData, elements: sideData.elements.map((e) => (e.id === el.id ? el : e)) } } as CardDesign }));
      return;
    }
    if (dragBase) {
      setPast((p) => [...p.slice(-49), dragBase]);
      setFuture([]);
      setDragBase(null);
    }
  }
  function fit(el: CardElement) {
    return keepInside(el, s.w, s.h, s.design.safeMm, s.design.bleedMm);
  }

  // ---------- card settings ----------
  function chooseSource(key: string) {
    if (key === CUSTOM_KEY) {
      setS((c) => ({ ...c, source: { key: CUSTOM_KEY, category: "custom", label: "Custom URL", url: "", staffName: "", department: "", actionText: "SCAN OR TAP" }, qrUrl: "" }));
      return;
    }
    const x = sources.find((o) => o.key === key);
    if (!x) return;
    setS((c) => ({ ...c, source: { key: x.key, category: x.category, label: x.label, url: x.url, staffName: x.staffName, department: x.department, actionText: x.actionText }, qrUrl: x.url, name: c.id ? c.name : `${x.label}`.slice(0, 120) }));
  }
  function resize(size: SizeKey, orientation = s.orientation, custom?: { w: number; h: number }) {
    const dim = cardDimensions(size, orientation, custom ?? { w: s.w, h: s.h });
    const orientationChanged = orientation !== s.orientation;
    const design = orientationChanged && s.templateKey && TEMPLATES.some((t) => t.key === s.templateKey)
      ? buildTemplate(s.templateKey as TemplateKey, dim.w, dim.h, { doubleSided: s.doubleSided })
      : placePlatformLine(rescaleDesign(s.design, { w: s.w, h: s.h }, dim), dim.w, dim.h, s.doubleSided);
    setPast((p) => [...p, s.design]);
    setS((c) => ({ ...c, sizePreset: size, orientation, w: dim.w, h: dim.h, design }));
    setCustomW(String(dim.w));
    setCustomH(String(dim.h));
  }
  function applyTemplate(key: string) {
    const saved = templates.find((t) => t.id === key);
    const off = key.startsWith(OFFICIAL_PREFIX) ? official.find((t) => `${OFFICIAL_PREFIX}${t.id}` === key) : undefined;
    let design: CardDesign;
    if (off) design = designFromOfficial(off, s.w, s.h, s.doubleSided);
    else if (saved && isDesign(saved.design)) {
      design = withTextMeta(placePlatformLine(rescaleDesign(saved.design, { w: Number(saved.width_mm), h: Number(saved.height_mm) }, { w: s.w, h: s.h }), s.w, s.h, s.doubleSided));
    } else design = buildTemplate((TEMPLATES.some((t) => t.key === key) ? key : "minimal_white") as TemplateKey, s.w, s.h, { doubleSided: s.doubleSided });
    // Keep the business's own heading/description text when switching templates.
    if (s.design.custom) design = { ...design, custom: s.design.custom };
    setDesign(design);
    setS((c) => ({ ...c, templateKey: key, design, globalTemplateId: off ? off.id : null, globalTemplateVersion: off ? off.version : null }));
    setSelected(null);
  }
  const officialNow = s.globalTemplateId ? official.find((t) => t.id === s.globalTemplateId) : undefined;
  const newerOfficial = officialNow && hasNewerVersion(s.globalTemplateVersion, officialNow.version) ? officialNow : null;
  function setDoubleSided(v: boolean) {
    const design = placePlatformLine(s.design, s.w, s.h, v);
    setS((c) => ({ ...c, doubleSided: v, design }));
    if (!v) setSide("front");
  }

  // ---------- elements ----------
  function addElement(type: CardElement["type"], extra: Partial<CardElement> = {}) {
    const base: CardElement = {
      id: newId(), type, name: type === "text" ? "Text" : type === "qr" ? "Second QR" : type === "nfc" ? "NFC tap icon" : type === "nfc_zone" ? "NFC chip location" : type === "image" ? "Image" : "Shape",
      x: s.w / 2 - 8, y: s.h / 2 - 5, w: type === "text" ? 30 : 16, h: type === "text" ? 6 : type === "qr" || type === "nfc" || type === "nfc_zone" ? 16 : 10,
      ...(type === "text" ? { text: "Your text", size: 8, font: "sans" as const, color: "#111827", defaultColor: "#111827", role: "other" as const, align: "left" as const } : {}),
      ...(type === "qr" ? { qrSource: "secondary" as const, qrColor: "#000000", qrBg: "#ffffff" } : {}),
      ...(type === "nfc" ? { color: "#111827", w: 8, h: 8 } : {}),
      ...(type === "shape" ? { shape: "rect" as const, fill: "#e5e7eb" } : {}),
      ...extra,
    };
    const el = fit(base);
    patchSide((sd) => ({ ...sd, elements: [...sd.elements, el] }));
    setSelected(el.id);
  }
  function removeEl(id: string) {
    const el = sideData.elements.find((e) => e.id === id);
    if (!el || el.type === "platform") return;
    patchSide((sd) => ({ ...sd, elements: sd.elements.filter((e) => e.id !== id) }));
    setSelected(null);
  }
  function duplicateEl(id: string) {
    const el = sideData.elements.find((e) => e.id === id);
    if (!el || el.type === "platform") return;
    const copy = fit({ ...el, id: newId(), name: `${el.name} copy`, x: el.x + 2, y: el.y + 2 });
    patchSide((sd) => ({ ...sd, elements: [...sd.elements, copy] }));
    setSelected(copy.id);
  }
  function moveLayer(id: string, dir: -1 | 1) {
    patchSide((sd) => {
      const i = sd.elements.findIndex((e) => e.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= sd.elements.length) return sd;
      const els = [...sd.elements];
      [els[i], els[j]] = [els[j]!, els[i]!];
      return { ...sd, elements: els };
    });
  }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement | null)?.isContentEditable) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (!sel || sel.locked) return;
      const step = e.shiftKey ? 2 : 0.5;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (d) {
        e.preventDefault();
        updateEl(fit({ ...sel, x: sel.x + d[0]!, y: sel.y + d[1]! }));
      } else if ((e.key === "Delete" || e.key === "Backspace") && sel.type !== "platform") {
        e.preventDefault();
        removeEl(sel.id);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  // ---------- checks ----------
  const problems = useMemo(() => {
    const out: string[] = [];
    if (!s.qrUrl) out.push("Choose the QR code this card prints.");
    else {
      const lp = linkProblem(s.qrUrl);
      if (lp) out.push(`QR link: ${lp}`);
    }
    for (const [name, sd] of [["Front", s.design.front], ["Back", s.design.back]] as const) {
      if (name === "Back" && !s.doubleSided) continue;
      for (const el of sd.elements) {
        if (el.hidden) continue;
        if (el.type === "qr") {
          const url = el.qrSource === "secondary" ? s.design.secondaryUrl ?? "" : s.qrUrl;
          if (el.qrSource === "secondary" && !url) out.push(`${name}: "${el.name}" needs a link (Design → Second QR link).`);
          else if (url) for (const p of qrPrintProblems({ url, sizeMm: el.w, color: el.qrColor || "#000000", bg: el.qrBg || "#ffffff" })) out.push(`${name} — ${el.name}: ${p}`);
        }
        if (outsideSafeArea(el, s.w, s.h, s.design.safeMm)) out.push(`${name}: "${el.name}" is outside the safe area and may be cut off.`);
      }
    }
    if (!s.design.front.elements.some((e) => e.type === "qr" && !e.hidden && e.qrSource !== "secondary") && !s.design.back.elements.some((e) => e.type === "qr" && !e.hidden && e.qrSource !== "secondary"))
      out.push("The card has no visible QR code for the selected link.");
    if (s.nfcMode === "custom") {
      const lp = linkProblem(s.nfcUrl);
      if (lp) out.push(`NFC link: ${lp}`);
    }
    for (const i of textContrastIssues(s.design, s.w, s.h, s.doubleSided)) out.push(`${i.side === "front" ? "Front" : "Back"}: "${i.name}" text is hard to read on its background (${i.ratio}:1, needs ${i.needed}:1).`);
    return out;
  }, [s]);

  async function runScan() {
    setBusy("scan");
    try {
      const r = await verifyCardQrs(card);
      setScan(r);
      if (r.length && r.every((x) => x.ok)) toast.success("Every QR scanned and opens the right link");
      else toast.error("A QR didn't scan correctly — see the check below");
    } catch {
      toast.error("Couldn't run the scan check in this browser");
    } finally {
      setBusy(null);
    }
  }

  async function doExport() {
    if (!s.qrUrl) {
      toast.error("Choose the QR code first");
      return;
    }
    setBusy("export");
    try {
      const { blob, filename } = await buildExport([card], format, { cmyk, bleed: false });
      downloadBlob(blob, filename);
      toast.success("Print file downloaded");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the file");
    } finally {
      setBusy(null);
    }
  }

  // ---------- save ----------
  async function save(kind: "card" | "template", asCopy = false) {
    if (saveOverride) {
      setBusy("card");
      try {
        await saveOverride(s);
      } finally {
        setBusy(null);
      }
      return;
    }
    if (kind === "card" && !s.qrUrl) {
      toast.error("Choose the QR code before saving");
      return;
    }
    if (s.nfcMode === "custom" && linkProblem(s.nfcUrl)) {
      toast.error(linkProblem(s.nfcUrl)!);
      return;
    }
    setBusy(kind);
    const row = rowFromState(kind === "template" ? { ...s, name: `${s.name || "My template"}`.slice(0, 120) } : s, business.id, kind);
    const res = kind === "card" && s.id && !asCopy
      ? await supabase.from("print_card_designs").update(row).eq("id", s.id).select("id").single()
      : await supabase.from("print_card_designs").insert(kind === "card" && asCopy ? { ...row, name: `${row.name} (copy)`.slice(0, 120) } : row).select("id").single();
    setBusy(null);
    if (res.error) {
      toast.error(friendlyDbError(res.error));
      return;
    }
    void qc.invalidateQueries({ queryKey: ["print-cards", business.id] });
    if (kind === "card" && !asCopy) setS((c) => ({ ...c, id: res.data.id }));
    toast.success(kind === "template" ? "Saved to My templates" : asCopy ? "Copy saved" : "Card saved");
  }

  const templateOptions = [
    ...official.map((t) => ({ value: `${OFFICIAL_PREFIX}${t.id}`, label: `Official — ${t.name}${t.featured ? " ★" : ""}` })),
    ...TEMPLATES.map((t) => ({ value: t.key, label: t.label })),
    ...templates.map((t) => ({ value: t.id, label: `My template — ${t.name}` })),
    ...(s.templateKey?.startsWith(OFFICIAL_PREFIX) && !official.some((t) => `${OFFICIAL_PREFIX}${t.id}` === s.templateKey) ? [{ value: s.templateKey, label: "Official template (no longer offered)" }] : []),
  ];
  const nfcUrl = nfcLink(s);

  return (
    <div className="space-y-4">
      <div className="glass flex flex-wrap items-center gap-2 rounded-2xl p-3">
        <Button variant="ghost" size="sm" onClick={onClose}><ArrowLeft /> All cards</Button>
        <Input className="min-w-0 max-w-xs flex-1" aria-label="Card name" value={s.name} maxLength={120} onChange={(e) => setS((c) => ({ ...c, name: e.target.value }))} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="glass" onClick={undo} disabled={!past.length} aria-label="Undo"><Undo2 /></Button>
          <Button size="sm" variant="glass" onClick={redo} disabled={!future.length} aria-label="Redo"><Redo2 /></Button>
          {headerExtra}
          {!saveOverride && <Button size="sm" variant="glass" disabled={!!busy} onClick={() => save("template")}>{busy === "template" ? <Loader2 className="animate-spin" /> : <Wand2 />} Save as template</Button>}
          {!saveOverride && s.id && <Button size="sm" variant="glass" disabled={!!busy} onClick={() => save("card", true)}><Copy /> Duplicate</Button>}
          <Button size="sm" variant="hero" disabled={!!busy} onClick={() => save("card")}>{busy === "card" ? <Loader2 className="animate-spin" /> : <Save />} {saveOverride ? "Save template" : "Save card"}</Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <Tabs defaultValue="card" className="min-w-0">
          <TabsList className="grid w-full grid-cols-5">
            <TabsTrigger value="card">Card</TabsTrigger>
            <TabsTrigger value="design">Design</TabsTrigger>
            <TabsTrigger value="colours">Colours</TabsTrigger>
            <TabsTrigger value="nfc">NFC</TabsTrigger>
            <TabsTrigger value="export">Export</TabsTrigger>
          </TabsList>

          <TabsContent value="card" className="glass space-y-4 rounded-2xl p-4">
            <SourcePicker sources={sources} value={source?.key ?? ""} onChange={chooseSource} />
            {source?.key === CUSTOM_KEY ? (
              <div className="grid gap-1.5">
                <Label htmlFor="custom-url">Custom link</Label>
                <Input id="custom-url" placeholder="https://" value={s.qrUrl} onChange={(e) => setS((c) => ({ ...c, qrUrl: e.target.value.trim(), source: c.source ? { ...c.source, url: e.target.value.trim() } : c.source }))} />
                {s.qrUrl && linkProblem(s.qrUrl) && <p className="text-xs text-destructive">{linkProblem(s.qrUrl)}</p>}
              </div>
            ) : source ? (
              <div className="rounded-xl border border-border p-3 text-xs">
                <p className="font-medium">{categoryLabel(source.category)}</p>
                <p className="mt-1 break-all text-muted-foreground" data-testid="card-qr-link">{s.qrUrl}</p>
                {source.staffName && <p className="mt-1">Staff: {source.staffName}{source.department ? ` · ${source.department}` : ""}</p>}
                {linkChanged && (
                  <div className="mt-2 flex items-start gap-2 rounded-lg bg-amber-500/10 p-2 text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <div>
                      <p>This QR's link has changed since the card was saved.</p>
                      <Button size="sm" variant="link" className="h-auto p-0" onClick={() => setS((c) => ({ ...c, qrUrl: liveSource!.url, source: { ...c.source!, url: liveSource!.url } }))}>Use the current link</Button>
                    </div>
                  </div>
                )}
                {source && !liveSource && source.key !== CUSTOM_KEY && <p className="mt-2 text-amber-700 dark:text-amber-300">This QR is no longer active in your account. The card keeps its saved link.</p>}
              </div>
            ) : null}

            <SimpleSelect id="card-size" label="Card size" value={s.sizePreset} onChange={(v) => resize(v as SizeKey)} options={CARD_SIZES.map((c) => ({ value: c.key, label: c.key === "custom" ? c.label : `${c.label}` }))} />
            {s.sizePreset === "custom" && (
              <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <div className="grid gap-1"><Label htmlFor="cw">Width (mm)</Label><Input id="cw" type="number" step="0.1" value={customW} onChange={(e) => setCustomW(e.target.value)} /></div>
                <div className="grid gap-1"><Label htmlFor="ch">Height (mm)</Label><Input id="ch" type="number" step="0.1" value={customH} onChange={(e) => setCustomH(e.target.value)} /></div>
                <Button variant="glass" onClick={() => {
                  const w = Number(customW); const h = Number(customH);
                  const p = customSizeProblem(w, h);
                  if (p) { toast.error(p); return; }
                  resize("custom", w >= h ? "landscape" : "portrait", { w, h });
                }}>Apply</Button>
              </div>
            )}
            <p className="text-xs text-muted-foreground" data-testid="card-dimensions">Final size: {s.w} × {s.h} mm (bleed {s.design.bleedMm} mm, safe margin {s.design.safeMm} mm)</p>
            <SimpleSelect id="card-orientation" label="Orientation" value={s.orientation} onChange={(v) => resize(s.sizePreset, v as "landscape" | "portrait")} options={[{ value: "landscape", label: "Landscape" }, { value: "portrait", label: "Portrait" }]} />
            <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">Double-sided (front + back) <Switch checked={s.doubleSided} onCheckedChange={setDoubleSided} /></label>
            <SimpleSelect id="card-template" label="Template" value={s.templateKey ?? ""} onChange={applyTemplate} options={templateOptions} />
            <Button variant="glass" size="sm" className="w-full" disabled={!s.templateKey} onClick={() => s.templateKey && applyTemplate(s.templateKey)}><RefreshCw /> Reset to template (keeps the QR link)</Button>
            {s.globalTemplateId && (
              <div className="rounded-xl border border-border p-3 text-xs" data-testid="official-origin">
                <p className="flex items-center gap-1.5 font-medium"><Sparkles className="size-3.5" /> Based on an official template{s.globalTemplateVersion ? ` (version ${s.globalTemplateVersion})` : ""}</p>
                <p className="mt-1 text-muted-foreground">This is your own copy. Changes here never change the official template, and official updates never change your copy unless you apply them.</p>
                {newerOfficial && (
                  <Button size="sm" variant="link" className="mt-1 h-auto p-0 text-left" onClick={() => applyTemplate(`${OFFICIAL_PREFIX}${newerOfficial.id}`)}>
                    Version {newerOfficial.version} is available — apply it (replaces this card's design, keeps the QR link)
                  </Button>
                )}
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="custom-heading">Custom heading <span className="text-muted-foreground">(fills {"{{custom_heading}}"})</span></Label>
              <Input id="custom-heading" maxLength={80} value={s.design.custom?.heading ?? ""} onChange={(e) => setDesign({ ...s.design, custom: { ...s.design.custom, heading: e.target.value } }, false)} onBlur={() => setDesign({ ...s.design })} />
              <Label htmlFor="custom-description">Custom description <span className="text-muted-foreground">(fills {"{{custom_description}}"})</span></Label>
              <Textarea id="custom-description" rows={2} maxLength={240} value={s.design.custom?.description ?? ""} onChange={(e) => setDesign({ ...s.design, custom: { ...s.design.custom, description: e.target.value } }, false)} onBlur={() => setDesign({ ...s.design })} />
            </div>
          </TabsContent>

          <TabsContent value="colours" className="glass space-y-4 rounded-2xl p-4">
            <TextColorsPanel design={s.design} doubleSided={s.doubleSided} w={s.w} h={s.h} onChange={(d) => setDesign(d)} />
          </TabsContent>

          <TabsContent value="design" className="glass space-y-4 rounded-2xl p-4">
            <div>
              <p className="mb-2 text-sm font-medium">Add to {side}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="glass" onClick={() => addElement("text")}><Type /> Text</Button>
                <Button size="sm" variant="glass" onClick={() => addElement("text", { name: "Button", role: "button", text: "{{action}}", bgColor: "#1d4ed8", color: "#ffffff", defaultColor: "#ffffff", align: "center", bold: true, radius: 1.5, size: 7, w: 34, h: 7 })}><RectangleHorizontal /> Button</Button>
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent">
                  <ImageIcon className="size-4" /> Image
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = "";
                    if (!f) return;
                    if (f.size > 8_000_000) { toast.error("Use an image under 8 MB"); return; }
                    try { addElement("image", { src: await fileToDataUrl(f) }); } catch { toast.error("Couldn't read that image"); }
                  }} />
                </label>
                <Button size="sm" variant="glass" onClick={() => addElement("image", { src: "{{logo}}", name: "Logo" })} disabled={!business.logo_url}><ImageIcon /> Logo</Button>
                <Button size="sm" variant="glass" onClick={() => addElement("shape")}><Shapes /> Shape</Button>
                <Button size="sm" variant="glass" onClick={() => addElement("nfc")}><Nfc /> NFC icon</Button>
                <Button size="sm" variant="glass" onClick={() => addElement("nfc_zone")}>Chip location</Button>
                <Button size="sm" variant="glass" onClick={() => addElement("qr", { qrSource: "primary", name: "QR code" })}><QrCode /> QR</Button>
                <Button size="sm" variant="glass" onClick={() => addElement("qr")}><QrCode /> Second QR</Button>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="second-qr">Second QR link (optional, e.g. website)</Label>
              <Input id="second-qr" placeholder="https://" value={s.design.secondaryUrl ?? ""} onChange={(e) => setDesign({ ...s.design, secondaryUrl: e.target.value.trim() }, false)} onBlur={() => setDesign({ ...s.design })} />
              {s.design.secondaryUrl && linkProblem(s.design.secondaryUrl) && <p className="text-xs text-destructive">{linkProblem(s.design.secondaryUrl)}</p>}
            </div>
            <BackgroundEditor side={sideData} onChange={(bg) => patchSide((sd) => ({ ...sd, background: bg }))} />
            <div>
              <p className="mb-2 text-sm font-medium">Layers ({side})</p>
              <ul className="max-h-64 space-y-1 overflow-auto">
                {[...sideData.elements].reverse().map((el) => (
                  <li key={el.id} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 rounded-lg border px-2 py-1 text-sm ${selected === el.id ? "border-primary" : "border-border"}`}>
                    <button type="button" className="min-w-0 truncate text-left" onClick={() => setSelected(el.id)}>{el.name}</button>
                    <span className="flex shrink-0 gap-0.5">
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Bring ${el.name} forward`} onClick={() => moveLayer(el.id, 1)}><ArrowUp /></Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Send ${el.name} back`} onClick={() => moveLayer(el.id, -1)}><ArrowDown /></Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={el.hidden ? `Show ${el.name}` : `Hide ${el.name}`} disabled={el.type === "platform"} onClick={() => updateEl({ ...el, hidden: !el.hidden })}>{el.hidden ? <EyeOff /> : <Eye />}</Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={el.locked ? `Unlock ${el.name}` : `Lock ${el.name}`} onClick={() => updateEl({ ...el, locked: !el.locked })}>{el.locked ? <Lock /> : <Unlock />}</Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {sel && (
              <ElementEditor el={sel} canDelete={sel.type !== "platform"} onChange={(el, commit) => updateEl(el.type === "shape" && el.bleed ? keepInside(el, s.w, s.h, s.design.safeMm, s.design.bleedMm) : fit(el), commit)} onDelete={() => removeEl(sel.id)} onDuplicate={() => duplicateEl(sel.id)} hasLogo={!!business.logo_url} />
            )}
          </TabsContent>

          <TabsContent value="nfc" className="glass space-y-4 rounded-2xl p-4">
            <SimpleSelect id="nfc-mode" label="NFC chip link" value={s.nfcMode} onChange={(v) => setS((c) => ({ ...c, nfcMode: v as EditorState["nfcMode"] }))} options={[
              { value: "same", label: "Same as the QR code" },
              { value: "custom", label: "A different approved link" },
              { value: "none", label: "No NFC chip on this card" },
            ]} />
            {s.nfcMode === "custom" && (
              <div className="grid gap-1.5">
                <Label htmlFor="nfc-url">NFC link</Label>
                <Input id="nfc-url" placeholder="https://" value={s.nfcUrl} onChange={(e) => setS((c) => ({ ...c, nfcUrl: e.target.value.trim() }))} />
                {s.nfcUrl && linkProblem(s.nfcUrl) && <p className="text-xs text-destructive">{linkProblem(s.nfcUrl)}</p>}
              </div>
            )}
            {s.nfcMode !== "none" && nfcUrl && !linkProblem(nfcUrl) && (
              <div className="rounded-xl border border-border p-3 text-xs">
                <p className="font-medium">Link to write on the chip</p>
                <p className="mt-1 break-all font-mono" data-testid="nfc-link">{nfcUrl}</p>
                <p className="mt-2 text-muted-foreground">Needs {ndefUriBytes(nfcUrl)} bytes · fits {smallestChip(nfcUrl) ?? "no standard chip — use a shorter link"}{smallestChip(nfcUrl) ? ` or larger (${NFC_CHIPS.map((c) => c.key).join(", ")})` : ""}.</p>
              </div>
            )}
            <NfcGuide url={nfcUrl} />
          </TabsContent>

          <TabsContent value="export" className="glass space-y-4 rounded-2xl p-4">
            <SimpleSelect id="export-format" label="File type" value={format} onChange={(v) => setFormat(v as ExportFormat)} options={EXPORT_FORMATS.map((f) => ({ value: f.key, label: f.label }))} />
            <p className="text-xs text-muted-foreground">{EXPORT_FORMATS.find((f) => f.key === format)?.hint}</p>
            {(format === "pdf" || format === "pdf_bleed") && (
              <label className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">CMYK colours (for offset printers) <Switch checked={cmyk} onCheckedChange={setCmyk} /></label>
            )}
            <Button variant="glass" className="w-full" disabled={!!busy || !s.qrUrl} onClick={runScan}>{busy === "scan" ? <Loader2 className="animate-spin" /> : <ScanLine />} Check QR scan</Button>
            <Button variant="hero" className="w-full" disabled={!!busy || !s.qrUrl} onClick={doExport}>{busy === "export" ? <Loader2 className="animate-spin" /> : <Download />} Download print file</Button>
            <p className="text-xs text-muted-foreground">The preview shows guides and rounded corners; the print file is the exact {s.w} × {s.h} mm artwork{s.doubleSided ? ", front then back" : ""}, without guides.</p>
          </TabsContent>
        </Tabs>

        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border p-0.5">
              <Button size="sm" variant={side === "front" ? "secondary" : "ghost"} onClick={() => { setSide("front"); setSelected(null); }}>Front</Button>
              <Button size="sm" variant={side === "back" ? "secondary" : "ghost"} disabled={!s.doubleSided} onClick={() => { setSide("back"); setSelected(null); }}>Back</Button>
            </div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={guides} onCheckedChange={setGuides} aria-label="Show bleed and safe guides" /> Guides</label>
            {!guides && <label className="flex items-center gap-2 text-sm"><Switch checked={rounded} onCheckedChange={setRounded} aria-label="Rounded corners" /> Rounded corners</label>}
            <div className="ml-auto flex items-center gap-1">
              <Button size="sm" variant="ghost" onClick={() => { setActual(false); setZoom((z) => Math.max(0.5, z - 0.25)); }} aria-label="Zoom out">−</Button>
              <span className="w-12 text-center text-xs">{actual ? "1:1" : `${Math.round(zoom * 100)}%`}</span>
              <Button size="sm" variant="ghost" onClick={() => { setActual(false); setZoom((z) => Math.min(3, z + 0.25)); }} aria-label="Zoom in">+</Button>
              <Button size="sm" variant={actual ? "secondary" : "ghost"} onClick={() => setActual((a) => !a)}>Actual size</Button>
              <Button size="sm" variant="ghost" aria-label="Rotate preview" onClick={() => setRotate((r) => (r + 90) % 360)}><RotateCw /></Button>
            </div>
          </div>
          <CardCanvas design={s.design} side={side} w={s.w} h={s.h} data={data} urls={urls} images={images} guides={guides} rounded={rounded} zoom={zoom} actualSize={actual} rotate={rotate} selectedId={selected} editable onSelect={setSelected} onChange={onCanvasChange} />
          <p className="text-xs text-muted-foreground">
            {guides ? "Design preview: red = card edge (trim), green dashes = safe area, outside the red line = bleed. Blue circle = NFC chip location (not printed)." : "Print preview: how the finished card looks."} {rotate ? "Rotate back to 0° to edit." : "Drag to move, use the corner to resize, arrow keys to nudge."}
          </p>
          {s.doubleSided && (
            <div className="grid gap-2 sm:grid-cols-2">
              {(["front", "back"] as const).map((sk) => (
                <button key={sk} type="button" className="rounded-xl text-left" onClick={() => setSide(sk)}>
                  <p className="mb-1 text-xs text-muted-foreground">{sk === "front" ? "Front" : "Back"} preview</p>
                  <CardCanvas design={s.design} side={sk} w={s.w} h={s.h} data={data} urls={urls} images={images} guides={false} rounded zoom={1} actualSize={false} rotate={0} label={`${sk} print preview`} />
                </button>
              ))}
            </div>
          )}
          <div className="glass rounded-2xl p-4 text-sm" aria-live="polite">
            <p className="mb-2 font-medium">Print checks</p>
            {problems.length ? (
              <ul className="space-y-1">{problems.map((p) => <li key={p} className="flex gap-2 text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{p}</li>)}</ul>
            ) : (
              <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="size-4" /> Size, safe area and QR readability look good.</p>
            )}
            {scan && (
              <ul className="mt-3 space-y-1" data-testid="scan-results">
                {scan.map((r) => (
                  <li key={`${r.side}-${r.element}`} className={`flex gap-2 ${r.ok ? "text-emerald-700 dark:text-emerald-300" : "text-destructive"}`}>
                    {r.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
                    <span className="min-w-0 break-all">{r.side === "front" ? "Front" : "Back"} — {r.element}: {r.ok ? `scans and opens ${r.decoded}` : r.decoded ? `opens ${r.decoded}, expected ${r.expected}` : "could not be read — make it bigger or increase contrast"}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function BackgroundEditor({ side, onChange }: { side: CardSide; onChange: (bg: CardSide["background"]) => void }) {
  const bg = side.background;
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">Background</p>
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
        <SimpleSelect id="bg-type" value={bg.type === "gradient" ? `gradient-${bg.direction ?? "horizontal"}` : "solid"} onChange={(v) => onChange(v === "solid" ? { type: "solid", color: bg.color } : { type: "gradient", color: bg.color, color2: bg.color2 ?? "#ffffff", direction: v === "gradient-vertical" ? "vertical" : "horizontal" })} options={[
          { value: "solid", label: "Solid colour" }, { value: "gradient-horizontal", label: "Gradient →" }, { value: "gradient-vertical", label: "Gradient ↓" },
        ]} />
        <Input type="color" className="h-9 w-12 p-1" aria-label="Background colour" value={bg.color} onChange={(e) => onChange({ ...bg, color: e.target.value })} />
        {bg.type === "gradient" && <Input type="color" className="h-9 w-12 p-1" aria-label="Second background colour" value={bg.color2 ?? "#ffffff"} onChange={(e) => onChange({ ...bg, color2: e.target.value })} />}
      </div>
    </div>
  );
}

function Num({ label, value, onChange, step = 0.5 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <div className="grid gap-1">
      <Label className="text-xs">{label}</Label>
      <Input type="number" step={step} value={Math.round(value * 10) / 10} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); }} />
    </div>
  );
}

function ElementEditor({ el, onChange, onDelete, onDuplicate, canDelete, hasLogo }: { el: CardElement; onChange: (el: CardElement, commit?: boolean) => void; onDelete: () => void; onDuplicate: () => void; canDelete: boolean; hasLogo: boolean }) {
  const set = (patch: Partial<CardElement>, commit = true) => onChange({ ...el, ...patch }, commit);
  return (
    <div className="space-y-3 rounded-xl border border-primary/40 p-3" data-testid="element-editor">
      <div className="flex items-center gap-2">
        <Input aria-label="Element name" value={el.name} maxLength={40} onChange={(e) => set({ name: e.target.value }, false)} />
        <Button size="icon" variant="ghost" aria-label="Duplicate element" disabled={!canDelete} onClick={onDuplicate}><Copy /></Button>
        <Button size="icon" variant="ghost" aria-label="Delete element" disabled={!canDelete} onClick={onDelete}><Trash2 /></Button>
      </div>
      {el.type === "platform" && <p className="text-xs text-muted-foreground">Required platform line on printed QR cards. You can move it, but not hide or delete it.</p>}
      <div className="grid grid-cols-4 gap-2">
        <Num label="X mm" value={el.x} onChange={(v) => set({ x: v })} />
        <Num label="Y mm" value={el.y} onChange={(v) => set({ y: v })} />
        <Num label="W mm" value={el.w} onChange={(v) => set(el.type === "qr" || el.type === "nfc" || el.type === "nfc_zone" ? { w: v, h: v } : { w: v })} />
        <Num label="H mm" value={el.h} onChange={(v) => set(el.type === "qr" || el.type === "nfc" || el.type === "nfc_zone" ? { w: v, h: v } : { h: v })} />
      </div>
      {el.type === "text" && (
        <>
          <Textarea aria-label="Text" rows={3} value={el.text ?? ""} onChange={(e) => set({ text: e.target.value }, false)} onBlur={() => set({})} />
          <SimpleSelect id="text-role" label="What this text is" value={textRole(el)} onChange={(v) => set({ role: v as TextRole })} options={TEXT_ROLES.filter((r) => r.key !== "platform").map((r) => ({ value: r.key, label: r.label }))} />
          <SimpleSelect id="insert-token" label="Insert business detail" value="" onChange={(v) => set({ text: `${el.text ?? ""}${el.text ? " " : ""}${v}` })} options={TOKENS.map((t) => ({ value: t.token, label: t.label }))} />
        </>
      )}
      {(el.type === "text" || el.type === "platform") && (
        <div className="grid grid-cols-2 gap-2">
          <SimpleSelect id="font" label="Font" value={el.font ?? "sans"} onChange={(v) => set({ font: v as FontKey })} options={FONTS.map((f) => ({ value: f.key, label: f.label }))} />
          <Num label="Size (pt)" step={0.5} value={el.size ?? 8} onChange={(v) => set({ size: Math.min(72, Math.max(4, v)) })} />
          <SimpleSelect id="align" label="Align" value={el.align ?? "left"} onChange={(v) => set({ align: v as "left" | "center" | "right" })} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} />
          <div className="col-span-2"><ColorField id={`el-${el.id}`} label="Text colour" value={el.color ?? "#000000"} defaultValue={el.defaultColor} onChange={(c) => set({ color: c })} /></div>
          {el.type === "text" && <label className="col-span-2 flex items-center gap-2 text-sm"><Switch checked={el.bgColor !== undefined} onCheckedChange={(v) => { if (v) set({ bgColor: "#1d4ed8", radius: el.radius ?? 1.5 }); else { const { bgColor: _bg, ...rest } = el; onChange(rest); } }} /> Button background</label>}
          {el.type === "text" && el.bgColor !== undefined && <div className="col-span-2"><ColorField id={`el-${el.id}-btn`} label="Button background" value={el.bgColor} onChange={(c) => set({ bgColor: c })} /></div>}
          {el.type === "text" && <label className="flex items-center gap-2 text-sm"><Switch checked={!!el.bold} onCheckedChange={(v) => set({ bold: v })} /> Bold</label>}
          {el.type === "text" && <label className="flex items-center gap-2 text-sm"><Switch checked={!!el.italic} onCheckedChange={(v) => set({ italic: v })} /> Italic</label>}
          {el.type === "text" && <Num label="Line spacing" step={0.05} value={el.lineHeight ?? 1.15} onChange={(v) => set({ lineHeight: Math.min(3, Math.max(0.8, v)) })} />}
        </div>
      )}
      {el.type === "qr" && (
        <div className="grid grid-cols-2 gap-2">
          <SimpleSelect id="qr-which" label="Link" value={el.qrSource ?? "primary"} onChange={(v) => set({ qrSource: v as "primary" | "secondary" })} options={[{ value: "primary", label: "Selected QR" }, { value: "secondary", label: "Second QR link" }]} />
          <div />
          <div className="grid gap-1"><Label className="text-xs">QR colour</Label><Input type="color" className="h-9 p-1" value={el.qrColor ?? "#000000"} onChange={(e) => set({ qrColor: e.target.value })} /></div>
          <div className="grid gap-1"><Label className="text-xs">Behind QR</Label><Input type="color" className="h-9 p-1" value={el.qrBg ?? "#ffffff"} onChange={(e) => set({ qrBg: e.target.value })} /></div>
          <p className="col-span-2 text-xs text-muted-foreground">The QR always keeps its 4-module quiet zone and stays square.</p>
        </div>
      )}
      {el.type === "nfc" && <div className="grid gap-1"><Label className="text-xs">Icon colour</Label><Input type="color" className="h-9 p-1" value={el.color ?? "#000000"} onChange={(e) => set({ color: e.target.value })} /></div>}
      {el.type === "image" && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="glass" disabled={!hasLogo} onClick={() => set({ src: "{{logo}}" })}>Use business logo</Button>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent">
            Replace image
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              try { set({ src: await fileToDataUrl(f) }); } catch { toast.error("Couldn't read that image"); }
            }} />
          </label>
        </div>
      )}
      {el.type === "shape" && (
        <div className="grid grid-cols-2 gap-2">
          <SimpleSelect id="shape-kind" label="Shape" value={el.shape ?? "rect"} onChange={(v) => set({ shape: v as "rect" | "ellipse" | "line" })} options={[{ value: "rect", label: "Rectangle" }, { value: "ellipse", label: "Circle / ellipse" }, { value: "line", label: "Line" }]} />
          <Num label="Corner radius" value={el.radius ?? 0} onChange={(v) => set({ radius: Math.max(0, v) })} />
          <div className="grid gap-1"><Label className="text-xs">Fill</Label><Input type="color" className="h-9 p-1" value={el.fill || "#ffffff"} onChange={(e) => set({ fill: e.target.value })} /></div>
          <div className="grid gap-1"><Label className="text-xs">Border</Label><Input type="color" className="h-9 p-1" value={el.stroke || "#000000"} onChange={(e) => set({ stroke: e.target.value, strokeWidth: el.strokeWidth ?? 0.3 })} /></div>
          <Num label="Border mm" step={0.1} value={el.strokeWidth ?? 0} onChange={(v) => set({ strokeWidth: Math.max(0, v), ...(v <= 0 ? { stroke: "" } : {}) })} />
          <label className="flex items-center gap-2 text-sm"><Switch checked={!el.fill} onCheckedChange={(v) => set({ fill: v ? "" : "#e5e7eb" })} /> No fill</label>
          <label className="col-span-2 flex items-center gap-2 text-sm"><Switch checked={!!el.bleed} onCheckedChange={(v) => set({ bleed: v })} /> Background decoration (may run to the bleed edge)</label>
        </div>
      )}
    </div>
  );
}
