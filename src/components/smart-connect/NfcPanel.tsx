import { readAllPages } from "@/lib/complete-read";
import { ReadState, readsReady } from "./ReadState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Download, Loader2, Lock, Nfc, Plus, ScanLine } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { canLockChip, canWriteChip, chunk, validQuantity, externalEncodingProblem, chipDisplayStatus, isSafeHttpsUrl, urlFromNdefRecords, type ChipStatus } from "@/lib/smart-connect";
import { errText, NONE, useScBusinessRefs, useScBusinesses, useScProducts, useScSettings } from "./data";
import { LogRetentionControl } from "@/components/admin/LogRetentionControl";
import { downloadCsv } from "./print";

type Chip = Database["public"]["Tables"]["nfc_chips"]["Row"];

// Minimal Web NFC typings (Chrome on Android). Not part of the standard DOM types yet.
type NdefRecord = { recordType: string; data?: DataView | null };
type NdefReadingEvent = Event & { serialNumber: string; message: { records: NdefRecord[] } };
type NdefReaderLike = {
  write(message: { records: { recordType: string; data: string }[] }, opts?: { overwrite?: boolean; signal?: AbortSignal }): Promise<void>;
  scan(opts?: { signal?: AbortSignal }): Promise<void>;
  makeReadOnly?(opts?: { signal?: AbortSignal }): Promise<void>;
  addEventListener(type: "reading", cb: (e: NdefReadingEvent) => void, opts?: { once?: boolean }): void;
  addEventListener(type: "readingerror", cb: () => void, opts?: { once?: boolean }): void;
};
function webNfc(): NdefReaderLike | null {
  const W = typeof window !== "undefined" ? (window as unknown as { NDEFReader?: new () => NdefReaderLike }).NDEFReader : undefined;
  return W ? new W() : null;
}
function hasWebNfc() {
  return typeof window !== "undefined" && "NDEFReader" in window;
}

async function record(chipId: string, action: "write" | "verify" | "lock", method: "web_nfc" | "external_writer", url: string, uid: string, success: boolean, detail: string) {
  const { data, error } = await supabase.rpc("record_nfc_encoding", { _chip_id: chipId, _action: action, _method: method, _url: url, _chip_uid: uid, _success: success, _detail: detail });
  if (error) throw error;
  return data;
}

