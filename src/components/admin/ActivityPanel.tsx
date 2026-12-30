import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Download, Eraser, Loader2, Radio, RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { clearPlatformActivityLogs } from "@/lib/admin-cleanup.functions";
import { forceDeleteModuleLogs } from "@/lib/log-cleanup.functions";
import { LogManagementCenter } from "./LogManagementCenter";
import { LogRetentionControl } from "./LogRetentionControl";

const LABELS: Record<string, string> = {
  "business.created": "Business created",
  "business.deleted": "Business deleted",
  "business.status_changed": "Account status changed",
  "business.subscription_changed": "Subscription changed",
  "owner.created": "Owner login created",
  "owner.linked_existing_account": "Owner linked (existing account)",
  "owner.password_reset": "Owner password reset",
  "owner.updated": "Owner details changed",
  "owner.credentials_delivered": "Credentials delivery marked",
  "owner.access_removed": "Owner access removed",
  "account.password_changed": "Owner changed password",
  "account.password_reset_by_email": "Password reset by email link",
  "audit_logs.cleared": "Activity logs cleared",
  "audit_logs.force_deleted": "Activity logs force-deleted",
  "business_log.cleared": "Business log cleared",
  "admin_notifications.cleared": "Admin notifications cleared",
  "email_logs.cleared": "Email logs cleared",
  "ad_delivery_logs.cleared": "Ad delivery logs cleared",
  "api_error_logs.cleared": "API error logs cleared",
  "bulk_qr_events.cleared": "Bulk QR event history cleared",
  "bulk_qr.campaign.force_deleted": "Campaign force-deleted",
  "bulk_qr.batch.force_deleted": "Batch force-deleted",
  "master_qr.bulk_deleted": "Bulk QR permanently deleted",
};

function detail(d: unknown) {
  if (!d || typeof d !== "object") return "";
  const o = d as Record<string, unknown>;
  if ("from" in o && "to" in o) {
    const f = o["from"] == null || o["from"] === "" ? "—" : String(o["from"]);
    const t = o["to"] == null || o["to"] === "" ? "—" : String(o["to"]);
    return `${f} → ${t}`;
  }
  if ("name" in o) return String(o["name"] ?? "");
  if ("email" in o) return String(o["email"] ?? "").replace(/^m(\d+)@mobile\.reviewgeniepro\.invalid$/, "+$1");
  if ("reason" in o) return String(o["reason"] ?? "");
  return "";
}

