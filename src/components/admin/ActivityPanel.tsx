import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Eraser, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { clearPlatformActivityLogs } from "@/lib/admin-cleanup.functions";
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
  return "";
}

/** Recent platform activity (admin only, enforced by database rules). Passwords are never logged. */
export function ActivityPanel() {
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const qc = useQueryClient();
  const clearFn = useServerFn(clearPlatformActivityLogs);
  const [hidden, setHidden] = useState(false);
  const [clearMode, setClearMode] = useState<"older_than_30d" | "older_than_90d" | "all" | null>(null);
  const [reason, setReason] = useState("");
  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["audit-logs"],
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
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not clear activity logs"),
  });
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
            ? "Recent platform activity. Clearing leaves one summary record noting when and why logs were cleared."
            : "Audit records are read-only and cannot be deleted."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {isMaster && (
            <select
              aria-label="Clear activity logs"
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              value=""
              onChange={(e) => {
                if (e.target.value) setClearMode(e.target.value as "older_than_30d" | "older_than_90d" | "all");
              }}
            >
              <option value="">Clear logs…</option>
              <option value="older_than_30d">Older than 30 days</option>
              <option value="older_than_90d">Older than 90 days</option>
              <option value="all">All activity logs</option>
            </select>
          )}
          <Button size="sm" variant="ghost" onClick={() => setHidden((v) => !v)}>{hidden ? "Show activity" : "Hide activity"}</Button>
        </div>
      </div>
      {error ? (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4 text-sm">
          <span>{error instanceof Error ? error.message : "Activity log could not be loaded."}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : hidden ? <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Activity log hidden from view.</div> : (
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
      <Dialog open={clearMode !== null} onOpenChange={(o) => { if (!o) { setClearMode(null); setReason(""); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Clear activity logs</DialogTitle>
            <DialogDescription>
              {clearMode === "all"
                ? "Deletes all platform activity log rows and leaves one summary entry."
                : clearMode === "older_than_30d"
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
            <Button variant="ghost" onClick={() => { setClearMode(null); setReason(""); }}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={reason.trim().length < 3 || clearMut.isPending}
              onClick={() => clearMut.mutate()}
            >
              {clearMut.isPending ? <Loader2 className="animate-spin" /> : <Eraser />} Clear now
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
