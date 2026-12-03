import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Search, History, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function DeletedQrCodes({ businessId }: { businessId?: string }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [historyId, setHistoryId] = useState<string | null>(null);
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
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["deleted-review-qr"] }); void qc.invalidateQueries({ queryKey: ["qr-codes"] }); },
    onSuccess: ({ done, requested }) => { setSelected(new Set()); if (done === requested) toast.success(`${done} QR codes restored`); else toast.warning(`${done} of ${requested} restored; unavailable assignments were kept deleted.`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not restore QR codes"),
  });
  const needle = search.trim().toLowerCase();
  const rows = (query.data ?? []).filter((r) => !!r.deleted_at && `${r.code} ${r.label} ${r.kind}`.toLowerCase().includes(needle));
  return <section className="space-y-3">
    <h3 className="text-lg font-semibold">Deleted QR Codes{!businessId ? " · Review links" : ""}</h3>
    <div className="flex flex-wrap gap-2"><Search className="my-auto size-4 text-muted-foreground" /><Input aria-label="Search deleted QR codes" className="max-w-sm" value={search} onChange={(e) => { setSearch(e.target.value); setSelected(new Set()); }} placeholder="Search name, QR ID or type" /><Button variant="outline" disabled={!selected.size || restore.isPending} onClick={() => restore.mutate([...selected])}><RotateCcw /> Restore selected</Button></div>
    {query.error ? <div role="alert"><p className="text-destructive">Deleted QR codes could not be loaded.</p><Button variant="outline" onClick={() => void query.refetch()}>Retry</Button></div> : query.isLoading ? <p className="text-muted-foreground">Loading…</p> : rows.length === 0 ? <p className="text-sm text-muted-foreground">No deleted QR codes.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead><tr className="text-muted-foreground"><th><Checkbox aria-label="Select all deleted QR codes" checked={rows.length > 0 && rows.every((r) => selected.has(r.id))} onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} /></th><th>QR name / ID</th>{!businessId && <th>Business</th>}<th>Type</th><th>Deleted</th><th>Previous state</th><th>Actions</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id} className="border-t border-border"><td className="py-3"><Checkbox aria-label={`Select deleted ${r.code}`} checked={selected.has(r.id)} onCheckedChange={(v) => setSelected((old) => { const next = new Set(old); if (v) next.add(r.id); else next.delete(r.id); return next; })} /></td><td><p className="font-medium">{r.label}</p><p className="font-mono text-xs">{r.code}</p></td>{!businessId && <td className="font-mono text-xs break-all">{r.business_id}</td>}<td>{r.kind}</td><td className="max-w-64"><p>{r.deleted_at ? new Date(r.deleted_at).toLocaleString() : "—"}</p><p className="break-all text-xs text-muted-foreground">By {r.deleted_by ?? "Unknown"}</p><p className="text-xs">{r.deletion_reason}</p></td><td>{r.active_before_delete ? "Active" : "Inactive"}</td><td><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label={`Deletion history ${r.code}`} onClick={() => setHistoryId(r.id)}><History /></Button><Button variant="outline" disabled={restore.isPending} onClick={() => restore.mutate([r.id])}><RotateCcw /> Restore</Button><Button variant="ghost" size="icon" disabled title="Permanent deletion is paused until retention requirements are configured" aria-label={`Permanently delete ${r.code}`}><Trash2 /></Button></div></td></tr>)}</tbody></table></div>}
    <Dialog open={!!historyId} onOpenChange={(open) => { if (!open) setHistoryId(null); }}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>QR deletion history</DialogTitle></DialogHeader>{history.error ? <p role="alert" className="text-destructive">History could not be loaded.</p> : history.isLoading ? <p>Loading…</p> : <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(history.data, null, 2)}</pre>}</DialogContent></Dialog>
  </section>;
}