import { readAllPages } from "@/lib/complete-read";
import { ReadState, readsReady } from "./ReadState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, Ban, ExternalLink, History, Loader2, Pencil, Printer, RotateCcw, Search, Trash2 } from "lucide-react";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { smartCan } from "@/lib/platform-admin";
import { smartLifecyclePerm } from "@/lib/bulk-qr/permissions";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  activationProblem,
  matchingCodes,
  chunk,
  DESTINATION_LABELS,
  destinationFor,
  liveState,
  SMART_STATUS_LABELS,
  smartLink,
  actionsForView,
  INVENTORY_VIEW_LABELS,
  LIFECYCLE_LABELS,
  type InventoryView,
  type LifecycleAction,
  type DestinationKind,
  type SmartStatus,
} from "@/lib/smart-connect";
import { errText, NONE, useScBusinessRefs, useScBusinesses, useScSettings } from "./data";
import { openPrintSheet } from "./print";
import { SheetColorsPanel, useSheetColors } from "./sheet-colors";
import { BulkLifecycleDialog } from "./BulkLifecycleDialog";
import { MasterQrControl } from "@/components/admin/MasterQrControl";
import { operationalQr } from "@/lib/qr-lifecycle";
import { DeletedQrCodes } from "@/components/manage/DeletedQrCodes";

type Code = Database["public"]["Tables"]["smart_codes"]["Row"];

