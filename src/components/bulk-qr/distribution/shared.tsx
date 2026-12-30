import { Textarea } from "@/components/ui/textarea";
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getDistributionData } from "@/lib/bulk-qr/distribution.functions";
import { getBulkShareLinks } from "@/lib/bulk-qr/functions";
import { chunk, type BulkOutcome } from "@/lib/bulk-qr/distribution";
import { invitationOrigin } from "@/lib/public-origin";

export const DIST_KEY = ["bulk-distribution"] as const;
export function useDistribution() {
  const load = useServerFn(getDistributionData);
  return useQuery({ queryKey: DIST_KEY, queryFn: () => load() });
}
export function DistributionQueryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
      <span>{error instanceof Error ? error.message : "Could not load distribution records."}</span>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>Retry</Button>
    </div>
  );
}
export function useRefreshDistribution() {
  const qc = useQueryClient();
  return async () => { await Promise.all([qc.invalidateQueries({ queryKey: DIST_KEY }), qc.invalidateQueries({ queryKey: ["bulk-qr-admin"] }), qc.invalidateQueries({ queryKey: ["admin-notifications"] }), qc.invalidateQueries({ queryKey: ["revoked-records"] }), qc.invalidateQueries({ queryKey: ["revocation-history"] })]); };
}
export function useShareLinks() {
  const links = useServerFn(getBulkShareLinks);
  return async (ids: string[]) => {
    const out: { id: string; qrId: string; url: string }[] = [];
    for (const part of chunk(ids, 100)) for (const r of await links({ data: { ids: part } })) out.push({ id: r.id, qrId: r.qrId, url: `${invitationOrigin()}/activate/${r.qrId}?token=${r.token}` });
    return out;
  };
}

export const fmt = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");
export const STATE_LABEL: Record<string, string> = {
  activated: "Activated", deleted: "Deleted", revoked: "Revoked", recalled: "Recalled", suspended: "Suspended", expired: "Expired", archived: "Archived",
  paused: "Paused", failed: "Failed", opened: "Opened", shared: "Shared", pending: "Pending", unassigned: "Unassigned",
};
export function StateBadge({ state }: { state: string }) {
  const tone =
    state === "activated"
      ? "border-success/30 bg-success/10 text-success"
      : state === "opened" || state === "shared"
        ? "border-primary/30 bg-primary/10 text-primary"
        : state === "pending" || state === "paused" || state === "expired"
          ? "border-warning/30 bg-warning/10 text-warning"
          : state === "failed" || state === "revoked" || state === "recalled" || state === "deleted"
            ? "border-destructive/30 bg-destructive/10 text-destructive"
            : "border-border bg-muted/50 text-muted-foreground";
  return (
    <span
      className={`inline-flex max-w-full items-center truncate rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${tone}`}
    >
      {STATE_LABEL[state] ?? state}
    </span>
  );
}
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-card p-3.5 shadow-sm transition-colors hover:border-primary/30">
      <p className="break-words text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 break-words font-display text-2xl font-bold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 break-words text-[11px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}
export function NativeSelect({ id, label, value, onChange, children, className = "" }: { id: string; label: string; value: string; onChange: (v: string) => void; children: ReactNode; className?: string }) {
  return <div className={`min-w-0 max-w-full ${className}`}><Label htmlFor={id} className="block truncate text-xs">{label}</Label><select id={id} className="h-9 w-full min-w-0 max-w-full truncate rounded-md border border-input bg-background px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></div>;
}

/** Shows exactly what happened to each selected record after a bulk action. */
export function OutcomeDialog({ outcome, onClose, title }: { outcome: BulkOutcome | null; onClose: () => void; title: string }) {
  const problems = outcome?.results.filter((r) => r.outcome !== "processed") ?? [];
  return <Dialog open={!!outcome} onOpenChange={(o) => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Result for {outcome?.results.length ?? 0} selected record(s).</DialogDescription></DialogHeader>
      {outcome && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Stat label="Successfully processed" value={outcome.processed} /><Stat label="Failed" value={outcome.failed} /><Stat label="Skipped" value={outcome.skipped} /><Stat label="Protected" value={outcome.protected} /></div>}
      {problems.length > 0 && <ul aria-label="Records not processed" className="max-h-64 space-y-1 overflow-y-auto text-sm">{problems.map((p) => <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-border py-1"><span className="min-w-0"><span className="font-mono text-xs">{p.qrId ?? p.id}</span> — {p.reason}</span><span className="shrink-0 text-xs text-muted-foreground">{p.outcome}</span></li>)}</ul>}
      <DialogFooter><Button type="button" onClick={onClose}>Close</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function ConfirmDialog({ open, title, description, confirmLabel, danger, onConfirm, onCancel, busy, disabled, children }: { open: boolean; title: string; description: string; confirmLabel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void; busy?: boolean; disabled?: boolean; children?: ReactNode }) {
  return <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {children}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onCancel}>Cancel</Button><Button type="button" variant={danger ? "destructive" : "default"} disabled={busy || disabled} onClick={onConfirm}>{busy ? "Working…" : confirmLabel}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

/** Confirmation for sensitive actions; `needsReason` asks for a written reason (at least 3 characters) that is passed to `run`. */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; description: string; confirmLabel: string; danger?: boolean; needsReason?: boolean; run: (reason: string) => Promise<void> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const short = !!state?.needsReason && reason.trim().length < 3;
  const node = <ConfirmDialog open={!!state} title={state?.title ?? ""} description={state?.description ?? ""} confirmLabel={state?.confirmLabel ?? "Confirm"} danger={state?.danger ?? false} busy={busy} disabled={short}
    onCancel={() => { setState(null); setReason(""); }} onConfirm={() => { if (!state || short) return; setBusy(true); void state.run(reason.trim()).finally(() => { setBusy(false); setState(null); setReason(""); }); }}>
    {state?.needsReason && <div><Label htmlFor="confirm-reason">Reason (required, kept in the audit history)</Label><Textarea id="confirm-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></div>}
  </ConfirmDialog>;
  return { ask: setState, node };
}

/** What the signed-in admin may do (the server checks the same permissions on every call). */
export function can(data: { perms: string[]; master: boolean }, perm: string): boolean {
  return data.master || data.perms.includes(perm);
}