/** Recent platform activity (admin only, enforced by database rules). Passwords are never logged. */
export function ActivityPanel() {
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const qc = useQueryClient();
  const clearFn = useServerFn(clearPlatformActivityLogs);
  const forceFn = useServerFn(forceDeleteModuleLogs);
  const [live, setLive] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [clearMode, setClearMode] = useState<"older_than_30d" | "older_than_90d" | null>(null);
  const [reason, setReason] = useState("");
  const [forceOpen, setForceOpen] = useState(false);
  const [forcePhrase, setForcePhrase] = useState("");
  const [forceReason, setForceReason] = useState("");

  const { data = [], isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["audit-logs"],
    refetchInterval: live ? 5000 : false,
    queryFn: async () => {
      const { data, error } = await supabase.from("audit_logs").select("id, business_id, action, details, created_at").order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return data;
    },
  });

  const clearMut = useMutation({
    mutationFn: () => clearFn({ data: { mode: clearMode!, reason } }),
    onSuccess: (r) => {
      toast.success(`Cleared ${r.deleted} activity log record${r.deleted === 1 ? "" : "s"}.`);
      setClearMode(null);
      setReason("");
      emitLiveSync({ domains: ["logs", "admin"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
      void qc.invalidateQueries({ queryKey: ["log-retention-center"] });
      void qc.invalidateQueries({ queryKey: ["log-retention-single", "audit_logs"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not clear activity logs"),
  });

  const forceMut = useMutation({
    mutationFn: () =>
      forceFn({
        data: {
          logKey: "audit_logs",
          confirmPhrase: forcePhrase.trim(),
          reason: forceReason.trim(),
        },
      }),
    onSuccess: (r) => {
      toast.success(`Force deleted ${r.deleted.toLocaleString()} activity log row(s).`);
      setForceOpen(false);
      setForcePhrase("");
      setForceReason("");
      emitLiveSync({ domains: ["logs", "admin"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
      void qc.invalidateQueries({ queryKey: ["log-retention-center"] });
      void qc.invalidateQueries({ queryKey: ["log-retention-single", "audit_logs"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not force delete activity logs"),
  });

  function exportCsv() {
    if (!data.length) return;
    downloadCsvFile(
      `platform-activity-${new Date().toISOString().slice(0, 10)}.csv`,
      ["When", "Business ID", "Action", "Label", "Details"],
      data.map((r) => [
        r.created_at,
        r.business_id ?? "",
        r.action,
        LABELS[r.action] ?? r.action,
        detail(r.details) || JSON.stringify(r.details ?? {}),
      ]),
    );
  }

  return (
    <div className="space-y-4">
      {isMaster && (
        <LogRetentionControl
          logKey="audit_logs"
          label="Platform Activity & Audit Log"
          onCleared={() => void qc.invalidateQueries({ queryKey: ["audit-logs"] })}
        />
      )}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {isMaster
              ? "Recent platform activity (live updates). Clearing or force-deleting leaves one audit summary record noting when and why logs were cleared."
              : "Audit records are read-only and cannot be deleted."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={live ? "secondary" : "outline"}
              aria-pressed={live}
              onClick={() => setLive((v) => !v)}
            >
              <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
              {live ? "Live · 5s" : "Paused"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={!data.length} onClick={exportCsv}>
              <Download className="size-3.5" /> Export CSV
            </Button>
            {isMaster && (
              <>
                <select
                  aria-label="Activity clear mode"
                  className="h-8 rounded-md border border-input bg-card px-2 text-xs text-foreground"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setClearMode(e.target.value as "older_than_30d" | "older_than_90d");
                  }}
                >
                  <option value="">Clear older logs…</option>
                  <option value="older_than_30d">Older than 30 days</option>
                  <option value="older_than_90d">Older than 90 days</option>
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    setForcePhrase("");
                    setForceReason("");
                    setForceOpen(true);
                  }}
                >
                  <ShieldAlert className="size-3.5" /> Force delete logs
                </Button>
              </>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={() => setHidden((v) => !v)}>
              {hidden ? "Show activity" : "Hide activity"}
            </Button>
          </div>
        </div>
        {error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4 text-sm">
            <span>{error instanceof Error ? error.message : "Activity log could not be loaded."}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : hidden ? (
          <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Activity log hidden from view.</div>
        ) : (
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card">
            <table className="w-full min-w-[640px] text-sm tabular-nums">
              <thead className="border-b border-border bg-surface-alt/70 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <tr><th className="p-3">When</th><th className="p-3">Business</th><th className="p-3">Activity</th><th className="p-3">Details</th></tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">Loading…</td></tr>}
                {!isLoading && data.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No activity yet.</td></tr>}
                {data.map((r) => (
                  <tr key={r.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-surface-alt/40">
                    <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString("en-IN")}</td>
                    <td className="p-3 font-mono text-xs">{r.business_id ?? "—"}</td>
                    <td className="p-3">{LABELS[r.action] ?? r.action}</td>
                    <td className="p-3 text-xs text-muted-foreground">{detail(r.details)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Dialog open={clearMode !== null} onOpenChange={(o) => { if (!clearMut.isPending && !o) { setClearMode(null); setReason(""); } }}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Clear activity logs</DialogTitle>
              <DialogDescription>
                {clearMode === "older_than_30d"
                  ? "Deletes activity logs older than 30 days and leaves one summary entry."
                  : "Deletes activity logs older than 90 days and leaves one summary entry."}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="clear-audit-reason">Reason (required)</Label>
              <Input
                id="clear-audit-reason"
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Clearing old QA activity records"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => { setClearMode(null); setReason(""); }} disabled={clearMut.isPending}>Cancel</Button>
              <Button
                type="button"
                variant="destructive"
                disabled={reason.trim().length < 3 || clearMut.isPending}
                onClick={() => clearMut.mutate()}
              >
                {clearMut.isPending ? <Loader2 className="animate-spin" /> : <Eraser />} Clear now
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={forceOpen} onOpenChange={(o) => { if (!forceMut.isPending && !o) setForceOpen(false); }}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="size-4 shrink-0" />
                Force delete platform activity logs
              </DialogTitle>
              <DialogDescription>
                Wipes all rows in <code>audit_logs</code> and records one tamper-evident summary marker with your reason. <code>deletion_audit_logs</code> stays untouched.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 py-1">
              <div className="grid gap-1">
                <Label htmlFor="force-audit-phrase">Type FORCE DELETE to confirm</Label>
                <Input
                  id="force-audit-phrase"
                  value={forcePhrase}
                  onChange={(e) => setForcePhrase(e.target.value)}
                  placeholder="FORCE DELETE"
                  autoComplete="off"
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="force-audit-reason">Reason (required, min 3 chars)</Label>
                <Input
                  id="force-audit-reason"
                  maxLength={300}
                  value={forceReason}
                  onChange={(e) => setForceReason(e.target.value)}
                  placeholder="e.g. Purge pre-launch test logs"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setForceOpen(false)} disabled={forceMut.isPending}>Cancel</Button>
              <Button
                type="button"
                variant="destructive"
                disabled={forcePhrase.trim().toUpperCase() !== "FORCE DELETE" || forceReason.trim().length < 3 || forceMut.isPending}
                onClick={() => forceMut.mutate()}
              >
                {forceMut.isPending ? <Loader2 className="animate-spin" /> : <ShieldAlert className="size-4" />} Force delete permanently
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {isMaster && (
        <div className="pt-2">
          <LogManagementCenter />
        </div>
      )}
    </div>
  );
}
