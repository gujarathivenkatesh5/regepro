// Complete NFC Control System Dashboard — built directly inside Smart Connect (zero duplicate NFC module).
// Supports: KPI overview, live Mobile Web NFC diagnostics, Read/Inspect any NFC tag,
// Quick Write (1-step register + mobile NFC write), Continuous Batch Writer Queue for Android Chrome,
// Read-back verification (with URL mismatch warning), permanent locking, external writer logging,
// full chip inventory management (search/filter/CSV/delete), and global encoding logs with Clear & Auto-Clear.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  Lock,
  LockOpen,
  Nfc,
  Plus,
  Radio,
  RefreshCw,
  ScanLine,
  Search,
  Shield,
  SkipForward,
  Smartphone,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import { deleteNfcChip } from "@/lib/smart-connect-admin.functions";
import {
  buildNdefPayload,
  canEraseChip,
  canLockChip,
  canSoftLockChip,
  canUnlockChip,
  canWriteChip,
  chipDisplayStatus,
  chunk,
  decodeNdefRecords,
  detectMobileNfcSupport,
  externalEncodingProblem,
  isSafeHttpsUrl,
  urlFromNdefRecords,
  validQuantity,
  type ChipStatus,
  type NfcLogAction,
  type NfcPayloadKind,
} from "@/lib/smart-connect";
import { LogRetentionControl } from "@/components/admin/LogRetentionControl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ReadState, readsReady } from "./ReadState";
import { errText, NONE, useScBusinessRefs, useScBusinesses, useScProducts, useScSettings } from "./data";
import { downloadCsv } from "./print";

type Chip = Database["public"]["Tables"]["nfc_chips"]["Row"];
type EncodingLog = Database["public"]["Tables"]["nfc_encoding_logs"]["Row"];

// Minimal Web NFC typings (Chrome on Android). Not part of the standard DOM types yet.
type NdefRecord = { recordType: string; data?: DataView | null };
type NdefReadingEvent = Event & { serialNumber: string; message: { records: NdefRecord[] } };
type NdefWriteRecord =
  | { recordType: "empty" }
  | { recordType: "url" | "text"; data: string }
  | { recordType: "mime"; mediaType: string; data: Uint8Array };
type NdefReaderLike = {
  write(
    message: { records: NdefWriteRecord[] },
    opts?: { overwrite?: boolean; signal?: AbortSignal },
  ): Promise<void>;
  scan(opts?: { signal?: AbortSignal }): Promise<void>;
  makeReadOnly?(opts?: { signal?: AbortSignal }): Promise<void>;
  addEventListener(type: "reading", cb: (e: NdefReadingEvent) => void, opts?: { once?: boolean }): void;
  addEventListener(type: "readingerror", cb: () => void, opts?: { once?: boolean }): void;
};

function webNfc(): NdefReaderLike | null {
  const W =
    typeof window !== "undefined"
      ? (window as unknown as { NDEFReader?: new () => NdefReaderLike }).NDEFReader
      : undefined;
  return W ? new W() : null;
}

function getMobileSupport() {
  if (typeof window === "undefined") {
    return detectMobileNfcSupport({ hasNdefReader: false, isSecureContext: true, userAgent: "" });
  }
  return detectMobileNfcSupport({
    hasNdefReader: "NDEFReader" in window,
    isSecureContext: window.isSecureContext,
    userAgent: navigator.userAgent ?? "",
  });
}

function haptic(pattern: number | number[]) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {
    /* ignore */
  }
}

async function record(
  chipId: string,
  action: NfcLogAction,
  method: "web_nfc" | "external_writer",
  url: string,
  uid: string,
  success: boolean,
  detail: string,
) {
  const { data, error } = await supabase.rpc("record_nfc_encoding", {
    _chip_id: chipId,
    _action: action,
    _method: method,
    _url: url,
    _chip_uid: uid,
    _success: success,
    _detail: detail,
  });
  if (error) throw error;
  return data;
}

async function writeRecordsWithAbort(records: NdefWriteRecord[], signal: AbortSignal): Promise<void> {
  const r = webNfc();
  if (!r) throw new Error("This browser can't write NFC chips. Open on Chrome for Android.");
  await r.write({ records }, { overwrite: true, signal });
}

async function writeUrlWithAbort(url: string, signal: AbortSignal): Promise<void> {
  await writeRecordsWithAbort([{ recordType: "url", data: url }], signal);
}

async function eraseTagWithAbort(signal: AbortSignal): Promise<void> {
  await writeRecordsWithAbort([{ recordType: "empty" }], signal);
}

async function readTagWithAbort(
  signal: AbortSignal,
): Promise<{ url: string; uid: string; records: Array<{ type: string; value: string }> }> {
  const r = webNfc();
  if (!r) throw new Error("This browser can't read NFC chips. Open on Chrome for Android.");
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error("NFC scan cancelled."));
    signal.addEventListener("abort", onAbort, { once: true });
    r.addEventListener(
      "reading",
      (e) => {
        signal.removeEventListener("abort", onAbort);
        resolve({
          url: urlFromNdefRecords(e.message.records) ?? "",
          uid: e.serialNumber ?? "",
          records: decodeNdefRecords(e.message.records),
        });
      },
      { once: true },
    );
    r.addEventListener(
      "readingerror",
      () => {
        signal.removeEventListener("abort", onAbort);
        reject(new Error("The NFC chip couldn't be read. Hold it steady and try again."));
      },
      { once: true },
    );
    r.scan({ signal }).catch((err: unknown) => {
      signal.removeEventListener("abort", onAbort);
      reject(err instanceof Error ? err : new Error("NFC scan failed."));
    });
  });
}

