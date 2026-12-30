import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BedDouble,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  UserCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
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
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { emitLiveSync } from "@/lib/live-sync";
import {
  deleteIndustryRecord,
  getOpsWorkspace,
  listRoomWorkspaceForStaff,
  saveIndustryRecord,
  updateIndustryRecordStatus,
  updateRoomReservationStatusForStaff,
} from "@/lib/ops-suite.functions";
import { STAY_LABELS, type StayStatus } from "@/lib/operations";
import type { ModuleScreenProps } from "./registry";

const todayStr = () => new Date().toISOString().slice(0, 10);

type TaskPriority = "urgent" | "high" | "normal" | "low";

const PRIORITY_OPTIONS: { value: TaskPriority; label: string }[] = [
  { value: "normal", label: "Normal priority" },
  { value: "high", label: "High priority" },
  { value: "urgent", label: "Urgent" },
  { value: "low", label: "Low priority" },
];

function staffLabel(s: { full_name: string; role_name?: string }) {
  return s.role_name ? `${s.full_name} · ${s.role_name}` : s.full_name;
}

function readPriority(raw: unknown): TaskPriority {
  return raw === "urgent" || raw === "high" || raw === "normal" || raw === "low" ? raw : "normal";
}

/**
 * Hotel Front Desk & Housekeeping Board: tracks today's check-ins, check-outs,
 * in-house guests, and room turnover tasks backed by industry_module_records.
 */