/** NFC cards & tags, chip encoding (Web NFC or an external writer), read-back verification and locking. */
export function NfcPanel() {
  const businessQuery = useScBusinesses();
  const businesses = businessQuery.data ?? [];
  const settingsQuery = useScSettings();
  const settings = settingsQuery.data;
  const [open, setOpen] = useState(false);
  const [encode, setEncode] = useState<Chip | null>(null);
  const [status, setStatus] = useState("all");

  const chipsQuery = useQuery({
    queryKey: ["sc", "chips", status],
    queryFn: async () => {
      const [fixed, linked] = await Promise.all([
        readAllPages((from, to) => {
          let q = supabase.from("nfc_chips").select("*").is("smart_code_id", null);
          if (status !== "all") q = q.eq("status", status);
          return q.order("created_at", { ascending: false }).order("id").range(from, to);
        }),
        readAllPages((from, to) => {
          let q = supabase.from("nfc_chips").select("*").not("smart_code_id", "is", null);
          if (status !== "all") q = q.eq("status", status);
          return q.order("created_at", { ascending: false }).order("id").range(from, to);
        }),
      ]);
      // nfc_chips has no foreign key to smart_codes, so keep only chips whose code is still active here.
      const activeIds = new Set<string>();
      for (const part of chunk([...new Set(linked.map((c) => c.smart_code_id as string))], 100)) {
        const rows = await readAllPages((from, to) => supabase.from("smart_codes").select("id").in("id", part).is("deleted_at", null).is("removed_at", null).is("retired_at", null).order("id").range(from, to));
        rows.forEach((r) => activeIds.add(r.id));
      }
      const liveLinked = linked.filter((c) => c.smart_code_id && activeIds.has(c.smart_code_id));
      return [...fixed, ...liveLinked].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
    },
  });
  const chips = chipsQuery.data ?? [];
  const isLoading = chipsQuery.isLoading;
  const codeMapQuery = useQuery({
    queryKey: ["sc", "chip-codes", chips.map((c) => c.smart_code_id).join(",")],
    enabled: chips.some((c) => c.smart_code_id),
    queryFn: async () => {
      const ids = chips.map((c) => c.smart_code_id).filter((x): x is string => !!x);
      const rows = [];
      for (const part of chunk([...new Set(ids)], 100)) {
        const data = await readAllPages((from, to) => supabase.from("smart_codes").select("id, code, status, destination_kind, removed_mode, retired_at").in("id", part).is("deleted_at", null).is("removed_at", null).is("retired_at", null).order("id").range(from, to));
        rows.push(...data);
      }
      return Object.fromEntries(rows.map((row) => [row.id, row]));
    },
  });
  const codeMap = codeMapQuery.data ?? {};
  const bizName = (id: string | null) => (id ? businesses.find((b) => b.id === id)?.name ?? `#${id}` : "Unassigned");

  function exportPending() {
    const rows = chips.filter((c) => c.status === "pending" || c.status === "failed");
    downloadCsv("nfc-chips-to-encode.csv", [["chip_id", "label", "mode", "url_to_write"], ...rows.map((c) => [c.id, c.label, c.url_mode, c.target_url])]);
  }

  if (!readsReady([businessQuery, settingsQuery, chipsQuery, ...(chips.some((chip) => chip.smart_code_id) ? [codeMapQuery] : [])])) return <ReadState reads={[businessQuery, settingsQuery, chipsQuery, codeMapQuery]} />;
  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4 text-sm">
        <p className="font-medium">Two link modes — clearly different</p>
        <ul className="mt-1 list-disc pl-5 text-muted-foreground">
          <li><b className="text-foreground">Fixed link on chip:</b> the exact web link is stored on the chip. Tapping opens that link. Changing it means rewriting the chip.</li>
          <li><b className="text-foreground">Smart link:</b> the chip stores a permanent platform link (…/s/CODE). You can change where it leads in the Activation centre without touching the chip.</li>
        </ul>
        <p className="mt-2 text-muted-foreground">
          {hasWebNfc() ? "This device supports writing NFC chips directly." : "This browser can't write NFC chips. Use Chrome on an Android phone with NFC, or an external NFC writer and record the result here."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="hero" onClick={() => setOpen(true)}><Plus /> Register chips</Button>
        <Button variant="glass" onClick={exportPending} disabled={!chips.length}><Download /> Export chips to encode (CSV)</Button>
        <Select value={status} onValueChange={setStatus}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All chips</SelectItem>{(["pending", "encoded", "verified", "failed", "locked"] as ChipStatus[]).map((s) => <SelectItem key={s} value={s}>{chipDisplayStatus({ status: s, writable: false, business_id: "x" })[0]}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {!settings?.base_url && <p className="text-sm text-destructive">Set the website address in Configuration before registering smart-link chips.</p>}

      <div className="glass overflow-x-auto rounded-2xl">
        {isLoading ? <p className="p-4 text-muted-foreground">Loading…</p> : chips.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No chips registered yet.</p> : (
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="p-3">Chip</th><th>Mode</th><th>Link on chip</th><th>Status</th><th>Issued to</th><th /></tr></thead>
            <tbody>{chips.map((c) => {
              const sc = c.smart_code_id ? (codeMap as Record<string, { code: string; status: string; destination_kind: string; removed_mode: string | null; retired_at: string | null }>)[c.smart_code_id] : undefined;
              return (
                <tr key={c.id} className="border-t border-border/50">
                  <td className="p-3"><p className="font-medium">{c.label || "Unnamed chip"}</p><p className="text-xs text-muted-foreground">{c.chip_uid ? `Serial ${c.chip_uid}` : "Serial not read yet"}</p></td>
                  <td>{c.url_mode === "fixed" ? "Fixed link on chip" : <>Smart link{sc && <span className="block text-xs text-muted-foreground">Code {sc.code} · {sc.retired_at ? "retired — register a new chip" : sc.removed_mode ? `${sc.removed_mode} — restore it in Activation centre` : sc.status === "active" ? "active" : "set destination in Activation centre"}</span>}</>}</td>
                  <td className="max-w-64 truncate font-mono text-xs" title={c.target_url}>{c.target_url}</td>
                  <td className="space-x-1">{chipDisplayStatus({ status: c.status as ChipStatus, writable: c.writable, business_id: c.business_id }).map((l) => <Badge key={l} variant={l === "Failed" ? "destructive" : l === "Verified" || l === "Locked" ? "default" : "secondary"}>{l}</Badge>)}</td>
                  <td>{bizName(c.business_id)}</td>
                  <td className="pr-3 text-right"><Button size="sm" variant="glass" onClick={() => setEncode(c)}><Nfc /> Encode</Button></td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
      {open && <RegisterDialog onClose={() => setOpen(false)} />}
      {encode && <EncodeDialog chip={encode} onClose={() => setEncode(null)} />}
    </div>
  );
}

function RegisterDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const productsQuery = useScProducts();
  const products = productsQuery.data ?? [];
  const businessQuery = useScBusinesses();
  const businesses = businessQuery.data ?? [];
  const [label, setLabel] = useState("");
  const [count, setCount] = useState(1);
  const [productId, setProductId] = useState<string | null>(null);
  const [mode, setMode] = useState<"smart" | "fixed">("smart");
  const [url, setUrl] = useState("");
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const refsQuery = useScBusinessRefs(businessId);
  const refs = refsQuery.data;
  const [completed, setCompleted] = useState(0);
  const [halted, setHalted] = useState(false);
  const bad = mode === "fixed" && !isSafeHttpsUrl(url.trim());

  const save = useMutation({
    mutationFn: async () => {
      if (!validQuantity(count, 200) || halted) throw new Error("Choose a whole quantity between 1 and 200");
      for (let i = 1; i <= count; i++) {
        const { error } = await supabase.rpc("create_nfc_chip", {
          _label: count > 1 ? `${label.trim()} #${i}` : label.trim(), _product_id: productId as string, _url_mode: mode, _fixed_url: mode === "fixed" ? url.trim() : "",
          _business_id: businessId as string, _branch_id: branchId as string, _staff_id: staffId as string,
        });
        if (error) { setHalted(true); throw new Error(`${i - 1} chips confirmed. Registration stopped; review the list before starting a new registration. ${error.message}`); }
        setCompleted(i);
      }
    },
    onSuccess: () => { toast.success(`${count} chip${count > 1 ? "s" : ""} registered — ready to encode`); qc.invalidateQueries({ queryKey: ["sc"] }); onClose(); },
    onError: (e) => { toast.error(errText(e)); qc.invalidateQueries({ queryKey: ["sc"] }); },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Register NFC chips</DialogTitle><DialogDescription>Cards, stickers, keychains, tabletop tags and more.</DialogDescription></DialogHeader>
        {!readsReady([productsQuery, businessQuery, ...(businessId ? [refsQuery] : [])]) ? <ReadState reads={[productsQuery, businessQuery, ...(businessId ? [refsQuery] : [])]} /> : <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2"><Label>Label</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Review card" maxLength={100} /></div>
            <div><Label>How many</Label><Input type="number" min={1} max={200} value={count} onChange={(e) => setCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} /></div>
          </div>
          <div><Label>Product</Label>
            <Select value={productId ?? NONE} onValueChange={(v) => setProductId(v === NONE ? null : v)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>No product</SelectItem>{products.filter((p) => p.format.startsWith("nfc") || p.format === "combo_card").map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>Link mode</Label>
            <Select value={mode} onValueChange={(v) => setMode(v as "smart" | "fixed")}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="smart">Smart link (destination changeable later)</SelectItem><SelectItem value="fixed">Fixed link stored on chip</SelectItem></SelectContent>
            </Select>
          </div>
          {mode === "fixed" && <div><Label>Exact web link to store (https://…)</Label><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />{bad && url && <p className="text-xs text-destructive">Enter a full https:// link</p>}</div>}
          <div><Label>Issue to business (optional)</Label>
            <Select value={businessId ?? NONE} onValueChange={(v) => { setBusinessId(v === NONE ? null : v); setBranchId(null); setStaffId(null); }}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>Unassigned</SelectItem>{businesses.map((b) => <SelectItem key={b.id} value={b.id}>{b.name || `#${b.id}`}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {businessId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Branch</Label><Select value={branchId ?? NONE} onValueChange={(v) => setBranchId(v === NONE ? null : v)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Whole business</SelectItem>{refs?.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent></Select></div>
              <div><Label>Staff member</Label><Select value={staffId ?? NONE} onValueChange={(v) => setStaffId(v === NONE ? null : v)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Nobody</SelectItem>{refs?.staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.display_name || s.full_name}</SelectItem>)}</SelectContent></Select></div>
            </div>
          )}
        </div>}
        {(completed > 0 || halted) && <p role="status" className="text-sm">{completed} chips confirmed.{halted ? " Registration stopped. Close this form and review the list before continuing." : ""}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="hero" disabled={bad || !validQuantity(count, 200) || halted || save.isPending || !readsReady([productsQuery, businessQuery, ...(businessId ? [refsQuery] : [])])} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="animate-spin" />} Register</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EncodeDialog({ chip, onClose }: { chip: Chip; onClose: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [lockAsk, setLockAsk] = useState(false);
  const [ext, setExt] = useState({ action: "write" as "write" | "verify" | "lock", url: "", uid: "", success: "yes", note: "" });
  const currentQuery = useQuery({
    queryKey: ["sc", "chip", chip.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("nfc_chips").select("*").eq("id", chip.id).single();
      if (error) throw error;
      return data;
    },
  });
  const logsQuery = useQuery({
    queryKey: ["sc", "chip-logs", chip.id],
    queryFn: async () => {
      return readAllPages((from, to) => supabase.from("nfc_encoding_logs").select("*").eq("chip_id", chip.id).order("created_at", { ascending: false }).order("id").range(from, to));
    },
  });
  const current = currentQuery.data ?? chip;
  const logs = logsQuery.data ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: ["sc"] });
  const st = current.status as ChipStatus;

  async function run(step: string, fn: () => Promise<void>) {
    setBusy(step);
    try { await fn(); } catch (e) { toast.error(errText(e)); } finally { setBusy(null); refresh(); }
  }

  const writeWeb = () => run("write", async () => {
    const r = webNfc();
    if (!r) throw new Error("This browser can't write NFC chips");
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 30000);
    toast.info("Hold the chip against the back of the phone…");
    try {
      await r.write({ records: [{ recordType: "url", data: current.target_url }] }, { overwrite: true, signal: ctl.signal });
    } catch (e) {
      await record(current.id, "write", "web_nfc", current.target_url, "", false, errText(e)).catch(() => undefined);
      throw new Error(`Write failed: ${errText(e)}`);
    } finally { clearTimeout(t); }
    try {
      const res = await record(current.id, "write", "web_nfc", current.target_url, "", true, "Written with Web NFC");
      if (res === "ok") toast.success("Written. Now read it back to verify."); else toast.error(res ?? "Write not accepted");
    } catch { throw new Error("The chip was written, but the result could not be saved. Read it back before doing anything else."); }
  });

  const verifyWeb = () => run("verify", async () => {
    const r = webNfc();
    if (!r) throw new Error("This browser can't read NFC chips");
    const ctl = new AbortController();
    toast.info("Hold the chip against the phone to read it back…");
    const result = await new Promise<{ url: string; uid: string }>((resolve, reject) => {
      const t = setTimeout(() => { ctl.abort(); reject(new Error("No chip read within 30 seconds")); }, 30000);
      r.addEventListener("reading", (e) => { clearTimeout(t); ctl.abort(); resolve({ url: urlFromNdefRecords(e.message.records) ?? "", uid: e.serialNumber ?? "" }); }, { once: true });
      r.addEventListener("readingerror", () => { clearTimeout(t); ctl.abort(); reject(new Error("The chip couldn't be read")); }, { once: true });
      r.scan({ signal: ctl.signal }).catch((err: unknown) => { clearTimeout(t); reject(err instanceof Error ? err : new Error("Scan failed")); });
    });
    const res = await record(current.id, "verify", "web_nfc", result.url, result.uid, !!result.url, result.url ? "Read back with Web NFC" : "No link found on chip");
    if (res === "ok") toast.success("Verified — the chip holds the right link"); else toast.error(res ?? "Verification failed");
  });

  const lockWeb = () => run("lock", async () => {
    const r = webNfc();
    if (!r?.makeReadOnly) throw new Error("This browser can't lock NFC chips — use an external writer");
    toast.info("Hold the chip against the phone to lock it…");
    try {
      await r.makeReadOnly();
    } catch (e) {
      await record(current.id, "lock", "web_nfc", current.target_url, "", false, errText(e)).catch(() => undefined);
      throw new Error(`Lock failed: ${errText(e)}`);
    }
    try {
      const res = await record(current.id, "lock", "web_nfc", current.target_url, "", true, "Locked with Web NFC");
      if (res === "ok") toast.success("Chip locked permanently"); else toast.error(res ?? "Lock record not accepted");
    } catch { throw new Error("The chip was physically locked, but the result could not be saved. Confirm with an external reader; do not try to write it again."); }
  });

  const saveExternal = () => run("external", async () => {
    const problem = externalEncodingProblem(ext.action, st, ext.success === "yes", ext.url.trim());
    if (problem) throw new Error(problem);
    const res = await record(current.id, ext.action, "external_writer", ext.action === "lock" ? current.target_url : ext.url.trim(), ext.uid.trim(), ext.success === "yes", `External writer. ${ext.note}`.trim());
    if (res === "ok") toast.success("Result recorded"); else toast.error(res ?? "Not accepted");
    setExt({ ...ext, url: "", note: "" });
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Encode “{current.label || "chip"}”</DialogTitle>
          <DialogDescription>{current.url_mode === "fixed" ? "Fixed link — this exact link will be stored on the chip." : "Smart link — the chip stores a permanent platform link; its destination is set in the Activation centre."}</DialogDescription>
        </DialogHeader>
        {!readsReady([currentQuery, logsQuery]) ? <ReadState reads={[currentQuery, logsQuery]} /> : <div className="space-y-4 text-sm">
          <LogRetentionControl logKey="nfc_encoding_logs" label="NFC Encoding Logs" onCleared={() => void refresh()} />
          <div className="rounded-xl border border-border/60 p-3">
            <p className="text-xs text-muted-foreground">Link to write (NDEF URL record)</p>
            <div className="flex items-center gap-2"><p className="break-all font-mono">{current.target_url}</p>
              <Button size="sm" variant="ghost" aria-label="Copy link" onClick={() => { void navigator.clipboard.writeText(current.target_url).then(() => toast.success("Copied"), () => toast.error("The link could not be copied")); }}><Copy /></Button></div>
            <div className="mt-2 flex flex-wrap gap-1">{chipDisplayStatus({ status: st, writable: current.writable, business_id: current.business_id }).map((l) => <Badge key={l} variant="secondary">{l}</Badge>)}</div>
            {current.chip_uid && <p className="mt-1 text-xs text-muted-foreground">Serial: {current.chip_uid}</p>}
            {st === "locked" && <p className="mt-2 text-destructive">This chip is locked. It can't be rewritten.</p>}
          </div>

          {hasWebNfc() && (
            <div className="flex flex-wrap gap-2">
              <Button variant="hero" disabled={!canWriteChip({ status: st }) || !!busy} onClick={writeWeb}>{busy === "write" ? <Loader2 className="animate-spin" /> : <Nfc />} {st === "pending" ? "Write to chip" : "Rewrite chip"}</Button>
              <Button variant="glass" disabled={!!busy} onClick={verifyWeb}>{busy === "verify" ? <Loader2 className="animate-spin" /> : <ScanLine />} Read back &amp; verify</Button>
              <Button variant="glass" disabled={!canLockChip({ status: st }) || !!busy} onClick={() => setLockAsk(true)}><Lock /> Lock permanently</Button>
            </div>
          )}

          <div className="rounded-xl border border-border/60 p-3">
            <p className="font-medium">External NFC writer</p>
            <ol className="mt-1 list-decimal pl-5 text-muted-foreground">
              <li>Copy the link above into your NFC writer app or USB writer as a URL record.</li>
              <li>Write the chip, then read it back with the writer.</li>
              <li>Paste the link the writer read from the chip below. Only what the writer actually reports is recorded.</li>
            </ol>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div><Label>Step</Label>
                <Select value={ext.action} onValueChange={(v) => setExt({ ...ext, action: v as "write" | "verify" | "lock" })}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="write">Written</SelectItem><SelectItem value="verify">Read back (verify)</SelectItem><SelectItem value="lock" disabled={!canLockChip({ status: st })}>Locked</SelectItem></SelectContent></Select></div>
              <div><Label>Did it succeed?</Label>
                <Select value={ext.success} onValueChange={(v) => setExt({ ...ext, success: v })}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="yes">Yes</SelectItem><SelectItem value="no">No — it failed</SelectItem></SelectContent></Select></div>
              {ext.action !== "lock" && <div className="sm:col-span-2"><Label>Link reported by the writer</Label><Input value={ext.url} onChange={(e) => setExt({ ...ext, url: e.target.value })} placeholder="https://…" /></div>}
              <div><Label>Chip serial / UID (if shown)</Label><Input value={ext.uid} onChange={(e) => setExt({ ...ext, uid: e.target.value })} /></div>
              <div><Label>Notes</Label><Textarea rows={1} value={ext.note} onChange={(e) => setExt({ ...ext, note: e.target.value })} /></div>
            </div>
            <Button className="mt-2" variant="glass" disabled={!!busy || (ext.action !== "verify" && st === "locked")} onClick={saveExternal}>{busy === "external" && <Loader2 className="animate-spin" />} Record result</Button>
          </div>

          <div>
            <p className="font-medium">Encoding log</p>
            {logs.length === 0 ? <p className="text-muted-foreground">Nothing recorded yet.</p> : (
              <ul className="mt-1 space-y-1">{logs.map((l) => (
                <li key={l.id} className="rounded-lg border border-border/50 p-2 text-xs">
                  <span className={l.success ? "font-medium" : "font-medium text-destructive"}>{l.action} · {l.success ? "success" : "failed"}</span> · {l.method === "web_nfc" ? "this device" : "external writer"} · {new Date(l.created_at).toLocaleString()}
                  {l.url && <p className="break-all font-mono text-muted-foreground">{l.url}</p>}
                  {l.detail && <p className="text-muted-foreground">{l.detail}</p>}
                </li>
              ))}</ul>
            )}
          </div>
        </div>}
        <AlertDialog open={lockAsk} onOpenChange={setLockAsk}>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Lock this chip permanently?</AlertDialogTitle>
              <AlertDialogDescription>A locked chip can never be rewritten. {current.url_mode === "smart" ? "Its destination can still be changed in the Activation centre." : "The stored link can never change."}</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { setLockAsk(false); lockWeb(); }}>Lock chip</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
