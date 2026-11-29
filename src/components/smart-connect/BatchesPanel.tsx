import { readAllPages } from "@/lib/complete-read";
import { ReadState, readsReady } from "./ReadState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Loader2, Plus, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LIFECYCLE_LABELS, PRODUCT_FORMATS, SMART_STATUS_LABELS, smartLink, validQuantity, type LifecycleAction, type SmartStatus } from "@/lib/smart-connect";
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
    if (!data.length) { toast.info("No codes in this batch for that action"); return; }
    setBatchAction({ ids: data.map((c) => c.id), action });
  }

  const batchesQuery = useQuery({
    queryKey: ["sc", "batches"],
    queryFn: async () => {
      return readAllPages((from, to) => supabase.from("smart_batches").select("id, name, product_type, quantity, notes, created_at").order("created_at", { ascending: false }).order("id").range(from, to));
    },
  });

  const batches = batchesQuery.data ?? [];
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
          <div><p className="font-medium">Batches</p><p className="text-sm text-muted-foreground">Print sheets and labels, or export codes and links for a print shop.</p></div>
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
                  <td className="py-2"><p className="font-medium">{b.name}</p>{b.notes && <p className="text-xs text-muted-foreground">{b.notes}</p>}</td>
                  <td>{PRODUCT_FORMATS.find((f) => f.key === b.product_type)?.label ?? b.product_type}</td>
                  <td>{statsFor(b.id)?.total ?? "…"}</td>
                  <td className="text-xs text-muted-foreground">{(() => { const st = statsFor(b.id); return st ? `${st.active} active · ${st.assigned} assigned · ${st.printed} printed · ${st.archived} archived · ${st.deleted} deleted · ${st.retired} retired${st.purged ? ` · ${st.purged} removed` : ""}` : "…"; })()}</td>
                  <td>{new Date(b.created_at).toLocaleDateString()}</td>
                  <td className="whitespace-nowrap text-right">
                    <Button size="sm" variant="glass" onClick={() => print(b.id, b.name)}><Printer /> Print</Button>{" "}
                    <Button size="sm" variant="glass" onClick={() => csv(b.id, b.name)}><Download /> CSV</Button>{" "}
                    <Select value="" onValueChange={(v) => { void openBatchAction(b.id, v as LifecycleAction).catch((e: unknown) => toast.error(errText(e))); }}>
                      <SelectTrigger className="inline-flex h-8 w-36 align-middle" aria-label={`Batch actions for ${b.name}`}><SelectValue placeholder="Batch actions" /></SelectTrigger>
                      <SelectContent>{(["mark_printed", "archive", "soft_delete", "restore", "retire", "purge"] as LifecycleAction[]).map((a) => <SelectItem key={a} value={a} disabled={a === "purge"}>{LIFECYCLE_LABELS[a].label}</SelectItem>)}</SelectContent>
                    </Select>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      {batchAction && <BulkLifecycleDialog ids={batchAction.ids} action={batchAction.action} onClose={() => setBatchAction(null)} />}
    </div>
  );
}