const toLocal = (v: string | null) => (v ? new Date(new Date(v).getTime() - new Date(v).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

/** Printed QR inventory + activation centre + business/branch assignment. Destinations change without reprinting. */
export function ActivationPanel() {
  const qc = useQueryClient();
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const businessQuery = useScBusinesses();
  const businesses = businessQuery.data ?? [];
  const settingsQuery = useScSettings();
  const settings = settingsQuery.data;
  const base = settings?.base_url ?? "";
  const [status, setStatus] = useState<string>("all");
  const [kind, setKind] = useState<string>("all");
  const [biz, setBiz] = useState<string>("all");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<Code | null>(null);
  const [historyFor, setHistoryFor] = useState<Code | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [view, setView] = useState<InventoryView>("active");
  const [lifecycle, setLifecycle] = useState<LifecycleAction | null>(null);
  const selectingAll = false;

  /** The same filters for the visible list and for "select all matching". */
  function filtered() {
    let query = supabase.from("smart_codes").select("*");
    if (view === "active") query = query.is("deleted_at", null).is("removed_at", null).is("retired_at", null);
    else if (view === "deleted") query = query.not("deleted_at", "is", null);
    else if (view === "retired") query = query.is("deleted_at", null).not("retired_at", "is", null);
    else query = query.is("deleted_at", null).eq("removed_mode", view).is("retired_at", null);
    if (view === "active" && status !== "all") query = query.eq("status", status as SmartStatus);
    if (kind !== "all") query = query.eq("kind", kind);
    if (biz === "unassigned") query = query.is("business_id", null);
    else if (biz !== "all") query = query.eq("business_id", biz);
    return query;
  }

  const codesQuery = useQuery({
    queryKey: ["sc", "codes", view, status, kind, biz],
    queryFn: async () => {
      return readAllPages((from, to) => filtered().order("created_at", { ascending: false }).order("id").range(from, to));
    },
  });

  const codes = codesQuery.data ?? [];
  const isLoading = codesQuery.isLoading;
  const shown = matchingCodes(view === "active" ? codes.filter(operationalQr) : codes, q);
  async function selectAllMatching() { setSelected(new Set(shown.map((code) => code.id))); }
  const bizName = (id: string | null) => (id ? businesses.find((b) => b.id === id)?.name ?? `#${id}` : "—");

  const bulkStatus = useMutation({
    mutationFn: async (to: SmartStatus) => {
      const ids = [...selected];
      let done = 0;
      for (const part of chunk(ids, 100)) {
        const { data, error } = await supabase.from("smart_codes").update({ status: to }).in("id", part).select("id");
        if (error) { await qc.invalidateQueries({ queryKey: ["sc"] }); throw new Error(`${done} codes saved; remaining codes were not confirmed: ${error.message}`); }
        done += data.length;
      }
      return done;
    },
    onSuccess: (n) => { toast.success(`${n} codes updated`); setSelected(new Set()); qc.invalidateQueries({ queryKey: ["sc"] }); },
    onError: (e) => toast.error(errText(e)),
  });

  function toggle(id: string) {
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  const [sheetColors] = useSheetColors();
  async function printSelected() {
    if (!base) { toast.error("Set the website address in Configuration first"); return; }
    const items = codes.filter((c) => selected.has(c.id));
    try { await openPrintSheet(items.map((c) => ({ code: c.code, url: smartLink(base, c.code, c.kind === "nfc" ? "nfc" : "qr"), caption: c.label })), "sticker", "Selected codes", undefined, sheetColors); }
    catch (e) { toast.error(errText(e)); }
  }

  if (!readsReady([businessQuery, settingsQuery, codesQuery])) return <ReadState reads={[businessQuery, settingsQuery, codesQuery]} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search code, label or campaign" value={q} onChange={(e) => { setQ(e.target.value); setSelected(new Set()); }} />
        </div>
        <Select value={view} onValueChange={(v) => { setView(v as InventoryView); setSelected(new Set()); }}><SelectTrigger className="w-44" aria-label="Inventory view"><SelectValue /></SelectTrigger>
          <SelectContent>{(Object.keys(INVENTORY_VIEW_LABELS) as InventoryView[]).map((v) => <SelectItem key={v} value={v}>{INVENTORY_VIEW_LABELS[v]}</SelectItem>)}</SelectContent>
        </Select>
        {view === "active" && <Select value={status} onValueChange={(v) => { setStatus(v); setSelected(new Set()); }}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All statuses</SelectItem>{(Object.keys(SMART_STATUS_LABELS) as SmartStatus[]).map((s) => <SelectItem key={s} value={s}>{SMART_STATUS_LABELS[s]}</SelectItem>)}</SelectContent>
        </Select>}
        <Select value={kind} onValueChange={(v) => { setKind(v); setSelected(new Set()); }}><SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">QR and NFC</SelectItem><SelectItem value="qr">Printed QR</SelectItem><SelectItem value="nfc">NFC smart links</SelectItem></SelectContent>
        </Select>
        <Select value={biz} onValueChange={(v) => { setBiz(v); setSelected(new Set()); }}><SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All businesses</SelectItem><SelectItem value="unassigned">Unassigned</SelectItem>{businesses.map((b) => <SelectItem key={b.id} value={b.id}>{b.name || `#${b.id}`}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button size="sm" variant="ghost" disabled={selectingAll || shown.length === 0} onClick={selectAllMatching}>
          {selectingAll && <Loader2 className="animate-spin" />} Select all matching
        </Button>
        {view !== "active" && <span className="text-muted-foreground">{view === "retired" ? "Retired codes are permanently out of use and can't be changed." : "These codes are switched off. Restore them to use them again."}</span>}
      </div>

      {selected.size > 0 && (
        <div className="glass flex flex-wrap items-center gap-2 rounded-2xl p-3 text-sm">
          <span className="font-medium">{selected.size} selected</span>
          {view === "active" && <>
            <Button size="sm" variant="hero" onClick={() => setBulkOpen(true)}>Assign &amp; set destination</Button>
            <Button size="sm" variant="glass" disabled={bulkStatus.isPending} onClick={() => bulkStatus.mutate("active")}>Activate</Button>
            <Button size="sm" variant="glass" disabled={bulkStatus.isPending} onClick={() => bulkStatus.mutate("inactive")}>Deactivate</Button>
            <Button size="sm" variant="glass" disabled={bulkStatus.isPending} onClick={() => bulkStatus.mutate("disabled")}>Disable</Button>
            <Button size="sm" variant="glass" onClick={printSelected}><Printer /> Print</Button>
            <SheetColorsPanel className="basis-full" />
          </>}
          {actionsForView(view).filter((a) => a !== "purge" && !!access && smartCan(access, smartLifecyclePerm(a))).map((a) => (
            <Button key={a} size="sm" variant={a === "purge" || a === "soft_delete" || a === "retire" || a === "revoke" ? "destructive" : "glass"} onClick={() => setLifecycle(a)}>
              {a === "restore" ? <RotateCcw /> : a === "archive" ? <Archive /> : a === "mark_printed" ? <Printer /> : a === "revoke" ? <Ban /> : <Trash2 />} {LIFECYCLE_LABELS[a].label}
            </Button>
          ))}
          <MasterQrControl source="smart" ids={[...selected]} linkedCount={codes.filter((c) => selected.has(c.id) && !!c.business_id).length} onDone={() => setSelected(new Set())} />
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      <div className="glass overflow-x-auto rounded-2xl">
        {isLoading ? <p className="p-4 text-muted-foreground">Loading…</p> : shown.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No codes match. Generate a batch in “QR batches & print”.</p> : (
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr className="text-left text-muted-foreground">
              <th className="p-3"><Checkbox aria-label="Select all" checked={shown.length > 0 && shown.every((c) => selected.has(c.id))} onCheckedChange={(v) => setSelected(v ? new Set(shown.map((c) => c.id)) : new Set())} /></th>
              <th>Code</th><th>Status</th><th>Business</th><th>Destination</th><th>Campaign</th><th>{view === "deleted" ? "Deletion details" : "Expires"}</th><th />
            </tr></thead>
            <tbody>{shown.map((c) => {
              const live = liveState(c.status as SmartStatus, c.activate_at, c.expires_at);
              return (
                <tr key={c.id} className="border-t border-border/50">
                  <td className="p-3"><Checkbox aria-label={`Select ${c.code}`} checked={selected.has(c.id)} onCheckedChange={() => toggle(c.id)} /></td>
                  <td><p className="font-mono font-semibold">{c.code}</p><p className="text-xs text-muted-foreground">{c.kind === "nfc" ? "NFC smart link" : "Printed QR"} · {c.label}{c.printed_at ? " · printed" : ""}</p>{c.remove_reason && <p className="text-xs text-muted-foreground">Reason: {c.remove_reason}</p>}</td>
                  <td><Badge variant={c.status === "active" ? "default" : "secondary"}>{c.retired_at ? "Retired" : c.removed_mode === "archived" ? "Archived" : c.removed_mode === "deleted" ? "Deleted" : SMART_STATUS_LABELS[c.status as SmartStatus]}</Badge>{c.status === "active" && live !== "active" && <p className="text-xs text-muted-foreground">{live === "scheduled" ? "Starts later" : "Expired"}</p>}</td>
                  <td>{bizName(c.business_id)}</td>
                  <td>{DESTINATION_LABELS[c.destination_kind as DestinationKind]}{c.landing_slug ? ` · ${c.landing_slug}` : ""}</td>
                  <td>{c.campaign || "—"}</td>
                  <td>{view === "deleted" ? <div className="max-w-48 space-y-1 text-xs"><p>{c.deleted_at ? new Date(c.deleted_at).toLocaleString() : "—"}</p><p className="break-all text-muted-foreground">By {c.deleted_by ?? "Unknown"}</p><p>Previous status: {c.status_before_remove ? SMART_STATUS_LABELS[c.status_before_remove as SmartStatus] : "Inactive"}</p></div> : c.expires_at ? new Date(c.expires_at).toLocaleDateString() : "—"}</td>
                  <td className="whitespace-nowrap pr-3 text-right">
                    <Button size="sm" variant="ghost" aria-label="History" onClick={() => setHistoryFor(c)}><History /></Button>
                    {!c.retired_at && !c.removed_at && <Button size="sm" variant="glass" onClick={() => setEdit(c)}><Pencil /> Manage</Button>}
                    {!c.retired_at && !c.deleted_at && <Button size="sm" variant="destructive" aria-label={`Delete QR ${c.code}`} onClick={() => { setSelected(new Set([c.id])); setLifecycle("soft_delete"); }}><Trash2 /> Delete</Button>}
                    {c.deleted_at && <Button size="sm" variant="outline" aria-label={`Restore QR ${c.code}`} onClick={() => { setSelected(new Set([c.id])); setLifecycle("restore"); }}><RotateCcw /> Restore</Button>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>


      {view === "deleted" && <DeletedQrCodes />}
      {edit && <CodeDialog code={edit} onClose={() => setEdit(null)} />}
      {bulkOpen && <CodeDialog bulkIds={[...selected]} onClose={() => { setBulkOpen(false); setSelected(new Set()); }} />}
      {lifecycle && <BulkLifecycleDialog ids={[...selected]} action={lifecycle} onClose={() => { setLifecycle(null); setSelected(new Set()); }} />}
      {historyFor && <HistoryDialog code={historyFor} onClose={() => setHistoryFor(null)} />}
    </div>
  );
}

function CodeDialog({ code, bulkIds, onClose }: { code?: Code; bulkIds?: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const businessQuery = useScBusinesses();
  const businesses = businessQuery.data ?? [];
  const [businessId, setBusinessId] = useState<string | null>(code?.business_id ?? null);
  const [branchId, setBranchId] = useState<string | null>(code?.branch_id ?? null);
  const [staffId, setStaffId] = useState<string | null>(code?.staff_id ?? null);
  const [dest, setDest] = useState<DestinationKind>(code && code.destination_kind !== "none" ? (code.destination_kind as DestinationKind) : "review");
  const [slug, setSlug] = useState(code?.landing_slug ?? "");
  const [url, setUrl] = useState(code?.custom_url ?? "");
  const [campaign, setCampaign] = useState(code?.campaign ?? "");
  const [label, setLabel] = useState(code?.label ?? "");
  const [activateAt, setActivateAt] = useState(toLocal(code?.activate_at ?? null));
  const [expiresAt, setExpiresAt] = useState(toLocal(code?.expires_at ?? null));
  const [status, setStatus] = useState<SmartStatus>((code?.status as SmartStatus) ?? "active");
  const [replacement, setReplacement] = useState("");
  const refsQuery = useScBusinessRefs(businessId);
  const refs = refsQuery.data;

  const draft = { destination_kind: dest, business_id: businessId, landing_slug: slug, staff_id: staffId, custom_url: url.trim(), activate_at: fromLocal(activateAt), expires_at: fromLocal(expiresAt) };
  const activateProblem = activationProblem(draft);
  const problem = status === "active" ? activateProblem : null;
  const staffCode = refs?.staff.find((s) => s.id === staffId)?.appreciation_code ?? null;
  const preview = destinationFor(code?.code ?? "PREVIEW2", { destination_kind: dest, business_id: businessId, landing_slug: slug, staff_code: staffCode, custom_url: url.trim() });

  const save = useMutation({
    mutationFn: async (forceStatus?: SmartStatus) => {
      const nextStatus = forceStatus ?? status;
      let replaced_by: string | null | undefined = undefined;
      if (nextStatus === "replaced" && replacement.trim()) {
        const { data, error } = await supabase.from("smart_codes").select("id").eq("code", replacement.trim().toUpperCase()).is("deleted_at", null).is("removed_at", null).is("retired_at", null).maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Replacement code not found");
        replaced_by = data.id;
      }
      const patch = {
        business_id: businessId, branch_id: branchId, staff_id: staffId, destination_kind: dest,
        landing_slug: dest === "landing" || dest === "offer" ? slug : "", custom_url: dest === "custom" ? url.trim() : "",
        campaign: campaign.trim().slice(0, 80), activate_at: draft.activate_at, expires_at: draft.expires_at, status: nextStatus,
        ...(code ? { label: label.trim().slice(0, 120) } : {}),
        ...(replaced_by !== undefined ? { replaced_by } : {}),
      };
      const ids = code ? [code.id] : bulkIds ?? [];
      let done = 0;
      for (const part of chunk(ids, 100)) {
        const { data, error } = await supabase.from("smart_codes").update(patch).in("id", part).select("id");
        if (error) { await qc.invalidateQueries({ queryKey: ["sc"] }); throw new Error(`${done} codes saved; remaining codes were not confirmed: ${error.message}`); }
        done += data.length;
      }
      if (done !== ids.length) throw new Error(`${done} of ${ids.length} codes saved. Reload before retrying.`);
    },
    onSuccess: () => { toast.success(code ? "Code saved" : `${bulkIds?.length ?? 0} codes saved`); qc.invalidateQueries({ queryKey: ["sc"] }); onClose(); },
    onError: (e) => toast.error(errText(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{code ? <>Manage code <span className="font-mono">{code.code}</span></> : `Assign ${bulkIds?.length ?? 0} codes`}</DialogTitle>
          <DialogDescription>The printed image never changes — only where the code sends people.</DialogDescription>
        </DialogHeader>
        {!readsReady([businessQuery, ...(businessId ? [refsQuery] : [])]) ? <ReadState reads={[businessQuery, ...(businessId ? [refsQuery] : [])]} /> : <div className="grid gap-3">
          {code && <div><Label>Label</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} /></div>}
          <div><Label>Business</Label>
            <Select value={businessId ?? NONE} onValueChange={(v) => { setBusinessId(v === NONE ? null : v); setBranchId(null); setStaffId(null); setSlug(""); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>Unassigned</SelectItem>{businesses.map((b) => <SelectItem key={b.id} value={b.id}>{b.name || `#${b.id}`}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {businessId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Branch</Label>
                <Select value={branchId ?? NONE} onValueChange={(v) => setBranchId(v === NONE ? null : v)}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>Whole business</SelectItem>{refs?.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Staff member</Label>
                <Select value={staffId ?? NONE} onValueChange={(v) => setStaffId(v === NONE ? null : v)}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>Nobody</SelectItem>{refs?.staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.display_name || s.full_name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          )}
          <div><Label>Destination</Label>
            <Select value={dest} onValueChange={(v) => setDest(v as DestinationKind)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(DESTINATION_LABELS) as DestinationKind[]).map((k) => <SelectItem key={k} value={k}>{DESTINATION_LABELS[k]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {dest === "landing" && (
            <div><Label>Landing page</Label>
              <Select value={slug || NONE} onValueChange={(v) => setSlug(v === NONE ? "" : v)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Choose…</SelectItem>{refs?.landings.map((l) => <SelectItem key={l.slug} value={l.slug}>{l.title || l.slug}{l.status !== "published" ? " (not published)" : ""}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {dest === "offer" && <div><Label>Promotional offer</Label><Select value={slug || NONE} onValueChange={(value) => setSlug(value === NONE ? "" : value)}><SelectTrigger aria-label="Promotional offer"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={NONE}>Choose…</SelectItem>{refs?.offers.map((offer) => <SelectItem key={offer.code} value={offer.code}>{offer.title} · {offer.code}</SelectItem>)}</SelectContent></Select></div>}
          {dest === "custom" && <div><Label>Web link (https://…)</Label><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></div>}
          <div><Label>Campaign (optional)</Label><Input value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={80} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Start (optional)</Label><Input type="datetime-local" value={activateAt} onChange={(e) => setActivateAt(e.target.value)} /></div>
            <div><Label>Expires (optional)</Label><Input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></div>
          </div>
          <div><Label>Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as SmartStatus)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(SMART_STATUS_LABELS) as SmartStatus[]).filter((s) => code || ["active", "inactive", "disabled"].includes(s)).map((s) => <SelectItem key={s} value={s}>{SMART_STATUS_LABELS[s]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {status === "replaced" && code && <div><Label>Replacement code</Label><Input value={replacement} onChange={(e) => setReplacement(e.target.value)} placeholder="e.g. AB3K9QW2" /></div>}
          {problem ? <p className="text-sm text-destructive">{problem}</p> : preview && (
            <p className="text-sm text-muted-foreground">Opens: <a className="text-primary underline" href={preview} target="_blank" rel="noreferrer">{preview} <ExternalLink className="inline size-3" /></a> (test without counting a visit)</p>
          )}
        </div>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant={status === "active" ? "hero" : "glass"} disabled={!!problem || save.isPending || !readsReady([businessQuery, ...(businessId ? [refsQuery] : [])])} onClick={() => save.mutate(undefined)}>{save.isPending && <Loader2 className="animate-spin" />} Save</Button>
          {status !== "active" && <Button variant="hero" disabled={!!activateProblem || save.isPending || !readsReady([businessQuery, ...(businessId ? [refsQuery] : [])])} title={activateProblem ?? ""} onClick={() => save.mutate("active")}>Save &amp; activate</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ code, onClose }: { code: Code; onClose: () => void }) {
  const historyQuery = useQuery({
    queryKey: ["sc", "history", code.id],
    queryFn: async () => {
      const [h, s] = await Promise.all([
        readAllPages((from, to) => supabase.from("smart_code_history").select("id, action, details, created_at").eq("code_id", code.id).order("created_at", { ascending: false }).order("id").range(from, to)),
        readAllPages((from, to) => supabase.from("smart_scan_events").select("via, resolved").eq("code_id", code.id).order("id").range(from, to)),
      ]);
      return { history: h, scans: s };
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>History of <span className="font-mono">{code.code}</span></DialogTitle>
          <DialogDescription>Every activation, assignment and destination change, plus recorded visits.</DialogDescription></DialogHeader>
        {!readsReady([historyQuery]) || !historyQuery.data ? <ReadState reads={[historyQuery]} /> : (
          <div className="space-y-3 text-sm">
            <p>Visits recorded: <b>{historyQuery.data.scans.filter((s) => s.resolved).length}</b> (QR {historyQuery.data.scans.filter((s) => s.resolved && s.via === "qr").length}, NFC {historyQuery.data.scans.filter((s) => s.resolved && s.via === "nfc").length}) · opened while inactive: {historyQuery.data.scans.filter((s) => !s.resolved).length}</p>
            <ul className="space-y-2">{historyQuery.data.history.map((h) => (
              <li key={h.id} className="rounded-xl border border-border/50 p-2">
                <p className="font-medium">{h.action.replace("status.", "Status → ")}</p>
                <p className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleString()}</p>
                <pre className="mt-1 whitespace-pre-wrap break-all text-xs text-muted-foreground">{JSON.stringify(h.details)}</pre>
              </li>
            ))}</ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
