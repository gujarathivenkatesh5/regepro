import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, CreditCard, Download, ExternalLink, Layers, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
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
import { buildTemplate } from "@/lib/print-card/templates";
import { type TeamMember, categoryLabel, loadQrSources } from "@/lib/print-card/sources";
import { buildExport, downloadBlob } from "@/lib/print-card/export";
import { type DesignRow, type EditorState, cardDataFor, isDesign, stateFromRow } from "./card-data";
import { CardEditor } from "./CardEditor";
import { CardThumb } from "./CardThumb";
import { BulkCards } from "./BulkCards";

type Mode = { kind: "list" } | { kind: "edit"; state: EditorState } | { kind: "bulk" };

export function newCardState(business: Tables<"businesses">, source: EditorState["source"]): EditorState {
  const dim = cardDimensions("cr80", "landscape");
  return {
    id: null, name: source ? source.label.slice(0, 120) : "New card", source, qrUrl: source?.url ?? "", nfcMode: "same", nfcUrl: "",
    sizePreset: "cr80", w: dim.w, h: dim.h, orientation: "landscape", doubleSided: true, templateKey: source?.category === "staff" ? "staff_review" : source?.category === "google" ? "google_review" : "nfc_smart_tap",
    design: buildTemplate(source?.category === "staff" ? "staff_review" : source?.category === "google" ? "google_review" : "nfc_smart_tap", dim.w, dim.h, { doubleSided: true }),
  };
}

export function PrintCardsTab({ business, team }: { business: Tables<"businesses">; team: TeamMember[] }) {
  const qc = useQueryClient();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(publicOrigin()), []);
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [confirmDelete, setConfirmDelete] = useState<DesignRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const platformLine = platformQrLine(useBrand().settings);

  const sources = useQuery({
    queryKey: ["print-cards", business.id, "sources", origin, team.map((t) => `${t.id}:${t.name}`).join("|")],
    enabled: !!origin,
    queryFn: () => loadQrSources(business, team, origin),
  });
  const designs = useQuery({
    queryKey: ["print-cards", business.id, "designs"],
    queryFn: () => readAllPages((f, t) => supabase.from("print_card_designs").select("*").eq("business_id", business.id).order("updated_at", { ascending: false }).order("id").range(f, t)),
  });
  const cards = useMemo(() => (designs.data ?? []).filter((d) => d.kind === "card"), [designs.data]);
  const templates = useMemo(() => (designs.data ?? []).filter((d) => d.kind === "template"), [designs.data]);

  if (sources.error || designs.error) {
    return (
      <div role="alert" className="glass space-y-2 rounded-2xl p-5">
        <p className="text-destructive">Your QR codes or saved cards could not be loaded.</p>
        <Button variant="outline" onClick={() => { void sources.refetch(); void designs.refetch(); }}>Retry</Button>
      </div>
    );
  }
  if (!sources.data || !designs.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const allSources = sources.data;

  if (mode.kind === "edit") return <CardEditor key={mode.state.id ?? "new"} business={business} sources={allSources} templates={templates} initial={mode.state} onClose={() => setMode({ kind: "list" })} />;
  if (mode.kind === "bulk") return <BulkCards business={business} sources={allSources} templates={templates} existing={cards} onClose={() => setMode({ kind: "list" })} />;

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
      const { blob, filename } = await buildExport([{ name: st.name, design: st.design, w: st.w, h: st.h, doubleSided: st.doubleSided, data: cardDataFor(business, st.source, platformLine), urls: { primary: st.qrUrl, ...(st.design.secondaryUrl ? { secondary: st.design.secondaryUrl } : {}) } }], "pdf", { cmyk: false, bleed: false });
      downloadBlob(blob, filename);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the PDF");
    } finally {
      setBusy(null);
    }
  }

  const reviewSource = allSources.find((x) => x.key === "page:review") ?? allSources[0] ?? null;

  return (
    <div className="space-y-5">
      <SectionCard
        title="NFC & print cards"
        description="Turn any of your existing QR codes into a print-ready card (CR80 PVC or business card) with an NFC tap area. The QR keeps its own link."
        actions={
          <>
            <Button variant="glass" onClick={() => setMode({ kind: "bulk" })}><Layers /> Bulk cards</Button>
            <Button variant="hero" onClick={() => setMode({ kind: "edit", state: newCardState(business, reviewSource) })}><Plus /> New card</Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">{allSources.length} QR codes and pages can be printed: {[...new Set(allSources.map((s) => categoryLabel(s.category)))].join(", ")}.</p>
      </SectionCard>

      <SectionCard title={`Saved cards (${cards.length})`}>
        {!cards.length ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground">
            <CreditCard className="size-8" />
            <p>No saved cards yet. Create one from any QR code.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map((row) => {
              const st = stateFromRow(row, fallback(row));
              const data = cardDataFor(business, st.source, platformLine);
              return (
                <div key={row.id} className="space-y-2 rounded-xl border border-border p-3">
                  <CardThumb design={st.design} w={st.w} h={st.h} data={data} urls={{ primary: st.qrUrl, ...(st.design.secondaryUrl ? { secondary: st.design.secondaryUrl } : {}) }} label={`${row.name} preview`} />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{row.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{st.source ? categoryLabel(st.source.category) : "QR"} · {st.w} × {st.h} mm · {st.doubleSided ? "2 sides" : "1 side"}</p>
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

      <SectionCard title={`My templates (${templates.length})`} description="Save any design as a template from the designer, then reuse it for new or bulk cards.">
        {!templates.length ? <p className="text-sm text-muted-foreground">No saved templates yet.</p> : (
          <ul className="divide-y divide-border">
            {templates.map((t) => (
              <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm">
                <span className="min-w-0 truncate">{t.name} <span className="text-muted-foreground">· {Number(t.width_mm)} × {Number(t.height_mm)} mm</span></span>
                <span className="flex shrink-0 gap-1">
                  <Button size="sm" variant="glass" onClick={() => {
                    const base = newCardState(business, reviewSource);
                    const st = stateFromRow({ ...t, source: base.source as never, qr_url: base.qrUrl, kind: "card" }, base.design);
                    setMode({ kind: "edit", state: { ...st, id: null, name: base.name, templateKey: t.id, design: isDesign(t.design) ? st.design : base.design } });
                  }}>Use</Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete template ${t.name}`} onClick={() => setConfirmDelete(t)}><Trash2 /></Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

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
