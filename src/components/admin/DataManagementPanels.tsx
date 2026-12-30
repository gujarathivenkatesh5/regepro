import { BusinessIdInput, BusinessIdLabel } from "@/components/ids/BusinessIdInput";
import { isBusinessId, normalizeBusinessIdInput } from "@/lib/business-id";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, ChevronDown, Download, Eraser, Loader2, Lock, Radio, RefreshCw, ShieldAlert, ShieldCheck, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { downloadCsvFile } from "@/lib/csv-tools";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { aiAdminRequestLogs, listAiSetup } from "@/lib/ai-admin.functions";
import { aiLogManagementInfo, clearAiLogs, listLegalHolds, releaseLegalHold, setAiLogRetention, setLegalHold } from "@/lib/data-management.functions";
import { forceDeleteModuleLogs } from "@/lib/log-cleanup.functions";
import { AI_LOG_CLEANUP_MODES, cleanupRequestError, isProtectedAiLog, retentionDaysValid, type AiLogCleanupMode } from "@/lib/log-rules";
import { ALWAYS_KEPT } from "@/lib/deletion-rules";
import { LogRetentionControl } from "./LogRetentionControl";

const selectCls = "h-9 w-full min-w-0 max-w-full appearance-none rounded-lg border border-input bg-card py-0 pl-2.5 pr-8 text-base leading-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 md:text-sm";
const ERROR_KINDS = [["auth", "Key / sign-in"], ["rate", "Rate limited"], ["quota", "Quota or budget"], ["timeout", "Timed out"], ["model", "Model problem"], ["server", "Provider server"], ["blocked", "Blocked"], ["cancelled", "Cancelled"], ["other", "Other"]] as const;

