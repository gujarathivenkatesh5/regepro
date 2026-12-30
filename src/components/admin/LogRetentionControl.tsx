// Compact reusable inline control for Master Admin to manually Clear or Force-Delete a log table
// and configure its automatic daily retention cleanup right where the log is shown.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Clock, Loader2, Radio, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { emitLiveSync } from "@/lib/live-sync";
import {
  clearModuleLog,
  forceDeleteModuleLogs,
  getSingleLogSetting,
  saveLogRetention,
} from "@/lib/log-cleanup.functions";
import { errorMessage } from "@/lib/db";

const PRESET_DAYS = [1, 7, 14, 30, 60, 90, 180, 365];

export function LogRetentionControl({
  logKey,
  label,
  onCleared,
  className = "",
}: {
  logKey: string;
  label?: string;
  onCleared?: () => void;
  className?: string;
}) {
  const qc = useQueryClient();
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const fetchOne = useServerFn(getSingleLogSetting);
  const clearFn = useServerFn(clearModuleLog);
  const forceFn = useServerFn(forceDeleteModuleLogs);
  const saveFn = useServerFn(saveLogRetention);

  const [live, setLive] = useState(true);
  const [open, setOpen] = useState(false);
  const [forceOpen, setForceOpen] = useState(false);
  const [mode, setMode] = useState<"older_than" | "all">("older_than");
  const [olderDays, setOlderDays] = useState("30");
  const [reason, setReason] = useState("Cleared from log viewer");
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [forceReason, setForceReason] = useState("");
  const [clearing, setClearing] = useState(false);
  const [forcing, setForcing] = useState(false);
  const [savingAuto, setSavingAuto] = useState(false);

  const q = useQuery({
    queryKey: ["log-retention-single", logKey],
    queryFn: () => fetchOne({ data: { logKey } }),
    refetchInterval: isMaster && live ? 8000 : false,
    staleTime: 4_000,
  });

  if (q.error) {
    if (!isMaster) return null;
    return (
      <div
        role="alert"
        className={`alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${className}`}
      >
        <span>
          Could not load log controls for <code>{label ?? logKey}</code>: {errorMessage(q.error)}
        </span>
        <Button type="button" size="sm" variant="outline" className="min-h-7 px-2 text-xs" onClick={() => void q.refetch()}>
          <RefreshCw className="size-3" /> Retry
        </Button>
      </div>
    );
  }

  // Hide gracefully for non-Master-Admin viewers when query returns null
  if (!q.data) return null;

  const row = q.data;
  const displayLabel = label ?? row.label;
  const canForceSubmit =
    confirmPhrase.trim().toUpperCase() === "FORCE DELETE" && forceReason.trim().length >= 3 && !forcing;

  async function invalidateAllLogCaches() {
    emitLiveSync({ domains: ["logs", "admin"] });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["log-retention-single", logKey] }),
      qc.invalidateQueries({ queryKey: ["log-retention-center"] }),
    ]);
  }

  async function toggleAuto(nextEnabled: boolean, nextDays = row.retention_days) {
    setSavingAuto(true);
    try {
      await saveFn({
        data: { logKey, retentionDays: nextDays, autoClearEnabled: nextEnabled },
      });
      toast.success(
        nextEnabled
          ? `Auto-clear ON for ${displayLabel} (${nextDays}d)`
          : `Auto-clear OFF for ${displayLabel}`,
      );
      await invalidateAllLogCaches();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSavingAuto(false);
    }
  }

  async function handleClear() {
    const parsedDays = Math.max(1, Math.min(3650, Math.floor(Number(olderDays) || 30)));
    setClearing(true);
    try {
      const res = await clearFn({
        data: {
          logKey,
          mode,
          olderThanDays: mode === "older_than" ? parsedDays : null,
          reason: reason.trim() || "Cleared by Master Admin",
        },
      });
      const note =
        res.protected > 0 ? ` (${res.protected} protected current-month rows kept)` : "";
      toast.success(`Cleared ${res.deleted} row${res.deleted === 1 ? "" : "s"} from ${displayLabel}${note}`);
      setOpen(false);
      await invalidateAllLogCaches();
      onCleared?.();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setClearing(false);
    }
  }

  async function handleForceDelete() {
    if (!canForceSubmit) return;
    setForcing(true);
    try {
      const res = await forceFn({
        data: {
          logKey,
          confirmPhrase: confirmPhrase.trim(),
          reason: forceReason.trim(),
        },
      });
      toast.success(`Force deleted ${res.deleted.toLocaleString()} row(s) from ${displayLabel}.`);
      setForceOpen(false);
      setConfirmPhrase("");
      setForceReason("");
      await invalidateAllLogCaches();
      onCleared?.();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setForcing(false);
    }
  }

  return (
    <div
      className={`flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs ${className}`}
    >
      <Badge variant="outline" className="tabular-nums font-normal">
        {row.row_count.toLocaleString()} rows
      </Badge>
      <Button
        type="button"
        size="sm"
        variant={live ? "secondary" : "outline"}
        className="min-h-7 gap-1 px-2 text-xs"
        aria-pressed={live}
        onClick={() => setLive((v) => !v)}
        title={live ? "Live polling every 8 seconds — click to pause" : "Live polling paused — click to resume"}
      >
        <Radio className={`size-3 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
        {live ? "Live · 8s" : "Paused"}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs"
        aria-label={`Refresh ${displayLabel} log count`}
        disabled={q.isFetching}
        onClick={() => void q.refetch()}
      >
        <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} />
      </Button>
      <div className="flex items-center gap-1.5">
        <Clock className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="text-muted-foreground">Auto-clear</span>
        <Switch
          checked={row.auto_clear_enabled}
          disabled={savingAuto}
          aria-label={`Auto-clear ${displayLabel}`}
          onCheckedChange={(checked) => void toggleAuto(checked)}
        />
        <select
          aria-label={`Retention days for ${displayLabel}`}
          value={String(row.retention_days)}
          disabled={savingAuto}
          onChange={(e) => {
            const d = Number(e.target.value);
            if (d >= 1) void toggleAuto(row.auto_clear_enabled, d);
          }}
          className="h-7 rounded-md border border-input bg-background px-1.5 text-xs text-foreground"
        >
          {!PRESET_DAYS.includes(row.retention_days) && (
            <option value={String(row.retention_days)}>{row.retention_days}d</option>
          )}
          {PRESET_DAYS.map((d) => (
            <option key={d} value={String(d)}>
              {d}d
            </option>
          ))}
        </select>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 gap-1 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => {
            setOlderDays(String(row.retention_days));
            setMode("all");
            setOpen(true);
          }}
        >
          <Trash2 className="size-3.5" /> Clear log
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => {
            setConfirmPhrase("");
            setForceReason("");
            setForceOpen(true);
          }}
        >
          <ShieldAlert className="size-3.5" /> Force delete
        </Button>
      </div>

      <Dialog open={open} onOpenChange={(o) => !clearing && setOpen(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="min-w-0 break-words">Clear {displayLabel}</DialogTitle>
            <DialogDescription>
              Currently contains {row.row_count.toLocaleString()} row{row.row_count === 1 ? "" : "s"}. A summary entry is recorded in Log Cleanup History.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={mode === "older_than" ? "default" : "outline"}
                onClick={() => setMode("older_than")}
              >
                Older than N days
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === "all" ? "destructive" : "outline"}
                onClick={() => setMode("all")}
              >
                Clear all rows
              </Button>
            </div>
            {mode === "older_than" && (
              <div className="grid gap-1">
                <Label htmlFor={`days-${logKey}`}>Delete rows older than (days)</Label>
                <Input
                  id={`days-${logKey}`}
                  type="number"
                  min={1}
                  max={3650}
                  value={olderDays}
                  onChange={(e) => setOlderDays(e.target.value)}
                />
              </div>
            )}
            <div className="grid gap-1">
              <Label htmlFor={`reason-${logKey}`}>Reason</Label>
              <Input
                id={`reason-${logKey}`}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Short reason for clearing"
              />
            </div>
            {logKey === "ai_call_logs" && (
              <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
                Billable totals are rolled up into <code>ai_usage_rollups</code> first; current-month billable requests stay protected.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={clearing}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void handleClear()} disabled={clearing}>
              {clearing && <Loader2 className="animate-spin" />}
              {mode === "all" ? "Clear all now" : `Clear older than ${Math.max(1, Math.min(3650, Math.floor(Number(olderDays) || 30)))}d`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={forceOpen} onOpenChange={(o) => !forcing && setForceOpen(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-4 shrink-0" />
              Force delete {displayLabel}
            </DialogTitle>
            <DialogDescription>
              Permanently deletes all {row.row_count.toLocaleString()} row(s) from <code>{logKey}</code>, bypassing standard log protection windows.
              {logKey === "ai_call_logs"
                ? " Usage totals are safely rolled up into ai_usage_rollups before deletion."
                : " Financial ledgers, legal holds, and deletion_audit_logs stay protected."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="grid gap-1">
              <Label htmlFor={`force-phrase-${logKey}`}>Type FORCE DELETE to confirm</Label>
              <Input
                id={`force-phrase-${logKey}`}
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder="FORCE DELETE"
                autoComplete="off"
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`force-reason-${logKey}`}>Reason (required, min 3 chars)</Label>
              <Input
                id={`force-reason-${logKey}`}
                maxLength={300}
                value={forceReason}
                onChange={(e) => setForceReason(e.target.value)}
                placeholder="e.g. Emergency log purge after QA load test"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setForceOpen(false)} disabled={forcing}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleForceDelete()}
              disabled={!canForceSubmit}
            >
              {forcing ? <Loader2 className="animate-spin" /> : <ShieldAlert className="size-4" />}
              Force delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
