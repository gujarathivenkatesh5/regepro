import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Download, Loader2, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { chunk, LIFECYCLE_LABELS, lifecycleWarnings, needsReason, needsTypedConfirm, sumPreviews, type CodePreview, type LifecycleAction } from "@/lib/smart-connect";
import { downloadCsv } from "./print";
import { errText } from "./data";

const STEP = 500;
type Skipped = { id: string; code: string; reason: string };
type Report = { done: number; skipped: Skipped[]; failedIds: string[]; failedError: string };

/**
 * Preview → confirm → run one lifecycle action on any number of codes, in steps of 500.
 * Success is shown only for what the database confirmed; skipped and failed codes are listed and exportable.
 */
export function BulkLifecycleDialog({ ids, action, onClose }: { ids: string[]; action: LifecycleAction; onClose: () => void }) {
  const qc = useQueryClient();
  const meta = LIFECYCLE_LABELS[action];
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [report, setReport] = useState<Report | null>(null);

  const preview = useQuery({
    queryKey: ["sc", "preview", action, ids],
    queryFn: async () => {
      const parts: CodePreview[] = [];
      for (const part of chunk(ids, 1000)) {
        const { data, error } = await supabase.rpc("smart_codes_preview", { _ids: part });
        if (error) throw error;
        parts.push(data as unknown as CodePreview);
      }
      return sumPreviews(parts);
    },
  });

  const confirmWord = String(ids.length);
  const typedOk = (!needsTypedConfirm(action) || typed.trim() === confirmWord) && (!needsReason(action) || reason.trim().length >= 3);

  async function run(list: string[], previous?: Report) {
    const rep: Report = { done: previous?.done ?? 0, skipped: previous?.skipped ?? [], failedIds: [], failedError: "" };
    const steps = chunk(list, STEP);
    setProgress(0);
    for (const [i, part] of steps.entries()) {
      const { data, error } = await supabase.rpc("smart_codes_bulk", { _ids: part, _action: action, _reason: reason });
      if (error) { rep.failedIds.push(...part); rep.failedError = errText(error); }
      else {
        const r = data as unknown as { done: number; skipped: Skipped[] };
        rep.done += r.done;
        rep.skipped.push(...r.skipped);
      }
      setProgress(Math.round(((i + 1) / steps.length) * 100));
    }
    setProgress(null);
    setReport(rep);
    qc.invalidateQueries({ queryKey: ["sc"] });
    if (rep.done) toast.success(`${rep.done} code${rep.done === 1 ? "" : "s"} ${meta.done}`);
    if (rep.failedIds.length) toast.error(`${rep.failedIds.length} codes failed: ${rep.failedError}`);
  }

  function exportReport() {
    if (!report) return;
    downloadCsv(`qr-${action}-results.csv`, [
      ["id", "code", "result", "reason"],
      ...report.skipped.map((s) => [s.id, s.code, "skipped", s.reason]),
      ...report.failedIds.map((id) => [id, "", "failed", report.failedError]),
    ]);
  }

  const p = preview.data;
  const warnings = p ? lifecycleWarnings(action, p) : [];
  const running = progress !== null;

  return (
    <Dialog open onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{meta.label}: {ids.length} code{ids.length === 1 ? "" : "s"}</DialogTitle>
          <DialogDescription>{meta.explain}</DialogDescription>
        </DialogHeader>

        {report ? (
          <div className="space-y-3 text-sm">
            <p><b>{report.done}</b> {meta.done} · <b>{report.skipped.length}</b> skipped · <b>{report.failedIds.length}</b> failed</p>
            {report.skipped.length > 0 && (
              <ul className="max-h-48 space-y-1 overflow-y-auto rounded-xl border p-2 text-xs">
                {report.skipped.slice(0, 200).map((s) => <li key={s.id}><span className="font-mono">{s.code}</span> — {s.reason}</li>)}
                {report.skipped.length > 200 && <li className="text-muted-foreground">…and {report.skipped.length - 200} more (see the export)</li>}
              </ul>
            )}
            {report.failedIds.length > 0 && <p className="text-destructive">Failed: {report.failedError}</p>}
          </div>
        ) : preview.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Checking the selected codes…</p>
        ) : preview.error ? (
          <p className="text-sm text-destructive">{errText(preview.error)}</p>
        ) : p ? (
          <div className="space-y-3 text-sm">
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border p-3">
              {([["Selected", p.total], ["Batches", p.batches], ["Printed", p.printed], ["Assigned", p.assigned], ["Active", p.active], ["With visits", p.with_visits], ["Linked to NFC", p.nfc_linked], ["Archived", p.archived], ["In Deleted items", p.deleted], ["Retired", p.retired]] as const).map(([k, v]) => (
                <li key={k} className="flex justify-between"><span className="text-muted-foreground">{k}</span><b>{v}</b></li>
              ))}
            </ul>
            {p.total < ids.length && <p className="text-xs text-destructive">{ids.length - p.total} selected codes no longer exist — they will be reported as skipped.</p>}
            {warnings.map((w) => <p key={w} className="flex gap-2 text-xs"><AlertTriangle className="size-4 shrink-0 text-destructive" /> {w}</p>)}
            {action !== "mark_printed" && action !== "restore" && action !== "restore_revoked" && (
              <div className="space-y-1.5"><Label htmlFor="lc-reason">Reason{needsReason(action) ? " (required)" : ""} (kept in each code's history)</Label>
                <Textarea id="lc-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
            )}
            {needsTypedConfirm(action) && (
              <div className="space-y-1.5"><Label htmlFor="lc-confirm">This can't be undone. Type <b>{confirmWord}</b> (the number of codes) to confirm</Label>
                <Input id="lc-confirm" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
            )}
          </div>
        ) : null}

        {running && <Progress value={progress} />}

        <DialogFooter>
          {report ? (
            <>
              {(report.skipped.length > 0 || report.failedIds.length > 0) && <Button variant="glass" onClick={exportReport}><Download /> Export results</Button>}
              {report.failedIds.length > 0 && <Button variant="glass" onClick={() => run(report.failedIds, { ...report, failedIds: [], failedError: "" })}><RotateCcw /> Retry failed</Button>}
              <Button variant="hero" onClick={onClose}>Done</Button>
            </>
          ) : (
            <>
              <Button variant="ghost" disabled={running} onClick={onClose}>Cancel</Button>
              <Button variant={action === "purge" || action === "retire" || action === "soft_delete" || action === "revoke" ? "destructive" : "hero"} disabled={!p || running || !typedOk} onClick={() => run(ids)}>
                {running && <Loader2 className="animate-spin" />} {meta.label}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