/** Data Management → legal holds and the permanent deletion record. Main admin only. */
export function DataManagementPanel() {
  const qc = useQueryClient();
  const list = useServerFn(listLegalHolds); const add = useServerFn(setLegalHold); const release = useServerFn(releaseLegalHold);
  const q = useQuery({ queryKey: ["data-management"], queryFn: () => list() });
  const [form, setForm] = useState<{ entityType: "business" | "agency" | "enterprise"; entityId: string; reason: string }>({ entityType: "business", entityId: "", reason: "" });
  const [hideDeletions, setHideDeletions] = useState(false);
  const addMut = useMutation({
    mutationFn: () => add({ data: form }),
    onSuccess: () => { toast.success("Legal hold added. This record can't be force deleted until it is released."); setForm({ ...form, entityId: "", reason: "" }); void qc.invalidateQueries({ queryKey: ["data-management"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const relMut = useMutation({
    mutationFn: (id: string) => release({ data: { id } }),
    onSuccess: () => { toast.success("Legal hold released"); void qc.invalidateQueries({ queryKey: ["data-management"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="grid grid-cols-1 gap-4">
      <SectionCard title="Permanent deletion" description="Use Force delete now on any row above, or from Businesses → Remove. The recovery window is a default, not a lock — only an active legal hold stops a force delete.">
        <p className="flex gap-2 text-sm text-muted-foreground"><ShieldCheck className="size-4 shrink-0" /> Always kept after deletion: {ALWAYS_KEPT.join(", ").toLowerCase()}. These are needed for tax, refunds and security evidence.</p>
      </SectionCard>
      <SectionCard title="Legal holds" description="A held business, agency or enterprise can't be permanently deleted by anyone until the hold is released.">
        <div className="mb-4 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[160px_minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
          <div className="grid min-w-0 content-start gap-1"><Label htmlFor="lh-type">Record type</Label><div className="relative min-w-0"><select id="lh-type" className={selectCls} value={form.entityType} onChange={(e) => setForm({ ...form, entityType: e.target.value as typeof form.entityType })}><option value="business">Business</option><option value="agency">Agency</option><option value="enterprise">Enterprise</option></select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /></div></div>
          <div className="grid min-w-0 gap-1"><Label htmlFor="lh-id">{form.entityType === "business" ? "Business ID" : "Organization record ID"}</Label>{form.entityType === "business" ? <BusinessIdInput key="biz" id="lh-id" value={form.entityId} onResolve={(id) => { if (id !== form.entityId) setForm((f) => ({ ...f, entityId: id })); }} /> : <Input key="org" id="lh-id" value={form.entityId} onChange={(e) => setForm({ ...form, entityId: e.target.value.trim() })} />}</div>
          <div className="grid min-w-0 gap-1"><Label htmlFor="lh-reason">Reason</Label><Input id="lh-reason" value={form.reason} maxLength={500} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Tax enquiry open" /></div>
          <Button variant="glass" disabled={!form.entityId || form.reason.trim().length < 3 || addMut.isPending} onClick={() => addMut.mutate()}>{addMut.isPending ? <Loader2 className="animate-spin" /> : <Lock />} Add hold</Button>
        </div>
        {q.isLoading ? <Loader2 className="animate-spin" /> : q.error ? <p className="text-sm text-destructive">{errorMessage(q.error)}</p> : !q.data?.holds.length ? <p className="text-sm text-muted-foreground">No legal holds.</p> : (
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[620px] text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Record</th><th>Reason</th><th>Since</th><th>Status</th><th></th></tr></thead>
            <tbody>{q.data.holds.map((h) => <tr key={h.id} className="border-t border-border"><td className="py-1 capitalize">{h.entity_type} <span className="font-mono text-xs">{h.entity_type === "business" ? <BusinessIdLabel id={h.entity_id} fallback={h.entity_id} /> : h.entity_id}</span></td><td className="text-xs text-muted-foreground">{h.reason}</td><td className="text-xs">{new Date(h.created_at).toLocaleDateString("en-IN")}</td><td>{h.active ? <Badge variant="destructive">Active</Badge> : <Badge variant="outline">Released</Badge>}</td><td className="text-right">{h.active && <Button size="sm" variant="ghost" disabled={relMut.isPending} onClick={() => relMut.mutate(h.id)}><Unlock /> Release</Button>}</td></tr>)}</tbody></table></div>
        )}
      </SectionCard>
      <SectionCard title="Permanent deletion record" description="Every permanent deletion with its reference, reason and what was removed or kept. This record can't be edited or cleared."
        actions={<Button size="sm" variant="ghost" onClick={() => setHideDeletions((v) => !v)}>{hideDeletions ? "Show record" : "Hide record"}</Button>}>
        {hideDeletions ? <p className="text-sm text-muted-foreground">Permanent deletion record hidden from view.</p> : q.isLoading ? <Loader2 className="animate-spin" /> : q.error ? <p role="alert" className="text-sm text-destructive">The deletion record could not be loaded. {errorMessage(q.error)}</p> : !q.data?.deletions.length ? <p className="text-sm text-muted-foreground">No permanent deletions yet.</p> : (
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[720px] text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">When</th><th>Reference</th><th>Record</th><th>Reason</th><th>Details</th></tr></thead>
            <tbody>{q.data.deletions.map((d) => {
              const i = d.impact_summary ?? {};
              const bits = [i["ai_logs_cleared"] != null ? `${String(i["ai_logs_cleared"])} AI logs` : "", i["ai_keys_revoked"] != null ? `${String(i["ai_keys_revoked"])} AI keys revoked` : "", i["integration_credentials_revoked"] != null ? `${String(i["integration_credentials_revoked"])} credentials revoked` : "", i["bypassed_recovery_window"] ? "skipped recovery window" : ""].filter(Boolean);
              return <tr key={d.reference_id} className="border-t border-border"><td className="whitespace-nowrap py-1 text-xs">{new Date(d.created_at).toLocaleString("en-IN")}</td><td className="font-mono text-xs">{d.reference_id}</td><td><span className="capitalize">{d.entity_type.replace("_", " ")}</span> · {d.entity_name}</td><td className="max-w-52 text-xs text-muted-foreground">{d.reason || "—"}</td><td className="text-xs text-muted-foreground">{bits.join(" · ") || "—"}</td></tr>;
            })}</tbody></table></div>
        )}
      </SectionCard>
    </div>
  );
}

type LogFilters = { from: string; to: string; provider: string; businessId: string; status: "all" | "success" | "failed"; errorKind: string };

/** AI Hub → AI Log Management: one searchable list of every AI request, plus "Clear eligible AI logs now". */
export function AiLogManagementPanel({ openClearSignal = 0 }: { openClearSignal?: number } = {}) {
  const qc = useQueryClient();
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const logsFn = useServerFn(aiAdminRequestLogs); const infoFn = useServerFn(aiLogManagementInfo); const setupFn = useServerFn(listAiSetup);
  const [live, setLive] = useState(true);
  const [filters, setFilters] = useState<LogFilters>({ from: "", to: "", provider: "", businessId: "", status: "all", errorKind: "" });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [clearing, setClearing] = useState<AiLogCleanupMode | null>(null);
  const [forceOpen, setForceOpen] = useState(false);
  const [hideLogs, setHideLogs] = useState(false);
  const [hideHistory, setHideHistory] = useState(false);
  useEffect(() => {
    if (filters.from) return;
    const now = new Date();
    setFilters((f) => ({ ...f, to: now.toISOString().slice(0, 10), from: new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10) }));
  }, [filters.from]);
  const handledSignal = useRef(0);
  const ready = !!filters.from && !!filters.to && (!filters.businessId || isBusinessId(filters.businessId));
  const logs = useQuery({
    queryKey: ["ai-log-mgmt", filters, page],
    queryFn: () => logsFn({ data: { ...filters, model: "", feature: "", page } }),
    enabled: ready,
    refetchInterval: live && ready ? 8000 : false,
  });
  const info = useQuery({
    queryKey: ["ai-log-info"],
    queryFn: () => infoFn(),
    refetchInterval: live ? 15000 : false,
  });
  const setup = useQuery({ queryKey: ["ai-setup"], queryFn: () => setupFn(), retry: false });
  useEffect(() => {
    if (openClearSignal > handledSignal.current && info.data?.canDelete) {
      handledSignal.current = openClearSignal;
      setClearing(selected.size > 0 ? "selected" : "failed");
    }
  }, [openClearSignal, info.data?.canDelete, selected.size]);
  const providers = (setup.data?.providers ?? []).map((p) => String(p["name"]));
  const now = new Date();
  const set = (patch: Partial<LogFilters>) => { setFilters({ ...filters, ...patch }); setPage(0); setSelected(new Set()); };
  const rows = logs.data?.rows ?? [];
  const eligibleIds = rows
    .filter((r) => !isProtectedAiLog({ ok: !!r["ok"], is_test: !!r["is_test"], created_at: String(r["created_at"]) }, now))
    .map((r) => Number(r["id"]));
  const allEligibleSelected = eligibleIds.length > 0 && eligibleIds.every((id) => selected.has(id));
  const someEligibleSelected = eligibleIds.some((id) => selected.has(id));
  const exportCsv = () => {
    if (!rows.length) return;
    downloadCsvFile(
      `ai-call-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      ["When", "Business ID", "Feature", "Provider", "Model", "Outcome", "Error", "Tokens", "Est Cost USD", "Latency ms"],
      rows.map((r) => [
        String(r["created_at"] ?? ""),
        String(r["business_id"] ?? "platform"),
        String(r["feature"] || r["task"] || ""),
        String(r["provider"] ?? ""),
        String(r["model"] ?? ""),
        r["ok"] ? "OK" : "Failed",
        String(r["error_kind"] ?? ""),
        Number(r["input_tokens"] ?? 0) + Number(r["output_tokens"] ?? 0),
        String(r["est_cost"] ?? ""),
        String(r["ms"] ?? ""),
      ]),
    );
  };
  if (info.error) return <SectionCard title="AI log management"><p className="text-sm text-destructive">{errorMessage(info.error)}</p></SectionCard>;
  return (
    <SectionCard title="AI log management" description="Every AI request from every provider and business in one place (live updates) — model runs, tokens, costs, errors, automations and tests. Keys, passwords and tokens are never stored in these logs."
      actions={<div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant={live ? "secondary" : "outline"} aria-pressed={live} onClick={() => setLive((v) => !v)}>
          <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
          {live ? "Live · 8s" : "Paused"}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={logs.isFetching} onClick={() => { void logs.refetch(); void info.refetch(); }}>
          <RefreshCw className={`size-3.5 ${logs.isFetching ? "animate-spin" : ""}`} /> Refresh
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!rows.length} onClick={exportCsv}>
          <Download className="size-3.5" /> Export CSV
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setHideLogs((v) => !v)}>{hideLogs ? "Show logs" : "Hide logs"}</Button>
        {info.data?.canDelete ? <>
          <Button type="button" size="sm" variant="outline" disabled={!selected.size} onClick={() => setClearing("selected")}><Eraser className="size-4" /> Clear selected ({selected.size})</Button>
          <Button type="button" size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setClearing(selected.size > 0 ? "selected" : "failed")}><Eraser className="size-4" /> Clear logs</Button>
        </> : null}
        {isMaster && (
          <Button type="button" size="sm" variant="destructive" onClick={() => setForceOpen(true)}>
            <ShieldAlert className="size-4" /> Force delete AI logs
          </Button>
        )}
      </div>}>
      <div className="mb-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <div className="grid min-w-0 content-start gap-1"><Label htmlFor="alm-from">From</Label><Input id="alm-from" type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} /></div>
        <div className="grid min-w-0 content-start gap-1"><Label htmlFor="alm-to">To</Label><Input id="alm-to" type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} /></div>
        <div className="grid min-w-0 content-start gap-1"><Label htmlFor="alm-provider">Provider</Label><div className="relative min-w-0"><select id="alm-provider" className={selectCls} value={filters.provider} onChange={(e) => set({ provider: e.target.value })}><option value="">All providers</option>{providers.map((p) => <option key={p} value={p}>{p}</option>)}</select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /></div></div>
        <div className="grid min-w-0 content-start gap-1"><Label htmlFor="alm-biz">Business ID</Label><BusinessIdInput id="alm-biz" value={filters.businessId} onResolve={(id) => { if (id !== filters.businessId) set({ businessId: id }); }} /></div>
        <div className="grid min-w-0 content-start gap-1"><Label htmlFor="alm-status">Outcome</Label><div className="relative min-w-0"><select id="alm-status" className={selectCls} value={filters.status} onChange={(e) => set({ status: e.target.value as LogFilters["status"] })}><option value="all">All</option><option value="success">Successful</option><option value="failed">Failed</option></select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /></div></div>
        <div className="grid min-w-0 content-start gap-1"><Label htmlFor="alm-err">Error type</Label><div className="relative min-w-0"><select id="alm-err" className={selectCls} value={filters.errorKind} onChange={(e) => set({ errorKind: e.target.value })}><option value="">Any</option>{ERROR_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /></div></div>
      </div>
      <LogRetentionControl
        logKey="ai_call_logs"
        label="AI Request Logs"
        className="mb-3"
        onCleared={() => {
          void qc.invalidateQueries({ queryKey: ["ai-log-mgmt"] });
          void qc.invalidateQueries({ queryKey: ["ai-request-logs"] });
          void qc.invalidateQueries({ queryKey: ["ai-overview"] });
        }}
      />
      <p className="mb-3 text-xs text-muted-foreground">Successful requests from this month count towards plan usage and can't be cleared until the month ends. Totals are always kept as daily usage summaries. Logs older than {info.data?.retentionDays ?? 90} days are cleared automatically each night.</p>
      {hideLogs ? <p className="text-sm text-muted-foreground">AI request logs hidden from view.</p> : !ready || logs.isLoading ? <Loader2 className="animate-spin" /> : logs.error ? <p className="text-sm text-destructive">{errorMessage(logs.error)}</p> : !rows.length ? <p className="text-sm text-muted-foreground">No AI requests match these filters.</p> : (
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[820px] text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="w-8 py-1">{info.data?.canDelete && <Checkbox aria-label="Select all eligible logs on this page" disabled={eligibleIds.length === 0} checked={allEligibleSelected ? true : someEligibleSelected ? "indeterminate" : false} onCheckedChange={(v) => setSelected((prev) => { const n = new Set(prev); for (const id of eligibleIds) { if (v) n.add(id); else n.delete(id); } return n; })} />}</th><th>When</th><th>Business</th><th>Feature</th><th>Provider / model</th><th>Outcome</th><th>Tokens</th><th>Cost</th><th>Time</th></tr></thead>
          <tbody>{rows.map((r) => {
            const id = Number(r["id"]);
            const locked = isProtectedAiLog({ ok: !!r["ok"], is_test: !!r["is_test"], created_at: String(r["created_at"]) }, now);
            return <tr key={id} className="border-t border-border">
              <td className="py-1">{info.data?.canDelete && <Checkbox aria-label={`Select log ${id}`} disabled={locked} checked={selected.has(id)} onCheckedChange={(v) => setSelected((prev) => { const n = new Set(prev); if (v) n.add(id); else n.delete(id); return n; })} />}</td>
              <td className="whitespace-nowrap text-xs">{new Date(String(r["created_at"])).toLocaleString("en-IN")}</td>
              <td className="font-mono text-xs">{r["business_id"] ? <BusinessIdLabel id={String(r["business_id"])} /> : "Platform"}</td>
              <td className="text-xs">{String(r["feature"] || r["task"] || "—")}</td>
              <td className="text-xs">{String(r["provider"] ?? "—")} / {String(r["model"] ?? "—")}</td>
              <td><StatusBadge value={r["ok"] ? "active" : "failed"} label={r["ok"] ? "OK" : String(r["error_kind"] || "Failed")} />{r["is_test"] ? <span className="ml-1 text-xs text-muted-foreground">test</span> : null}{r["fallback"] ? <span className="ml-1 text-xs text-muted-foreground">backup</span> : null}{locked ? <span className="ml-1 text-xs text-muted-foreground">billing</span> : null}</td>
              <td>{(Number(r["input_tokens"] ?? 0) + Number(r["output_tokens"] ?? 0)).toLocaleString()}</td>
              <td>{r["est_cost"] ? `$${Number(r["est_cost"]).toFixed(4)}` : "—"}</td>
              <td className="text-xs">{r["ms"] ? `${String(r["ms"])} ms` : "—"}</td>
            </tr>;
          })}</tbody></table></div>
      )}
      <div className="mt-3 flex items-center gap-2"><Button size="sm" variant="ghost" disabled={page === 0} onClick={() => { setPage(page - 1); setSelected(new Set()); }}>Newer</Button><span className="text-xs text-muted-foreground">Page {page + 1} of {Math.max(1, Math.ceil((logs.data?.total ?? 0) / 50))} · {logs.data?.total ?? 0} requests</span><Button size="sm" variant="ghost" disabled={(page + 1) * 50 >= (logs.data?.total ?? 0)} onClick={() => { setPage(page + 1); setSelected(new Set()); }}>Older</Button></div>
      {info.data?.canManageRetention && <RetentionEditor days={info.data.retentionDays} />}
      <div className="mt-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 text-sm font-semibold">Cleanup history</h3>
          <Button size="sm" variant="ghost" onClick={() => setHideHistory((v) => !v)}>{hideHistory ? "Show history" : "Hide history"}</Button>
        </div>
        {hideHistory ? <p className="text-sm text-muted-foreground">Cleanup history hidden from view.</p> : !info.data?.runs.length ? <p className="text-sm text-muted-foreground">No AI log cleanups yet.</p> : (
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[620px] text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">When</th><th>Type</th><th>Cleared</th><th>Protected</th><th>Reason</th></tr></thead>
            <tbody>{info.data.runs.map((r) => <tr key={r.id} className="border-t border-border"><td className="whitespace-nowrap py-1 text-xs">{new Date(r.created_at).toLocaleString("en-IN")}</td><td className="text-xs">{AI_LOG_CLEANUP_MODES.find((m) => m.id === r.mode)?.label ?? (r.mode === "retention" ? "Automatic retention" : r.mode)}</td><td>{r.deleted_count}</td><td>{r.protected_count}</td><td className="text-xs text-muted-foreground">{r.reason}</td></tr>)}</tbody></table></div>
        )}
      </div>
      {clearing && (
        <ClearAiLogsDialog
          initialMode={clearing}
          filters={filters}
          ids={[...selected]}
          onClose={() => setClearing(null)}
          onDone={() => {
            setSelected(new Set());
            emitLiveSync({ domains: ["logs", "admin"] });
            void qc.invalidateQueries({ queryKey: ["ai-log-mgmt"] });
            void qc.invalidateQueries({ queryKey: ["ai-log-info"] });
            void qc.invalidateQueries({ queryKey: ["ai-request-logs"] });
            void qc.invalidateQueries({ queryKey: ["ai-usage-summary"] });
            void qc.invalidateQueries({ queryKey: ["ai-overview"] });
            void qc.invalidateQueries({ queryKey: ["ai-diagnostics"] });
            void qc.invalidateQueries({ queryKey: ["log-retention-center"] });
          }}
        />
      )}
      {forceOpen && (
        <ForceDeleteAiLogsDialog
          onClose={() => setForceOpen(false)}
          onDone={() => {
            setSelected(new Set());
            emitLiveSync({ domains: ["logs", "admin"] });
            void qc.invalidateQueries({ queryKey: ["ai-log-mgmt"] });
            void qc.invalidateQueries({ queryKey: ["ai-log-info"] });
            void qc.invalidateQueries({ queryKey: ["ai-request-logs"] });
            void qc.invalidateQueries({ queryKey: ["ai-usage-summary"] });
            void qc.invalidateQueries({ queryKey: ["ai-overview"] });
            void qc.invalidateQueries({ queryKey: ["ai-diagnostics"] });
            void qc.invalidateQueries({ queryKey: ["log-retention-center"] });
            void qc.invalidateQueries({ queryKey: ["log-retention-single", "ai_call_logs"] });
          }}
        />
      )}
    </SectionCard>
  );
}

function ForceDeleteAiLogsDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const runForce = useServerFn(forceDeleteModuleLogs);
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [reason, setReason] = useState("");
  const mut = useMutation({
    mutationFn: () =>
      runForce({
        data: {
          logKey: "ai_call_logs",
          confirmPhrase: confirmPhrase.trim(),
          reason: reason.trim(),
        },
      }),
    onSuccess: (r) => {
      toast.success(`Force deleted ${r.deleted.toLocaleString()} AI log(s); usage totals kept in daily rollups.`);
      onDone();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !mut.isPending && !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-4 shrink-0" />
            Force delete all AI call logs
          </DialogTitle>
          <DialogDescription>
            Bypasses current-month log locks and clears all <code>ai_call_logs</code> &amp; <code>ai_request_history</code> rows. Daily totals are rolled up into <code>ai_usage_rollups</code> first so plan billing counts stay accurate.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 py-1">
          <div className="grid gap-1">
            <Label htmlFor="ai-force-phrase">Type FORCE DELETE to confirm</Label>
            <Input id="ai-force-phrase" value={confirmPhrase} onChange={(e) => setConfirmPhrase(e.target.value)} placeholder="FORCE DELETE" autoComplete="off" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ai-force-reason">Reason (required, min 3 chars)</Label>
            <Input id="ai-force-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Force purge sandbox AI logs" />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={mut.isPending}>Cancel</Button>
          <Button
            type="button"
            variant="destructive"
            disabled={confirmPhrase.trim().toUpperCase() !== "FORCE DELETE" || reason.trim().length < 3 || mut.isPending}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? <Loader2 className="animate-spin" /> : <ShieldAlert className="size-4" />} Force delete permanently
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RetentionEditor({ days }: { days: number }) {
  const qc = useQueryClient(); const save = useServerFn(setAiLogRetention);
  const [value, setValue] = useState(String(days));
  const n = Number(value);
  const mut = useMutation({ mutationFn: () => save({ data: { days: n } }), onSuccess: () => { toast.success("Retention saved"); void qc.invalidateQueries({ queryKey: ["ai-log-info"] }); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <div className="mt-4 flex flex-wrap items-end gap-2">
      <div className="grid gap-1"><Label htmlFor="alm-ret">Keep AI logs for (days)</Label><Input id="alm-ret" className="w-32" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} /></div>
      <Button size="sm" variant="glass" disabled={!retentionDaysValid(n) || n === days || mut.isPending} onClick={() => mut.mutate()}>Save retention</Button>
      <span className="text-xs text-muted-foreground">Between 7 and 3650 days.</span>
    </div>
  );
}

function ClearAiLogsDialog({ initialMode, filters, ids, onClose, onDone }: { initialMode: AiLogCleanupMode; filters: LogFilters; ids: number[]; onClose: () => void; onDone: () => void }) {
  const run = useServerFn(clearAiLogs);
  const [mode, setMode] = useState<AiLogCleanupMode>(initialMode);
  const [reason, setReason] = useState("");
  const [from, setFrom] = useState(filters.from); const [to, setTo] = useState(filters.to);
  const def = AI_LOG_CLEANUP_MODES.find((m) => m.id === mode)!;
  const err = cleanupRequestError({ mode, from, to, ids, reason });
  const mut = useMutation({
    mutationFn: () => run({ data: { mode, from: def.needsRange ? from : "", to: def.needsRange ? to : "", provider: filters.provider, businessId: filters.businessId, ids, reason } }),
    onSuccess: (r) => { toast.success(`Cleared ${r.deleted} AI log(s)${r.protected ? `; ${r.protected} kept because they count towards this month's usage` : ""}.`); onDone(); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const scope = [filters.provider && `provider ${filters.provider}`, filters.businessId && "the selected business"].filter(Boolean).join(", ");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>Clear eligible AI logs now</DialogTitle>
          <DialogDescription>{def.label}{mode === "selected" ? `: ${ids.length} row(s)` : ""}{scope ? ` · only ${scope}` : ""}. Usage totals, billing records and the security log are kept. This can't be undone.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1">
          <Label htmlFor="cl-mode">What to clear</Label>
          <div className="relative">
            <select
              id="cl-mode"
              aria-label="What to clear"
              className={selectCls}
              value={mode}
              onChange={(e) => setMode(e.target.value as AiLogCleanupMode)}
            >
              {AI_LOG_CLEANUP_MODES.filter((m) => m.id !== "selected" || ids.length > 0).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id === "selected" ? `Selected rows (${ids.length})` : m.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          </div>
        </div>
        {def.needsRange && <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2"><div className="grid min-w-0 gap-1"><Label htmlFor="cl-from">From</Label><Input id="cl-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div><div className="grid min-w-0 gap-1"><Label htmlFor="cl-to">To</Label><Input id="cl-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div></div>}
        <div className="grid gap-1"><Label htmlFor="cl-reason">Reason (kept in the cleanup history)</Label><Input id="cl-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Remove old test runs" /></div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={!!err || mut.isPending} title={err ?? undefined} onClick={() => mut.mutate()}>{mut.isPending ? <Loader2 className="animate-spin" /> : <Eraser className="size-4" />} Clear now</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
