import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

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
};

function detail(d: unknown) {
  if (!d || typeof d !== "object") return "";
  const o = d as Record<string, unknown>;
  if ("from" in o && "to" in o) return `${String(o["from"])} → ${String(o["to"])}`;
  if ("name" in o) return String(o["name"] ?? "");
  if ("email" in o) return String(o["email"] ?? "").replace(/^m(\d+)@mobile\.reviewgeniepro\.invalid$/, "+$1");
  return "";
}

/** Recent platform activity (admin only, enforced by database rules). Passwords are never logged. */
export function ActivityPanel() {
  const [hidden, setHidden] = useState(false);
  const { data = [], isLoading } = useQuery({
    queryKey: ["audit-logs"],
    queryFn: async () => {
      const { data, error } = await supabase.from("audit_logs").select("id, business_id, action, details, created_at").order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return data;
    },
  });
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Audit records are read-only and cannot be deleted.</p>
        <Button size="sm" variant="ghost" onClick={() => setHidden((v) => !v)}>{hidden ? "Show activity" : "Hide activity"}</Button>
      </div>
      {hidden ? <div className="glass rounded-2xl p-6 text-sm text-muted-foreground">Activity log hidden from view.</div> : (
        <div className="glass overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[640px] text-sm">
        <thead className="border-b border-border text-left text-xs text-muted-foreground">
          <tr><th className="p-3">When</th><th className="p-3">Business</th><th className="p-3">Activity</th><th className="p-3">Details</th></tr>
        </thead>
        <tbody>
          {isLoading && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">Loading…</td></tr>}
          {!isLoading && data.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No activity yet.</td></tr>}
          {data.map((r) => (
            <tr key={r.id} className="border-b border-border/60 last:border-0">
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
    </div>
  );
}
