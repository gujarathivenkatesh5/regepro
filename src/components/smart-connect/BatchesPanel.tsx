import { readAllPages } from "@/lib/complete-read";
import { ReadState, readsReady } from "./ReadState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Ban, Download, History, Loader2, Pause, Pencil, Play, Plus, Printer, Trash2 } from "lucide-react";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { smartCan } from "@/lib/platform-admin";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LIFECYCLE_LABELS, PRODUCT_FORMATS, SMART_STATUS_LABELS, batchDeleteOptions, batchResultMessage, smartLink, validQuantity, type BatchAction, type BatchResult, type LifecycleAction, type SmartStatus } from "@/lib/smart-connect";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { BulkLifecycleDialog } from "./BulkLifecycleDialog";
import { MasterQrControl } from "@/components/admin/MasterQrControl";
import { downloadCsv, openPrintSheet, reservePrintWindow, SHEET_LAYOUTS, SHEET_TEXTS, sheetTextColor, type SheetColors, type SheetLayout } from "./print";
import { FixedTextColors } from "@/components/print-cards/TextColors";
import { errText, useScSettings } from "./data";

/** QR generator + batch generator + print studio. New codes start inactive so they can be printed before any business is chosen. */
export function BatchesPanel() {
  const qc = useQueryClient();
  const settingsQuery = useScSettings();
  const settings = settingsQuery.data;
  const base = settings?.base_url ?? "";
  const [name, setName] = useState("");
  const [type, setType] = useState("qr_sticker");
  const [qty, setQty] = useState(20);
  const [notes, setNotes] = useState("");
  const [layout, setLayout] = useState<SheetLayout>("sticker");
  const [sheetColors, setSheetColors] = useState<SheetColors>({});
  const [batchAction, setBatchAction] = useState<{ ids: string[]; action: LifecycleAction } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; notes: string } | null>(null);
  const [activityFor, setActivityFor] = useState<{ id: string; name: string } | null>(null);
  const [revoking, setRevoking] = useState<{ id: string; name: string } | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const revokeBatch = useMutation({
    mutationFn: async (v: { id: string; reason: string }) => {
      const { data, error } = await supabase.rpc("smart_batch_revoke", { _batch: v.id, _action: "revoke", _reason: v.reason });
      if (error) throw error;
      return data as unknown as { codesRevoked: number; protected: number };
    },
    onSuccess: (r) => { toast.success(`Batch revoked · ${r.codesRevoked} code(s) revoked · ${r.protected} assigned or live code(s) protected`); setRevoking(null); void qc.invalidateQueries({ queryKey: ["sc"] }); void qc.invalidateQueries({ queryKey: ["revoked-records"] }); },
    onError: (e) => toast.error(errText(e)),
  });

  const statsQuery = useQuery({
    queryKey: ["sc", "batch-stats"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("smart_batch_stats");
      if (error) throw error;
      return data;
    },
  });
  const stats = statsQuery.data ?? [];
  const statsFor = (id: string) => stats.find((s) => s.batch_id === id);

  /** Only the codes in this batch that the action applies to — never the whole batch by default. */
  async function openBatchAction(batchId: string, action: LifecycleAction) {
    if (action === "purge") throw new Error("Permanent QR deletion is paused until retention requirements are configured.");
    let query = supabase.from("smart_codes").select("id").eq("batch_id", batchId).is("retired_at", null);
    if (action === "restore") query = query.is("deleted_at", null).eq("removed_mode", "archived");
    else query = query.is("deleted_at", null).is("removed_at", null);
    const data = await readAllPages((from, to) => query.order("id").range(from, to));
    if (!data.length) { toast.info(`No QR codes in this batch can be changed with "${LIFECYCLE_LABELS[action].label}".`); return; }
    setBatchAction({ ids: data.map((c) => c.id), action });
  }

  const batchesQuery = useQuery({
    queryKey: ["sc", "batches"],
    queryFn: async () => {
      return readAllPages((from, to) => supabase.from("smart_batches").select("id, name, product_type, quantity, notes, created_at, archived_at, paused_at").is("deleted_at", null).is("revoked_at", null).order("created_at", { ascending: false }).order("id").range(from, to));
    },
  });

  const allBatches = batchesQuery.data ?? [];
  const batches = allBatches.filter((b) => showArchived || !b.archived_at);
  const archivedCount = allBatches.filter((b) => b.archived_at).length;
  const manage = useMutation({
    mutationFn: async (v: { id: string; action: BatchAction }) => {
      const { data, error } = await supabase.rpc("smart_batch_manage", { _batch: v.id, _action: v.action });
      if (error) throw error;
      return data as unknown as BatchResult;
    },
    onSuccess: (r) => { toast.success(batchResultMessage(r)); setDeleting(null); void qc.invalidateQueries({ queryKey: ["sc"] }); },
    onError: (e) => { toast.error(errText(e)); void qc.invalidateQueries({ queryKey: ["sc"] }); },
  });
  const edit = useMutation({
    mutationFn: async (v: { id: string; name: string; notes: string }) => {
      const { data, error } = await supabase.rpc("smart_batch_edit", { _batch: v.id, _name: v.name.trim(), _notes: v.notes });
      if (error) throw error;
      return data as unknown as BatchResult;
    },
    onSuccess: (r) => { toast.success(batchResultMessage(r)); setEditing(null); void qc.invalidateQueries({ queryKey: ["sc"] }); },
    onError: (e) => toast.error(errText(e)),
  });
  /** Exact count of codes a "delete with codes" would hit that are live or assigned — the same rule the server enforces. */
  const protectedQuery = useQuery({
    queryKey: ["sc", "batch-protected", deleting?.id],
    enabled: !!deleting,
    queryFn: async () => {
      const { count, error } = await supabase.from("smart_codes").select("id", { count: "exact", head: true })
        .eq("batch_id", deleting!.id).is("deleted_at", null).is("removed_at", null).is("retired_at", null)
        .or("business_id.not.is.null,status.eq.active");
      if (error) throw error;
      return count ?? 0;
    },
  });
  const activityQuery = useQuery({
    queryKey: ["sc", "batch-activity", activityFor?.id],
    enabled: !!activityFor,
    queryFn: async () => {
      const { data, error } = await supabase.from("audit_logs").select("id, action, details, created_at")
        .like("action", "smart_batch.%").eq("details->>batch", activityFor!.id).order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return data;
    },
  });
  const isLoading = batchesQuery.isLoading;
  const generate = useMutation({
    mutationFn: async () => {
      if (!validQuantity(qty, 1000)) throw new Error("Choose a whole quantity between 1 and 1000");
      const { error } = await supabase.rpc("generate_smart_batch", { _name: name.trim(), _product_type: type, _quantity: qty, _notes: notes });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`${qty} new codes generated — all inactive until you activate them`);
      setName(""); setNotes("");
      qc.invalidateQueries({ queryKey: ["sc"] });
    },
    onError: (e) => toast.error(errText(e)),
  });

  async function batchCodes(batchId: string) {
    return readAllPages((from, to) => supabase.from("smart_codes").select("code, label, status").eq("batch_id", batchId).is("removed_at", null).is("retired_at", null).order("created_at").order("id").range(from, to));
  }

  async function print(batchId: string, title: string) {
    if (!base) { toast.error("Set the website address in Configuration before printing"); return; }
    let reserved: Window | undefined;
    try {
      reserved = reservePrintWindow();
      const codes = await batchCodes(batchId);
      await openPrintSheet(codes.map((c) => ({ code: c.code, url: smartLink(base, c.code), caption: "Scan me" })), layout, title, reserved, sheetColors);
    } catch (e) { reserved?.close(); toast.error(errText(e)); }
  }

  async function csv(batchId: string, title: string) {
    try {
      const codes = await batchCodes(batchId);
      downloadCsv(`${title.replace(/[^a-z0-9]+/gi, "-")}.csv`, [["code", "label", "status", "link"], ...codes.map((c) => [c.code, c.label, SMART_STATUS_LABELS[c.status as SmartStatus], base ? smartLink(base, c.code) : ""])]);
    } catch (e) { toast.error(errText(e)); }
  }

  if (!readsReady([settingsQuery, statsQuery, batchesQuery])) return <ReadState reads={[settingsQuery, statsQuery, batchesQuery]} />;
  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4">
        <p className="font-medium">Generate QR codes</p>
        <p className="text-sm text-muted-foreground">Each code gets a unique 8-character ID and a permanent link. Codes stay inactive until you activate them, so you can print first and decide later.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-4">
          <div className="md:col-span-2"><Label>Batch name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Table stickers — Dec" maxLength={120} /></div>
          <div><Label>Product type</Label>
            <Select value={type} onValueChange={setType}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PRODUCT_FORMATS.filter((f) => f.key.startsWith("qr") || f.key === "combo_card").map((f) => <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>How many (1–1000)</Label><Input type="number" min={1} max={1000} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))} /></div>
          <div className="md:col-span-4"><Label>Notes</Label><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <Button className="mt-3" variant="hero" disabled={!name.trim() || generate.isPending} onClick={() => generate.mutate()}>
          {generate.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Generate {qty === 1 ? "1 code" : `${qty} codes`}
        </Button>
      </div>

      <div className="glass rounded-2xl p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="font-medium">Batches</p><p className="text-sm text-muted-foreground">Print sheets and labels, or export codes and links for a print shop.</p>{archivedCount > 0 && <Button size="sm" variant="ghost" className="mt-1 px-0" onClick={() => setShowArchived((v) => !v)}>{showArchived ? "Hide archived batches" : `Show archived batches (${archivedCount})`}</Button>}</div>
          <div className="w-64"><Label>Print layout</Label>
            <Select value={layout} onValueChange={(v) => setLayout(v as SheetLayout)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{SHEET_LAYOUTS.map((l) => <SelectItem key={l.key} value={l.key}>{l.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <details className="mt-3 rounded-xl border border-border p-3" data-testid="sheet-colours">
          <summary className="cursor-pointer text-sm font-medium">Print sheet text colours</summary>
          <div className="mt-3">
            <FixedTextColors
              idPrefix="sheet"
              texts={SHEET_TEXTS}
              colors={sheetColors}
              resolve={(k) => sheetTextColor(sheetColors, k)}
              onChange={setSheetColors}
              note="Colours for the caption and code printed under each QR. The QR codes stay black for reliable scanning."
            />
          </div>
        </details>
        {!base && <p className="mt-2 text-sm text-destructive">Set the website address in Configuration before printing — it becomes part of every printed code.</p>}
        {isLoading ? <p className="mt-3 text-muted-foreground">Loading…</p> : batches.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No batches yet.</p> : (
          <div className="mt-3 md:overflow-x-auto">
            <table className="w-full text-sm md:min-w-[640px]">
              <thead className="hidden md:table-header-group"><tr className="text-left text-muted-foreground"><th className="py-2">Batch</th><th>Type</th><th>Codes</th><th>Status of codes</th><th>Created</th><th /></tr></thead>
              <tbody>{batches.map((b) => (
                <tr key={b.id} className="block border-t border-border/50 py-2 md:table-row md:py-0">
                  <td className="block py-1 md:table-cell md:py-2"><p className="font-medium">{b.name}{b.archived_at && <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">Archived</span>}{b.paused_at && <span className="ml-2 rounded-full border border-warning/50 px-2 py-0.5 text-xs text-warning">Paused</span>}</p>{b.notes && <p className="text-xs text-muted-foreground">{b.notes}</p>}</td>
                  <td className="inline md:table-cell"><span className="sr-only md:hidden">Type: </span>{PRODUCT_FORMATS.find((f) => f.key === b.product_type)?.label ?? b.product_type}</td>
                  <td className="inline md:table-cell"><span className="md:hidden"> · </span>{statsFor(b.id)?.total ?? "…"}<span className="md:hidden"> codes</span></td>
                  <td className="block text-xs text-muted-foreground md:table-cell">{(() => { const st = statsFor(b.id); return st ? `${st.active} active · ${st.assigned} assigned · ${st.printed} printed · ${st.archived} archived · ${st.deleted} deleted · ${st.retired} retired${st.purged ? ` · ${st.purged} removed` : ""}` : "…"; })()}</td>
                  <td className="block text-xs text-muted-foreground md:table-cell md:text-sm md:text-foreground"><span className="md:hidden">Created </span>{new Date(b.created_at).toLocaleDateString()}</td>
                  <td className="flex flex-wrap gap-1.5 pt-2 md:table-cell md:whitespace-nowrap md:pt-0 md:text-right">
                    <Button size="sm" variant="glass" aria-label={`Edit batch ${b.name}`} onClick={() => setEditing({ id: b.id, name: b.name, notes: b.notes ?? "" })}><Pencil /> Edit</Button>{" "}
                    <Button size="sm" variant="glass" onClick={() => print(b.id, b.name)}><Printer /> Print</Button>{" "}
                    <Button size="sm" variant="glass" onClick={() => csv(b.id, b.name)}><Download /> CSV</Button>{" "}
                    <Select value="" onValueChange={(v) => { void openBatchAction(b.id, v as LifecycleAction).catch((e: unknown) => toast.error(errText(e))); }}>
                      <SelectTrigger className="inline-flex h-8 w-36 align-middle" aria-label={`QR code actions for ${b.name}`}><SelectValue placeholder="QR code actions" /></SelectTrigger>
                      <SelectContent>{(["mark_printed", "archive", "soft_delete", "restore", "retire", "purge"] as LifecycleAction[]).map((a) => <SelectItem key={a} value={a} disabled={a === "purge"}>{LIFECYCLE_LABELS[a].label}</SelectItem>)}</SelectContent>
                    </Select>{" "}
                    <Button size="sm" variant="glass" disabled={manage.isPending} aria-label={`${b.paused_at ? "Resume" : "Pause"} batch ${b.name}`} onClick={() => manage.mutate({ id: b.id, action: b.paused_at ? "resume" : "pause" })}>{b.paused_at ? <Play /> : <Pause />} {b.paused_at ? "Resume" : "Pause"}</Button>{" "}
                    <Button size="sm" variant="glass" aria-label={`Activity for batch ${b.name}`} onClick={() => setActivityFor({ id: b.id, name: b.name })}><History /> Activity</Button>{" "}
                    <Button size="sm" variant="glass" disabled={manage.isPending} aria-label={`${b.archived_at ? "Restore" : "Archive"} batch ${b.name}`} onClick={() => manage.mutate({ id: b.id, action: b.archived_at ? "unarchive" : "archive" })}>{b.archived_at ? <ArchiveRestore /> : <Archive />} {b.archived_at ? "Restore" : "Archive"}</Button>{" "}
                    <Button size="sm" variant="glass" disabled={manage.isPending} aria-label={`Delete batch ${b.name}`} onClick={() => setDeleting({ id: b.id, name: b.name })}><Trash2 /> Delete batch</Button>{" "}
                    <MasterQrControl source="smart_batch" ids={[b.id]} linkedCount={1} label="Master control" />{" "}
                    {!!access && smartCan(access, "smart.qr.revoke") && <Button size="sm" variant="destructive" aria-label={`Revoke batch ${b.name}`} onClick={() => { setRevoking({ id: b.id, name: b.name }); setRevokeReason(""); }}><Ban /> Revoke batch</Button>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      {deleting && (() => {
        const st = statsFor(deleting.id);
        const live = Number(st?.total ?? 0);
        const prot = protectedQuery.data ?? null;
        const opts = batchDeleteOptions(live, prot ?? live);
        return (
          <AlertDialog open onOpenChange={(o) => { if (!o && !manage.isPending) setDeleting(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete batch "{deleting.name}"?</AlertDialogTitle>
                <AlertDialogDescription>{live === 0 ? "This batch has no QR codes in active inventory. Deleting it removes it from every batch list." : `This batch has ${live} QR code${live === 1 ? "" : "s"} in active inventory.`}</AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-3 text-sm">
                <div className="rounded-xl border border-border p-3">
                  <p className="font-medium">Delete batch only</p>
                  <p className="text-muted-foreground">{live === 0 ? "Removes the batch." : "Removes the batch. Every QR code keeps its permanent ID, destination, owner and status."}</p>
                  <Button className="mt-2" size="sm" variant="destructive" disabled={manage.isPending} onClick={() => manage.mutate({ id: deleting.id, action: "delete" })}>{manage.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete batch only</Button>
                </div>
                {live > 0 && (
                  <div className="rounded-xl border border-border p-3">
                    <p className="font-medium">Delete batch and its unclaimed QR codes</p>
                    {prot === null ? <p className="text-muted-foreground">Checking which codes are live or assigned…</p> : opts.withUnclaimed ? <p className="text-muted-foreground">Moves all {live} unclaimed codes to Deleted QR Codes (history kept, IDs never reused), then removes the batch.</p> : <p className="text-destructive">{opts.blockedReason} Use "Delete batch only", or unassign those codes first.</p>}
                    <Button className="mt-2" size="sm" variant="destructive" disabled={manage.isPending || !opts.withUnclaimed} onClick={() => manage.mutate({ id: deleting.id, action: "delete_unclaimed" })}><Trash2 /> Delete batch and {live} code{live === 1 ? "" : "s"}</Button>
                  </div>
                )}
                <div className="rounded-xl border border-border p-3">
                  <p className="font-medium">Archive instead</p>
                  <p className="text-muted-foreground">Keeps the batch and its history, hidden from the main list. You can restore it later.</p>
                  <Button className="mt-2" size="sm" variant="outline" disabled={manage.isPending} onClick={() => manage.mutate({ id: deleting.id, action: "archive" })}><Archive /> Archive batch</Button>
                </div>
              </div>
              <AlertDialogFooter><AlertDialogCancel disabled={manage.isPending}>Cancel</AlertDialogCancel></AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        );
      })()}
      {editing && (
        <Dialog open onOpenChange={(o) => { if (!o && !edit.isPending) setEditing(null); }}>
          <DialogContent>
            <DialogHeader><DialogTitle>Edit batch</DialogTitle><DialogDescription>Change the name and notes. QR codes, links and owners stay exactly as they are.</DialogDescription></DialogHeader>
            <div className="grid gap-3">
              <div className="grid gap-1.5"><Label htmlFor="sb-edit-name">Batch name</Label><Input id="sb-edit-name" maxLength={120} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="sb-edit-notes">Notes</Label><Textarea id="sb-edit-notes" rows={3} maxLength={1000} value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></div>
            </div>
            <DialogFooter>
              <Button variant="outline" disabled={edit.isPending} onClick={() => setEditing(null)}>Cancel</Button>
              <Button variant="hero" disabled={edit.isPending || !editing.name.trim()} onClick={() => edit.mutate(editing)}>{edit.isPending && <Loader2 className="animate-spin" />} Save batch</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {revoking && (
        <Dialog open onOpenChange={(o) => { if (!o && !revokeBatch.isPending) setRevoking(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Revoke batch {revoking.name}?</DialogTitle>
              <DialogDescription>Unassigned, switched-off codes in this batch are revoked and the batch moves to Revoked &amp; Retired Records. Codes that are live or assigned to a business are protected and stay as they are. History is kept and an authorised admin can restore it.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5"><Label htmlFor="batch-revoke-reason">Reason (required)</Label><Textarea id="batch-revoke-reason" rows={2} maxLength={300} value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} /></div>
            <DialogFooter>
              <Button variant="ghost" disabled={revokeBatch.isPending} onClick={() => setRevoking(null)}>Cancel</Button>
              <Button variant="destructive" disabled={revokeBatch.isPending || revokeReason.trim().length < 3} onClick={() => revokeBatch.mutate({ id: revoking.id, reason: revokeReason.trim() })}>{revokeBatch.isPending ? <Loader2 className="animate-spin" /> : <Ban />} Revoke batch</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {activityFor && (
        <Dialog open onOpenChange={(o) => { if (!o) setActivityFor(null); }}>
          <DialogContent className="max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Activity — {activityFor.name}</DialogTitle><DialogDescription>Every batch-level change, newest first.</DialogDescription></DialogHeader>
            {activityQuery.isLoading ? <p className="text-sm text-muted-foreground"><Loader2 className="inline animate-spin" /> Loading activity</p>
              : activityQuery.error ? <p className="text-sm text-destructive">Could not load activity: {errText(activityQuery.error)}</p>
              : !activityQuery.data?.length ? <p className="text-sm text-muted-foreground">No batch-level changes recorded yet.</p>
              : <ul className="grid gap-2 text-sm">{activityQuery.data.map((a) => (
                  <li key={a.id} className="rounded-lg border border-border p-2"><p className="font-medium">{a.action.replace("smart_batch.", "").replace("_", " ")}</p><p className="text-xs text-muted-foreground">{new Date(a.created_at).toLocaleString()}</p></li>
                ))}</ul>}
          </DialogContent>
        </Dialog>
      )}
      {batchAction && <BulkLifecycleDialog ids={batchAction.ids} action={batchAction.action} onClose={() => setBatchAction(null)} />}
    </div>
  );
}
