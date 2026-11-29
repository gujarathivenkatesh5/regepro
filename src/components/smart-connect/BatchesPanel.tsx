import { readAllPages } from "@/lib/complete-read";
import { ReadState, readsReady } from "./ReadState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Download, Loader2, Plus, Printer, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LIFECYCLE_LABELS, PRODUCT_FORMATS, SMART_STATUS_LABELS, batchDeleteOptions, batchResultMessage, smartLink, validQuantity, type BatchAction, type BatchResult, type LifecycleAction, type SmartStatus } from "@/lib/smart-connect";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { BulkLifecycleDialog } from "./BulkLifecycleDialog";
import { downloadCsv, openPrintSheet, reservePrintWindow, SHEET_LAYOUTS, type SheetLayout } from "./print";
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
  const [batchAction, setBatchAction] = useState<{ ids: string[]; action: LifecycleAction } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const [showArchived, setShowArchived] = useState(false);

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
      return readAllPages((from, to) => supabase.from("smart_batches").select("id, name, product_type, quantity, notes, created_at, archived_at").is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(from, to));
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
      await openPrintSheet(codes.map((c) => ({ code: c.code, url: smartLink(base, c.code), caption: "Scan me" })), layout, title, reserved);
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
        {!base && <p className="mt-2 text-sm text-destructive">Set the website address in Configuration before printing — it becomes part of every printed code.</p>}
        {isLoading ? <p className="mt-3 text-muted-foreground">Loading…</p> : batches.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No batches yet.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="text-left text-muted-foreground"><th className="py-2">Batch</th><th>Type</th><th>Codes</th><th>Status of codes</th><th>Created</th><th /></tr></thead>
              <tbody>{batches.map((b) => (
                <tr key={b.id} className="border-t border-border/50">
                  <td className="py-2"><p className="font-medium">{b.name}{b.archived_at && <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">Archived</span>}</p>{b.notes && <p className="text-xs text-muted-foreground">{b.notes}</p>}</td>
                  <td>{PRODUCT_FORMATS.find((f) => f.key === b.product_type)?.label ?? b.product_type}</td>
                  <td>{statsFor(b.id)?.total ?? "…"}</td>
                  <td className="text-xs text-muted-foreground">{(() => { const st = statsFor(b.id); return st ? `${st.active} active · ${st.assigned} assigned · ${st.printed} printed · ${st.archived} archived · ${st.deleted} deleted · ${st.retired} retired${st.purged ? ` · ${st.purged} removed` : ""}` : "…"; })()}</td>
                  <td>{new Date(b.created_at).toLocaleDateString()}</td>
                  <td className="whitespace-nowrap text-right">
                    <Button size="sm" variant="glass" onClick={() => print(b.id, b.name)}><Printer /> Print</Button>{" "}
                    <Button size="sm" variant="glass" onClick={() => csv(b.id, b.name)}><Download /> CSV</Button>{" "}
                    <Select value="" onValueChange={(v) => { void openBatchAction(b.id, v as LifecycleAction).catch((e: unknown) => toast.error(errText(e))); }}>
                      <SelectTrigger className="inline-flex h-8 w-36 align-middle" aria-label={`QR code actions for ${b.name}`}><SelectValue placeholder="QR code actions" /></SelectTrigger>
                      <SelectContent>{(["mark_printed", "archive", "soft_delete", "restore", "retire", "purge"] as LifecycleAction[]).map((a) => <SelectItem key={a} value={a} disabled={a === "purge"}>{LIFECYCLE_LABELS[a].label}</SelectItem>)}</SelectContent>
                    </Select>{" "}
                    <Button size="sm" variant="glass" disabled={manage.isPending} aria-label={`${b.archived_at ? "Restore" : "Archive"} batch ${b.name}`} onClick={() => manage.mutate({ id: b.id, action: b.archived_at ? "unarchive" : "archive" })}>{b.archived_at ? <ArchiveRestore /> : <Archive />} {b.archived_at ? "Restore" : "Archive"}</Button>{" "}
                    <Button size="sm" variant="glass" disabled={manage.isPending} aria-label={`Delete batch ${b.name}`} onClick={() => setDeleting({ id: b.id, name: b.name })}><Trash2 /> Delete batch</Button>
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
        const prot = Math.max(Number(st?.active ?? 0), Number(st?.assigned ?? 0));
        const opts = batchDeleteOptions(live, prot);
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
                    {opts.withUnclaimed ? <p className="text-muted-foreground">Moves all {live} unclaimed codes to Deleted QR Codes (history kept, IDs never reused), then removes the batch.</p> : <p className="text-destructive">{opts.blockedReason} Use "Delete batch only", or unassign those codes first.</p>}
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
      {batchAction && <BulkLifecycleDialog ids={batchAction.ids} action={batchAction.action} onClose={() => setBatchAction(null)} />}
    </div>
  );
}