/** Complete NFC Control System Dashboard inside Smart Connect → NFC encoding. */
export function NfcPanel() {
  const qc = useQueryClient();
  const deleteChipFn = useServerFn(deleteNfcChip);
  const businessQuery = useScBusinesses();
  const businesses = businessQuery.data ?? [];
  const settingsQuery = useScSettings();
  const settings = settingsQuery.data;

  const [subTab, setSubTab] = useState<"inventory" | "logs">("inventory");
  const [openRegister, setOpenRegister] = useState(false);
  const [openQuickWrite, setOpenQuickWrite] = useState(false);
  const [openInspector, setOpenInspector] = useState(false);
  const [openTools, setOpenTools] = useState(false);
  const [batchQueue, setBatchQueue] = useState<Chip[] | null>(null);
  const [encode, setEncode] = useState<Chip | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Chip | null>(null);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [modeFilter, setModeFilter] = useState<"all" | "smart" | "fixed">("all");
  const [bizFilter, setBizFilter] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [logFilter, setLogFilter] = useState<"all" | "success" | "failed">("all");

  const mobile = getMobileSupport();

  const chipsQuery = useQuery({
    queryKey: ["sc", "chips", "all"],
    queryFn: async () => {
      const [fixed, linked] = await Promise.all([
        readAllPages((from, to) =>
          supabase
            .from("nfc_chips")
            .select("*")
            .is("smart_code_id", null)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("nfc_chips")
            .select("*")
            .not("smart_code_id", "is", null)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
      ]);
      const activeIds = new Set<string>();
      for (const part of chunk([...new Set(linked.map((c) => c.smart_code_id as string))], 100)) {
        const rows = await readAllPages((from, to) =>
          supabase
            .from("smart_codes")
            .select("id")
            .in("id", part)
            .is("deleted_at", null)
            .is("removed_at", null)
            .is("retired_at", null)
            .order("id")
            .range(from, to),
        );
        rows.forEach((r) => activeIds.add(r.id));
      }
      const liveLinked = linked.filter((c) => c.smart_code_id && activeIds.has(c.smart_code_id));
      return [...fixed, ...liveLinked].sort(
        (a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
      );
    },
  });

  const allChips = chipsQuery.data ?? [];

  const codeMapQuery = useQuery({
    queryKey: ["sc", "chip-codes", allChips.map((c) => c.smart_code_id).join(",")],
    enabled: allChips.some((c) => c.smart_code_id),
    queryFn: async () => {
      const ids = allChips.map((c) => c.smart_code_id).filter((x): x is string => !!x);
      const rows = [];
      for (const part of chunk([...new Set(ids)], 100)) {
        const data = await readAllPages((from, to) =>
          supabase
            .from("smart_codes")
            .select("id, code, status, destination_kind, removed_mode, retired_at")
            .in("id", part)
            .is("deleted_at", null)
            .is("removed_at", null)
            .is("retired_at", null)
            .order("id")
            .range(from, to),
        );
        rows.push(...data);
      }
      return Object.fromEntries(rows.map((row) => [row.id, row]));
    },
  });

  const globalLogsQuery = useQuery({
    queryKey: ["sc", "all-nfc-logs"],
    enabled: subTab === "logs",
    queryFn: async (): Promise<EncodingLog[]> => {
      const { data, error } = await supabase
        .from("nfc_encoding_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      return data ?? [];
    },
  });

  const codeMap = (codeMapQuery.data ?? {}) as Record<
    string,
    { code: string; status: string; destination_kind: string; removed_mode: string | null; retired_at: string | null }
  >;
  const chipById = useMemo(() => new Map(allChips.map((c) => [c.id, c])), [allChips]);
  const bizName = (id: string | null) =>
    id ? (businesses.find((b) => b.id === id)?.name || `#${id}`) : "Unassigned";

  const stats = useMemo(() => {
    const out = { total: allChips.length, pending: 0, encoded: 0, verified: 0, failed: 0, locked: 0, smart: 0, fixed: 0 };
    for (const c of allChips) {
      if (c.status === "pending") out.pending += 1;
      else if (c.status === "encoded") out.encoded += 1;
      else if (c.status === "verified") out.verified += 1;
      else if (c.status === "failed") out.failed += 1;
      else if (c.status === "locked") out.locked += 1;
      if (c.url_mode === "smart") out.smart += 1;
      else out.fixed += 1;
    }
    return out;
  }, [allChips]);

  const filteredChips = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allChips.filter((c) => {
      if (status !== "all" && c.status !== status) return false;
      if (modeFilter !== "all" && c.url_mode !== modeFilter) return false;
      if (bizFilter === "unassigned" && c.business_id) return false;
      if (bizFilter !== "all" && bizFilter !== "unassigned" && c.business_id !== bizFilter) return false;
      if (!term) return true;
      const sc = c.smart_code_id ? codeMap[c.smart_code_id] : undefined;
      return `${c.label} ${c.chip_uid ?? ""} ${c.target_url} ${sc?.code ?? ""} ${bizName(c.business_id)}`
        .toLowerCase()
        .includes(term);
    });
  }, [allChips, status, modeFilter, bizFilter, search, codeMap, businesses]); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingWritable = useMemo(
    () => allChips.filter((c) => c.status === "pending" || c.status === "failed"),
    [allChips],
  );

  const selectedWritable = useMemo(
    () => allChips.filter((c) => selected.has(c.id) && canWriteChip({ status: c.status as ChipStatus })),
    [allChips, selected],
  );

  const deleteMut = useMutation({
    mutationFn: (chipId: string) => deleteChipFn({ data: { chipId } }),
    onSuccess: () => {
      toast.success("NFC chip deleted.");
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ["sc"] });
    },
    onError: (e) => toast.error(errText(e)),
  });

  function exportCsv(rows: Chip[]) {
    downloadCsv(
      "nfc-chips-to-encode.csv",
      [
        ["chip_id", "label", "mode", "status", "chip_uid", "business", "url_to_write"],
        ...rows.map((c) => [c.id, c.label, c.url_mode, c.status, c.chip_uid ?? "", bizName(c.business_id), c.target_url]),
      ],
    );
  }

  const filteredLogs = useMemo(() => {
    const rows = globalLogsQuery.data ?? [];
    if (logFilter === "success") return rows.filter((l) => l.success);
    if (logFilter === "failed") return rows.filter((l) => !l.success);
    return rows;
  }, [globalLogsQuery.data, logFilter]);

  if (
    !readsReady([
      businessQuery,
      settingsQuery,
      chipsQuery,
      ...(allChips.some((chip) => chip.smart_code_id) ? [codeMapQuery] : []),
    ])
  ) {
    return <ReadState reads={[businessQuery, settingsQuery, chipsQuery, codeMapQuery]} />;
  }

  const allShownSelected =
    filteredChips.length > 0 && filteredChips.every((c) => selected.has(c.id));

  return (
    <div className="space-y-4">
      {/* KPI Control Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="Total chips" value={stats.total} hint={`${stats.smart} smart · ${stats.fixed} fixed`} />
        <KpiCard label="Pending" value={stats.pending} tone={stats.pending > 0 ? "warning" : "default"} />
        <KpiCard label="Encoded" value={stats.encoded} />
        <KpiCard label="Verified" value={stats.verified} tone="success" />
        <KpiCard label="Failed" value={stats.failed} tone={stats.failed > 0 ? "danger" : "default"} />
        <KpiCard label="Locked" value={stats.locked} />
      </div>

      {/* Mobile NFC Control Banner */}
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`grid size-10 shrink-0 place-items-center rounded-xl border ${
                mobile.supported
                  ? "border-success/40 bg-success/10 text-success"
                  : "border-warning/40 bg-warning/10 text-warning"
              }`}
            >
              <Smartphone className="size-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold">{mobile.headline}</p>
                <Badge variant={mobile.supported ? "success" : "secondary"} className="text-[11px]">
                  {mobile.supported ? "Web NFC Live" : "External / Android Chrome"}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{mobile.guidance}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="hero"
              disabled={!settings?.base_url && !mobile.supported}
              onClick={() => setOpenQuickWrite(true)}
            >
              <Zap className="size-4" /> Quick write tag
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOpenInspector(true)}
            >
              <ScanLine className="size-4" /> Read / inspect tag
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={pendingWritable.length === 0}
              onClick={() => setBatchQueue(pendingWritable)}
            >
              <Radio className="size-4" /> Batch write ({pendingWritable.length})
            </Button>
            <Button size="sm" variant="glass" onClick={() => setOpenRegister(true)}>
              <Plus className="size-4" /> Register chips
            </Button>
            <Button size="sm" variant="outline" onClick={() => setOpenTools(true)}>
              <Shield className="size-4" /> Tag tools (Erase / Clone / Custom)
            </Button>
          </div>
        </div>
        {!settings?.base_url && (
          <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
            Set the website address in Configuration before registering Smart-link NFC chips.
          </p>
        )}
      </div>

      {/* Mode legend */}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">Smart link (recommended):</span> writes a permanent platform link (<code>…/s/CODE</code>). Change the destination anytime in Activation centre without touching the chip.
        </div>
        <div className="rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">Fixed link on chip:</span> writes an exact <code>https://</code> URL onto the chip. Changing it later requires rewriting (unless locked).
        </div>
      </div>

      {/* Inventory vs Global Encoding Logs */}
      <Tabs value={subTab} onValueChange={(v) => setSubTab(v as "inventory" | "logs")} className="space-y-3">
        <TabsList>
          <TabsTrigger value="inventory">Chips inventory ({allChips.length})</TabsTrigger>
          <TabsTrigger value="logs">Encoding logs</TabsTrigger>
        </TabsList>

        <TabsContent value="inventory" className="space-y-3">
          {/* Search + filters + bulk bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search label, UID, code, URL, business…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSelected(new Set());
                }}
              />
            </div>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {(["pending", "encoded", "verified", "failed", "locked"] as ChipStatus[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {chipDisplayStatus({ status: s, writable: false, business_id: "x" })[0]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={modeFilter} onValueChange={(v) => setModeFilter(v as "all" | "smart" | "fixed")}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All modes</SelectItem>
                <SelectItem value="smart">Smart link</SelectItem>
                <SelectItem value="fixed">Fixed URL</SelectItem>
              </SelectContent>
            </Select>
            <Select value={bizFilter} onValueChange={setBizFilter}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All businesses</SelectItem>
                <SelectItem value="unassigned">Unassigned only</SelectItem>
                {businesses.map((b) => (
                  <SelectItem key={b.id} value={b.id}>{b.name || `#${b.id}`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant="outline"
              disabled={!filteredChips.length}
              onClick={() =>
                exportCsv(
                  selected.size > 0
                    ? filteredChips.filter((c) => selected.has(c.id))
                    : filteredChips.filter((c) => c.status === "pending" || c.status === "failed"),
                )
              }
            >
              <Download className="size-4" /> Export CSV
            </Button>
            {selectedWritable.length > 0 && (
              <Button size="sm" variant="hero" onClick={() => setBatchQueue(selectedWritable)}>
                <Nfc className="size-4" /> Write selected ({selectedWritable.length})
              </Button>
            )}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
            {chipsQuery.isLoading ? (
              <p className="p-6 text-sm text-muted-foreground">Loading NFC chips…</p>
            ) : filteredChips.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                No NFC chips match your filters. Click <strong>Quick write tag</strong> or <strong>Register chips</strong> to get started.
              </p>
            ) : (
              <table className="w-full min-w-[920px] text-sm">
                <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="w-10 p-3">
                      <Checkbox
                        aria-label="Select all shown chips"
                        checked={allShownSelected}
                        onCheckedChange={(v) =>
                          setSelected(v ? new Set(filteredChips.map((c) => c.id)) : new Set())
                        }
                      />
                    </th>
                    <th className="p-3">Chip</th>
                    <th className="p-3">Mode</th>
                    <th className="p-3">Link on chip</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Issued to</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredChips.map((c) => {
                    const sc = c.smart_code_id ? codeMap[c.smart_code_id] : undefined;
                    return (
                      <tr key={c.id} className="hover:bg-muted/20">
                        <td className="p-3">
                          <Checkbox
                            aria-label={`Select ${c.label || c.id}`}
                            checked={selected.has(c.id)}
                            onCheckedChange={(v) =>
                              setSelected((old) => {
                                const next = new Set(old);
                                if (v) next.add(c.id);
                                else next.delete(c.id);
                                return next;
                              })
                            }
                          />
                        </td>
                        <td className="p-3">
                          <p className="font-medium">{c.label || "Unnamed chip"}</p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {c.chip_uid ? `UID ${c.chip_uid}` : "UID not read yet"}
                          </p>
                        </td>
                        <td className="p-3 text-xs">
                          {c.url_mode === "fixed" ? (
                            "Fixed URL"
                          ) : (
                            <>
                              Smart link
                              {sc && (
                                <span className="block text-muted-foreground">
                                  {sc.code} ·{" "}
                                  {sc.retired_at
                                    ? "retired"
                                    : sc.removed_mode
                                      ? sc.removed_mode
                                      : sc.status}
                                </span>
                              )}
                            </>
                          )}
                        </td>
                        <td className="max-w-60 truncate p-3 font-mono text-xs" title={c.target_url}>
                          {c.target_url}
                        </td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-1">
                            {chipDisplayStatus({
                              status: c.status as ChipStatus,
                              writable: c.writable,
                              business_id: c.business_id,
                            }).map((l) => (
                              <Badge
                                key={l}
                                variant={
                                  l === "Failed"
                                    ? "destructive"
                                    : l === "Verified" || l === "Locked"
                                      ? "success"
                                      : "secondary"
                                }
                              >
                                {l}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="p-3 text-xs">{bizName(c.business_id)}</td>
                        <td className="whitespace-nowrap p-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="hero"
                              onClick={() => setEncode(c)}
                            >
                              <Nfc className="size-3.5" /> {mobile.supported ? "Write / Verify" : "Encode"}
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-9"
                              title="Copy link"
                              aria-label="Copy link"
                              onClick={() =>
                                void navigator.clipboard
                                  .writeText(c.target_url)
                                  .then(() => toast.success("Link copied"), () => toast.error("Could not copy"))
                              }
                            >
                              <Copy className="size-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
                              title="Delete chip"
                              aria-label="Delete chip"
                              onClick={() => setDeleteTarget(c)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </TabsContent>

        <TabsContent value="logs" className="space-y-3">
          <LogRetentionControl
            logKey="nfc_encoding_logs"
            label="NFC Encoding Logs"
            onCleared={() => void qc.invalidateQueries({ queryKey: ["sc", "all-nfc-logs"] })}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {(["all", "success", "failed"] as const).map((f) => (
                <Button
                  key={f}
                  size="sm"
                  variant={logFilter === f ? "default" : "outline"}
                  onClick={() => setLogFilter(f)}
                  className="capitalize"
                >
                  {f}
                </Button>
              ))}
            </div>
            <Button size="sm" variant="outline" onClick={() => void globalLogsQuery.refetch()}>
              <RefreshCw className={`size-4 ${globalLogsQuery.isFetching ? "animate-spin" : ""}`} /> Refresh
            </Button>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
            {globalLogsQuery.isLoading ? (
              <p className="p-6 text-sm text-muted-foreground">Loading encoding logs…</p>
            ) : filteredLogs.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">No encoding logs recorded.</p>
            ) : (
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="p-3">When</th>
                    <th className="p-3">Chip</th>
                    <th className="p-3">Step</th>
                    <th className="p-3">Method</th>
                    <th className="p-3">Result</th>
                    <th className="p-3">URL / Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredLogs.map((l) => {
                    const chip = chipById.get(l.chip_id);
                    return (
                      <tr key={l.id}>
                        <td className="whitespace-nowrap p-3">{new Date(l.created_at).toLocaleString()}</td>
                        <td className="p-3 font-medium">{chip?.label || l.chip_id.slice(0, 8)}</td>
                        <td className="p-3 capitalize">{l.action}</td>
                        <td className="p-3">{l.method === "web_nfc" ? "Mobile NFC" : "External writer"}</td>
                        <td className="p-3">
                          <Badge variant={l.success ? "success" : "destructive"}>
                            {l.success ? "OK" : "Failed"}
                          </Badge>
                        </td>
                        <td className="max-w-sm break-all p-3 text-muted-foreground">
                          {l.url && <span className="block font-mono text-[11px]">{l.url}</span>}
                          {l.chip_uid && <span className="mr-2 font-mono">UID {l.chip_uid}</span>}
                          {l.detail}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {openRegister && <RegisterDialog onClose={() => setOpenRegister(false)} />}
      {openQuickWrite && (
        <QuickWriteDialog
          mobile={mobile}
          baseUrl={settings?.base_url ?? ""}
          onClose={() => setOpenQuickWrite(false)}
          onRegistered={(chip) => {
            setOpenQuickWrite(false);
            setEncode(chip);
          }}
        />
      )}
      {openInspector && (
        <TagInspectorDialog
          mobile={mobile}
          chips={allChips}
          onOpenChip={(chip) => {
            setOpenInspector(false);
            setEncode(chip);
          }}
          onClose={() => setOpenInspector(false)}
        />
      )}
      {openTools && <TagToolsDialog mobile={mobile} onClose={() => setOpenTools(false)} />}
      {batchQueue && (
        <BatchWriteDialog
          queue={batchQueue}
          mobile={mobile}
          onClose={() => {
            setBatchQueue(null);
            setSelected(new Set());
            void qc.invalidateQueries({ queryKey: ["sc"] });
          }}
        />
      )}
      {encode && <EncodeDialog chip={encode} mobile={mobile} onClose={() => setEncode(null)} />}

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete NFC chip “{deleteTarget?.label || "chip"}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Removes this chip record and its encoding history from the dashboard. If it uses a Smart Link, the underlying Smart Code stays safely in Activation centre.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMut.isPending}
              onClick={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
            >
              Delete chip
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function KpiCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: number;
  hint?: string;
  tone?: "default" | "success" | "warning" | "danger";
}) {
  const toneCls =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-destructive"
          : "text-foreground";
  return (
    <div className="rounded-xl border border-border bg-card p-3.5 shadow-sm">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${toneCls}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** 1-step Mobile NFC Register + Write dialog with instant business presets. */
function QuickWriteDialog({
  mobile,
  baseUrl,
  onClose,
  onRegistered,
}: {
  mobile: ReturnType<typeof detectMobileNfcSupport>;
  baseUrl: string;
  onClose: () => void;
  onRegistered: (chip: Chip) => void;
}) {
  const qc = useQueryClient();
  const businesses = useScBusinesses().data ?? [];
  const [label, setLabel] = useState("Counter NFC card");
  const [mode, setMode] = useState<"smart" | "fixed">(baseUrl ? "smart" : "fixed");
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [fixedUrl, setFixedUrl] = useState("");
  const [preset, setPreset] = useState<"review" | "card" | "custom">("review");
  const [busy, setBusy] = useState(false);

  const origin = (baseUrl || (typeof window !== "undefined" ? window.location.origin : "https://reviewgeniepro.in")).replace(/\/+$/, "");

  useEffect(() => {
    if (mode !== "fixed" || !businessId || preset === "custom") return;
    if (preset === "review") setFixedUrl(`${origin}/r/${businessId}?src=nfc`);
    if (preset === "card") setFixedUrl(`${origin}/card/${businessId}?src=nfc`);
  }, [mode, businessId, preset, origin]);

  const invalidFixed = mode === "fixed" && !isSafeHttpsUrl(fixedUrl.trim());

  async function submit() {
    if (!label.trim()) {
      toast.error("Enter a chip label.");
      return;
    }
    if (invalidFixed) {
      toast.error("Enter a valid https:// URL.");
      return;
    }
    setBusy(true);
    try {
      const { data: chipId, error } = await supabase.rpc("create_nfc_chip", {
        _label: label.trim(),
        _product_id: null as unknown as string,
        _url_mode: mode,
        _fixed_url: mode === "fixed" ? fixedUrl.trim() : "",
        _business_id: businessId as string,
        _branch_id: null as unknown as string,
        _staff_id: null as unknown as string,
      });
      if (error || !chipId) throw error ?? new Error("Could not register chip.");
      const { data: created, error: loadErr } = await supabase
        .from("nfc_chips")
        .select("*")
        .eq("id", chipId)
        .single();
      if (loadErr || !created) throw loadErr ?? new Error("Chip created, refresh list to encode.");
      await qc.invalidateQueries({ queryKey: ["sc"] });
      toast.success(
        mobile.supported
          ? "Chip ready — tap Write to chip and hold phone near the NFC tag."
          : "Chip registered — copy the link or write using Android Chrome / NFC Tools.",
      );
      onRegistered(created);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="size-5 text-primary" /> Quick write NFC tag
          </DialogTitle>
          <DialogDescription>
            Creates a tracked chip record in one step and immediately opens the mobile NFC writer.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Chip label</Label>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={100} placeholder="e.g. Reception Stand #1" />
          </div>
          <div className="grid gap-1.5">
            <Label>Link mode</Label>
            <Select value={mode} onValueChange={(v) => setMode(v as "smart" | "fixed")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="smart" disabled={!baseUrl}>Smart link (changeable later)</SelectItem>
                <SelectItem value="fixed">Fixed URL (exact link on chip)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>Assign to business (optional)</Label>
            <Select value={businessId ?? NONE} onValueChange={(v) => setBusinessId(v === NONE ? null : v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Unassigned</SelectItem>
                {businesses.map((b) => (
                  <SelectItem key={b.id} value={b.id}>{b.name || `#${b.id}`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {mode === "fixed" && (
            <>
              {businessId && (
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant={preset === "review" ? "default" : "outline"} onClick={() => setPreset("review")}>
                    Review link
                  </Button>
                  <Button size="sm" variant={preset === "card" ? "default" : "outline"} onClick={() => setPreset("card")}>
                    Digital card
                  </Button>
                  <Button size="sm" variant={preset === "custom" ? "default" : "outline"} onClick={() => setPreset("custom")}>
                    Custom URL
                  </Button>
                </div>
              )}
              <div className="grid gap-1.5">
                <Label>Exact URL to write (https://)</Label>
                <Input value={fixedUrl} onChange={(e) => { setPreset("custom"); setFixedUrl(e.target.value); }} placeholder="https://" />
                {invalidFixed && fixedUrl && <p className="text-xs text-destructive">Enter a valid https:// URL.</p>}
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="hero" disabled={busy || invalidFixed} onClick={() => void submit()}>
            {busy ? <Loader2 className="animate-spin" /> : <Nfc />} Create &amp; open writer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Live Mobile NFC Tag Reader / Inspector — reads any NFC chip UID & NDEF payload and matches it to inventory. */
function TagInspectorDialog({
  mobile,
  chips,
  onOpenChip,
  onClose,
}: {
  mobile: ReturnType<typeof detectMobileNfcSupport>;
  chips: Chip[];
  onOpenChip: (chip: Chip) => void;
  onClose: () => void;
}) {
  const abortRef = useRef<AbortController | null>(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<{
    uid: string;
    url: string;
    records: Array<{ type: string; value: string }>;
  } | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => () => abortRef.current?.abort(), []);

  async function startScan() {
    setErr("");
    setResult(null);
    const ctl = new AbortController();
    abortRef.current = ctl;
    setScanning(true);
    try {
      const data = await readTagWithAbort(ctl.signal);
      haptic(80);
      setResult(data);
    } catch (e) {
      haptic([40, 40, 40]);
      setErr(errText(e));
    } finally {
      setScanning(false);
      abortRef.current = null;
    }
  }

  const matched = result
    ? chips.find(
        (c) =>
          (result.uid && c.chip_uid === result.uid) ||
          (result.url && c.target_url === result.url),
      )
    : undefined;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) { abortRef.current?.abort(); onClose(); } }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanLine className="size-5 text-primary" /> Read &amp; inspect NFC tag
          </DialogTitle>
          <DialogDescription>
            Tap any physical NFC card or sticker against your phone to inspect its serial UID, records, and inventory match.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!mobile.supported ? (
            <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-muted-foreground">
              {mobile.guidance}
            </p>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-6 text-center">
              <div className={`grid size-16 place-items-center rounded-full bg-primary/15 text-primary ${scanning ? "animate-pulse" : ""}`}>
                <Nfc className="size-8" />
              </div>
              <p className="text-sm font-medium">
                {scanning ? "Hold the NFC tag flat against the back of your phone…" : "Ready to read any NFC tag"}
              </p>
              <div className="flex gap-2">
                {!scanning ? (
                  <Button variant="hero" onClick={() => void startScan()}>
                    <ScanLine /> Start reading
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => abortRef.current?.abort()}>
                    Cancel scan
                  </Button>
                )}
              </div>
            </div>
          )}
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
          {result && (
            <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3 text-xs">
              <p><span className="text-muted-foreground">Serial UID:</span> <code className="font-mono font-semibold">{result.uid || "Not exposed by tag"}</code></p>
              <p className="break-all"><span className="text-muted-foreground">URL:</span> <code className="font-mono">{result.url || "No URL record"}</code></p>
              {result.records.length > 0 && (
                <div>
                  <p className="text-muted-foreground">Records ({result.records.length}):</p>
                  <ul className="mt-1 space-y-1">
                    {result.records.map((r, idx) => (
                      <li key={idx} className="break-all rounded bg-card px-2 py-1 font-mono">
                        [{r.type}] {r.value || "(empty)"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {matched ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-success/40 bg-success/10 p-2">
                  <span>Matched inventory chip: <strong>{matched.label || matched.id.slice(0, 8)}</strong></span>
                  <Button size="sm" variant="default" onClick={() => onOpenChip(matched)}>Open chip</Button>
                </div>
              ) : (
                <p className="text-muted-foreground">This tag is not linked to any registered chip yet.</p>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { abortRef.current?.abort(); onClose(); }}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Continuous mobile NFC writer queue — write & verify chips back-to-back with haptic feedback. */
function BatchWriteDialog({
  queue,
  mobile,
  onClose,
}: {
  queue: Chip[];
  mobile: ReturnType<typeof detectMobileNfcSupport>;
  onClose: () => void;
}) {
  const abortRef = useRef<AbortController | null>(null);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"idle" | "writing" | "verifying" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [writtenCount, setWrittenCount] = useState(0);
  const [autoVerify, setAutoVerify] = useState(true);

  useEffect(() => () => abortRef.current?.abort(), []);

  const current = queue[index];

  async function writeCurrent() {
    if (!current) return;
    const ctl = new AbortController();
    abortRef.current = ctl;
    const timer = window.setTimeout(() => ctl.abort(), 30_000);
    setPhase("writing");
    setMessage("Hold the NFC tag against the back of your phone…");
    try {
      await writeUrlWithAbort(current.target_url, ctl.signal);
      window.clearTimeout(timer);
      const res = await record(current.id, "write", "web_nfc", current.target_url, "", true, "Batch written with Mobile Web NFC");
      if (res !== "ok") throw new Error(String(res ?? "Write not accepted"));
      haptic(80);
      if (autoVerify) {
        setPhase("verifying");
        setMessage("Written! Keep or re-tap the same chip to verify…");
        const vCtl = new AbortController();
        abortRef.current = vCtl;
        const vTimer = window.setTimeout(() => vCtl.abort(), 20_000);
        const read = await readTagWithAbort(vCtl.signal);
        window.clearTimeout(vTimer);
        const vRes = await record(
          current.id,
          "verify",
          "web_nfc",
          read.url,
          read.uid,
          read.url === current.target_url,
          read.url === current.target_url ? "Verified in batch writer" : `URL mismatch: ${read.url}`,
        );
        if (vRes !== "ok") throw new Error(String(vRes ?? "Verification failed"));
        haptic([60, 40, 60]);
      }
      setWrittenCount((n) => n + 1);
      if (index + 1 < queue.length) {
        setIndex((i) => i + 1);
        setPhase("idle");
        setMessage("Done! Grab the next tag.");
      } else {
        setPhase("done");
        setMessage("All queued NFC tags are finished.");
      }
    } catch (e) {
      window.clearTimeout(timer);
      haptic([50, 40, 50, 40, 50]);
      const msg = errText(e);
      if (!/cancelled/i.test(msg)) {
        await record(current.id, "write", "web_nfc", current.target_url, "", false, msg).catch((recErr) => {
          console.error("[NfcPanel] failed to log batch write error:", recErr);
        });
      }
      setPhase("error");
      setMessage(msg);
    } finally {
      abortRef.current = null;
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) { abortRef.current?.abort(); onClose(); } }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Radio className="size-5 text-primary" /> Mobile Batch NFC Writer
          </DialogTitle>
          <DialogDescription>
            Encode {queue.length} chip{queue.length === 1 ? "" : "s"} back-to-back on your Android phone. Completed: {writtenCount}/{queue.length}.
          </DialogDescription>
        </DialogHeader>

        {!mobile.supported ? (
          <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-muted-foreground">
            {mobile.guidance}
          </p>
        ) : phase === "done" || !current ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-success/40 bg-success/10 p-6 text-center">
            <CheckCircle2 className="size-10 text-success" />
            <p className="text-base font-semibold">Batch complete</p>
            <p className="text-xs text-muted-foreground">{writtenCount} chip(s) encoded and logged.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-border bg-muted/20 p-4 text-center">
              <Badge variant="outline" className="mb-2 tabular-nums">
                Chip {index + 1} of {queue.length}
              </Badge>
              <p className="text-lg font-semibold">{current.label || "Unnamed chip"}</p>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{current.target_url}</p>
            </div>

            <label className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Checkbox checked={autoVerify} onCheckedChange={(v) => setAutoVerify(v === true)} />
              Auto read-back &amp; verify right after writing
            </label>

            {message && (
              <p
                role="status"
                className={`text-center text-sm ${
                  phase === "error" ? "text-destructive" : "text-muted-foreground"
                }`}
              >
                {message}
              </p>
            )}

            <div className="flex flex-wrap justify-center gap-2">
              {phase === "writing" || phase === "verifying" ? (
                <Button variant="outline" onClick={() => abortRef.current?.abort()}>
                  <XCircle /> Cancel tap
                </Button>
              ) : (
                <>
                  <Button variant="hero" size="lg" onClick={() => void writeCurrent()}>
                    <Nfc /> {phase === "error" ? "Retry write" : "Tap & write chip"}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (index + 1 < queue.length) {
                        setIndex((i) => i + 1);
                        setPhase("idle");
                        setMessage("");
                      } else {
                        setPhase("done");
                      }
                    }}
                  >
                    <SkipForward /> Skip
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => { abortRef.current?.abort(); onClose(); }}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
          _label: count > 1 ? `${label.trim()} #${i}` : label.trim(),
          _product_id: productId as string,
          _url_mode: mode,
          _fixed_url: mode === "fixed" ? url.trim() : "",
          _business_id: businessId as string,
          _branch_id: branchId as string,
          _staff_id: staffId as string,
        });
        if (error) {
          setHalted(true);
          throw new Error(`${i - 1} chips confirmed. Registration stopped; review the list before starting a new registration. ${error.message}`);
        }
        setCompleted(i);
      }
    },
    onSuccess: () => {
      toast.success(`${count} chip${count > 1 ? "s" : ""} registered — ready to encode`);
      qc.invalidateQueries({ queryKey: ["sc"] });
      onClose();
    },
    onError: (e) => {
      toast.error(errText(e));
      qc.invalidateQueries({ queryKey: ["sc"] });
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Register NFC chips</DialogTitle>
          <DialogDescription>Cards, stickers, keychains, tabletop tags and more.</DialogDescription>
        </DialogHeader>
        {!readsReady([productsQuery, businessQuery, ...(businessId ? [refsQuery] : [])]) ? (
          <ReadState reads={[productsQuery, businessQuery, ...(businessId ? [refsQuery] : [])]} />
        ) : (
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Label>Label</Label>
                <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Review card" maxLength={100} />
              </div>
              <div>
                <Label>How many</Label>
                <Input type="number" min={1} max={200} value={count} onChange={(e) => setCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} />
              </div>
            </div>
            <div>
              <Label>Product</Label>
              <Select value={productId ?? NONE} onValueChange={(v) => setProductId(v === NONE ? null : v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No product</SelectItem>
                  {products.filter((p) => p.format.startsWith("nfc") || p.format === "combo_card").map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Link mode</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as "smart" | "fixed")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="smart">Smart link (destination changeable later)</SelectItem>
                  <SelectItem value="fixed">Fixed link stored on chip</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {mode === "fixed" && (
              <div>
                <Label>Exact web link to store (https://…)</Label>
                <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
                {bad && url && <p className="text-xs text-destructive">Enter a full https:// link</p>}
              </div>
            )}
            <div>
              <Label>Issue to business (optional)</Label>
              <Select value={businessId ?? NONE} onValueChange={(v) => { setBusinessId(v === NONE ? null : v); setBranchId(null); setStaffId(null); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Unassigned</SelectItem>
                  {businesses.map((b) => (
                    <SelectItem key={b.id} value={b.id}>{b.name || `#${b.id}`}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {businessId && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Branch</Label>
                  <Select value={branchId ?? NONE} onValueChange={(v) => setBranchId(v === NONE ? null : v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Whole business</SelectItem>
                      {refs?.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Staff member</Label>
                  <Select value={staffId ?? NONE} onValueChange={(v) => setStaffId(v === NONE ? null : v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Nobody</SelectItem>
                      {refs?.staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.display_name || s.full_name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </div>
        )}
        {(completed > 0 || halted) && (
          <p role="status" className="text-sm">
            {completed} chips confirmed.{halted ? " Registration stopped. Close this form and review the list before continuing." : ""}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="hero"
            disabled={bad || !validQuantity(count, 200) || halted || save.isPending || !readsReady([productsQuery, businessQuery, ...(businessId ? [refsQuery] : [])])}
            onClick={() => save.mutate()}
          >
            {save.isPending && <Loader2 className="animate-spin" />} Register
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EncodeDialog({
  chip,
  mobile,
  onClose,
}: {
  chip: Chip;
  mobile: ReturnType<typeof detectMobileNfcSupport>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const abortRef = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [lockAsk, setLockAsk] = useState(false);
  const [ext, setExt] = useState({
    action: "write" as NfcLogAction,
    url: "",
    uid: "",
    success: "yes",
    note: "",
  });
  const [eraseAsk, setEraseAsk] = useState(false);

  useEffect(() => () => abortRef.current?.abort(), []);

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
      return readAllPages((from, to) =>
        supabase
          .from("nfc_encoding_logs")
          .select("*")
          .eq("chip_id", chip.id)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
    },
  });
  const current = currentQuery.data ?? chip;
  const logs = logsQuery.data ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: ["sc"] });
  const st = current.status as ChipStatus;

  async function run(step: string, fn: () => Promise<void>) {
    setBusy(step);
    try {
      await fn();
    } catch (e) {
      haptic([50, 40, 50]);
      toast.error(errText(e));
    } finally {
      setBusy(null);
      abortRef.current = null;
      refresh();
    }
  }

  const writeWeb = () =>
    run("write", async () => {
      const ctl = new AbortController();
      abortRef.current = ctl;
      const t = window.setTimeout(() => ctl.abort(), 30_000);
      toast.info("Hold the NFC chip flat against the back of your phone…");
      try {
        await writeUrlWithAbort(current.target_url, ctl.signal);
      } catch (e) {
        let logNote = "";
        await record(current.id, "write", "web_nfc", current.target_url, "", false, errText(e)).catch((recErr) => {
          console.error("[NfcPanel] failed to log write failure:", recErr);
          logNote = ` (could not record failure log: ${errText(recErr)})`;
        });
        throw new Error(`Write failed: ${errText(e)}${logNote}`);
      } finally {
        window.clearTimeout(t);
      }
      try {
        const res = await record(current.id, "write", "web_nfc", current.target_url, "", true, "Written with Mobile Web NFC");
        haptic(80);
        if (res === "ok") toast.success("Written! Now tap Read back & verify.");
        else toast.error(res ?? "Write not accepted");
      } catch (recErr) {
        console.error("[NfcPanel] failed to save write result:", recErr);
        throw new Error(`The chip was written, but the result could not be saved (${errText(recErr)}). Read it back before doing anything else.`);
      }
    });

  const verifyWeb = () =>
    run("verify", async () => {
      const ctl = new AbortController();
      abortRef.current = ctl;
      const t = window.setTimeout(() => ctl.abort(), 30_000);
      toast.info("Hold the NFC chip against the phone to read it back…");
      let result: { url: string; uid: string };
      try {
        result = await readTagWithAbort(ctl.signal);
      } finally {
        window.clearTimeout(t);
      }
      const matches = Boolean(result.url && result.url === current.target_url);
      const detail = !result.url
        ? "No link found on chip"
        : matches
          ? "Read back & matched with Mobile Web NFC"
          : `URL mismatch (read ${result.url}, expected ${current.target_url})`;
      const res = await record(current.id, "verify", "web_nfc", result.url, result.uid, matches, detail);
      if (res === "ok") {
        haptic([60, 40, 60]);
        toast.success("Verified — chip UID and link match.");
      } else {
        haptic([50, 40, 50]);
        toast.error(res ?? detail);
      }
    });

  const lockWeb = () =>
    run("lock", async () => {
      const r = webNfc();
      if (!r?.makeReadOnly) throw new Error("This browser can't lock NFC chips — use an external writer");
      toast.info("Hold the chip against the phone to lock it…");
      try {
        await r.makeReadOnly();
      } catch (e) {
        let logNote = "";
        await record(current.id, "lock", "web_nfc", current.target_url, "", false, errText(e)).catch((recErr) => {
          console.error("[NfcPanel] failed to log lock failure:", recErr);
          logNote = ` (could not record failure log: ${errText(recErr)})`;
        });
        throw new Error(`Lock failed: ${errText(e)}${logNote}`);
      }
      try {
        const res = await record(current.id, "lock", "web_nfc", current.target_url, "", true, "Locked permanently with Mobile Web NFC");
        haptic([100, 50, 100]);
        if (res === "ok") toast.success("Chip permanently locked.");
        else toast.error(res ?? "Lock record not accepted");
      } catch (recErr) {
        console.error("[NfcPanel] failed to save lock result:", recErr);
        throw new Error(`The chip was physically locked, but the result could not be saved (${errText(recErr)}). Confirm with an external reader; do not try to write it again.`);
      }
    });

  const eraseWeb = () =>
    run("erase", async () => {
      const ctl = new AbortController();
      abortRef.current = ctl;
      const t = window.setTimeout(() => ctl.abort(), 30_000);
      toast.info("Hold the NFC chip against your phone to erase it…");
      try {
        await eraseTagWithAbort(ctl.signal);
      } catch (e) {
        let logNote = "";
        await record(current.id, "erase", "web_nfc", "", "", false, errText(e)).catch((recErr) => {
          console.error("[NfcPanel] failed to log erase failure:", recErr);
          logNote = ` (could not record failure log: ${errText(recErr)})`;
        });
        throw new Error(`Erase failed: ${errText(e)}${logNote}`);
      } finally {
        window.clearTimeout(t);
      }
      const res = await record(current.id, "erase", "web_nfc", "", "", true, "Erased NDEF payload to empty with Mobile Web NFC");
      haptic(80);
      if (res === "ok") toast.success("Tag erased. It is blank and ready to rewrite.");
      else toast.error(res ?? "Could not record erase.");
    });

  const softLockToggle = (lock: boolean) =>
    run(lock ? "soft_lock" : "unlock", async () => {
      const action: NfcLogAction = lock ? "soft_lock" : "unlock";
      const detail = lock
        ? "Soft-locked in dashboard (write-protected without burning hardware fuse)"
        : "Unlocked in dashboard (rewritable again)";
      const res = await record(current.id, action, "external_writer", current.target_url, current.chip_uid ?? "", true, detail);
      if (res === "ok") toast.success(lock ? "Chip soft-locked (reversible)." : "Chip unlocked and rewritable.");
      else toast.error(res ?? "Action not accepted");
    });

  const saveExternal = () =>
    run("external", async () => {
      const problem = externalEncodingProblem(ext.action, st, ext.success === "yes", ext.url.trim());
      if (problem) throw new Error(problem);
      const res = await record(
        current.id,
        ext.action,
        "external_writer",
        ext.action === "lock" || ext.action === "soft_lock" || ext.action === "unlock"
          ? current.target_url
          : ext.action === "erase"
            ? ""
            : ext.url.trim(),
        ext.uid.trim(),
        ext.success === "yes",
        `External writer. ${ext.note}`.trim(),
      );
      if (res === "ok") toast.success("Result recorded");
      else toast.error(res ?? "Not accepted");
      setExt({ ...ext, url: "", note: "" });
    });

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Encode “{current.label || "chip"}”</DialogTitle>
          <DialogDescription>
            {current.url_mode === "fixed"
              ? "Fixed link — this exact link will be stored on the chip."
              : "Smart link — the chip stores a permanent platform link; its destination is set in the Activation centre."}
          </DialogDescription>
        </DialogHeader>
        {!readsReady([currentQuery, logsQuery]) ? (
          <ReadState reads={[currentQuery, logsQuery]} />
        ) : (
          <div className="space-y-4 text-sm">
            <LogRetentionControl logKey="nfc_encoding_logs" label="NFC Encoding Logs" onCleared={() => void refresh()} />

            <div className="rounded-xl border border-border/60 p-3">
              <p className="text-xs text-muted-foreground">Link to write (NDEF URL record)</p>
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 break-all font-mono">{current.target_url}</p>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Copy link"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(current.target_url)
                      .then(() => toast.success("Copied"), () => toast.error("The link could not be copied"))
                  }
                >
                  <Copy />
                </Button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {chipDisplayStatus({ status: st, writable: current.writable, business_id: current.business_id }).map((l) => (
                  <Badge key={l} variant="secondary">{l}</Badge>
                ))}
              </div>
              {current.chip_uid && <p className="mt-1 font-mono text-xs text-muted-foreground">Serial UID: {current.chip_uid}</p>}
              {st === "locked" && (
                <p className="mt-2 text-xs text-destructive">
                  Permanently hardware-locked (OTP fuse burned). No phone, app, or USB reader can unlock, erase, or rewrite this physical chip.
                </p>
              )}
              {st !== "locked" && !current.writable && (
                <p className="mt-2 text-xs text-warning">
                  Soft-locked (protected from accidental rewrites). Click Unlock below to edit, erase, or rewrite.
                </p>
              )}
            </div>

            {mobile.supported ? (
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
                <p className="mb-2 text-xs font-semibold text-primary">Mobile Web NFC (Android Chrome)</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="hero" disabled={!canWriteChip({ status: st, writable: current.writable }) || !!busy} onClick={() => void writeWeb()}>
                    {busy === "write" ? <Loader2 className="animate-spin" /> : <Nfc />}
                    {st === "pending" ? "Write to chip" : "Rewrite chip"}
                  </Button>
                  <Button variant="glass" disabled={!!busy} onClick={() => void verifyWeb()}>
                    {busy === "verify" ? <Loader2 className="animate-spin" /> : <ScanLine />}
                    Read back &amp; verify
                  </Button>
                  <Button variant="outline" disabled={!canEraseChip({ status: st, writable: current.writable }) || !!busy} onClick={() => setEraseAsk(true)}>
                    {busy === "erase" ? <Loader2 className="animate-spin" /> : <Trash2 />}
                    Erase tag
                  </Button>
                  {canSoftLockChip({ status: st, writable: current.writable }) && (
                    <Button variant="outline" disabled={!!busy} onClick={() => void softLockToggle(true)}>
                      <Shield /> Soft lock
                    </Button>
                  )}
                  {canUnlockChip({ status: st, writable: current.writable }) && (
                    <Button variant="secondary" disabled={!!busy} onClick={() => void softLockToggle(false)}>
                      <LockOpen /> Unlock
                    </Button>
                  )}
                  <Button variant="destructive" disabled={!canLockChip({ status: st }) || !!busy} onClick={() => setLockAsk(true)}>
                    <Lock /> Hardware lock (permanent)
                  </Button>
                  {(busy === "write" || busy === "verify" || busy === "erase") && (
                    <Button variant="outline" onClick={() => abortRef.current?.abort()}>
                      <XCircle /> Cancel tap
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-muted-foreground">
                <p>{mobile.guidance}</p>
                <div className="flex flex-wrap gap-2">
                  {canSoftLockChip({ status: st, writable: current.writable }) && (
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void softLockToggle(true)}>
                      <Shield className="size-3.5" /> Soft lock
                    </Button>
                  )}
                  {canUnlockChip({ status: st, writable: current.writable }) && (
                    <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void softLockToggle(false)}>
                      <LockOpen className="size-3.5" /> Unlock
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-border/60 p-3">
              <p className="font-medium">External NFC writer (NFC Tools Pro / TagWriter / USB ACR122U)</p>
              <ol className="mt-1 list-decimal pl-5 text-xs text-muted-foreground">
                <li>Copy the link above into your NFC writer app or USB writer as a URL record.</li>
                <li>For <b>password-protected unlock/lock</b> (NTAG213/215/216 <code>PWD_AUTH</code>), use NFC Tools Pro or a USB writer (Web NFC does not expose raw password APDUs).</li>
                <li>Record the real outcome below — write, verify, erase, soft lock, password unlock, clone, or permanent lock.</li>
              </ol>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div>
                  <Label>Step</Label>
                  <Select value={ext.action} onValueChange={(v) => setExt({ ...ext, action: v as NfcLogAction })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="write">Written</SelectItem>
                      <SelectItem value="verify">Read back (verify)</SelectItem>
                      <SelectItem value="erase">Erased / formatted</SelectItem>
                      <SelectItem value="soft_lock">Soft-locked (reversible)</SelectItem>
                      <SelectItem value="unlock">Unlocked (password / soft)</SelectItem>
                      <SelectItem value="clone">Cloned / copied</SelectItem>
                      <SelectItem value="lock" disabled={!canLockChip({ status: st })}>Hardware locked (permanent)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Did it succeed?</Label>
                  <Select value={ext.success} onValueChange={(v) => setExt({ ...ext, success: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="yes">Yes</SelectItem>
                      <SelectItem value="no">No — it failed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {ext.action !== "lock" && ext.action !== "erase" && ext.action !== "soft_lock" && ext.action !== "unlock" && (
                  <div className="sm:col-span-2">
                    <Label>Link reported by the writer</Label>
                    <Input value={ext.url} onChange={(e) => setExt({ ...ext, url: e.target.value })} placeholder="https://…" />
                  </div>
                )}
                <div>
                  <Label>Chip serial / UID (if shown)</Label>
                  <Input value={ext.uid} onChange={(e) => setExt({ ...ext, uid: e.target.value })} />
                </div>
                <div>
                  <Label>Notes</Label>
                  <Textarea rows={1} value={ext.note} onChange={(e) => setExt({ ...ext, note: e.target.value })} />
                </div>
              </div>
              <Button className="mt-2" variant="glass" disabled={!!busy || (ext.action !== "verify" && st === "locked")} onClick={() => void saveExternal()}>
                {busy === "external" && <Loader2 className="animate-spin" />} Record result
              </Button>
            </div>

            <div>
              <p className="font-medium">Encoding log</p>
              {logs.length === 0 ? (
                <p className="text-muted-foreground">Nothing recorded yet.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {logs.map((l) => (
                    <li key={l.id} className="rounded-lg border border-border/50 p-2 text-xs">
                      <span className={l.success ? "font-medium" : "font-medium text-destructive"}>
                        {l.action} · {l.success ? "success" : "failed"}
                      </span>{" "}
                      · {l.method === "web_nfc" ? "mobile NFC" : "external writer"} · {new Date(l.created_at).toLocaleString()}
                      {l.url && <p className="break-all font-mono text-muted-foreground">{l.url}</p>}
                      {l.detail && <p className="text-muted-foreground">{l.detail}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        <AlertDialog open={eraseAsk} onOpenChange={setEraseAsk}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Erase this NFC tag?</AlertDialogTitle>
              <AlertDialogDescription>
                Overwrites the NDEF payload on this unlocked tag with an empty record and resets its dashboard status to Pending encoding so it can be reused.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { setEraseAsk(false); void eraseWeb(); }}>
                Tap &amp; erase tag
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog open={lockAsk} onOpenChange={setLockAsk}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Permanently hardware-lock this chip?</AlertDialogTitle>
              <AlertDialogDescription>
                This burns the physical read-only lock fuse (<code>makeReadOnly</code>). It can <strong>never</strong> be unlocked, erased, or rewritten by any phone or reader. Use <strong>Soft lock</strong> instead if you may want to rewrite it later.{" "}
                {current.url_mode === "smart"
                  ? "Its Smart Link destination can still be changed in the Activation centre."
                  : "The stored URL can never change."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => { setLockAsk(false); void lockWeb(); }}>
                Lock permanently
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

/** Standalone Mobile NFC Tag Tools — Erase, Clone/Copy, Custom Payloads (URL/Text/Phone/WhatsApp/Email/SMS/vCard), and Hardware Lock/Unlock Guide. */
function TagToolsDialog({
  mobile,
  onClose,
}: {
  mobile: ReturnType<typeof detectMobileNfcSupport>;
  onClose: () => void;
}) {
  const abortRef = useRef<AbortController | null>(null);
  const [tool, setTool] = useState<"payload" | "erase" | "clone" | "lock">("payload");
  const [kind, setKind] = useState<NfcPayloadKind>("url");
  const [value, setValue] = useState("");
  const [label, setLabel] = useState("");
  const [vcard, setVcard] = useState({ name: "", org: "", phone: "", email: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [cloned, setCloned] = useState<Array<{ type: string; value: string }> | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function runTool(fn: (signal: AbortSignal) => Promise<void>) {
    setBusy(true);
    const ctl = new AbortController();
    abortRef.current = ctl;
    const t = window.setTimeout(() => ctl.abort(), 30_000);
    try {
      await fn(ctl.signal);
    } catch (e) {
      haptic([50, 40, 50]);
      setStatus(errText(e));
      toast.error(errText(e));
    } finally {
      window.clearTimeout(t);
      setBusy(false);
      abortRef.current = null;
    }
  }

  const writeCustom = () =>
    runTool(async (signal) => {
      const built = buildNdefPayload({
        kind,
        value,
        label,
        ...vcard,
      });
      const enc = new TextEncoder();
      const ndefRecords: NdefWriteRecord[] = built.map((r) =>
        r.recordType === "mime"
          ? { recordType: "mime", mediaType: r.mediaType ?? "text/vcard", data: enc.encode(r.data) }
          : { recordType: r.recordType, data: r.data },
      );
      setStatus("Hold the NFC tag flat against the back of your phone…");
      await writeRecordsWithAbort(ndefRecords, signal);
      haptic([60, 40, 60]);
      setStatus(`Written ${ndefRecords.length} NDEF record(s) (${kind.toUpperCase()}) successfully.`);
      toast.success("Custom NFC payload written!");
    });

  const eraseAny = () =>
    runTool(async (signal) => {
      setStatus("Hold the unlocked NFC tag flat against your phone to erase…");
      await eraseTagWithAbort(signal);
      haptic(80);
      setStatus("Tag erased (empty NDEF record written). Ready to reuse.");
      toast.success("NFC tag erased!");
    });

  const readForClone = () =>
    runTool(async (signal) => {
      setStatus("Hold the SOURCE NFC tag against your phone to read…");
      const data = await readTagWithAbort(signal);
      if (!data.records.length) throw new Error("Source tag is empty.");
      setCloned(data.records);
      haptic(80);
      setStatus(`Captured ${data.records.length} record(s). Now tap a blank TARGET tag and click Write clone.`);
      toast.success("Source tag captured!");
    });

  const writeClone = () =>
    runTool(async (signal) => {
      if (!cloned?.length) throw new Error("Read a source tag first.");
      const enc = new TextEncoder();
      const ndefRecords: NdefWriteRecord[] = cloned.map((r) => {
        if (r.type === "url" || r.type === "absolute-url") return { recordType: "url", data: r.value };
        if (r.type === "mime") return { recordType: "mime", mediaType: "text/vcard", data: enc.encode(r.value) };
        return { recordType: "text", data: r.value };
      });
      setStatus("Hold the TARGET blank NFC tag against your phone…");
      await writeRecordsWithAbort(ndefRecords, signal);
      haptic([60, 40, 60]);
      setStatus(`Cloned ${ndefRecords.length} record(s) onto target tag.`);
      toast.success("NFC tag cloned!");
    });

  const lockAny = () =>
    runTool(async () => {
      if (!window.confirm("PERMANENTLY lock this NFC tag read-only? Burned lock fuses can NEVER be unlocked.")) return;
      const r = webNfc();
      if (!r?.makeReadOnly) throw new Error("This browser can't lock NFC chips.");
      setStatus("Hold the NFC tag flat against your phone to lock permanently…");
      await r.makeReadOnly();
      haptic([100, 50, 100]);
      setStatus("NFC tag permanently hardware-locked (read-only).");
      toast.success("Tag locked permanently.");
    });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) { abortRef.current?.abort(); onClose(); } }}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="size-5 text-primary" /> NFC Tag Tools (Erase / Clone / Payloads / Lock)
          </DialogTitle>
          <DialogDescription>
            Every Web NFC capability supported in Android Chrome, plus clear hardware lock/unlock guidance.
          </DialogDescription>
        </DialogHeader>

        {!mobile.supported && (
          <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-muted-foreground">
            {mobile.guidance}
          </p>
        )}

        <Tabs value={tool} onValueChange={(v) => { setTool(v as typeof tool); setStatus(""); }}>
          <TabsList className="flex w-full justify-start overflow-x-auto sm:grid sm:grid-cols-4">
            <TabsTrigger value="payload">Payloads</TabsTrigger>
            <TabsTrigger value="erase">Erase</TabsTrigger>
            <TabsTrigger value="clone">Clone</TabsTrigger>
            <TabsTrigger value="lock">Lock / Unlock</TabsTrigger>
          </TabsList>

          <TabsContent value="payload" className="mt-3 space-y-3">
            <div className="grid gap-1.5">
              <Label>Payload type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as NfcPayloadKind)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="url">Website / Smart Link (URL)</SelectItem>
                  <SelectItem value="text">Plain Text / Note</SelectItem>
                  <SelectItem value="phone">Phone Call (tel:)</SelectItem>
                  <SelectItem value="whatsapp">WhatsApp Chat</SelectItem>
                  <SelectItem value="email">Email (mailto:)</SelectItem>
                  <SelectItem value="sms">SMS Message</SelectItem>
                  <SelectItem value="vcard">Business Contact Card (vCard)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {kind === "vcard" ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <Input placeholder="Full name *" value={vcard.name} onChange={(e) => setVcard({ ...vcard, name: e.target.value })} />
                <Input placeholder="Business / Org" value={vcard.org} onChange={(e) => setVcard({ ...vcard, org: e.target.value })} />
                <Input placeholder="Phone" value={vcard.phone} onChange={(e) => setVcard({ ...vcard, phone: e.target.value })} />
                <Input placeholder="Email" value={vcard.email} onChange={(e) => setVcard({ ...vcard, email: e.target.value })} />
                <Input className="sm:col-span-2" placeholder="Website (https://...)" value={vcard.website} onChange={(e) => setVcard({ ...vcard, website: e.target.value })} />
              </div>
            ) : (
              <div className="grid gap-2">
                <Input
                  placeholder={
                    kind === "url" ? "https://reviewgeniepro.in/s/..." :
                    kind === "phone" || kind === "sms" || kind === "whatsapp" ? "+91 98765 43210" :
                    kind === "email" ? "owner@business.com" : "Text message"
                  }
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
                {kind !== "text" && (
                  <Input
                    placeholder={
                      kind === "whatsapp" || kind === "sms" ? "Pre-filled message (optional)" :
                      kind === "email" ? "Subject (optional)" : "Extra text label (optional)"
                    }
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                )}
              </div>
            )}
            <Button variant="hero" disabled={!mobile.supported || busy} onClick={() => void writeCustom()}>
              {busy ? <Loader2 className="animate-spin" /> : <Nfc />} Write payload to tag
            </Button>
          </TabsContent>

          <TabsContent value="erase" className="mt-3 space-y-3">
            <p className="text-xs text-muted-foreground">
              Overwrites any unlocked NFC tag with an empty NDEF record so tapping it does nothing and it can be cleanly rewritten. (Permanently hardware-locked tags cannot be erased.)
            </p>
            <Button variant="destructive" className="h-auto min-h-9 whitespace-normal py-1.5" disabled={!mobile.supported || busy} onClick={() => void eraseAny()}>
              {busy ? <Loader2 className="animate-spin" /> : <Trash2 />} Tap &amp; erase any unlocked tag
            </Button>
          </TabsContent>

          <TabsContent value="clone" className="mt-3 space-y-3">
            <p className="text-xs text-muted-foreground">
              Reads all NDEF URL/Text/vCard records from one tag and copies them onto a blank target tag.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={!mobile.supported || busy} onClick={() => void readForClone()}>
                <ScanLine /> 1. Read source tag
              </Button>
              <Button variant="hero" disabled={!mobile.supported || busy || !cloned?.length} onClick={() => void writeClone()}>
                <Nfc /> 2. Write clone to target
              </Button>
            </div>
            {cloned && (
              <ul className="space-y-1 rounded-lg border border-border bg-muted/20 p-2 text-xs">
                {cloned.map((r, i) => (
                  <li key={i} className="break-all font-mono">[{r.type}] {r.value}</li>
                ))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="lock" className="mt-3 space-y-3 text-xs">
            <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-1.5 text-muted-foreground">
              <p className="font-semibold text-foreground">Important NFC lock &amp; unlock hardware facts</p>
              <ul className="list-disc pl-4 space-y-1">
                <li><strong>Soft Lock / Unlock (Reversible):</strong> use <em>Soft lock</em> / <em>Unlock</em> inside any chip&apos;s Encode dialog to prevent accidental rewrites while staying editable.</li>
                <li><strong>Password Lock / Unlock (NTAG213/215/216 PWD_AUTH):</strong> Web NFC in browsers cannot send raw password commands; use <em>NFC Tools Pro</em> or a USB writer (ACR122U) and record the result under External Writer.</li>
                <li><strong>Permanent Hardware Lock (<code>makeReadOnly</code>):</strong> burns physical one-time-programmable lock fuses. <strong>No app, phone, or USB reader can ever unlock a permanently locked tag.</strong></li>
              </ul>
            </div>
            <Button variant="destructive" disabled={!mobile.supported || busy} onClick={() => void lockAny()}>
              <Lock /> Permanently hardware-lock tag
            </Button>
          </TabsContent>
        </Tabs>

        {busy && (
          <Button variant="outline" size="sm" onClick={() => abortRef.current?.abort()}>
            <XCircle /> Cancel active tap
          </Button>
        )}
        {status && <p role="status" className="text-xs text-muted-foreground">{status}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={() => { abortRef.current?.abort(); onClose(); }}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
