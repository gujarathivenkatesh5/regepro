import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { SectionCard, SimpleSelect, downloadCsv } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { can, LEAVE_TYPES, leaveDays, type PermissionSet } from "@/lib/people-rules";
import { errorText } from "./usePeopleRefs";

const TYPE = Object.fromEntries(LEAVE_TYPES.map((t) => [t.value, t.label])) as Record<string, string>;

export function LeaveTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState("pending");
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = ["leave", businessId, status];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      let q = supabase.from("leave_requests").select("*").eq("business_id", businessId).order("start_date", { ascending: false }).limit(300);
      if (status !== "all") q = q.eq("status", status);
      const [leaves, staff] = await Promise.all([q, supabase.from("staff_members").select("id, full_name").eq("business_id", businessId).is("deleted_at", null)]);
      if (leaves.error) throw leaves.error;
      if (staff.error) throw staff.error;
      return { leaves: leaves.data, staff: staff.data ?? [] };
    },
  });
  const approve = can(perms, "leave.approve");

  async function decide(id: string, ok: boolean, note = "") {
    setBusy(true);
    const { error } = await supabase.rpc("decide_leave", { _id: id, _approve: ok, _note: note });
    setBusy(false);
    if (error) toast.error(errorText(error)); else { setRejectId(null); toast.success(ok ? "Leave approved" : "Leave rejected"); qc.invalidateQueries({ queryKey: ["leave", businessId] }); qc.invalidateQueries({ queryKey: ["attendance", businessId] }); void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }); }
  }

  if (error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{errorText(error)}</span>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const name = (id: string) => data.staff.find((s) => s.id === id)?.full_name ?? "Former staff";

  return (
    <SectionCard
      title="Leave requests"
      description="Staff request leave from their own login. Approved leave shows in attendance. Nobody can approve their own leave."
      actions={<>
        <SimpleSelect id="lv-status" value={status} onChange={setStatus} className="w-36"
          options={[{ value: "pending", label: "Pending" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "cancelled", label: "Cancelled" }, { value: "all", label: "All" }]} />
        <Button variant="glass" size="sm" onClick={() => downloadCsv(`leave-${businessId}.csv`, ["Name", "Type", "From", "To", "Days", "Status", "Reason"],
          data.leaves.map((l) => [name(l.staff_id), TYPE[l.leave_type], l.start_date, l.end_date, leaveDays(l.start_date, l.end_date, l.half_day), l.status, l.reason]))}>Export CSV</Button>
      </>}
    >
      {data.leaves.length === 0 ? <p className="text-sm text-muted-foreground">No {status === "all" ? "" : status} leave requests.</p> : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {data.leaves.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <p className="font-medium">{name(l.staff_id)} · {TYPE[l.leave_type]} · {leaveDays(l.start_date, l.end_date, l.half_day)} day(s)</p>
                <p className="text-xs text-muted-foreground">{l.start_date}{l.end_date !== l.start_date ? ` → ${l.end_date}` : ""}{l.half_day ? " (half day)" : ""}{l.reason ? ` — “${l.reason}”` : ""}</p>
                {l.decision_note && <p className="text-xs text-muted-foreground">Note: {l.decision_note}</p>}
              </div>
              {l.status === "pending" && approve ? (
                <div className="flex gap-1">
                  <Button size="sm" variant="glass" disabled={busy} onClick={() => decide(l.id, true)}><Check /> Approve</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRejectId(l.id)}><X /> Reject</Button>
                </div>
              ) : <Badge variant={l.status === "approved" ? "default" : "secondary"}>{l.status}</Badge>}
            </li>
          ))}
        </ul>
      )}
      <ConfirmActionDialog
        open={!!rejectId}
        onOpenChange={(open) => { if (!open) setRejectId(null); }}
        title="Reject leave request?"
        description="Add an optional note so the staff member knows why."
        confirmLabel="Reject leave"
        destructive
        busy={busy}
        requireReason
        minReasonLength={0}
        reasonLabel="Reason (optional)"
        reasonPlaceholder="Schedule coverage unavailable…"
        onConfirm={async (note) => { if (rejectId) await decide(rejectId, false, note); }}
      />
    </SectionCard>
  );
}
