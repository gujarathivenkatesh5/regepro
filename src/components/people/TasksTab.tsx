import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, CheckCircle2, Loader2, MessageSquare, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat, downloadCsv } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { can, localDateIn, type PermissionSet } from "@/lib/people-rules";
import {
  awaitingApproval, checklistFromText, checklistProgress, isOverdue, parseChecklist, sortTasks, staffStatusOptions, statusLabel,
  TASK_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES, type ChecklistItem, type TaskStatus,
} from "@/lib/task-rules";
import { errorText, nameOf, usePeopleRefs } from "./usePeopleRefs";

type Task = Tables<"staff_tasks">;
const NONE = "__none__";
const ALL = "__all__";
const ALL_CATS = "all";

function addDaysYmdLocal(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function useTeam(businessId: string) {
  return useQuery({
    queryKey: ["task-team", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_members").select("id, full_name, display_name, branch_id, status, deleted_at, archived_at").eq("business_id", businessId).order("full_name");
      if (error) throw error;
      return (data ?? []).map((s) => ({ id: s.id, name: s.display_name || s.full_name, branch_id: s.branch_id, status: s.status, retired: !!s.deleted_at || !!s.archived_at || !["active", "invited"].includes(s.status) }));
    },
  });
}

/** Staff tasks. Managers (tasks.manage) plan, assign and approve; with `myStaffId` only that person's tasks are listed. */
export function TasksTab({
  businessId,
  perms,
  timezone,
  myStaffId,
  myName,
  onOpenCalendar,
}: {
  businessId: string;
  perms: PermissionSet;
  timezone: string;
  myStaffId?: string | undefined;
  myName: string;
  onOpenCalendar?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const manager = can(perms, "tasks.manage") && !myStaffId;
  const refs = usePeopleRefs(businessId);
  const team = useTeam(businessId);
  const key = ["staff-tasks", businessId];
  const { data: tasks = [], error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_tasks").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(1000);
      if (error) throw error;
      return data;
    },
  });
  const [filter, setFilter] = useState<"open" | "upcoming" | "overdue" | "approval" | "all">("open");
  const [category, setCategory] = useState<string>(ALL_CATS);
  const [person, setPerson] = useState(ALL);
  const [edit, setEdit] = useState<Task | "new" | null>(null);
  const [open, setOpen] = useState<Task | null>(null);
  const today = localDateIn(timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const weekEnd = addDaysYmdLocal(today, 7);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };

  if (error || refs.error || team.error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{errorText(error ?? refs.error ?? team.error)}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); void team.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const everyone = team.data ?? [];
  const people = everyone.filter((p) => !p.retired);
  const myBranch = people.find((p) => p.id === myStaffId)?.branch_id ?? null;
  const mine = myStaffId ? tasks.filter((t) => t.assigned_to === myStaffId || (!t.assigned_to && t.branch_id && t.branch_id === myBranch)) : tasks;
  const isOpenTask = (t: Task) => ["todo", "in_progress"].includes(t.status) || awaitingApproval(t);
  const shown = sortTasks(mine.filter((t) =>
    (person === ALL || t.assigned_to === person) &&
    (category === ALL_CATS || t.category === category) &&
    (filter === "all"
      ? true
      : filter === "approval"
        ? awaitingApproval(t)
        : filter === "overdue"
          ? isOverdue(t, today)
          : filter === "upcoming"
            ? isOpenTask(t) && !!t.due_date && t.due_date >= today && t.due_date <= weekEnd
            : isOpenTask(t))));
  const assignee = (t: Task) => t.assigned_to ? (everyone.find((p) => p.id === t.assigned_to)?.name ?? "Staff member") : t.branch_id ? `Everyone at ${nameOf(refs.data!.branches, t.branch_id)}` : "Not assigned";

  async function setStatus(t: Task, status: TaskStatus) {
    const { error } = manager
      ? await supabase.from("staff_tasks").update({ status }).eq("id", t.id)
      : await supabase.rpc("update_my_task", { _id: t.id, _status: status, _checklist: t.checklist });
    if (error) toast.error(errorText(error)); else { toast.success(status === "approved" ? "Approved" : "Updated"); refresh(); }
  }
  async function tick(t: Task, items: ChecklistItem[]) {
    const { error } = manager
      ? await supabase.from("staff_tasks").update({ checklist: items as unknown as NonNullable<Json> }).eq("id", t.id)
      : await supabase.rpc("update_my_task", { _id: t.id, _status: t.status, _checklist: items as unknown as Json });
    if (error) toast.error(errorText(error)); else refresh();
  }
  async function remove(t: Task) {
    if (!confirm(`Delete the task "${t.title}"?`)) return;
    const { error } = await supabase.from("staff_tasks").delete().eq("id", t.id);
    if (error) toast.error(errorText(error)); else { toast.success("Task deleted"); refresh(); }
  }

  const openCount = mine.filter((t) => ["todo", "in_progress"].includes(t.status)).length;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Open tasks" value={openCount} />
        <Stat label="Overdue" value={mine.filter((t) => isOverdue(t, today)).length} />
        <Stat label="Waiting for approval" value={mine.filter(awaitingApproval).length} />
        <Stat label="Finished" value={mine.filter((t) => t.status === "done" || t.status === "approved").length} />
      </div>
      <SectionCard title={myStaffId ? "My tasks" : "Staff tasks"} description={manager ? "Assign work to a person or a whole branch, add a checklist and approve finished work." : "Tick the checklist and mark your progress. Your manager approves finished work."}
        actions={<div className="flex flex-wrap gap-2">
          <SimpleSelect id="task-filter" value={filter} onChange={(v) => setFilter(v as typeof filter)} options={[{ value: "open", label: "Open" }, { value: "upcoming", label: "Next 7 days" }, { value: "overdue", label: "Overdue" }, { value: "approval", label: "Waiting for approval" }, { value: "all", label: "All" }]} />
          <SimpleSelect id="task-category" value={category} onChange={setCategory} options={[{ value: ALL_CATS, label: "All categories" }, ...TASK_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))]} />
          {manager && <SimpleSelect id="task-person" value={person} onChange={setPerson} options={[{ value: ALL, label: "Everyone" }, ...people.map((p) => ({ value: p.id, label: p.name }))]} />}
          {onOpenCalendar && <Button type="button" size="sm" variant="outline" onClick={onOpenCalendar}><CalendarDays className="mr-1.5 h-3.5 w-3.5" /> Calendar view</Button>}
          {manager && <Button type="button" size="sm" variant="glass" onClick={() => downloadCsv(`tasks-${businessId}.csv`, ["Title", "Assigned to", "Category", "Priority", "Status", "Due", "Checklist", "Finished"], shown.map((t) => { const p = checklistProgress(parseChecklist(t.checklist)); return [t.title, assignee(t), t.category, t.priority, statusLabel(t.status), t.due_date ?? "", p.total ? `${p.done}/${p.total}` : "", t.completed_at?.slice(0, 10) ?? ""]; }))}>Export CSV</Button>}
          {manager && <Button type="button" size="sm" onClick={() => setEdit("new")}><Plus /> New task</Button>}
        </div>}>
        {shown.length === 0 ? <p className="text-sm text-muted-foreground">{manager ? "No tasks here. Create one to get started." : "Nothing here right now."}</p> : (
          <ul className="flex min-w-0 flex-col gap-3">
            {shown.map((t) => {
              const items = parseChecklist(t.checklist);
              const prog = checklistProgress(items);
              const options = manager ? TASK_STATUSES.map((s) => s.value) : staffStatusOptions(t.status as TaskStatus);
              const overdue = isOverdue(t, today);
              const dueToday = isOpenTask(t) && t.due_date === today;
              return (
                <li
                  key={t.id}
                  className={
                    overdue
                      ? "min-w-0 overflow-hidden rounded-xl border border-destructive/40 bg-destructive/5 p-3"
                      : dueToday
                        ? "min-w-0 overflow-hidden rounded-xl border border-warning/40 bg-warning-container/40 p-3"
                        : "min-w-0 overflow-hidden rounded-xl border border-border/60 p-3"
                  }
                >
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-medium">{t.title}</p>
                      <p className="break-words text-xs text-muted-foreground">
                        {assignee(t)} · {TASK_CATEGORIES.find((c) => c.value === t.category)?.label}
                        {t.due_date ? (
                          <span className={overdue ? " font-medium text-destructive" : dueToday ? " font-medium text-warning" : undefined}>
                            {` · due ${t.due_date}`}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {t.priority === "urgent" || t.priority === "high" ? <Badge variant={t.priority === "urgent" ? "destructive" : "secondary"}>{TASK_PRIORITIES.find((p) => p.value === t.priority)?.label}</Badge> : null}
                      {overdue && <Badge variant="destructive">Overdue</Badge>}
                      {!overdue && dueToday && <Badge variant="warning">Due today</Badge>}
                      {awaitingApproval(t) && <Badge variant="secondary">Waiting for approval</Badge>}
                      <Badge variant={t.status === "approved" ? "default" : "outline"}>{statusLabel(t.status)}</Badge>
                    </div>
                  </div>
                  {t.details && <p className="mt-2 whitespace-pre-line break-words text-sm text-muted-foreground">{t.details}</p>}
                  {items.length > 0 && (
                    <div className="mt-2 grid gap-1">
                      <p className="text-xs text-muted-foreground">Checklist {prog.done}/{prog.total}</p>
                      {items.map((it, i) => (
                        <label key={i} className="flex items-center gap-2 text-sm">
                          <Checkbox checked={it.done} disabled={t.status === "approved" || t.status === "cancelled"} onCheckedChange={(v) => tick(t, items.map((x, j) => (j === i ? { ...x, done: v === true } : x)))} />
                          <span className={it.done ? "text-muted-foreground line-through" : ""}>{it.text}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {options.length > 0 && <SimpleSelect id={`st-${t.id}`} value={t.status} onChange={(v) => setStatus(t, v as TaskStatus)} options={TASK_STATUSES.filter((s) => options.includes(s.value) || s.value === t.status)} />}
                    {manager && awaitingApproval(t) && <Button type="button" size="sm" onClick={() => setStatus(t, "approved")}><CheckCircle2 /> Approve</Button>}
                    <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(t)}><MessageSquare /> Comments</Button>
                    {manager && <Button type="button" size="sm" variant="ghost" onClick={() => setEdit(t)}>Edit</Button>}
                    {manager && <Button type="button" size="sm" variant="ghost" aria-label="Delete task" onClick={() => remove(t)}><Trash2 /></Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {edit && <TaskDialog businessId={businessId} task={edit === "new" ? null : edit} people={people} branches={refs.data.branches} onClose={() => setEdit(null)} onSaved={refresh} />}
      {open && <CommentsDialog task={open} myName={myName} onClose={() => setOpen(null)} />}
    </div>
  );
}

function TaskDialog({ businessId, task, people, branches, onClose, onSaved }: {
  businessId: string; task: Task | null; people: { id: string; name: string }[]; branches: { id: string; name: string }[]; onClose: () => void; onSaved: () => void;
}) {
  const prev = parseChecklist(task?.checklist);
  const [v, setV] = useState({
    title: task?.title ?? "", details: task?.details ?? "", category: task?.category ?? "general", priority: task?.priority ?? "normal",
    due_date: task?.due_date ?? "", assigned_to: task?.assigned_to ?? NONE, branch_id: task?.branch_id ?? NONE,
    checklist: prev.map((p) => p.text).join("\n"), needs_approval: task?.needs_approval ?? false,
  });
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!v.title.trim()) { toast.error("Give the task a title"); return; }
    setBusy(true);
    const row = {
      title: v.title.trim(), details: v.details, category: v.category, priority: v.priority, due_date: v.due_date || null,
      assigned_to: v.assigned_to === NONE ? null : v.assigned_to, branch_id: v.branch_id === NONE ? null : v.branch_id,
      checklist: checklistFromText(v.checklist, prev) as unknown as NonNullable<Json>, needs_approval: v.needs_approval,
    };
    const { error } = task ? await supabase.from("staff_tasks").update(row).eq("id", task.id) : await supabase.from("staff_tasks").insert({ ...row, business_id: businessId });
    setBusy(false);
    if (error) { toast.error(errorText(error)); return; }
    toast.success(task ? "Task saved" : "Task created");
    onSaved(); onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{task ? "Edit task" : "New task"}</DialogTitle><DialogDescription>Pick one person, or leave the person empty and pick a branch for everyone there.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="t-title">Title</Label><Input id="t-title" maxLength={160} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="t-details">Details</Label><Textarea id="t-details" maxLength={3000} value={v.details} onChange={(e) => setV({ ...v, details: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SimpleSelect id="t-person" label="Assigned to" value={v.assigned_to} onChange={(x) => setV({ ...v, assigned_to: x })} options={[{ value: NONE, label: "Nobody / whole branch" }, ...people.map((p) => ({ value: p.id, label: p.name }))]} />
            <SimpleSelect id="t-branch" label="Branch" value={v.branch_id} onChange={(x) => setV({ ...v, branch_id: x })} options={[{ value: NONE, label: "No branch" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} />
            <SimpleSelect id="t-cat" label="Type" value={v.category} onChange={(x) => setV({ ...v, category: x })} options={[...TASK_CATEGORIES]} />
            <SimpleSelect id="t-pri" label="Priority" value={v.priority} onChange={(x) => setV({ ...v, priority: x })} options={TASK_PRIORITIES} />
            <div className="grid gap-1.5"><Label htmlFor="t-due">Due date</Label><Input id="t-due" type="date" value={v.due_date} onChange={(e) => setV({ ...v, due_date: e.target.value })} /></div>
            <label htmlFor="t-appr" className="flex items-center justify-between gap-2 rounded-xl border border-border/60 px-3 py-2 text-sm">Manager approves when done<Switch id="t-appr" className="shrink-0" checked={v.needs_approval} onCheckedChange={(x) => setV({ ...v, needs_approval: x })} /></label>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="t-check">Checklist (one step per line)</Label><Textarea id="t-check" rows={4} value={v.checklist} onChange={(e) => setV({ ...v, checklist: e.target.value })} /></div>
        </div>
        <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="button" onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CommentsDialog({ task, myName, onClose }: { task: Task; myName: string; onClose: () => void }) {
  const qc = useQueryClient();
  const key = ["task-comments", task.id];
  const { data = [], isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_task_comments").select("*").eq("task_id", task.id).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!body.trim()) return;
    setBusy(true);
    const { error } = await supabase.from("staff_task_comments").insert({ task_id: task.id, body: body.trim(), author_name: myName.slice(0, 120) });
    setBusy(false);
    if (error) toast.error(errorText(error)); else { setBody(""); qc.invalidateQueries({ queryKey: key }); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{task.title}</DialogTitle><DialogDescription>Notes between the manager and the people doing this task.</DialogDescription></DialogHeader>
        {isLoading ? <Loader2 className="animate-spin" /> : data.length === 0 ? <p className="text-sm text-muted-foreground">No comments yet.</p> : (
          <ul className="flex min-w-0 flex-col gap-2">{data.map((c) => <li key={c.id} className="min-w-0 overflow-hidden rounded-xl border border-border/60 p-2 text-sm"><p className="truncate text-xs text-muted-foreground">{c.author_name || "Team"} · {c.created_at.slice(0, 16).replace("T", " ")}</p><p className="whitespace-pre-line break-words">{c.body}</p></li>)}</ul>
        )}
        <div className="grid gap-2">
          <Label htmlFor="tc-body">Add a comment</Label>
          <Textarea id="tc-body" maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <DialogFooter><Button type="button" onClick={add} disabled={busy || !body.trim()}>{busy && <Loader2 className="animate-spin" />} Post</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
