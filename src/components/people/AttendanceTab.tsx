import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Check, MapPin, Save, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { SectionCard, Stat, downloadCsv } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { attendanceInsights } from "@/lib/attendance-insights";
import { DEFAULT_ATTENDANCE_POLICY, type AttendanceSecurityPolicy } from "@/lib/attendance-policy";
import { getAttendancePolicy, saveAttendancePolicy } from "@/lib/attendance-premises.functions";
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

  const [rosterFilter, setRosterFilter] = useState<"all" | "in" | "out" | "not_in" | "flagged">("all");
  const [rosterQuery, setRosterQuery] = useState("");
  const policyGetFn = useServerFn(getAttendancePolicy);
  const policySaveFn = useServerFn(saveAttendancePolicy);
  const policyQ = useQuery({
    queryKey: ["attendance-policy", businessId],
    queryFn: () => policyGetFn({ data: { businessId } }),
    retry: false,
  });
  const [policyDraft, setPolicyDraft] = useState<AttendanceSecurityPolicy | null>(null);
  useEffect(() => {
    if (policyQ.data?.policy) setPolicyDraft(policyQ.data.policy);
  }, [policyQ.data?.policy]);
  const policyMut = useMutation({
    mutationFn: (policy: AttendanceSecurityPolicy) => policySaveFn({ data: { businessId, policy } }),
    onSuccess: (res) => {
      setPolicyDraft(res.policy);
      toast.success("Attendance scan & location policy saved");
      void qc.invalidateQueries({ queryKey: ["attendance-policy", businessId] });
      void qc.invalidateQueries({ queryKey: ["my-attendance-ctx"] });
    },
    onError: (err) => toast.error(errorText(err)),
  });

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

      {policyDraft && (
        <SectionCard
          title="Scan & location security policy"
          description="Enforce scan-only QR/NFC check-in and check-out strictly on the Business Setup premises."
          actions={
            policyQ.data?.canEdit ? (
              <Button
                type="button"
                size="sm"
                variant="hero"
                disabled={policyMut.isPending}
                onClick={() => policyMut.mutate(policyDraft)}
              >
                <Save className="size-3.5" /> Save policy
              </Button>
            ) : undefined
          }
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm">
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
              <span>Scan-only check-in</span>
              <Switch
                checked={policyDraft.scanOnlyCheckIn}
                disabled={!policyQ.data?.canEdit}
                onCheckedChange={(v) => setPolicyDraft({ ...policyDraft, scanOnlyCheckIn: v })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
              <span>Scan-only check-out</span>
              <Switch
                checked={policyDraft.scanOnlyCheckOut}
                disabled={!policyQ.data?.canEdit}
                onCheckedChange={(v) => setPolicyDraft({ ...policyDraft, scanOnlyCheckOut: v })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
              <span>Live rotating QR</span>
              <Switch
                checked={policyDraft.allowQrScan}
                disabled={!policyQ.data?.canEdit}
                onCheckedChange={(v) => setPolicyDraft({ ...policyDraft, allowQrScan: v })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
              <span>Registered NFC tags</span>
              <Switch
                checked={policyDraft.allowNfcScan}
                disabled={!policyQ.data?.canEdit}
                onCheckedChange={(v) => setPolicyDraft({ ...policyDraft, allowNfcScan: v })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
              <span>On-premises breaks</span>
              <Switch
                checked={policyDraft.breakTrackingEnabled}
                disabled={!policyQ.data?.canEdit}
                onCheckedChange={(v) => setPolicyDraft({ ...policyDraft, breakTrackingEnabled: v })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
              <span className="text-xs">Max GPS accuracy (m)</span>
              <Input
                type="number"
                min={30}
                max={250}
                disabled={!policyQ.data?.canEdit}
                className="h-8 w-20 text-right tabular-nums"
                value={policyDraft.maxGpsAccuracyMeters ?? DEFAULT_ATTENDANCE_POLICY.maxGpsAccuracyMeters}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    maxGpsAccuracyMeters: Math.min(250, Math.max(30, Math.round(Number(e.target.value) || 150))),
                  })
                }
              />
            </label>
          </div>
        </SectionCard>
      )}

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

      <SectionCard
        title="Today"
        description={`Business time zone: ${timezone}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              aria-label="Search today's staff"
              placeholder="Filter staff..."
              value={rosterQuery}
              onChange={(e) => setRosterQuery(e.target.value)}
              className="h-8 w-36 text-xs"
            />
            {(
              [
                ["all", "All"],
                ["in", "Checked in"],
                ["out", "Checked out"],
                ["not_in", "Not in"],
                ["flagged", "Flagged"],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={rosterFilter === id ? "hero" : "outline"}
                className="min-h-7 px-2 text-xs"
                onClick={() => setRosterFilter(id)}
              >
                {label}
              </Button>
            ))}
          </div>
        }
      >
        {data.staff.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add staff first.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {data.staff
              .filter((s) => s.status === "active")
              .filter((s) => !rosterQuery.trim() || s.full_name.toLowerCase().includes(rosterQuery.trim().toLowerCase()))
              .filter((s) => {
                const r = todays.find((x) => x.staff_id === s.id);
                if (rosterFilter === "in") return Boolean(r?.check_in_at && !r.check_out_at);
                if (rosterFilter === "out") return Boolean(r?.check_out_at);
                if (rosterFilter === "not_in") return !r && !onLeaveToday.has(s.id);
                if (rosterFilter === "flagged") return r?.review_status === "flagged";
                return true;
              })
              .map((s) => {
                const r = todays.find((x) => x.staff_id === s.id);
                return (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{s.full_name}</p>
                      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                        {r?.in_terminal_id && (
                          <Badge variant="outline" className="gap-1 text-[10px]">
                            <ShieldCheck className="size-2.5" /> QR In
                          </Badge>
                        )}
                        {r?.out_terminal_id && (
                          <Badge variant="outline" className="gap-1 text-[10px]">
                            <ShieldCheck className="size-2.5" /> QR Out
                          </Badge>
                        )}
                        {r?.in_distance_m != null && (
                          <Badge variant="secondary" className="gap-1 text-[10px]">
                            <MapPin className="size-2.5" /> {r.in_distance_m}m
                          </Badge>
                        )}
                        {r?.review_note && /\[Break\s+/i.test(r.review_note) && (
                          <Badge variant="secondary" className="text-[10px]">
                            Breaks logged
                          </Badge>
                        )}
                      </div>
                    </div>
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

      {(() => {
        const insights = attendanceInsights(data.records, today);
        if (insights.length === 0) return null;
        return (
          <SectionCard
            title="Workforce pattern alerts"
            description="Informational patterns for manager review. Never alters pay automatically."
          >
            <ul className="divide-y divide-border rounded-xl border border-border text-sm">
              {insights.slice(0, 8).map((ins, idx) => (
                <li key={`${ins.staff_id}-${ins.kind}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="size-4 shrink-0 text-warning" />
                    <strong>{name(ins.staff_id)}:</strong> {ins.detail}
                  </span>
                  <span className="text-xs text-muted-foreground">{ins.dates.slice(-3).join(", ")}</span>
                </li>
              ))}
            </ul>
          </SectionCard>
        );
      })()}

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
