// Unified Master Admin Logs & Auto-Clear Retention Center.
// Surfaces live counts, one-click Clear, and scheduled daily Auto-Clear controls across every module.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  RefreshCw,
  Search,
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
import {
  clearAllEligibleLogs,
  clearModuleLog,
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

  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [runningAuto, setRunningAuto] = useState(false);
  const [clearTarget, setClearTarget] = useState<LogRetentionRow | "ALL" | null>(null);
  const [clearMode, setClearMode] = useState<"older_than" | "all">("all");
  const [olderDays, setOlderDays] = useState("30");
  const [reason, setReason] = useState("Cleared from Logs & Auto-Clear Center");
  const [clearing, setClearing] = useState(false);

  const q = useQuery({
    queryKey: ["log-retention-center"],
    queryFn: () => listFn(),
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

  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["log-retention-center"] });
    await qc.invalidateQueries({ queryKey: ["log-retention-single"] });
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

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldCheck className="size-5 text-primary" />
              All Module Logs &amp; Auto-Clear Retention
            </CardTitle>
            <CardDescription>
              Clear logs manually or schedule automatic daily cleanup across Platform Audit, AI Hub, Bulk QR, Smart NFC, Growth &amp; Revenue, Vouchers &amp; Coupons, Loyalty, Wallets, Email, API Errors &amp; Worker Jobs.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void refresh()} disabled={q.isFetching}>
              <RefreshCw className={`size-4 ${q.isFetching ? "animate-spin" : ""}`} /> Refresh
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void handleRunAutoNow()} disabled={runningAuto}>
              {runningAuto ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              Run Auto-Clear Now
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                setClearMode("older_than");
                setOlderDays("30");
                setReason("Bulk cleanup across all eligible log modules");
                setClearTarget("ALL");
              }}
            >
              <Trash2 className="size-4" /> Clear All Eligible
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Log modules managed</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{q.data?.settings.length ?? 0}</p>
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
                placeholder="Search log module (e.g. bulk qr, nfc, voucher, loyalty, email)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              aria-label="Filter by module group"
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
            <p role="alert" className="text-sm text-destructive">{errorMessage(q.error)}</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="bg-muted/40 text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Log Module</th>
                    <th className="px-3 py-2.5">Group</th>
                    <th className="px-3 py-2.5 text-right">Rows</th>
                    <th className="px-3 py-2.5">Auto-Clear</th>
                    <th className="px-3 py-2.5">Last Auto-Clear</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {filtered.map((row) => (
                    <tr key={row.log_key} className="hover:bg-muted/20">
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-foreground">{row.label}</p>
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
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 text-destructive hover:bg-destructive/10 hover:text-destructive"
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
          <CardDescription>Tracks manual and automatic daily cleanups without re-cluttering cleared logs.</CardDescription>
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

      <Dialog open={!!clearTarget} onOpenChange={(o) => !o && setClearTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {clearTarget === "ALL"
                ? "Clear All Eligible Log Modules"
                : `Clear ${clearTarget?.label ?? "Log"}`}
            </DialogTitle>
            <DialogDescription>
              {clearTarget === "ALL"
                ? "Applies to all 34 eligible log/tracking modules. Financial ledgers, legal holds, retired IDs, and deletion_audit_logs stay protected."
                : `Currently has ${clearTarget?.row_count.toLocaleString() ?? 0} row(s).`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="flex gap-2">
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
            <Button variant="outline" onClick={() => setClearTarget(null)} disabled={clearing}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmClear()} disabled={clearing}>
              {clearing && <Loader2 className="animate-spin" />}
              {clearMode === "all" ? "Confirm Clear All" : `Clear Older Than ${olderDays || 30}d`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
