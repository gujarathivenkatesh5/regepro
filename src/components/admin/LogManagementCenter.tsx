// Unified Master Admin Logs, Live Retention & Force Delete Center.
// Surfaces live counts (auto-polling + cross-tab sync), Clear, Force Delete, and scheduled daily Auto-Clear controls across every module.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import {
  clearAllEligibleLogs,
  clearModuleLog,
  forceDeleteAllLogs,
  forceDeleteModuleLogs,
  listLogRetentionAndCounts,
  runAutoLogCleanupNow,
  saveLogRetention,
  type LogRetentionRow,
} from "@/lib/log-cleanup.functions";
import { errorMessage } from "@/lib/db";

const PRESET_DAYS = [1, 7, 14, 30, 60, 90, 180, 365];

export function LogManagementCenter() {
  const qc = useQueryClient();
  const listFn = useServerFn(listLogRetentionAndCounts);
  const saveFn = useServerFn(saveLogRetention);
  const clearOneFn = useServerFn(clearModuleLog);
  const runAutoFn = useServerFn(runAutoLogCleanupNow);
  const clearAllFn = useServerFn(clearAllEligibleLogs);
  const forceOneFn = useServerFn(forceDeleteModuleLogs);
  const forceAllFn = useServerFn(forceDeleteAllLogs);

  const [live, setLive] = useState(true);
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [runningAuto, setRunningAuto] = useState(false);

  const [clearTarget, setClearTarget] = useState<LogRetentionRow | "ALL" | null>(null);
  const [clearMode, setClearMode] = useState<"older_than" | "all">("all");
  const [olderDays, setOlderDays] = useState("30");
  const [reason, setReason] = useState("Cleared from Logs & Auto-Clear Center");
  const [clearing, setClearing] = useState(false);

  const [forceTarget, setForceTarget] = useState<LogRetentionRow | "BULK" | null>(null);
  const [forceScope, setForceScope] = useState<"non_audit" | "all">("non_audit");
  const [forcePhrase, setForcePhrase] = useState("");
  const [forceReason, setForceReason] = useState("");
  const [forcing, setForcing] = useState(false);

  const q = useQuery({
    queryKey: ["log-retention-center"],
    queryFn: () => listFn(),
    refetchInterval: live ? 5000 : false,
  });

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const r of q.data?.settings ?? []) set.add(r.module_group);
    return [...set].sort();
  }, [q.data]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (q.data?.settings ?? []).filter((r) => {
      if (groupFilter !== "all" && r.module_group !== groupFilter) return false;
      if (!term) return true;
      return `${r.label} ${r.log_key} ${r.module_group} ${r.description}`.toLowerCase().includes(term);
    });
  }, [q.data, groupFilter, search]);

  const totalRows = (q.data?.settings ?? []).reduce((sum, r) => sum + r.row_count, 0);
  const autoEnabledCount = (q.data?.settings ?? []).filter((r) => r.auto_clear_enabled).length;
  const moduleCount = q.data?.settings.length ?? 0;

  async function refresh() {
    emitLiveSync({ domains: ["logs", "admin"] });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["log-retention-center"] }),
      qc.invalidateQueries({ queryKey: ["log-retention-single"] }),
      qc.invalidateQueries({ queryKey: ["audit-logs"] }),
    ]);
  }

  async function updateRetention(row: LogRetentionRow, enabled: boolean, days: number) {
    setBusyKey(row.log_key);
    try {
      await saveFn({
        data: { logKey: row.log_key, retentionDays: days, autoClearEnabled: enabled },
      });
      toast.success(
        enabled
          ? `Auto-clear enabled for ${row.label} (${days}d)`
          : `Auto-clear paused for ${row.label}`,
      );
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRunAutoNow() {
    setRunningAuto(true);
    try {
      const res = await runAutoFn();
      toast.success(`Auto-clear finished: removed ${res.total_deleted.toLocaleString()} expired row(s).`);
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setRunningAuto(false);
    }
  }

  async function confirmClear() {
    if (!clearTarget) return;
    const days = Math.max(1, Math.min(3650, Math.floor(Number(olderDays) || 30)));
    setClearing(true);
    try {
      if (clearTarget === "ALL") {
        const res = await clearAllFn({
          data: {
            mode: clearMode,
            olderThanDays: clearMode === "older_than" ? days : null,
            reason: reason.trim() || "Bulk cleanup by Master Admin",
          },
        });
        toast.success(`Cleared ${res.totalDeleted.toLocaleString()} row(s) across ${res.modulesCleared} log modules.`);
      } else {
        const res = await clearOneFn({
          data: {
            logKey: clearTarget.log_key,
            mode: clearMode,
            olderThanDays: clearMode === "older_than" ? days : null,
            reason: reason.trim() || "Cleared by Master Admin",
          },
        });
        const note = res.protected > 0 ? ` (${res.protected} protected current-month rows kept)` : "";
        toast.success(`Cleared ${res.deleted.toLocaleString()} row(s) from ${clearTarget.label}${note}.`);
      }
      setClearTarget(null);
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setClearing(false);
    }
  }

  const canForceSubmit =
    forcePhrase.trim().toUpperCase() === "FORCE DELETE" && forceReason.trim().length >= 3 && !forcing;

  async function confirmForceDelete() {
    if (!forceTarget || !canForceSubmit) return;
    setForcing(true);
    try {
      if (forceTarget === "BULK") {
        const res = await forceAllFn({
          data: {
            scope: forceScope,
            confirmPhrase: forcePhrase.trim(),
            reason: forceReason.trim(),
          },
        });
        const errs = res.results.filter((r) => r.error);
        toast.success(
          `Force deleted ${res.totalDeleted.toLocaleString()} row(s) across ${res.results.length} log modules${errs.length ? ` (${errs.length} reported errors)` : ""}.`,
        );
      } else {
        const res = await forceOneFn({
          data: {
            logKey: forceTarget.log_key,
            confirmPhrase: forcePhrase.trim(),
            reason: forceReason.trim(),
          },
        });
        toast.success(`Force deleted ${res.deleted.toLocaleString()} row(s) from ${forceTarget.label}.`);
      }
      setForceTarget(null);
      setForcePhrase("");
      setForceReason("");
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setForcing(false);
    }
  }

  function exportInventoryCsv() {
    if (!filtered.length) return;
    downloadCsvFile(
      `log-modules-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Key", "Module", "Group", "Rows", "Auto-Clear", "Retention Days", "Last Auto-Clear", "Last Deleted", "Description"],
      filtered.map((r) => [
        r.log_key,
        r.label,
        r.module_group,
        r.row_count,
        r.auto_clear_enabled ? "ON" : "OFF",
        r.retention_days,
        r.last_auto_cleared_at ?? "",
        r.last_deleted_count,
        r.description,
      ]),
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldCheck className="size-5 text-primary" />
              All Module Logs, Live Monitor &amp; Auto-Clear Retention
            </CardTitle>
            <CardDescription>
              Live row counts, instant Clear, Master Admin Force Delete, and scheduled daily cleanup across Platform Audit, AI Hub, Bulk QR, Smart NFC, Geofencing, Automations, Growth &amp; Revenue, Vouchers &amp; Coupons, Loyalty, Wallets, Email, API Errors &amp; Worker Jobs.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={live ? "secondary" : "outline"}
              aria-pressed={live}
              onClick={() => setLive((v) => !v)}
            >
              <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
              {live ? "Live · 5s" : "Live paused"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void refresh()} disabled={q.isFetching}>
              <RefreshCw className={`size-4 ${q.isFetching ? "animate-spin" : ""}`} /> Refresh
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={exportInventoryCsv} disabled={!filtered.length}>
              <Download className="size-4" /> Export CSV
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => void handleRunAutoNow()} disabled={runningAuto}>
              {runningAuto ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              Run Auto-Clear Now
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => {
                setClearMode("older_than");
                setOlderDays("30");
                setReason("Bulk cleanup across all eligible log modules");
                setClearTarget("ALL");
              }}
            >
              <Trash2 className="size-4" /> Clear All Eligible
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => {
                setForceScope("non_audit");
                setForcePhrase("");
                setForceReason("");
                setForceTarget("BULK");
              }}
            >
              <ShieldAlert className="size-4" /> Force delete logs
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Log modules managed</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{moduleCount}</p>
            </div>
            <div className="rounded-xl border border-border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Total stored log rows</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{totalRows.toLocaleString()}</p>
            </div>
            <div className="rounded-xl border border-border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Auto-clear enabled (02:35 UTC daily)</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{autoEnabledCount}</p>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <strong>Always protected (never wiped):</strong> financial ledgers (<code>finance_ledger</code>, <code>promo_wallet_ledger</code>, <code>billing_records</code>, <code>loyalty_ledger</code> &amp; balance chains), retired ID reservations, <code>legal_holds</code>, <code>deletion_audit_logs</code> (needed to reallocate Business IDs), and <code>ai_usage_rollups</code>.
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search log module (e.g. geofence, automation, bulk qr, nfc, voucher, loyalty, email)..."
                aria-label="Search log modules"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              aria-label="Filter log module group"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="all">All modules</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          {q.isLoading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading live log counts…
            </div>
          ) : q.error ? (
            <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
              <span>{errorMessage(q.error)}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
                Retry
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No log modules match your search filter.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[840px] text-left text-sm">
                <thead className="bg-muted/40 text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Log Module</th>
                    <th className="px-3 py-2.5">Group</th>
                    <th className="px-3 py-2.5 text-right">Rows</th>
                    <th className="px-3 py-2.5">Auto-Clear</th>
                    <th className="px-3 py-2.5">Last Auto-Clear</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {filtered.map((row) => (
                    <tr key={row.log_key} className="hover:bg-muted/20">
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-foreground">
                          {row.label}{" "}
                          <span className="font-mono text-[11px] font-normal text-muted-foreground">({row.log_key})</span>
                        </p>
                        <p className="text-xs text-muted-foreground">{row.description}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge variant="outline" className="whitespace-nowrap font-normal">
                          {row.module_group}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                        {row.row_count.toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={row.auto_clear_enabled}
                            disabled={busyKey === row.log_key}
                            aria-label={`Toggle auto-clear for ${row.label}`}
                            onCheckedChange={(checked) =>
                              void updateRetention(row, checked, row.retention_days)
                            }
                          />
                          <select
                            aria-label={`Retention days for ${row.label}`}
                            value={String(row.retention_days)}
                            disabled={busyKey === row.log_key}
                            onChange={(e) =>
                              void updateRetention(row, row.auto_clear_enabled, Number(e.target.value))
                            }
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                          >
                            {!PRESET_DAYS.includes(row.retention_days) && (
                              <option value={String(row.retention_days)}>{row.retention_days}d</option>
                            )}
                            {PRESET_DAYS.map((d) => (
                              <option key={d} value={String(d)}>
                                {d} days
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">
                        {row.last_auto_cleared_at ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="size-3.5 text-success" />
                            {new Date(row.last_auto_cleared_at).toLocaleDateString()} ({row.last_deleted_count})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3.5" /> Never
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-8 gap-1 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            disabled={busyKey === row.log_key}
                            onClick={() => {
                              setClearMode("all");
                              setOlderDays(String(row.retention_days));
                              setReason(`Cleared ${row.label}`);
                              setClearTarget(row);
                            }}
                          >
                            <Trash2 className="size-3.5" /> Clear
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            className="min-h-8 gap-1"
                            disabled={busyKey === row.log_key}
                            onClick={() => {
                              setForcePhrase("");
                              setForceReason("");
                              setForceTarget(row);
                            }}
                          >
                            <ShieldAlert className="size-3.5" /> Force
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Log Cleanup History</CardTitle>
          <CardDescription>Tracks manual, auto-clear, and force-delete runs live without re-cluttering cleared logs.</CardDescription>
        </CardHeader>
        <CardContent>
          {!(q.data?.runs.length) ? (
            <p className="text-sm text-muted-foreground">No cleanup runs recorded yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">When</th>
                    <th className="px-3 py-2">Log</th>
                    <th className="px-3 py-2">Mode</th>
                    <th className="px-3 py-2 text-right">Deleted</th>
                    <th className="px-3 py-2 text-right">Protected</th>
                    <th className="px-3 py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {q.data.runs.map((run) => (
                    <tr key={run.id}>
                      <td className="whitespace-nowrap px-3 py-2">{new Date(run.created_at).toLocaleString()}</td>
                      <td className="px-3 py-2 font-mono">{run.log_key}</td>
                      <td className="px-3 py-2 capitalize">
                        {run.mode}
                        {run.older_than_days ? ` (${run.older_than_days}d)` : ""}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{run.deleted_count.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{run.protected_count.toLocaleString()}</td>
                      <td className="px-3 py-2 text-muted-foreground">{run.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!clearTarget} onOpenChange={(o) => !clearing && !o && setClearTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {clearTarget === "ALL"
                ? "Clear All Eligible Log Modules"
                : `Clear ${clearTarget?.label ?? "Log"}`}
            </DialogTitle>
            <DialogDescription>
              {clearTarget === "ALL"
                ? `Applies across all ${moduleCount} eligible log/tracking modules. Financial ledgers, legal holds, retired IDs, and deletion_audit_logs stay protected.`
                : `Currently has ${clearTarget?.row_count.toLocaleString() ?? 0} row(s).`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={clearMode === "older_than" ? "default" : "outline"}
                onClick={() => setClearMode("older_than")}
              >
                Older than N days
              </Button>
              <Button
                type="button"
                size="sm"
                variant={clearMode === "all" ? "destructive" : "outline"}
                onClick={() => setClearMode("all")}
              >
                Clear all rows
              </Button>
            </div>
            {clearMode === "older_than" && (
              <div className="grid gap-1">
                <Label htmlFor="lmc-days">Delete rows older than (days)</Label>
                <Input
                  id="lmc-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={olderDays}
                  onChange={(e) => setOlderDays(e.target.value)}
                />
              </div>
            )}
            <div className="grid gap-1">
              <Label htmlFor="lmc-reason">Reason</Label>
              <Input
                id="lmc-reason"
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setClearTarget(null)} disabled={clearing}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void confirmClear()} disabled={clearing}>
              {clearing && <Loader2 className="animate-spin" />}
              {clearMode === "all" ? "Confirm Clear All" : `Clear Older Than ${olderDays || 30}d`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!forceTarget} onOpenChange={(o) => !forcing && !o && setForceTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-4 shrink-0" />
              {forceTarget === "BULK"
                ? "Force delete platform logs"
                : `Force delete ${forceTarget?.label ?? "log"}`}
            </DialogTitle>
            <DialogDescription>
              {forceTarget === "BULK"
                ? `Bypasses standard retention protections across ${forceScope === "all" ? `all ${moduleCount} modules (including audit_logs summary)` : `${Math.max(0, moduleCount - 1)} non-audit modules`}. AI usage totals roll up into ai_usage_rollups first.`
                : `Permanently wipes all ${forceTarget?.row_count.toLocaleString() ?? 0} row(s) from ${forceTarget?.log_key ?? ""}, bypassing standard protection windows.`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            {forceTarget === "BULK" && (
              <div className="grid gap-1.5">
                <Label htmlFor="lmc-force-scope">Scope</Label>
                <select
                  id="lmc-force-scope"
                  aria-label="Force delete scope"
                  value={forceScope}
                  onChange={(e) => setForceScope(e.target.value as "non_audit" | "all")}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="non_audit">All operational &amp; telemetry logs (keep audit trail)</option>
                  <option value="all">Every log module (including audit_logs + summary row)</option>
                </select>
              </div>
            )}
            <div className="grid gap-1">
              <Label htmlFor="lmc-force-phrase">Type FORCE DELETE to confirm</Label>
              <Input
                id="lmc-force-phrase"
                value={forcePhrase}
                onChange={(e) => setForcePhrase(e.target.value)}
                placeholder="FORCE DELETE"
                autoComplete="off"
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="lmc-force-reason">Reason (required, min 3 chars)</Label>
              <Input
                id="lmc-force-reason"
                maxLength={300}
                value={forceReason}
                onChange={(e) => setForceReason(e.target.value)}
                placeholder="e.g. Force purge logs across all test modules"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setForceTarget(null)} disabled={forcing}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void confirmForceDelete()} disabled={!canForceSubmit}>
              {forcing ? <Loader2 className="animate-spin" /> : <ShieldAlert className="size-4" />}
              Force delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
