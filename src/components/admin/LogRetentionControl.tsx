// Compact reusable inline control for Master Admin to manually Clear a log table
// and configure its automatic daily retention cleanup right where the log is shown.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Clock, Loader2, Trash2 } from "lucide-react";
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
import { clearModuleLog, getSingleLogSetting, saveLogRetention } from "@/lib/log-cleanup.functions";
import { errorMessage } from "@/lib/db";

const PRESET_DAYS = [7, 14, 30, 60, 90, 180, 365];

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
  const fetchOne = useServerFn(getSingleLogSetting);
  const clearFn = useServerFn(clearModuleLog);
  const saveFn = useServerFn(saveLogRetention);

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"older_than" | "all">("older_than");
  const [olderDays, setOlderDays] = useState("30");
  const [reason, setReason] = useState("Cleared from log viewer");
  const [clearing, setClearing] = useState(false);
  const [savingAuto, setSavingAuto] = useState(false);

  const q = useQuery({
    queryKey: ["log-retention-single", logKey],
    queryFn: () => fetchOne({ data: { logKey } }),
    staleTime: 30_000,
  });

  // Hide gracefully for non-Master-Admin viewers
  if (!q.data) return null;

  const row = q.data;
  const displayLabel = label ?? row.label;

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
      await qc.invalidateQueries({ queryKey: ["log-retention-single", logKey] });
      await qc.invalidateQueries({ queryKey: ["log-retention-center"] });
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
      await qc.invalidateQueries({ queryKey: ["log-retention-single", logKey] });
      await qc.invalidateQueries({ queryKey: ["log-retention-center"] });
      onCleared?.();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setClearing(false);
    }
  }

  return (
    <div
      className={`flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs ${className}`}
    >
      <Badge variant="outline" className="tabular-nums font-normal">
        {row.row_count.toLocaleString()} rows
      </Badge>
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
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="ml-auto h-7 gap-1 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={() => {
          setOlderDays(String(row.retention_days));
          setMode("all");
          setOpen(true);
        }}
      >
        <Trash2 className="size-3.5" /> Clear log
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="min-w-0 break-words">Clear {displayLabel}</DialogTitle>
            <DialogDescription>
              Currently contains {row.row_count.toLocaleString()} row{row.row_count === 1 ? "" : "s"}. A summary entry is recorded in Log Cleanup History.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="flex gap-2">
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
            <Button variant="outline" onClick={() => setOpen(false)} disabled={clearing}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void handleClear()} disabled={clearing}>
              {clearing && <Loader2 className="animate-spin" />}
              {mode === "all" ? "Clear all now" : `Clear older than ${Math.max(1, Math.min(3650, Math.floor(Number(olderDays) || 30)))}d`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
