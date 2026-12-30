import { useState } from "react";
import { AlertTriangle, Download, Loader2, Radio, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type AdvancedLogClearMode = "all" | "older_than" | "suppressed_only" | "failed_only";

const DAY_PRESETS = [1, 7, 14, 30, 90, 180] as const;

export function AdvancedLogControls({
  title,
  rowCount,
  canClear,
  busy = false,
  supportsSuppressed = false,
  supportsFailed = false,
  live,
  onToggleLive,
  onRefresh,
  isRefreshing = false,
  onExportCsv,
  onClear,
  onForceDelete,
}: {
  title: string;
  rowCount: number;
  canClear: boolean;
  busy?: boolean | undefined;
  supportsSuppressed?: boolean | undefined;
  supportsFailed?: boolean | undefined;
  live?: boolean | undefined;
  onToggleLive?: (() => void) | undefined;
  onRefresh?: (() => void) | undefined;
  isRefreshing?: boolean | undefined;
  onExportCsv?: (() => void) | undefined;
  onClear: (opts: { mode: AdvancedLogClearMode; olderThanDays?: number }) => Promise<void>;
  onForceDelete?: ((opts: { confirmPhrase: string; reason: string }) => Promise<void>) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [forceOpen, setForceOpen] = useState(false);
  const [mode, setMode] = useState<AdvancedLogClearMode>("all");
  const [days, setDays] = useState("30");
  const [clearing, setClearing] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [forceReason, setForceReason] = useState("");
  const [forcing, setForcing] = useState(false);

  const canForceSubmit =
    confirmPhrase.trim().toUpperCase() === "FORCE DELETE" && forceReason.trim().length >= 3 && !forcing;

  async function confirmClear() {
    const parsedDays = Math.min(3650, Math.max(1, Math.round(Number(days) || 30)));
    setClearing(true);
    try {
      await onClear(
        mode === "older_than" ? { mode, olderThanDays: parsedDays } : { mode },
      );
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not clear logs");
    } finally {
      setClearing(false);
    }
  }

  async function handleForceDelete() {
    if (!onForceDelete || !canForceSubmit) return;
    setForcing(true);
    try {
      await onForceDelete({
        confirmPhrase: confirmPhrase.trim(),
        reason: forceReason.trim(),
      });
      setForceOpen(false);
      setConfirmPhrase("");
      setForceReason("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not force delete logs");
    } finally {
      setForcing(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className="tabular-nums text-[11px]">
          {rowCount.toLocaleString("en-IN")} row{rowCount === 1 ? "" : "s"}
        </Badge>
        {onToggleLive && (
          <Button
            type="button"
            size="sm"
            variant={live ? "secondary" : "outline"}
            className="min-h-7 gap-1 px-2 text-xs"
            aria-pressed={live}
            onClick={onToggleLive}
          >
            <Radio className={`size-3 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
            {live ? "Live" : "Paused"}
          </Button>
        )}
        {onRefresh && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-xs"
            disabled={isRefreshing}
            onClick={onRefresh}
            aria-label={`Refresh ${title}`}
          >
            <RefreshCw className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          </Button>
        )}
        {onExportCsv && rowCount > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-xs"
            onClick={onExportCsv}
          >
            <Download className="size-3.5" /> Export CSV
          </Button>
        )}
        {canClear && rowCount > 0 && (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              disabled={busy || clearing || forcing}
              onClick={() => {
                setMode("older_than");
                setDays("30");
                setOpen(true);
              }}
            >
              Clear older (30d)
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
              disabled={busy || clearing || forcing}
              onClick={() => {
                setMode("all");
                setOpen(true);
              }}
            >
              <Trash2 className="size-3.5" /> Clear log
            </Button>
          </>
        )}
        {onForceDelete && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="h-7 gap-1 px-2 text-xs"
            disabled={busy || clearing || forcing}
            onClick={() => {
              setConfirmPhrase("");
              setForceReason("");
              setForceOpen(true);
            }}
          >
            <ShieldAlert className="size-3.5" /> Force delete
          </Button>
        )}
      </div>

      <Dialog open={open} onOpenChange={(v) => !clearing && setOpen(v)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Clear {title}</DialogTitle>
            <DialogDescription>
              Currently contains {rowCount.toLocaleString("en-IN")} loaded record(s). Choose which entries to remove.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={mode === "older_than" ? "default" : "outline"}
                onClick={() => setMode("older_than")}
              >
                Older than N days
              </Button>
              {supportsSuppressed && (
                <Button
                  type="button"
                  size="sm"
                  variant={mode === "suppressed_only" ? "default" : "outline"}
                  onClick={() => setMode("suppressed_only")}
                >
                  Suppressed only
                </Button>
              )}
              {supportsFailed && (
                <Button
                  type="button"
                  size="sm"
                  variant={mode === "failed_only" ? "default" : "outline"}
                  onClick={() => setMode("failed_only")}
                >
                  Failed only
                </Button>
              )}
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
              <div className="grid gap-2">
                <Label htmlFor="adv-log-days" className="text-xs">
                  Delete logs older than (days)
                </Label>
                <div className="flex flex-wrap gap-1.5">
                  {DAY_PRESETS.map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      size="sm"
                      variant={Number(days) === preset ? "secondary" : "outline"}
                      className="h-7 px-2 text-xs tabular-nums"
                      onClick={() => setDays(String(preset))}
                    >
                      {preset}d
                    </Button>
                  ))}
                </div>
                <Input
                  id="adv-log-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={clearing} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={mode === "all" ? "destructive" : "default"}
              disabled={clearing}
              onClick={() => void confirmClear()}
            >
              {clearing && <Loader2 className="size-3.5 animate-spin" />}
              {mode === "all"
                ? "Clear all now"
                : mode === "older_than"
                  ? `Clear older than ${Math.min(3650, Math.max(1, Math.round(Number(days) || 30)))}d`
                  : mode === "suppressed_only"
                    ? "Clear suppressed"
                    : "Clear failed"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={forceOpen} onOpenChange={(v) => !forcing && setForceOpen(v)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-4 shrink-0" />
              Force delete {title}
            </DialogTitle>
            <DialogDescription>
              Permanently deletes all logs for {title}, bypassing retention guards.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1">
              <Label htmlFor="adv-force-phrase">Type FORCE DELETE to confirm</Label>
              <Input
                id="adv-force-phrase"
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder="FORCE DELETE"
                autoComplete="off"
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="adv-force-reason">Reason (required, min 3 chars)</Label>
              <Input
                id="adv-force-reason"
                maxLength={300}
                value={forceReason}
                onChange={(e) => setForceReason(e.target.value)}
                placeholder="Short reason for force deletion"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={forcing} onClick={() => setForceOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!canForceSubmit}
              onClick={() => void handleForceDelete()}
            >
              {forcing ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldAlert className="size-3.5" />}
              Force delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
