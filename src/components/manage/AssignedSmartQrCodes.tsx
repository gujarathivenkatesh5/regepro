import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Archive, Copy, History, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import { assignedSmartQrHistory, ownerSmartQrScanCounts } from "@/lib/owner-smart-qr.functions";
import { invitationOrigin } from "@/lib/public-origin";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { copyText } from "@/components/review/copy-text";
import { SectionCard } from "./shared";

export function AssignedSmartQrCodes({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const historyFn = useServerFn(assignedSmartQrHistory);
  const scanCountsFn = useServerFn(ownerSmartQrScanCounts);
  const [tab, setTab] = useState("inventory");
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const codes = useQuery({ queryKey: ["assigned-smart-qr", businessId, tab], queryFn: () => readAllPages((from, to) => {
    let q = supabase.from("smart_codes").select("id,code,label,status,status_before_remove,destination_kind,removed_mode,removed_at,deleted_at,remove_reason,expires_at").eq("business_id", businessId).is("retired_at", null);
    if (tab === "deleted") q = q.not("deleted_at", "is", null);
    else if (tab === "archived") q = q.eq("removed_mode", "archived").is("deleted_at", null);
    else q = q.is("deleted_at", null).is("removed_at", null);
    return q.order("created_at", { ascending: false }).order("id").range(from, to);
  }) });
  const scans = useQuery({
    queryKey: ["assigned-smart-qr-scans", businessId],
    queryFn: () => scanCountsFn({ data: { businessId } }),
  });
  const scanMap = new Map((scans.data ?? []).map((s) => [s.code_id, s]));
  const history = useQuery({ queryKey: ["assigned-smart-qr-history", historyId], enabled: !!historyId, queryFn: () => historyId ? historyFn({ data: { id: historyId } }) : Promise.resolve([]) });
  async function lifecycle(ids: string[], action: "soft_delete" | "archive" | "restore") {
    if (!window.confirm(`${action === "restore" ? "Restore" : action === "archive" ? "Archive" : "Delete"} ${ids.length} assigned QR code(s)?`)) return;
    setBusy(true); let done = 0;
    try {
      for (let i = 0; i < ids.length; i += 500) {
        const result = await supabase.rpc("owner_smart_qr_lifecycle", { _ids: ids.slice(i, i + 500), _action: action, _reason: "Business owner QR management" });
        if (result.error) throw new Error(`${done} changed. ${result.error.message}`);
        const saved = result.data as { done?: number } | null; done += saved?.done ?? 0;
      }
      toast.success(`${done} of ${ids.length} QR codes updated`); setSelection(new Set());
      if (done > 0) await qc.invalidateQueries({ queryKey: ["assigned-smart-qr"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "QR update failed.");
      if (done > 0) await qc.invalidateQueries({ queryKey: ["assigned-smart-qr"] });
    } finally { setBusy(false); }
  }
  const rows = (codes.data ?? []).filter((r) => `${r.code} ${r.label} ${r.destination_kind}`.toLowerCase().includes(search.toLowerCase()));
  return <SectionCard
    title="Assigned Smart QR & NFC"
    description="Manage physical Smart QR stickers and NFC cards assigned to your business."
  >
    <Tabs value={tab} onValueChange={(v) => { setTab(v); setSelection(new Set()); }} className="space-y-3">
      <div className="overflow-x-auto pb-1">
        <TabsList className="w-max">
          <TabsTrigger value="inventory">Inventory</TabsTrigger>
          <TabsTrigger value="archived"><Archive className="size-3.5" /> Archived</TabsTrigger>
          <TabsTrigger value="deleted"><Trash2 className="size-3.5" /> Deleted QR Codes</TabsTrigger>
        </TabsList>
      </div>
      {["inventory", "archived", "deleted"].map((view) => <TabsContent key={view} value={view} className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" aria-label="Search assigned QR codes" placeholder="Search QR ID, name or destination" value={search} onChange={(e) => { setSearch(e.target.value); setSelection(new Set()); }} />
          </div>
          <Button size="sm" variant="outline" disabled={busy || !selection.size} onClick={() => void lifecycle([...selection], tab === "inventory" ? "soft_delete" : "restore")}>{tab === "inventory" ? <Trash2 /> : <RotateCcw />}{tab === "inventory" ? "Delete selected" : "Restore selected"}</Button>
        </div>
        {codes.error ? <div role="alert" className="space-y-2"><p className="text-sm text-destructive">Assigned QR codes could not be loaded.</p><Button size="sm" variant="outline" onClick={() => void codes.refetch()}>Retry</Button></div> : codes.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : !rows.length ? <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">No {tab === "inventory" ? "assigned" : tab} QR codes.</p> : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-secondary/35 text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-2.5"><Checkbox aria-label="Select all assigned QR codes" checked={rows.length > 0 && rows.every((r) => selection.has(r.id))} onCheckedChange={(v) => setSelection(v ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
                  <th className="px-3 py-2.5">QR ID / name</th>
                  <th className="px-3 py-2.5">Destination</th>
                  <th className="px-3 py-2.5">Scans / Taps</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {rows.map((r) => {
                  const sc = scanMap.get(r.id);
                  return (
                  <tr key={r.id} className="transition-colors hover:bg-muted/30">
                    <td className="px-3 py-2.5"><Checkbox aria-label={`Select assigned ${r.code}`} checked={selection.has(r.id)} onCheckedChange={(v) => setSelection((old) => { const next = new Set(old); if (v) next.add(r.id); else next.delete(r.id); return next; })} /></td>
                    <td className="px-3 py-2.5"><p className="font-mono text-xs font-medium">{r.code}</p><p className="text-xs text-muted-foreground">{r.label}</p>{r.removed_at && <p className="text-[11px] text-muted-foreground">{new Date(r.removed_at).toLocaleString()} · {r.remove_reason}</p>}</td>
                    <td className="px-3 py-2.5 text-xs capitalize">{r.destination_kind}</td>
                    <td className="px-3 py-2.5 text-xs tabular-nums">
                      <span className="font-medium">{sc?.qr_scans ?? 0} QR</span> · <span className="text-muted-foreground">{sc?.nfc_taps ?? 0} NFC</span>
                      {sc?.last_scan_at && <p className="text-[11px] text-muted-foreground">{new Date(sc.last_scan_at).toLocaleDateString()}</p>}
                    </td>
                    <td className="px-3 py-2.5"><span className="inline-flex rounded-full border border-border/70 bg-secondary/40 px-2 py-0.5 text-[11px] font-medium capitalize">{r.removed_at ? r.status_before_remove : r.status}</span></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button size="icon" variant="ghost" className="size-8" title="History" aria-label={`History assigned ${r.code}`} onClick={() => setHistoryId(r.id)}><History className="size-4" /></Button>
                        {tab === "inventory" ? <>
                          <Button size="icon" variant="ghost" className="size-8" title="Copy link" aria-label={`Copy assigned ${r.code}`} onClick={async () => { if (await copyText(`${invitationOrigin()}/s/${r.code}`)) toast.success("Link copied"); }}><Copy className="size-4" /></Button>
                          <Button size="icon" variant="ghost" className="size-8" title="Archive" aria-label={`Archive assigned ${r.code}`} disabled={busy} onClick={() => void lifecycle([r.id], "archive")}><Archive className="size-4" /></Button>
                          <Button size="icon" variant="ghost" className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive" title="Delete" aria-label={`Delete assigned ${r.code}`} disabled={busy} onClick={() => void lifecycle([r.id], "soft_delete")}><Trash2 className="size-4" /></Button>
                        </> : <Button size="sm" variant="outline" disabled={busy} onClick={() => void lifecycle([r.id], "restore")}><RotateCcw className="size-3.5" /> Restore</Button>}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </TabsContent>)}
    </Tabs>
    <Dialog open={!!historyId} onOpenChange={(open) => { if (!open) setHistoryId(null); }}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>Assigned QR history</DialogTitle></DialogHeader>{history.error ? <p role="alert" className="text-destructive">History could not be loaded.</p> : history.isLoading ? <p>Loading…</p> : <ul className="space-y-3">{history.data?.map((r, i) => <li key={i} className="border-t border-border pt-2 text-sm"><p className="font-medium">{r.action}</p><p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</p><pre className="mt-1 whitespace-pre-wrap break-all rounded-lg bg-muted p-2.5 text-xs">{JSON.stringify(r.details, null, 2)}</pre></li>)}</ul>}</DialogContent></Dialog>
  </SectionCard>;
}