export function HousekeepingScreen({ businessId }: ModuleScreenProps) {
  const qc = useQueryClient();
  const today = todayStr();
  const [roomLabel, setRoomLabel] = useState("");
  const [taskNote, setTaskNote] = useState("");
  const [staffId, setStaffId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [busy, setBusy] = useState<string | null>(null);
  const [editTask, setEditTask] = useState<{
    id: string;
    title: string;
    staffId: string;
    notes: string;
    dueDate: string;
    scheduledTime: string;
    priority: TaskPriority;
    extraTag: string;
    amount: number;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);

  const loadOpsFn = useServerFn(getOpsWorkspace);
  const loadRoomsFn = useServerFn(listRoomWorkspaceForStaff);
  const updateStayStatusFn = useServerFn(updateRoomReservationStatusForStaff);
  const saveTaskFn = useServerFn(saveIndustryRecord);
  const deleteTaskFn = useServerFn(deleteIndustryRecord);
  const statusTaskFn = useServerFn(updateIndustryRecordStatus);

  const opsQ = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadOpsFn({ data: { businessId } }),
    refetchInterval: 15_000,
  });

  const staysQ = useQuery({
    queryKey: ["ops", "rooms", businessId],
    queryFn: () => loadRoomsFn({ data: { businessId, openOnly: true } }),
    refetchInterval: 15_000,
  });

  const setStayStatus = useMutation({
    mutationFn: (p: { id: string; status: StayStatus }) =>
      updateStayStatusFn({ data: { businessId, id: p.id, status: p.status } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ops", "rooms", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
      toast.success("Stay status updated");
      emitLiveSync({ businessId, domains: ["rooms", "ops", "calendar", "notifications"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not update stay"),
  });

  const staffList = useMemo(() => opsQ.data?.staff ?? [], [opsQ.data?.staff]);
  const staffMap = useMemo(
    () => new Map(staffList.map((s) => [s.id, staffLabel(s)])),
    [staffList],
  );

  const hkTasks = (opsQ.data?.industryRecords ?? []).filter(
    (r) => r.industry_key === "hotel" && r.record_type === "housekeeping",
  );
  const resList = staysQ.data?.res ?? [];
  const typeName = (id: string) => staysQ.data?.types.find((t) => t.id === id)?.name ?? "Room";

  const arrivals = resList.filter((r) => r.check_in === today && r.status !== "checked_in");
  const departures = resList.filter((r) => r.check_out === today && r.status === "checked_in");
  const inHouse = resList.filter((r) => r.status === "checked_in");

  async function invalidateHousekeeping() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["ops", "rooms", businessId] }),
      qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
      qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
    ]);
    emitLiveSync({ businessId, domains: ["rooms", "ops", "calendar", "notifications"] });
  }

  async function addTask() {
    if (!roomLabel.trim()) return;
    setBusy("add");
    try {
      await saveTaskFn({
        data: {
          businessId,
          industryKey: "hotel",
          recordType: "housekeeping",
          title: roomLabel.trim(),
          staffId: staffId || null,
          dueDate: dueDate || null,
          scheduledTime: scheduledTime.trim(),
          priority,
          notes: taskNote.trim(),
          extraTag: "turnover",
          amount: 0,
        },
      });
      setRoomLabel("");
      setTaskNote("");
      setStaffId("");
      setDueDate("");
      setScheduledTime("");
      setPriority("normal");
      toast.success("Housekeeping task added");
      await invalidateHousekeeping();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add task");
    } finally {
      setBusy(null);
    }
  }

  async function saveTaskEdit() {
    if (!editTask || !editTask.title.trim()) return;
    setBusy(editTask.id);
    try {
      await saveTaskFn({
        data: {
          id: editTask.id,
          businessId,
          industryKey: "hotel",
          recordType: "housekeeping",
          title: editTask.title.trim(),
          staffId: editTask.staffId || null,
          notes: editTask.notes.trim(),
          dueDate: editTask.dueDate || null,
          scheduledTime: editTask.scheduledTime.trim(),
          priority: editTask.priority,
          extraTag: editTask.extraTag,
          amount: editTask.amount,
        },
      });
      setEditTask(null);
      toast.success("Housekeeping task updated");
      await invalidateHousekeeping();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update task");
    } finally {
      setBusy(null);
    }
  }

  async function removeTask(id: string, taskTitle: string) {
    setBusy(id);
    try {
      await deleteTaskFn({ data: { businessId, id } });
      setDeleteTarget(null);
      toast.success(`Task "${taskTitle}" deleted`);
      await invalidateHousekeeping();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete task");
    } finally {
      setBusy(null);
    }
  }

  async function updateTask(
    id: string,
    status: "open" | "in_progress" | "approved" | "completed" | "cancelled",
  ) {
    setBusy(id);
    try {
      await statusTaskFn({ data: { businessId, id, status } });
      toast.success("Room status updated");
      await invalidateHousekeeping();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update room");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {(opsQ.isError || staysQ.isError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          <span>Couldn&apos;t load all hotel room or housekeeping data.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-7 text-xs"
            onClick={() => {
              if (opsQ.isError) void opsQ.refetch();
              if (staysQ.isError) void staysQ.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Arrivals today</p>
          <p className="text-2xl font-bold tabular-nums">{arrivals.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Departures today</p>
          <p className="text-2xl font-bold tabular-nums">{departures.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">In-house guests</p>
          <p className="text-2xl font-bold tabular-nums">{inHouse.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Pending turnovers</p>
          <p className="text-2xl font-bold text-warning tabular-nums">
            {hkTasks.filter((t) => !["completed", "cancelled"].includes(t.status)).length}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="Today's arrivals & departures"
          description="One-tap check-in and check-out synced with Rooms & stays."
          actions={
            <Button type="button" size="sm" variant="outline" onClick={() => void staysQ.refetch()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          }
        >
          {arrivals.length === 0 && departures.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No check-ins or check-outs scheduled today.
            </p>
          ) : (
            <div className="space-y-2 text-sm">
              {arrivals.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
                >
                  <div>
                    <p className="font-semibold">
                      <BedDouble className="mr-1 inline size-3.5 text-primary" />
                      {r.guest_name} · {typeName(r.room_type_id)} × {r.rooms}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Arrival · {STAY_LABELS[r.status as StayStatus]}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    disabled={setStayStatus.isPending}
                    onClick={() => setStayStatus.mutate({ id: r.id, status: "checked_in" })}
                  >
                    Check in
                  </Button>
                </div>
              ))}
              {departures.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/5 p-3"
                >
                  <div>
                    <p className="font-semibold">
                      {r.guest_name} · {typeName(r.room_type_id)} × {r.rooms}
                    </p>
                    <p className="text-xs text-muted-foreground">Departure today</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={setStayStatus.isPending}
                    onClick={() => {
                      setStayStatus.mutate({ id: r.id, status: "checked_out" });
                      setRoomLabel(`${typeName(r.room_type_id)} — after ${r.guest_name}`);
                    }}
                  >
                    Check out
                  </Button>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Housekeeping & room turnover board"
          description="Assign housekeepers, track dirty rooms, cleaning progress, inspection, and ready rooms."
          actions={
            <Button type="button" size="sm" variant="outline" onClick={() => void opsQ.refetch()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          }
        >
          <div className="mb-3 grid items-end gap-3 rounded-xl border border-border bg-muted/20 p-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div className="grid gap-1">
              <Label htmlFor="hk-room-label" className="text-[11px] font-medium text-muted-foreground">
                Room no. / area *
              </Label>
              <Input
                id="hk-room-label"
                placeholder="Room no. / area (e.g. Room 204)"
                value={roomLabel}
                onChange={(e) => setRoomLabel(e.target.value)}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="hk-staff-id" className="text-[11px] font-medium text-muted-foreground">
                Assigned housekeeper
              </Label>
              <select
                id="hk-staff-id"
                aria-label="Assigned housekeeper"
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
              >
                <option value="">Unassigned housekeeper</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {staffLabel(s)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="hk-priority" className="text-[11px] font-medium text-muted-foreground">
                Priority
              </Label>
              <select
                id="hk-priority"
                aria-label="Priority"
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="hk-due-date" className="text-[11px] font-medium text-muted-foreground">
                Turnover date
              </Label>
              <Input
                id="hk-due-date"
                type="date"
                aria-label="Due date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="hk-sched-time" className="text-[11px] font-medium text-muted-foreground">
                Scheduled time
              </Label>
              <Input
                id="hk-sched-time"
                type="time"
                aria-label="Scheduled time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="hk-note" className="text-[11px] font-medium text-muted-foreground">
                Housekeeping note
              </Label>
              <Input
                id="hk-note"
                placeholder="Note (e.g. deep clean, linen change)"
                value={taskNote}
                onChange={(e) => setTaskNote(e.target.value)}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="hero"
              className="sm:col-span-2 lg:col-span-3 lg:justify-self-start"
              disabled={!roomLabel.trim() || busy === "add"}
              onClick={() => void addTask()}
            >
              <Plus className="size-3.5" /> Add housekeeping task
            </Button>
          </div>
          {hkTasks.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No housekeeping tasks queued.
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {hkTasks.map((t) => {
                const labelMap: Record<string, string> = {
                  open: "Dirty / Pending",
                  in_progress: "Cleaning",
                  approved: "Ready to inspect",
                  completed: "Clean & Ready",
                  cancelled: "Skipped",
                };
                const nextMap: Record<string, "in_progress" | "approved" | "completed" | null> = {
                  open: "in_progress",
                  in_progress: "approved",
                  approved: "completed",
                };
                const next = nextMap[t.status] ?? null;
                const meta = t.meta ?? {};
                const notesText = typeof meta["notes"] === "string" ? meta["notes"] : "";
                const tagText = typeof meta["tag"] === "string" ? meta["tag"] : "turnover";
                const timeText =
                  typeof meta["scheduled_time"] === "string" ? meta["scheduled_time"] : "";
                const taskPriority = readPriority(meta["priority"]);
                const assigneeName = t.staff_id
                  ? (staffMap.get(t.staff_id) ?? "Assigned housekeeper")
                  : "";

                return (
                  <li
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="flex items-center gap-1.5 text-sm font-semibold">
                          <Sparkles className="size-3.5 text-primary" />
                          {t.title}
                        </p>
                        {assigneeName && (
                          <Badge variant="info" className="gap-1">
                            <UserCheck className="size-3" />
                            {assigneeName}
                          </Badge>
                        )}
                        {(taskPriority === "urgent" || taskPriority === "high") && (
                          <Badge variant={taskPriority === "urgent" ? "destructive" : "warning"}>
                            {taskPriority === "urgent" ? "Urgent" : "High"}
                          </Badge>
                        )}
                        {t.due_date && (
                          <Badge variant="outline" className="tabular-nums">
                            Due {t.due_date}
                          </Badge>
                        )}
                        {timeText && (
                          <Badge variant="outline" className="gap-1 tabular-nums">
                            <Clock className="size-3" />
                            {timeText}
                          </Badge>
                        )}
                      </div>
                      <p className="text-muted-foreground">
                        {notesText || t.created_at.slice(0, 10)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={t.status === "completed" ? "default" : "secondary"}>
                        {labelMap[t.status] ?? t.status}
                      </Badge>
                      {next && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-7 text-xs"
                          disabled={busy === t.id}
                          onClick={() => void updateTask(t.id, next)}
                        >
                          <CheckCircle2 className="size-3" /> {labelMap[next]}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-7 px-2"
                        aria-label={`Edit ${t.title}`}
                        disabled={busy === t.id}
                        onClick={() =>
                          setEditTask({
                            id: t.id,
                            title: t.title,
                            staffId: t.staff_id ?? "",
                            notes: notesText,
                            dueDate: t.due_date ?? "",
                            scheduledTime: timeText,
                            priority: taskPriority,
                            extraTag: tagText,
                            amount: Number(t.amount ?? 0),
                          })
                        }
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-7 px-2 text-destructive hover:text-destructive"
                        aria-label={`Delete ${t.title}`}
                        disabled={busy === t.id}
                        onClick={() => setDeleteTarget({ id: t.id, title: t.title })}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      {/* ---------- EDIT HOUSEKEEPING TASK DIALOG ---------- */}
      <Dialog open={editTask !== null} onOpenChange={(o) => !o && setEditTask(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Housekeeping Task</DialogTitle>
            <DialogDescription>
              Update room or area label, assigned housekeeper, schedule, priority, or turnover
              notes.
            </DialogDescription>
          </DialogHeader>
          {editTask && (
            <div className="grid gap-3 py-2 text-xs">
              <div className="grid gap-1.5">
                <Label htmlFor="edit-hk-title">Room / area</Label>
                <Input
                  id="edit-hk-title"
                  maxLength={120}
                  value={editTask.title}
                  onChange={(e) => setEditTask({ ...editTask, title: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-hk-staff">Assigned housekeeper</Label>
                  <select
                    id="edit-hk-staff"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editTask.staffId}
                    onChange={(e) => setEditTask({ ...editTask, staffId: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {editTask.staffId && !staffMap.has(editTask.staffId) && (
                      <option value={editTask.staffId}>Previously assigned housekeeper</option>
                    )}
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {staffLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-hk-priority">Priority</Label>
                  <select
                    id="edit-hk-priority"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editTask.priority}
                    onChange={(e) =>
                      setEditTask({ ...editTask, priority: e.target.value as TaskPriority })
                    }
                  >
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-hk-due">Due date</Label>
                  <Input
                    id="edit-hk-due"
                    type="date"
                    aria-label="Due date"
                    value={editTask.dueDate}
                    onChange={(e) => setEditTask({ ...editTask, dueDate: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-hk-time">Scheduled time</Label>
                  <Input
                    id="edit-hk-time"
                    type="time"
                    aria-label="Scheduled time"
                    value={editTask.scheduledTime}
                    onChange={(e) => setEditTask({ ...editTask, scheduledTime: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-hk-notes">Notes</Label>
                <Textarea
                  id="edit-hk-notes"
                  rows={3}
                  maxLength={400}
                  value={editTask.notes}
                  onChange={(e) => setEditTask({ ...editTask, notes: e.target.value })}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditTask(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={!editTask?.title.trim() || (editTask !== null && busy === editTask.id)}
              onClick={() => void saveTaskEdit()}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        destructive
        busy={deleteTarget !== null && busy === deleteTarget.id}
        title={`Delete housekeeping task "${deleteTarget?.title ?? ""}"?`}
        description="This housekeeping task will be permanently removed."
        confirmLabel="Delete"
        onConfirm={() => {
          if (!deleteTarget) return;
          return removeTask(deleteTarget.id, deleteTarget.title);
        }}
      />
    </div>
  );
}
