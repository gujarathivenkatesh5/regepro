import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { SectionCard, Stat, downloadCsv } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import {
  can,
  clockIn,
  flagLabel,
  localDateIn,
  monthBounds,
  monthSummary,
  workedHours,
  type PermissionSet,
} from "@/lib/people-rules";
import { errorText } from "./usePeopleRefs";
import { AttendanceTerminals } from "./AttendanceTerminals";
import { SmartNfcAttendancePanel } from "./SmartNfcAttendancePanel";

export function AttendanceTab({
  businessId,
  perms,
  timezone,
  terminalBranchId = null,
}: {
  businessId: string;
  perms: PermissionSet;
  timezone: string;
  terminalBranchId?: string | null;
}) {
  if (!can(perms, "attendance.view") && !can(perms, "attendance.approve")) {
    return can(perms, "attendance.terminals") ? (
      <AttendanceTerminals businessId={businessId} canManage branchId={terminalBranchId} />
    ) : null;
  }
  return (
    <AttendanceRecords
      businessId={businessId}
      perms={perms}
      timezone={timezone}
      terminalBranchId={terminalBranchId}
    />
  );
}

function AttendanceRecords({
  businessId,
  perms,
  timezone,
  terminalBranchId,
}: {
  businessId: string;
  perms: PermissionSet;
  timezone: string;
  terminalBranchId: string | null;
}) {
  const qc = useQueryClient();
  const today = localDateIn(timezone);
  const [month, setMonth] = useState(today.slice(0, 7));
  const { first, last } = monthBounds(month);
  const key = ["attendance", businessId, month];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [staff, records, leaves, corrections] = await Promise.all([
        supabase
          .from("staff_members")
          .select("id, full_name, job_title, status")
          .eq("business_id", businessId)
          .is("deleted_at", null)
          .neq("status", "revoked")
          .order("full_name"),
        supabase
          .from("attendance_records")
          .select("*")
          .eq("business_id", businessId)
          .gte("work_date", first)
          .lte("work_date", last)
          .order("work_date", { ascending: false }),
        supabase
          .from("leave_requests")
          .select("staff_id, start_date, end_date, half_day, status")
          .eq("business_id", businessId)
          .eq("status", "approved")
          .lte("start_date", last)
          .gte("end_date", first),
        supabase
          .from("attendance_corrections")
          .select("*")
          .eq("business_id", businessId)
          .eq("status", "pending")
          .order("created_at"),
      ]);
      if (staff.error) throw staff.error;
      if (records.error) throw records.error;
      if (leaves.error) throw leaves.error;
      if (corrections.error) throw corrections.error;
      return {
        staff: staff.data ?? [],
        records: records.data,
        leaves: leaves.data ?? [],
        corrections: corrections.data ?? [],
      };
    },
  });
  const approve = can(perms, "attendance.approve");
  const refresh = () => qc.invalidateQueries({ queryKey: ["attendance", businessId] });

  async function review(id: string, ok: boolean) {
    let note = "";
    if (!ok) {
      const entered = prompt("Reason (optional)");
      if (entered === null) return;
      note = entered.trim();
    }
    const { error } = await supabase.rpc("review_attendance", {
      _id: id,
      _approve: ok,
      _note: note,
    });
    if (error) toast.error(errorText(error));
    else {
      toast.success(ok ? "Accepted" : "Rejected");
      refresh();
    }
  }
  async function decide(id: string, ok: boolean) {
    let note = "";
    if (!ok) {
      const entered = prompt("Reason (optional)");
      if (entered === null) return;
      note = entered.trim();
    }
    const { error } = await supabase.rpc("decide_attendance_correction", {
      _id: id,
      _approve: ok,
      _note: note,
    });
    if (error) toast.error(errorText(error));
    else {
      toast.success(ok ? "Correction approved" : "Correction rejected");
      refresh();
    }
  }

  if (error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{errorText(error)}</span>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const name = (id: string) => data.staff.find((s) => s.id === id)?.full_name ?? "Former staff";
  const todays = data.records.filter((r) => r.work_date === today);
  const flagged = data.records.filter((r) => r.review_status === "flagged");
  const summary = monthSummary(
    data.staff.map((s) => s.id),
    data.records,
    data.leaves,
    month,
  );
  const onLeaveToday = new Set(
    data.leaves.filter((l) => l.start_date <= today && l.end_date >= today).map((l) => l.staff_id),
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Checked in today"
          value={todays.length}
          hint={`of ${data.staff.filter((s) => s.status === "active").length} active staff`}
        />
        <Stat label="On leave today" value={onLeaveToday.size} />
        <Stat label="Needs review" value={flagged.length} hint="Flagged entries this month" />
        <Stat label="Correction requests" value={data.corrections.length} />
      </div>

      <AttendanceTerminals
        businessId={businessId}
        canManage={can(perms, "attendance.terminals")}
        branchId={terminalBranchId}
      />

      {(flagged.length > 0 || data.corrections.length > 0) && (
        <SectionCard
          title="Needs review"
          description="Unusual entries are only flagged — you decide. Nobody is penalised automatically."
        >
          <ul className="divide-y divide-border rounded-xl border border-border">
            {flagged.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div>
                  <p className="font-medium">
                    {name(r.staff_id)} · {r.work_date}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    In {clockIn(timezone, r.check_in_at)} · Out {clockIn(timezone, r.check_out_at)}
                    {r.in_distance_m != null ? ` · ${r.in_distance_m} m from branch` : ""}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {r.flags.map((f) => (
                      <Badge key={f} variant="outline">
                        {flagLabel(f)}
                      </Badge>
                    ))}
                  </div>
                </div>
                {approve && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="glass" onClick={() => review(r.id, true)}>
                      <Check /> Accept
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => review(r.id, false)}>
                      <X /> Reject
                    </Button>
                  </div>
                )}
              </li>
            ))}
            {data.corrections.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div>
                  <p className="font-medium">
                    {name(c.staff_id)} · correction for {c.work_date}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Asks: in {clockIn(timezone, c.check_in_at)} · out{" "}
                    {clockIn(timezone, c.check_out_at)} — “{c.reason}”
                  </p>
                </div>
                {approve && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="glass" onClick={() => decide(c.id, true)}>
                      <Check /> Approve
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => decide(c.id, false)}>
                      <X /> Reject
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <SectionCard title="Today" description={`Business time zone: ${timezone}`}>
        {data.staff.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add staff first.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {data.staff
              .filter((s) => s.status === "active")
              .map((s) => {
                const r = todays.find((x) => x.staff_id === s.id);
                return (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 truncate">{s.full_name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground sm:text-sm">
                      {r
                        ? `In ${clockIn(timezone, r.check_in_at)}${r.check_out_at ? ` · Out ${clockIn(timezone, r.check_out_at)}` : ""}`
                        : onLeaveToday.has(s.id)
                          ? "On leave"
                          : "Not checked in"}
                    </span>
                  </li>
                );
              })}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title="Monthly summary"
        description="Present days exclude rejected entries. Only approved leave is counted."
        actions={
          <>
            <div className="flex items-center gap-2">
              <Label htmlFor="att-month" className="text-xs">
                Month
              </Label>
              <Input
                id="att-month"
                type="month"
                className="w-40"
                value={month}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
              />
            </div>
            <Button
              variant="glass"
              size="sm"
              onClick={() =>
                downloadCsv(
                  `attendance-${businessId}-${month}.csv`,
                  ["Name", "Date", "Check in", "Check out", "Hours", "Flags", "Status"],
                  data.records.map((r) => [
                    name(r.staff_id),
                    r.work_date,
                    clockIn(timezone, r.check_in_at),
                    clockIn(timezone, r.check_out_at),
                    workedHours(r.check_in_at, r.check_out_at),
                    r.flags.map(flagLabel).join("; "),
                    r.review_status,
                  ]),
                )
              }
            >
              Export CSV
            </Button>
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm tabular-nums">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">Name</th>
                <th className="pr-3">Present</th>
                <th className="pr-3">Late</th>
                <th className="pr-3">Flagged</th>
                <th className="pr-3">Rejected</th>
                <th className="pr-3">Leave days</th>
                <th>Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.staff.map((s) => {
                const m = summary[s.id]!;
                return (
                  <tr key={s.id}>
                    <td className="py-2 pr-3">{s.full_name}</td>
                    <td className="pr-3">{m.present}</td>
                    <td className="pr-3">{m.late}</td>
                    <td className="pr-3">{m.flagged}</td>
                    <td className="pr-3">{m.rejected}</td>
                    <td className="pr-3">{m.leaveDays}</td>
                    <td>{m.hours}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>
      <SmartNfcAttendancePanel businessId={businessId} />
    </div>
  );
}
