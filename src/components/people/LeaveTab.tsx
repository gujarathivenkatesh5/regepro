import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, Check, Download, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { SectionCard, SimpleSelect, Stat, downloadCsv } from "@/components/manage/shared";
import { useBusinessLocale } from "@/components/ops/common";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import { can, LEAVE_TYPES, leaveDays, leaveDaysInMonth, localDateIn, rangesOverlap, type PermissionSet } from "@/lib/people-rules";
import { errorText } from "./usePeopleRefs";

type LeaveRequest = Tables<"leave_requests">;
type StaffNameRow = Pick<Tables<"staff_members">, "id" | "full_name">;
const TYPE = Object.fromEntries(LEAVE_TYPES.map((t) => [t.value, t.label])) as Record<string, string>;

export function LeaveTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const [status, setStatus] = useState("pending");
  const [leaveType, setLeaveType] = useState("all");
  const [search, setSearch] = useState("");
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const key = ["leave", businessId];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [leaves, staff] = await Promise.all([
        readAllPages<LeaveRequest>((from, to) =>
          supabase
            .from("leave_requests")
            .select("*")
            .eq("business_id", businessId)
            .order("start_date", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        readAllPages<StaffNameRow>((from, to) =>
          supabase
            .from("staff_members")
            .select("id, full_name")
            .eq("business_id", businessId)
            .is("deleted_at", null)
            .order("id")
            .range(from, to),
        ),
      ]);
      return { leaves, staff };
    },
  });
  const approve = can(perms, "leave.approve");

  async function decide(id: string, ok: boolean, note = "") {
    setBusy(true);
    const { error } = await supabase.rpc("decide_leave", { _id: id, _approve: ok, _note: note });
    setBusy(false);
    if (error) toast.error(errorText(error)); else { setRejectId(null); toast.success(ok ? "Leave approved" : "Leave rejected"); qc.invalidateQueries({ queryKey: ["leave", businessId] }); qc.invalidateQueries({ queryKey: ["attendance", businessId] }); void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }); }
  }

  const today = useMemo(() => {
    try {
      if (bizLocale.timezone) return localDateIn(bizLocale.timezone);
    } catch {
      // fall back to UTC date
    }
    return new Date().toISOString().slice(0, 10);
  }, [bizLocale.timezone]);
  const currentMonth = today.slice(0, 7);
  const currentYear = today.slice(0, 4);

  const staffNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of data?.staff ?? []) map.set(s.id, s.full_name);
    return map;
  }, [data?.staff]);

  const { pendingCount, onLeaveTodayCount, approvedDaysThisMonth, approvedLeaves, ytdDaysByStaff } = useMemo(() => {
    const all = data?.leaves ?? [];
    const approved: LeaveRequest[] = [];
    let pending = 0;
    const todayStaff = new Set<string>();
    let monthDays = 0;
    const ytdMap = new Map<string, number>();
    const yearStart = `${currentYear}-01-01`;
    const yearEnd = `${currentYear}-12-31`;

    for (const l of all) {
      if (l.status === "pending") pending += 1;
      if (l.status !== "approved") continue;
      approved.push(l);
      if (l.start_date <= today && l.end_date >= today) todayStaff.add(l.staff_id);
      monthDays += leaveDaysInMonth(l.start_date, l.end_date, l.half_day, currentMonth);
      if (rangesOverlap(l.start_date, l.end_date, yearStart, yearEnd)) {
        const s = l.start_date < yearStart ? yearStart : l.start_date;
        const e = l.end_date > yearEnd ? yearEnd : l.end_date;
        const days = leaveDays(s, e, l.half_day && s === l.start_date && e === l.end_date);
        ytdMap.set(l.staff_id, (ytdMap.get(l.staff_id) ?? 0) + days);
      }
    }
    return {
      pendingCount: pending,
      onLeaveTodayCount: todayStaff.size,
      approvedDaysThisMonth: monthDays,
      approvedLeaves: approved,
      ytdDaysByStaff: ytdMap,
    };
  }, [data?.leaves, today, currentMonth, currentYear]);

  const filteredLeaves = useMemo(() => {
    const all = data?.leaves ?? [];
    const q = search.trim().toLowerCase();
    return all.filter((l) => {
      if (status !== "all" && l.status !== status) return false;
      if (leaveType !== "all" && l.leave_type !== leaveType) return false;
      if (q) {
        const person = (staffNameMap.get(l.staff_id) ?? "Former staff").toLowerCase();
        if (!person.includes(q)) return false;
      }
      return true;
    });
  }, [data?.leaves, status, leaveType, search, staffNameMap]);

  if (error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{errorText(error)}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const name = (id: string) => staffNameMap.get(id) ?? "Former staff";
  const hasFilters = leaveType !== "all" || search.trim() !== "";

  return (
    <SectionCard
      title="Leave requests"
      description="Staff request leave from their own login. Approved leave shows in attendance. Nobody can approve their own leave."
      actions={<>
        <Button type="button" variant="glass" size="sm" onClick={() => downloadCsv(`leave-${businessId}.csv`, ["Name", "Type", "From", "To", "Days", "Status", "Reason"],
          filteredLeaves.map((l) => [name(l.staff_id), TYPE[l.leave_type] ?? l.leave_type, l.start_date, l.end_date, leaveDays(l.start_date, l.end_date, l.half_day), l.status, l.reason]))}><Download className="size-4" /> Export CSV</Button>
      </>}
    >
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Pending requests" value={pendingCount} />
        <Stat label="On leave today" value={onLeaveTodayCount} hint={today} />
        <Stat label="Approved days this month" value={approvedDaysThisMonth} hint={currentMonth} />
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem]">
        <div className="grid content-start gap-1.5">
          <Label htmlFor="lv-search">Search staff</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="lv-search"
              type="search"
              placeholder="Search by staff name…"
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <SimpleSelect id="lv-type" label="Leave type" value={leaveType} onChange={setLeaveType}
          options={[{ value: "all", label: "All" }, ...LEAVE_TYPES]} />
        <SimpleSelect id="lv-status" label="Status" value={status} onChange={setStatus}
          options={[{ value: "pending", label: "Pending" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "cancelled", label: "Cancelled" }, { value: "all", label: "All" }]} />
      </div>

      {filteredLeaves.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <span>{hasFilters ? "No matching leave requests." : `No ${status === "all" ? "" : status} leave requests.`}</span>
          {hasFilters && (
            <Button type="button" size="sm" variant="outline" onClick={() => { setSearch(""); setLeaveType("all"); }}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {filteredLeaves.map((l) => {
            const ytdDays = ytdDaysByStaff.get(l.staff_id) ?? 0;
            const conflictNames: string[] = [];
            if (l.status === "pending") {
              const seenStaff = new Set<string>();
              for (const other of approvedLeaves) {
                if (other.staff_id === l.staff_id || seenStaff.has(other.staff_id)) continue;
                if (rangesOverlap(l.start_date, l.end_date, other.start_date, other.end_date)) {
                  seenStaff.add(other.staff_id);
                  conflictNames.push(name(other.staff_id));
                }
              }
            }
            return (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{name(l.staff_id)} · {TYPE[l.leave_type] ?? l.leave_type} · {leaveDays(l.start_date, l.end_date, l.half_day)} day(s)</p>
                    <Badge variant="outline" className="gap-1 font-normal tabular-nums">
                      <CalendarDays className="size-3" aria-hidden="true" />
                      {ytdDays}d approved YTD
                    </Badge>
                    {conflictNames.length > 0 && (
                      <Badge
                        variant="warning"
                        className="gap-1"
                        title={`Overlapping approved leave: ${conflictNames.join(", ")}`}
                      >
                        <AlertTriangle className="size-3" aria-hidden="true" />
                        {conflictNames.length} other staff on approved leave
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{l.start_date}{l.end_date !== l.start_date ? ` → ${l.end_date}` : ""}{l.half_day ? " (half day)" : ""}{l.reason ? ` — “${l.reason}”` : ""}</p>
                  {conflictNames.length > 0 && (
                    <p className="text-xs text-warning">
                      Overlap with: {conflictNames.join(", ")}
                    </p>
                  )}
                  {l.decision_note && <p className="text-xs text-muted-foreground">Note: {l.decision_note}</p>}
                </div>
                {l.status === "pending" && approve ? (
                  <div className="flex gap-1">
                    <Button type="button" size="sm" variant="glass" disabled={busy} onClick={() => decide(l.id, true)}><Check /> Approve</Button>
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setRejectId(l.id)}><X /> Reject</Button>
                  </div>
                ) : <Badge variant={l.status === "approved" ? "default" : "secondary"}>{l.status}</Badge>}
              </li>
            );
          })}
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
