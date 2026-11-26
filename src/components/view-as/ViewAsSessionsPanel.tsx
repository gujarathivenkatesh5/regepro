import { BusinessIdLabel } from "@/components/ids/BusinessIdInput";
import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Square } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { ASSIST_ACTIONS, hasPerm, viewAsStatus, type PlatformAccess } from "@/lib/platform-admin";

const TONE = { active: "default", ended: "secondary", expired: "outline", revoked: "destructive" } as const;
const actionLabel = (k: string) => ASSIST_ACTIONS.find((a) => a.key === k)?.label ?? k;

/** View-As history: everyone sees their own sessions; activity-log readers see all. Super Admins can revoke. */
export function ViewAsSessionsPanel({ access, userId }: { access: PlatformAccess; userId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ["view-as-sessions"],
    queryFn: async () => {
      const { data, error } = await supabase.from("view_as_sessions")
        .select("id, admin_id, admin_email, admin_role, business_id, business_name, reason, mode, allowed_actions, started_at, expires_at, ended_at, end_reason, revoked, ip")
        .order("started_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data;
    },
  });
  const actions = useQuery({
    queryKey: ["view-as-actions", open],
    enabled: !!open,
    queryFn: async () => {
      const { data, error } = await supabase.from("view_as_actions").select("id, action, before, after, ip, created_at").eq("session_id", open!).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const end = useMutation({
    mutationFn: async ({ id, revoke }: { id: string; revoke: boolean }) => {
      const { error } = await supabase.rpc("view_as_end", { _session_id: id, _reason: revoke ? "Revoked by Super Admin" : "Ended by admin" });
      if (error) throw error;
    },
    onSuccess: () => { void qc.invalidateQueries(); toast.success("Session ended"); },
    onError: (e) => toast.error(e.message),
  });
  const canRevoke = hasPerm(access, "admins.manage");
  const mins = (a: string, b: string) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000));

  return (
    <div className="glass overflow-x-auto rounded-2xl">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="border-b border-border text-left text-xs text-muted-foreground">
          <tr><th className="p-3" /><th className="p-3">Started</th><th className="p-3">Admin</th><th className="p-3">Business</th><th className="p-3">Mode</th><th className="p-3">Reason</th><th className="p-3">Length</th><th className="p-3">Status</th><th className="p-3" /></tr>
        </thead>
        <tbody>
          {isLoading && <tr><td colSpan={9} className="p-6 text-center text-muted-foreground">Loading…</td></tr>}
          {!isLoading && data.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-muted-foreground">No View-As sessions yet.</td></tr>}
          {data.map((s) => {
            const st = viewAsStatus(s);
            const own = s.admin_id === userId;
            return (
              <Fragment key={s.id}>
                <tr className="border-b border-border/60">
                  <td className="p-3">
                    <Button size="icon" variant="ghost" aria-label="Show actions" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? <ChevronDown /> : <ChevronRight />}</Button>
                  </td>
                  <td className="p-3 whitespace-nowrap">{new Date(s.started_at).toLocaleString()}</td>
                  <td className="p-3"><p>{s.admin_email}</p><p className="text-xs text-muted-foreground">{s.admin_role}{s.ip ? ` · ${s.ip}` : ""}</p></td>
                  <td className="p-3"><p>{s.business_name}</p><p className="font-mono text-xs text-muted-foreground"><BusinessIdLabel id={s.business_id} /></p></td>
                  <td className="p-3">{s.mode === "assist" ? "Assistance" : "Read-only"}</td>
                  <td className="max-w-64 p-3 text-xs">{s.reason}{s.end_reason ? <span className="block text-muted-foreground">Ended: {s.end_reason}</span> : null}</td>
                  <td className="p-3 whitespace-nowrap">{mins(s.started_at, s.ended_at ?? (st === "active" ? new Date().toISOString() : s.expires_at))} min</td>
                  <td className="p-3"><Badge variant={TONE[st]}>{st}</Badge></td>
                  <td className="p-3 text-right">
                    {st === "active" && (own || canRevoke) && (
                      <Button size="sm" variant="outline" onClick={() => end.mutate({ id: s.id, revoke: !own })}><Square /> {own ? "End" : "Revoke"}</Button>
                    )}
                  </td>
                </tr>
                {open === s.id && (
                  <tr className="border-b border-border/60 bg-muted/30">
                    <td colSpan={9} className="p-3 text-xs">
                      {s.allowed_actions.length > 0 && <p className="mb-1">Allowed: {s.allowed_actions.map(actionLabel).join(", ")}</p>}
                      {actions.isLoading ? "Loading…" : (actions.data ?? []).length === 0 ? "No changes were made in this session." : (
                        <ul className="space-y-1">
                          {(actions.data ?? []).map((a) => (
                            <li key={a.id}><b>{actionLabel(a.action)}</b> at {new Date(a.created_at).toLocaleTimeString()} — before {JSON.stringify(a.before)} → after {JSON.stringify(a.after)}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
