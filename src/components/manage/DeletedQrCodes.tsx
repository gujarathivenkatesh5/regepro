import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, History, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { canRestore, daysLeft, purgeEligible, recoveryEndsAt, DEFAULT_QR_RETENTION_DAYS } from "@/lib/qr-retention";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { SectionCard } from "./shared";

export function DeletedQrCodes({ businessId }: { businessId?: string }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [purgeIds, setPurgeIds] = useState<string[] | null>(null);
  const [purgeReason, setPurgeReason] = useState("");
  const [daysDraft, setDaysDraft] = useState("");
  const adminView = !businessId;
  const retention = useQuery({
    queryKey: ["review-qr-retention"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("review_qr_retention_days");
      if (error) throw error;
      return typeof data === "number" ? data : DEFAULT_QR_RETENTION_DAYS;
    },
  });
  const days = retention.data ?? DEFAULT_QR_RETENTION_DAYS;
  const saveDays = useMutation({
    mutationFn: async (n: number) => {
      const { error } = await supabase.from("review_qr_retention_settings").update({ retention_days: n }).eq("id", true);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Recovery period saved. It applies to QR codes deleted from now on."); setDaysDraft(""); void qc.invalidateQueries({ queryKey: ["review-qr-retention"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save"),
  });
  const purge = useMutation({
    mutationFn: async ({ ids, override, reason }: { ids: string[]; override: boolean; reason: string }) => {
      const { data, error } = await supabase.rpc("review_qr_purge", { _ids: ids, _reason: reason, _override: override });
      if (error) throw error;
      const result = data as { done?: number; skipped?: unknown[] } | null;
      return { done: result?.done ?? 0, requested: ids.length };
    },
    onSuccess: ({ done, requested }) => {
      if (done > 0) void qc.invalidateQueries({ queryKey: ["deleted-review-qr"] });
      setPurgeIds(null); setPurgeReason(""); setSelected(new Set());
      if (done === requested) toast.success(`${done} QR codes permanently deleted. Their QR IDs will never be reused.`);
      else toast.warning(`${done} of ${requested} permanently deleted; the rest are still in their recovery period.`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not permanently delete"),
  });
  const [archiveOpen, setArchiveOpen] = useState(!businessId);
  const query = useQuery({
    queryKey: ["deleted-review-qr", businessId ?? "all"],
    queryFn: () => readAllPages((from, to) => {
      let q = supabase.from("review_qr_codes").select("*").not("deleted_at", "is", null);
      if (businessId) q = q.eq("business_id", businessId);
      return q.order("deleted_at", { ascending: false }).order("id").range(from, to);
    }),
  });
  const history = useQuery({
    queryKey: ["deleted-review-qr-history", historyId],
    enabled: !!historyId,
    queryFn: async () => {
      if (!historyId) return [];
      const { data, error } = await supabase.rpc("review_qr_history", { _id: historyId });
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    },
  });
  const restore = useMutation({
    mutationFn: async (ids: string[]) => {
      let done = 0;
      for (let i = 0; i < ids.length; i += 500) {
        const { data, error } = await supabase.rpc("review_qr_lifecycle", { _ids: ids.slice(i, i + 500), _action: "restore", _reason: "Restored from Deleted QR Codes" });
        if (error) throw new Error(`${done} restored. ${error.message}`);
        const result = data as { done?: number; skipped?: unknown[] } | null;
        done += result?.done ?? 0;
      }
      return { done, requested: ids.length };
    },
    onSuccess: ({ done, requested }) => {
      if (done > 0) {
        if (businessId) {
          void invalidateBusinessConfig(qc, businessId, ["locations"]);
        } else {
          for (const k of ["deleted-review-qr", "qr-codes", "review-qr-panel", "main-review-qr", "locations", "review-qr-report"]) {
            void qc.invalidateQueries({ queryKey: [k] });
          }
        }
      }
      setSelected(new Set());
      if (done === requested) toast.success(`${done} QR codes restored`);
      else toast.warning(`${done} of ${requested} restored; unavailable assignments were kept deleted.`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not restore QR codes"),
  });
  const needle = search.trim().toLowerCase();
  const rows = (query.data ?? []).filter((r) => !!r.deleted_at && `${r.code} ${r.label} ${r.kind}`.toLowerCase().includes(needle));
  const now = new Date();
  const purgeRows = (query.data ?? []).filter((r) => purgeIds?.includes(r.id));
  const needsOverride = purgeRows.some((r) => r.deleted_at && !purgeEligible(r.deleted_at, r.recovery_until, now, days));
  if (businessId && !archiveOpen) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt px-4 py-3 text-sm">
        <span className="font-medium text-foreground">
          Deleted QR Codes <span className="ml-1 font-mono text-xs text-muted-foreground">({rows.length})</span>
        </span>
        <Button size="sm" variant="ghost" className="h-8 gap-1.5 text-xs" onClick={() => setArchiveOpen(true)}>
          View archive <ChevronDown className="size-3.5" />
        </Button>
      </div>
    );
  }
  return <SectionCard
    title={`Deleted QR Codes${!businessId ? " · Review links" : ""}`}
    description={`Deleted QR codes can be restored for ${days} days. After that they are permanently deleted automatically, and their QR IDs are never reused.`}
    actions={businessId ? (
      <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setArchiveOpen(false)}>
        Hide archive
      </Button>
    ) : undefined}
  >
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search deleted QR codes" className="pl-9" value={search} onChange={(e) => { setSearch(e.target.value); setSelected(new Set()); }} placeholder="Search name, QR ID or type" />
        </div>
        <Button size="sm" variant="outline" disabled={!selected.size || restore.isPending} onClick={() => restore.mutate([...selected])}><RotateCcw /> Restore selected</Button>
        <Button size="sm" variant="outline" disabled={!selected.size || purge.isPending} onClick={() => setPurgeIds([...selected])}><Trash2 /> Delete permanently</Button>
      </div>
      {adminView && <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-sm">Recovery period (days)<Input type="number" min={1} max={3650} className="w-32" value={daysDraft || String(days)} onChange={(e) => setDaysDraft(e.target.value)} /></label><Button size="sm" variant="outline" disabled={saveDays.isPending || !daysDraft || Number(daysDraft) === days} onClick={() => { const n = Math.round(Number(daysDraft)); if (!(n >= 1 && n <= 3650)) { toast.error("Enter between 1 and 3650 days"); return; } saveDays.mutate(n); }}>Save period</Button></div>}
      {query.error ? <div role="alert" className="space-y-2"><p className="text-sm text-destructive">Deleted QR codes could not be loaded.</p><Button size="sm" variant="outline" onClick={() => void query.refetch()}>Retry</Button></div> : query.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : rows.length === 0 ? <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">No deleted QR codes.</p> : (
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-secondary/35 text-xs font-medium text-muted-foreground">
              <tr>
                <th className="w-10 px-3 py-2.5"><Checkbox aria-label="Select all deleted QR codes" checked={rows.length > 0 && rows.every((r) => selected.has(r.id))} onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
                <th className="px-3 py-2.5">QR name / ID</th>
                {!businessId && <th className="px-3 py-2.5">Business</th>}
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Deleted</th>
                <th className="px-3 py-2.5">Recovery</th>
                <th className="px-3 py-2.5">Previous state</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {rows.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-muted/30">
                  <td className="px-3 py-2.5"><Checkbox aria-label={`Select deleted ${r.code}`} checked={selected.has(r.id)} onCheckedChange={(v) => setSelected((old) => { const next = new Set(old); if (v) next.add(r.id); else next.delete(r.id); return next; })} /></td>
                  <td className="px-3 py-2.5"><p className="font-medium">{r.label}</p><p className="font-mono text-[11px] text-muted-foreground">{r.code}</p></td>
                  {!businessId && <td className="px-3 py-2.5 font-mono text-xs break-all">{r.business_id}</td>}
                  <td className="px-3 py-2.5"><span className="inline-flex rounded-full border border-border/70 bg-secondary/40 px-2 py-0.5 text-[11px] font-medium capitalize">{r.kind}</span></td>
                  <td className="max-w-64 px-3 py-2.5"><p className="text-xs">{r.deleted_at ? new Date(r.deleted_at).toLocaleString() : "—"}</p><p className="truncate text-[11px] text-muted-foreground">{r.deletion_reason || "Removed"}</p></td>
                  <td className="px-3 py-2.5 text-xs">{r.deleted_at ? (purgeEligible(r.deleted_at, r.recovery_until, now, days) ? <span className="text-destructive">Ended — ready for permanent deletion</span> : <span>{daysLeft(r.deleted_at, r.recovery_until, now, days)} days left<br /><span className="text-muted-foreground">until {recoveryEndsAt(r.deleted_at, r.recovery_until, days).toLocaleDateString()}</span></span>) : "—"}</td>
                  <td className="px-3 py-2.5 text-xs">{r.active_before_delete ? "Active" : "Inactive"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button variant="ghost" size="icon" className="size-8" title="History" aria-label={`Deletion history ${r.code}`} onClick={() => setHistoryId(r.id)}><History className="size-4" /></Button>
                      <Button size="sm" variant="outline" disabled={restore.isPending || !r.deleted_at || !canRestore(r.deleted_at, r.recovery_until, adminView, now, days)} title={r.deleted_at && !canRestore(r.deleted_at, r.recovery_until, adminView, now, days) ? "The recovery period has ended" : undefined} onClick={() => restore.mutate([r.id])}><RotateCcw className="size-3.5" /> Restore</Button>
                      <Button variant="ghost" size="icon" className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={purge.isPending || (!adminView && !!r.deleted_at && !purgeEligible(r.deleted_at, r.recovery_until, now, days))} title={!adminView && r.deleted_at && !purgeEligible(r.deleted_at, r.recovery_until, now, days) ? "Available when the recovery period ends" : "Delete permanently"} aria-label={`Permanently delete ${r.code}`} onClick={() => setPurgeIds([r.id])}><Trash2 className="size-4" /></Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
    <Dialog open={!!historyId} onOpenChange={(open) => { if (!open) setHistoryId(null); }}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>QR deletion history</DialogTitle></DialogHeader>{history.error ? <p role="alert" className="text-destructive">History could not be loaded.</p> : history.isLoading ? <p>Loading…</p> : <pre className="whitespace-pre-wrap break-all rounded-lg bg-muted p-3 text-xs">{JSON.stringify(history.data, null, 2)}</pre>}</DialogContent></Dialog>
    <Dialog open={!!purgeIds} onOpenChange={(open) => { if (!open) { setPurgeIds(null); setPurgeReason(""); } }}><DialogContent><DialogHeader><DialogTitle>Delete {purgeIds?.length ?? 0} QR code{purgeIds?.length === 1 ? "" : "s"} permanently?</DialogTitle></DialogHeader>
      <p className="text-sm">This cannot be undone. The QR codes stop working for good and their QR IDs are reserved so they are never reused. Reviews, customers and other records are kept.</p>
      {needsOverride && (adminView ? <p className="text-sm text-destructive">Some of these are still in their recovery period. As Master Admin you can delete them early; give a reason (it is saved in the activity log).</p> : <p className="text-sm text-destructive">Some of these are still in their recovery period and will be skipped.</p>)}
      {adminView && needsOverride && <Textarea aria-label="Reason for early deletion" value={purgeReason} onChange={(e) => setPurgeReason(e.target.value)} placeholder="Reason (at least 5 characters)" />}
      <DialogFooter><Button variant="outline" onClick={() => setPurgeIds(null)}>Cancel</Button><Button variant="destructive" disabled={purge.isPending || (adminView && needsOverride && purgeReason.trim().length < 5)} onClick={() => purgeIds && purge.mutate({ ids: purgeIds, override: adminView && needsOverride, reason: purgeReason.trim() || "Recovery period ended" })}>Delete permanently</Button></DialogFooter>
    </DialogContent></Dialog>
  </SectionCard>;
}