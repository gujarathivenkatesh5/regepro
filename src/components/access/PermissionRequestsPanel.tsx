import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/db";
import { decidePermissionRequest, listPermissionRequests } from "@/lib/permission-requests.functions";

/** Master Admin → Access requests: approve (optionally time-limited) or deny what owners asked for. */
export function PermissionRequestsPanel() {
  const [status, setStatus] = useState<"pending" | "all">("pending");
  const list = useServerFn(listPermissionRequests);
  const decide = useServerFn(decidePermissionRequest);
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["perm-requests", status], queryFn: () => list({ data: { status } }) });
  const [edit, setEdit] = useState<Record<string, { days: string; note: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (id: string, approve: boolean, requested: number | null) => {
    const e = edit[id] ?? { days: requested ? String(requested) : "", note: "" };
    setBusy(id + approve);
    try {
      await decide({ data: { id, approve, days: e.days ? Number(e.days) : null, note: e.note } });
      toast.success(approve ? "Approved — the permission is now active" : "Request denied");
      void qc.invalidateQueries({ queryKey: ["perm-requests"] });
    } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(null); }
  };

  return (
    <section className="glass space-y-4 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-lg font-semibold">Access requests</h2><p className="text-sm text-muted-foreground">Owners request blocked features here. Approving applies it immediately; add days for temporary access.</p></div>
        <div className="flex gap-2"><Button size="sm" variant={status === "pending" ? "hero" : "glass"} onClick={() => setStatus("pending")}>Waiting</Button><Button size="sm" variant={status === "all" ? "hero" : "glass"} onClick={() => setStatus("all")}>All</Button></div>
      </div>
      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <div className="space-y-2"><p className="text-sm text-destructive">{errorMessage(error)}</p><Button size="sm" variant="glass" onClick={() => void refetch()}>Try again</Button></div>}
      {data && data.length === 0 && <p className="text-sm text-muted-foreground">No {status === "pending" ? "waiting " : ""}requests.</p>}
      <ul className="space-y-3">
        {(data ?? []).map((r) => {
          const e = edit[r.id] ?? { days: r.requested_days ? String(r.requested_days) : "", note: "" };
          return (
            <li key={r.id} className="rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium">{r.label}</div>
                  <div className="text-xs text-muted-foreground">{r.business_name} · <span className="font-mono">{r.bid ?? r.business_id}</span> · {r.requester_email || "owner"} · {new Date(r.created_at).toLocaleString()}</div>
                  <p className="mt-1 text-sm">“{r.reason}”</p>
                  <p className="text-xs text-muted-foreground">Asked for: {r.requested_days ? `${r.requested_days} days` : "ongoing"}{r.plan_includes ? "" : " · Not in their plan — approving grants an exception"}</p>
                </div>
                <Badge variant={r.status === "approved" ? "default" : r.status === "denied" ? "destructive" : "secondary"}>{r.status}</Badge>
              </div>
              {r.status === "pending" ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Input aria-label="Days of access" className="w-32" type="number" min={1} max={365} placeholder="Ongoing" value={e.days} disabled={r.permission_key === "ai.own_keys"} onChange={(ev) => setEdit({ ...edit, [r.id]: { ...e, days: ev.target.value.replace(/\D/g, "").slice(0, 3) } })} />
                  <Input aria-label="Note to owner" className="min-w-48 flex-1" maxLength={300} placeholder="Note to the owner (optional)" value={e.note} onChange={(ev) => setEdit({ ...edit, [r.id]: { ...e, note: ev.target.value } })} />
                  <Button size="sm" variant="hero" disabled={!!busy} onClick={() => void act(r.id, true, r.requested_days)}>{busy === r.id + "true" ? <Loader2 className="animate-spin" /> : <Check />} Approve</Button>
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void act(r.id, false, r.requested_days)}><X /> Deny</Button>
                  {r.permission_key === "ai.own_keys" && <span className="w-full text-xs text-muted-foreground">Own AI keys stay on until you change them in AI Provider Hub → business AI access.</span>}
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">{r.decided_at ? `Decided ${new Date(r.decided_at).toLocaleString()}` : ""}{r.expires_at ? ` · ends ${new Date(r.expires_at).toLocaleDateString()}` : ""}{r.decision_note ? ` · “${r.decision_note}”` : ""}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
