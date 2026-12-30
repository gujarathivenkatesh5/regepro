import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Columns3,
  Diamond,
  FileText,
  LayoutList,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import { MultiDaySessionsPanel } from "@/components/ops/MultiDaySessionsPanel";
import {
  has,
  StatusBadge,
  useBusinessLocale,
  useStaffNames,
  useStaffOptions,
} from "./common";
import type { ModuleScreenProps } from "./registry";
import { db, errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { formatMoney } from "@/lib/crm-rules";
import { canStartItem, projectProgress } from "@/lib/ops-rules";
import { normalizeCategoryTeams } from "@/lib/multi-session-quote";
import { localDateIn } from "@/lib/people-rules";
import { listProjectDetailForStaff, listProjectsForStaff } from "@/lib/ops-suite.functions";

const PROJECT_STATUS = opts([
  ["planning", "Planning"],
  ["active", "Active"],
  ["on_hold", "On hold"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
]);
const ITEM_STATUS = opts([
  ["todo", "To do"],
  ["in_progress", "In progress"],
  ["blocked", "Blocked"],
  ["done", "Done"],
]);

type TimerState = {
  running: boolean;
  startedAtMs: number | null;
  accumulatedMs: number;
  itemId: string;
  note: string;
};

const EMPTY_TIMER: TimerState = {
  running: false,
  startedAtMs: null,
  accumulatedMs: 0,
  itemId: "",
  note: "",
};

function timerStorageKey(businessId: string, projectId: string): string {
  return `rg_project_timer_${businessId}_${projectId}`;
}

function readTimer(key: string): TimerState {
  if (typeof window === "undefined") return EMPTY_TIMER;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return EMPTY_TIMER;
    const p = JSON.parse(raw) as Partial<TimerState>;
    return {
      running: Boolean(p.running),
      startedAtMs: typeof p.startedAtMs === "number" ? p.startedAtMs : null,
      accumulatedMs: typeof p.accumulatedMs === "number" && p.accumulatedMs >= 0 ? p.accumulatedMs : 0,
      itemId: typeof p.itemId === "string" ? p.itemId : "",
      note: typeof p.note === "string" ? p.note : "",
    };
  } catch {
    return EMPTY_TIMER;
  }
}

function writeTimer(key: string, value: TimerState) {
  if (typeof window === "undefined") return;
  try {
    if (!value.running && value.accumulatedMs === 0 && !value.itemId && !value.note) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Ignore localStorage quota / privacy mode failures.
  }
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

function todayInTz(tz?: string): string {
  const fallback = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const zone = (tz ?? "").trim() || fallback;
  try {
    return localDateIn(zone);
  } catch {
    return localDateIn("UTC");
  }
}

function blockerTitle(item: Record<string, unknown>, items: Row[]): string | null {
  const depId = typeof item["depends_on"] === "string" ? item["depends_on"] : null;
  if (!depId) return null;
  const dep = items.find((i) => i.id === depId);
  if (!dep || dep["status"] === "done") return null;
  return String(dep["title"] ?? "Dependency task");
}

function useTabJump(onNavigate?: ((tab: string) => void) | undefined) {
  const navigate = useNavigate();
  return (target: string) => {
    if (onNavigate) {
      onNavigate(target);
      return;
    }
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const param = url.pathname.startsWith("/work") ? "view" : "tab";
    url.searchParams.set(param, target);
    void navigate({ href: `${url.pathname}${url.search}${url.hash}`, replace: true });
  };
}

export function ProjectsScreen({
  businessId,
  perms,
  myStaffId,
  timezone,
  onNavigate,
}: ModuleScreenProps) {
  const [open, setOpen] = useState<Row | null>(null);
  const locale = useBusinessLocale(businessId);
  const currency = locale.currency;
  const tz = timezone || locale.timezone;
  const todayStr = todayInTz(tz);
  const write = has(perms, "projects.manage");
  const listFn = useServerFn(listProjectsForStaff);
  const staffProjectsQ = useQuery({
    queryKey: ["staff-projects", businessId],
    queryFn: () => listFn({ data: { businessId } }),
    enabled: !write && !has(perms, "projects.view"),
  });
  if (open) {
    return (
      <ProjectDetail
        businessId={businessId}
        perms={perms}
        myStaffId={myStaffId}
        timezone={tz}
        onNavigate={onNavigate}
        project={open}
        currency={currency}
        onBack={() => setOpen(null)}
      />
    );
  }
  if (!write && !has(perms, "projects.view")) {
    const rows = (staffProjectsQ.data?.projects ?? []) as Row[];
    return (
      <SectionCard
        title="My assigned projects"
        description="Projects where you are managing, assigned deliverables, or assigned on multi-category session teams."
      >
        {staffProjectsQ.error ? (
          <div
            role="alert"
            className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm"
          >
            <span>{errorMessage(staffProjectsQ.error)}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void staffProjectsQ.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : staffProjectsQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects assigned yet.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((p) => {
              const catTeams = normalizeCategoryTeams(
                (p["custom"] as Record<string, unknown> | undefined)?.["category_teams"],
              );
              return (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium">{String(p["name"])}</p>
                    <p className="text-xs text-muted-foreground">
                      {[
                        p["number"],
                        p["start_date"] ? `Start ${String(p["start_date"])}` : "",
                        p["due_date"] ? `Due ${String(p["due_date"])}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {catTeams.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {catTeams.map((ct) => (
                          <Badge key={ct.category} variant="secondary" className="text-[10px]">
                            {ct.category}: {ct.staffNames.join(", ") || `${ct.staffIds.length} staff`}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge value={String(p["status"] ?? "active")} />
                    <Button type="button" size="sm" variant="outline" onClick={() => setOpen(p)}>
                      Open
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    );
  }
  return (
    <RecordTable
      businessId={businessId}
      table="projects"
      title="Projects"
      currency={currency}
      customEntity="projects"
      description="Milestones, tasks with dependencies, timesheets and billing. Open a project to manage its work."
      canWrite={write}
      order={{ column: "created_at" }}
      search={["name", "number"]}
      onOpen={setOpen}
      addLabel="New project"
      filters={[{ key: "status", label: "Status", options: PROJECT_STATUS }]}
      stats={(rows) => [
        { label: "Active", value: rows.filter((r) => r["status"] === "active").length },
        {
          label: "Overdue",
          value: rows.filter(
            (r) =>
              r["due_date"] &&
              String(r["due_date"]) < todayStr &&
              !["completed", "cancelled"].includes(String(r["status"])),
          ).length,
        },
        {
          label: "Total budget",
          value: formatMoney(
            rows.reduce((a, r) => a + Number(r["budget"] ?? 0), 0),
            currency,
          ),
        },
      ]}
      fields={[
        { key: "number", label: "No.", list: true, form: false },
        { key: "name", label: "Project name", required: true, list: true },
        {
          key: "customer_id",
          label: "Client",
          type: "ref",
          ref: { table: "customers", label: "name" },
          list: true,
        },
        {
          key: "manager_staff_id",
          label: "Project manager",
          type: "ref",
          ref: { table: "staff_members", label: "full_name" },
          list: true,
        },
        {
          key: "status",
          label: "Status",
          type: "select",
          options: PROJECT_STATUS,
          required: true,
          list: true,
          default: "planning",
        },
        { key: "start_date", label: "Start", type: "date" },
        { key: "due_date", label: "Due", type: "date", list: true },
        { key: "budget", label: "Budget", type: "money" },
        {
          key: "hourly_rate",
          label: "Billing rate per hour",
          type: "money",
          help: "Used when billing timesheets",
        },
        { key: "description", label: "Description", type: "textarea" },
      ]}
    />
  );
}

function ProjectDetail({
  businessId,
  perms,
  myStaffId,
  timezone,
  onNavigate,
  project,
  currency,
  onBack,
}: {
  businessId: string;
  perms: ModuleScreenProps["perms"];
  myStaffId?: string | undefined;
  timezone?: string | undefined;
  onNavigate?: ((tab: string) => void) | undefined;
  project: Row;
  currency: string;
  onBack: () => void;
}) {
  const qc = useQueryClient();
  const jumpTo = useTabJump(onNavigate);
  const staffName = useStaffNames(businessId);
  const staffOptsQ = useStaffOptions(businessId);
  const write = has(perms, "projects.manage");
  const todayStr = todayInTz(timezone);

  const detailFn = useServerFn(listProjectDetailForStaff);
  const { data, error, refetch } = useQuery({
    queryKey: ["project-detail", project.id],
    queryFn: () => detailFn({ data: { businessId, projectId: project.id } }),
  });

  const items = useMemo(() => (data?.items ?? []) as Row[], [data?.items]);
  const time = (data?.time ?? []) as Row[];
  const effectiveStaffId = myStaffId ?? data?.myStaffId ?? null;
  const canWorkItems = write || Boolean(data?.isAssigned);
  const progress = projectProgress(items as never);
  const hours = time.reduce((a, t) => a + Number(t["hours"]), 0);
  const billedHours = time
    .filter((t) => t["billable"] && t["invoice_id"])
    .reduce((a, t) => a + Number(t["hours"]), 0);
  const unbilled = time
    .filter((t) => t["billable"] && !t["invoice_id"])
    .reduce((a, t) => a + Number(t["hours"]), 0);

  const [viewMode, setViewMode] = useState<"list" | "kanban">("list");
  const [updatingItemId, setUpdatingItemId] = useState<string | null>(null);

  // Live localStorage-backed work timer
  const tKey = timerStorageKey(businessId, project.id);
  const [timer, setTimer] = useState<TimerState>(() => readTimer(tKey));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [logDialog, setLogDialog] = useState<{
    hours: string;
    itemId: string;
    note: string;
  } | null>(null);

  useEffect(() => {
    setTimer(readTimer(tKey));
  }, [tKey]);

  useEffect(() => {
    writeTimer(tKey, timer);
  }, [tKey, timer]);

  useEffect(() => {
    if (!timer.running) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer.running]);

  const elapsedMs =
    timer.accumulatedMs +
    (timer.running && timer.startedAtMs ? Math.max(0, nowMs - timer.startedAtMs) : 0);

  function startTimer(taskId?: string) {
    const nextItemId = taskId ?? timer.itemId;
    if (timer.running) {
      if (taskId && taskId !== timer.itemId) {
        setTimer((t) => ({ ...t, itemId: taskId }));
      }
      return;
    }
    setNowMs(Date.now());
    setTimer((t) => ({
      ...t,
      running: true,
      startedAtMs: Date.now(),
      itemId: nextItemId,
    }));
  }

  function pauseTimer() {
    if (!timer.running) return;
    const add = timer.startedAtMs ? Math.max(0, Date.now() - timer.startedAtMs) : 0;
    setTimer((t) => ({
      ...t,
      running: false,
      startedAtMs: null,
      accumulatedMs: t.accumulatedMs + add,
    }));
  }

  function resetTimer() {
    setTimer(EMPTY_TIMER);
  }

  function openLogTimerDialog() {
    const add =
      timer.running && timer.startedAtMs ? Math.max(0, Date.now() - timer.startedAtMs) : 0;
    const totalMs = timer.accumulatedMs + add;
    if (totalMs <= 0) return;
    if (timer.running) {
      setTimer((t) => ({
        ...t,
        running: false,
        startedAtMs: null,
        accumulatedMs: totalMs,
      }));
    }
    const hrs = Math.min(24, Math.max(0.01, Math.round((totalMs / 3_600_000) * 100) / 100));
    setLogDialog({
      hours: hrs.toFixed(2),
      itemId: timer.itemId,
      note: timer.note,
    });
  }

  const reload = () => {
    void qc.invalidateQueries({ queryKey: ["project-detail", project.id] });
    void qc.invalidateQueries({ queryKey: ["project-items", project.id] });
    void qc.invalidateQueries({ queryKey: ["project-time", project.id] });
    void qc.invalidateQueries({ queryKey: ["uni-projects", businessId] });
    void qc.invalidateQueries({ queryKey: ["uni-timeline", businessId, project.id] });
    void qc.invalidateQueries({ queryKey: ["staff-projects", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-assigned-work", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    emitLiveSync({ businessId, domains: ["ops", "tasks", "calendar", "shoots"] });
  };

  async function bill() {
    const { data: inv, error: billErr } = await db.rpc("invoice_project_time", {
      _project: project.id,
    });
    if (billErr) toast.error(errorMessage(billErr));
    else {
      toast.success("Draft invoice created — open Invoices to issue it");
      reload();
      void qc.invalidateQueries({ queryKey: ["invoices", businessId] });
      void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
      void inv;
    }
  }

  async function moveKanbanItem(item: Row, nextStatus: string) {
    if (updatingItemId || String(item["status"]) === nextStatus) return;
    const blocker = blockerTitle(item, items);
    if (blocker && nextStatus !== "todo" && nextStatus !== "blocked") {
      toast.error(`This task is blocked until "${blocker}" is done`);
      return;
    }
    setUpdatingItemId(item.id);
    try {
      const patch: Record<string, unknown> = { status: nextStatus };
      if (nextStatus === "done") patch["progress"] = 100;
      const { error: updErr } = await db
        .from("project_items")
        .update(patch)
        .eq("id", item.id)
        .eq("business_id", businessId);
      if (updErr) {
        toast.error(errorMessage(updErr));
        return;
      }
      toast.success("Task updated");
      reload();
    } finally {
      setUpdatingItemId(null);
    }
  }

  const hourlyRate = Number(project["hourly_rate"] ?? 0);
  const budget = Number(project["budget"] ?? 0);
  const billedAmount = billedHours * hourlyRate;
  const unbilledAmount = unbilled * hourlyRate;
  const totalBurn = billedAmount + unbilledAmount;
  const budgetPct = budget > 0 ? Math.round((totalBurn / budget) * 100) : 0;
  const billedBarPct = budget > 0 ? Math.min(100, (billedAmount / budget) * 100) : 0;
  const unbilledBarPct =
    budget > 0 ? Math.min(Math.max(0, 100 - billedBarPct), (unbilledAmount / budget) * 100) : 0;
  const overBudget = budget > 0 && totalBurn > budget;

  const groupedKanban = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const st of ITEM_STATUS) map.set(st.value, []);
    for (const item of items) {
      const st = String(item["status"] ?? "todo");
      const bucket = map.get(st);
      if (bucket) bucket.push(item);
      else map.get("todo")?.push(item);
    }
    return map;
  }, [items]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> All projects
        </Button>
        <h2 className="font-display text-xl font-bold">{String(project["name"])}</h2>
        <StatusBadge value={String(project["status"])} />
        {String(project["status"]) !== "cancelled" && (
          <CopyOrderReviewLinkButton
            businessId={businessId}
            orderId={project.id}
            source="projects"
            orderLabel={String(project["number"] || project["name"])}
            className="ml-auto h-8"
          />
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm"
        >
          <span>{errorMessage(error)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Progress" value={`${progress}%`} />
        <Stat
          label="Tasks done"
          value={`${items.filter((i) => i["status"] === "done").length}/${items.length}`}
        />
        <Stat label="Hours logged" value={hours.toFixed(1)} />
        <Stat
          label="Unbilled billable hours"
          value={unbilled.toFixed(1)}
          hint={
            hourlyRate
              ? formatMoney(unbilled * hourlyRate, currency)
              : "Set a billing rate"
          }
        />
      </div>

      <Progress value={progress} />

      {/* Budget vs Billed + Unbilled Burn Bar */}
      <SectionCard
        title="Budget burn"
        description={
          hourlyRate > 0
            ? `Calculated at ${formatMoney(hourlyRate, currency)}/hr across billable timesheet entries.`
            : "Set a billing rate per hour on this project to track monetary burn."
        }
        actions={
          write && unbilled > 0 ? (
            <Button type="button" size="sm" variant="hero" onClick={() => void bill()}>
              <FileText /> Bill {unbilled.toFixed(1)} hours as a draft invoice
            </Button>
          ) : undefined
        }
      >
        <div className="grid gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-primary" aria-hidden />
                <span>
                  Billed: <strong>{formatMoney(billedAmount, currency)}</strong> (
                  {billedHours.toFixed(1)}h)
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-warning" aria-hidden />
                <span>
                  Unbilled: <strong>{formatMoney(unbilledAmount, currency)}</strong> (
                  {unbilled.toFixed(1)}h)
                </span>
              </span>
            </div>
            <div className="text-xs font-medium tabular-nums">
              {budget > 0 ? (
                <span className={overBudget ? "text-destructive" : "text-muted-foreground"}>
                  {formatMoney(totalBurn, currency)} of {formatMoney(budget, currency)} ({budgetPct}
                  %{" "}
                  {overBudget
                    ? `· ${formatMoney(totalBurn - budget, currency)} over budget`
                    : `· ${formatMoney(budget - totalBurn, currency)} remaining`}
                  )
                </span>
              ) : (
                <span className="text-muted-foreground">No budget set</span>
              )}
            </div>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-secondary">
            {budget > 0 && (
              <>
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${billedBarPct}%` }}
                  title={`Billed: ${formatMoney(billedAmount, currency)}`}
                />
                <div
                  className={`h-full transition-all ${overBudget ? "bg-destructive" : "bg-warning"}`}
                  style={{ width: `${unbilledBarPct}%` }}
                  title={`Unbilled: ${formatMoney(unbilledAmount, currency)}`}
                />
              </>
            )}
          </div>
        </div>
      </SectionCard>

      {/* Multi-Day & Multi-Session Schedule (Days, Sessions, Category Team Assignments, Conflicts) */}
      <MultiDaySessionsPanel
        businessId={businessId}
        preselectedProjectId={project.id}
        hideProjectSelector
        canWrite={write}
        myStaffId={effectiveStaffId}
      />

      {/* Live localStorage-backed Work Timer */}
      {canWorkItems && (
        <SectionCard
          title="Work timer"
          description="Persists in this browser even if you reload. Stop and log directly to the project timesheet."
          actions={
            <Badge variant={timer.running ? "success" : "secondary"} className="font-mono text-sm">
              <Clock className="mr-1.5 size-3.5" />
              {formatElapsed(elapsedMs)}
            </Badge>
          }
        >
          <div className="grid gap-3 md:grid-cols-[220px_1fr_auto] md:items-end">
            <SimpleSelect
              id="timer-task"
              label="Task (optional)"
              value={timer.itemId || "__none__"}
              onChange={(v) =>
                setTimer((t) => ({ ...t, itemId: v === "__none__" ? "" : v }))
              }
              options={[
                { value: "__none__", label: "General project work" },
                ...items.map((i) => ({ value: i.id, label: String(i["title"]) })),
              ]}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="timer-note">Work note</Label>
              <Input
                id="timer-note"
                maxLength={200}
                placeholder="What are you working on?"
                value={timer.note}
                onChange={(e) => setTimer((t) => ({ ...t, note: e.target.value }))}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!timer.running ? (
                <Button type="button" variant="hero" onClick={() => startTimer()}>
                  <Play /> {elapsedMs > 0 ? "Resume" : "Start"}
                </Button>
              ) : (
                <Button type="button" variant="glass" onClick={pauseTimer}>
                  <Pause /> Pause
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={elapsedMs <= 0}
                onClick={openLogTimerDialog}
              >
                <CheckCircle2 /> Log to timesheet
              </Button>
              {(elapsedMs > 0 || timer.running) && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Reset timer"
                  title="Reset timer"
                  onClick={resetTimer}
                >
                  <RotateCcw />
                </Button>
              )}
            </div>
          </div>
        </SectionCard>
      )}

      {/* Milestones & Tasks View Toggle + Board or List */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-base font-medium">Milestones &amp; tasks view</h3>
        <div className="inline-flex rounded-lg border border-border bg-surface-alt p-0.5">
          <Button
            type="button"
            size="sm"
            variant={viewMode === "list" ? "default" : "ghost"}
            onClick={() => setViewMode("list")}
          >
            <LayoutList /> List
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === "kanban" ? "default" : "ghost"}
            onClick={() => setViewMode("kanban")}
          >
            <Columns3 /> Kanban
          </Button>
        </div>
      </div>

      {viewMode === "kanban" ? (
        <SectionCard
          title="Milestones & tasks — Kanban"
          description="Move cards across columns to update task progress. Switch back to List to add, edit, or reorder tasks."
        >
          {items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No tasks yet. Switch to List view to add milestones or tasks.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {ITEM_STATUS.map((col) => {
                const colItems = groupedKanban.get(col.value) ?? [];
                return (
                  <div
                    key={col.value}
                    className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface-alt p-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {col.label}
                      </span>
                      <Badge variant="secondary">{colItems.length}</Badge>
                    </div>
                    {colItems.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">Empty</p>
                    ) : (
                      <ul className="grid gap-2">
                        {colItems.map((item) => {
                          const blocker = blockerTitle(item, items);
                          const isBlockedByDep =
                            Boolean(blocker) && item["status"] !== "done";
                          const canEditItem =
                            write ||
                            Boolean(
                              effectiveStaffId &&
                                item["assignee_staff_id"] === effectiveStaffId,
                            );
                          const assignee = staffName(item["assignee_staff_id"]);
                          const due = item["due_date"] ? String(item["due_date"]) : "";
                          const isOverdueTask =
                            Boolean(due) && due < todayStr && item["status"] !== "done";
                          return (
                            <li
                              key={item.id}
                              className="grid gap-2 rounded-lg border border-border bg-card p-3 text-xs"
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <span className="flex items-center gap-1.5 font-medium text-foreground">
                                  {item["kind"] === "milestone" && (
                                    <Diamond
                                      className="size-3 shrink-0 fill-primary text-primary"
                                      aria-label="Milestone"
                                    />
                                  )}
                                  <span className="break-words">{String(item["title"])}</span>
                                </span>
                                <span className="shrink-0 text-muted-foreground tabular-nums">
                                  {String(item["progress"] ?? 0)}%
                                </span>
                              </div>

                              {(assignee || due) && (
                                <p className="text-[11px] text-muted-foreground">
                                  {[
                                    assignee,
                                    due ? (
                                      <span
                                        key="due"
                                        className={isOverdueTask ? "font-medium text-destructive" : ""}
                                      >
                                        Due {due}
                                      </span>
                                    ) : null,
                                  ]
                                    .filter(Boolean)
                                    .reduce<React.ReactNode[]>((acc, el, idx) => {
                                      if (idx > 0) acc.push(" · ");
                                      acc.push(el);
                                      return acc;
                                    }, [])}
                                </p>
                              )}

                              {isBlockedByDep && (
                                <div className="flex items-center gap-1 rounded-md border border-warning/35 bg-warning-container px-2 py-1 text-[11px] text-warning">
                                  <Lock className="size-3 shrink-0" />
                                  <span className="truncate">Waiting on: {blocker}</span>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                                {canEditItem ? (
                                  <select
                                    aria-label={`Change status for ${String(item["title"])}`}
                                    disabled={updatingItemId === item.id}
                                    value={String(item["status"] ?? "todo")}
                                    onChange={(e) =>
                                      void moveKanbanItem(item, e.target.value)
                                    }
                                    className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-xs"
                                  >
                                    {ITEM_STATUS.map((s) => (
                                      <option key={s.value} value={s.value}>
                                        {s.label}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <StatusBadge value={String(item["status"] ?? "todo")} />
                                )}
                                {canWorkItems && item["status"] !== "done" && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="min-h-7 px-2 text-xs"
                                    onClick={() => startTimer(item.id)}
                                  >
                                    <Play className="size-3" /> Timer
                                  </Button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      ) : (
        <RecordTable
          businessId={businessId}
          table="project_items"
          title="Milestones & tasks"
          canWrite={canWorkItems}
          onChanged={reload}
          match={{ project_id: project.id }}
          defaults={{ project_id: project.id }}
          queryKey={["project-items", project.id]}
          order={{ column: "position", ascending: true }}
          allowEdit={(r) =>
            write || Boolean(effectiveStaffId && r["assignee_staff_id"] === effectiveStaffId)
          }
          filters={[{ key: "status", label: "Status", options: ITEM_STATUS }]}
          fields={[
            {
              key: "title",
              label: "Title",
              required: true,
              list: true,
              render: (r) => {
                const blocked =
                  !canStartItem(r as never, items as never) && r["status"] !== "done";
                const blocker = blocked ? blockerTitle(r, items) : null;
                return (
                  <span className="flex flex-wrap items-center gap-1.5">
                    {r["kind"] === "milestone" && (
                      <Diamond
                        className="size-3 shrink-0 fill-primary text-primary"
                        aria-label="Milestone"
                      />
                    )}
                    <span>{String(r["title"])}</span>
                    {blocked && (
                      <Badge
                        variant="warning"
                        className="inline-flex items-center gap-1 text-[11px] font-normal"
                      >
                        <Lock className="size-3 shrink-0" />
                        Waiting on: {blocker ?? "dependency"}
                      </Badge>
                    )}
                  </span>
                );
              },
            },
            {
              key: "kind",
              label: "Type",
              type: "select",
              options: opts([
                ["task", "Task"],
                ["milestone", "Milestone"],
              ]),
              required: true,
              default: "task",
            },
            {
              key: "depends_on",
              label: "Starts after",
              type: "select",
              options: items
                .filter((i) => i.id)
                .map((i) => ({ value: i.id, label: String(i["title"]) })),
              help: "The task can't start until this one is done",
            },
            {
              key: "assignee_staff_id",
              label: "Assigned to",
              type: "ref",
              ref: { table: "staff_members", label: "full_name" },
              list: true,
            },
            { key: "start_date", label: "Start", type: "date" },
            { key: "due_date", label: "Due", type: "date", list: true },
            {
              key: "status",
              label: "Status",
              type: "select",
              options: ITEM_STATUS,
              required: true,
              list: true,
              default: "todo",
            },
            { key: "progress", label: "Progress %", type: "number", default: 0, list: true },
            { key: "position", label: "Order", type: "number", default: items.length },
          ]}
          transform={(v) => {
            const depId = v["depends_on"] ? String(v["depends_on"]) : null;
            if (
              depId &&
              v["status"] !== "todo" &&
              v["status"] !== "blocked" &&
              !canStartItem({ depends_on: depId }, items as never)
            ) {
              const name = blockerTitle({ depends_on: depId }, items);
              return `This task waits on "${name ?? "another task"}" which isn't done yet`;
            }
            const pr = Number(v["progress"]);
            if (pr < 0 || pr > 100) return "Progress must be 0–100";
            return v;
          }}
        />
      )}

      <RecordTable
        businessId={businessId}
        table="time_entries"
        title="Timesheet"
        canWrite={canWorkItems}
        onChanged={reload}
        match={{ project_id: project.id }}
        defaults={{
          project_id: project.id,
          ...(effectiveStaffId ? { staff_id: effectiveStaffId } : {}),
        }}
        queryKey={["project-time", project.id]}
        order={{ column: "work_date" }}
        allowEdit={(r) =>
          !r["invoice_id"] &&
          (write || Boolean(effectiveStaffId && r["staff_id"] === effectiveStaffId))
        }
        fields={[
          {
            key: "work_date",
            label: "Date",
            type: "date",
            required: true,
            list: true,
            default: todayStr,
          },
          {
            key: "staff_id",
            label: "Staff",
            type: "ref",
            ref: { table: "staff_members", label: "full_name" },
            list: true,
          },
          {
            key: "item_id",
            label: "Task",
            type: "select",
            options: items.map((i) => ({ value: i.id, label: String(i["title"]) })),
            list: true,
          },
          { key: "hours", label: "Hours", type: "number", required: true, list: true },
          { key: "billable", label: "Billable", type: "bool", default: true, list: true },
          {
            key: "invoice_id",
            label: "Billed",
            list: true,
            form: false,
            render: (r) => (r["invoice_id"] ? "Yes" : "—"),
          },
          { key: "note", label: "Note", list: true },
        ]}
        transform={(v) =>
          Number(v["hours"]) <= 0 || Number(v["hours"]) > 24
            ? "Hours must be between 0 and 24"
            : v
        }
      />

      <SectionCard
        title="Client approvals"
        description="Ask the client to sign off a milestone from Agency → Client approvals."
        actions={
          <Button
            type="button"
            size="sm"
            variant="glass"
            onClick={() => jumpTo("client_approvals")}
          >
            <ClipboardCheck /> Open Client Approvals
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">
          Budget {formatMoney(budget, currency)} · due {String(project["due_date"] ?? "—")}
        </p>
      </SectionCard>

      {logDialog && (
        <LogTimerDialog
          businessId={businessId}
          projectId={project.id}
          todayStr={todayStr}
          items={items}
          staffOptions={staffOptsQ.data ?? []}
          canPickStaff={write}
          defaultStaffId={effectiveStaffId}
          initial={logDialog}
          onClose={() => setLogDialog(null)}
          onSaved={() => {
            resetTimer();
            reload();
          }}
        />
      )}
    </div>
  );
}

function LogTimerDialog({
  businessId,
  projectId,
  todayStr,
  items,
  staffOptions,
  canPickStaff,
  defaultStaffId,
  initial,
  onClose,
  onSaved,
}: {
  businessId: string;
  projectId: string;
  todayStr: string;
  items: Row[];
  staffOptions: { id: string; full_name: string }[];
  canPickStaff: boolean;
  defaultStaffId: string | null;
  initial: { hours: string; itemId: string; note: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    work_date: todayStr,
    staff_id: defaultStaffId ?? "",
    item_id: initial.itemId,
    hours: initial.hours,
    billable: true,
    note: initial.note,
  });
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const hrs = Number(f.hours);
    if (!Number.isFinite(hrs) || hrs <= 0 || hrs > 24) {
      toast.error("Hours must be between 0 and 24");
      return;
    }
    setBusy(true);
    try {
      const { error } = await db.from("time_entries").insert({
        business_id: businessId,
        project_id: projectId,
        work_date: f.work_date,
        staff_id: f.staff_id || null,
        item_id: f.item_id || null,
        hours: hrs,
        billable: f.billable,
        note: f.note.trim(),
      });
      if (error) {
        toast.error(errorMessage(error));
        return;
      }
      toast.success("Time logged to timesheet");
      onSaved();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Log timed work</DialogTitle>
          <DialogDescription>
            Review and save the tracked session to the project timesheet.
          </DialogDescription>
        </DialogHeader>
        <form id="log-timer-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="lt-date">Date</Label>
            <Input
              id="lt-date"
              type="date"
              required
              value={f.work_date}
              onChange={(e) => setF({ ...f, work_date: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="lt-hours">Hours</Label>
            <Input
              id="lt-hours"
              inputMode="decimal"
              required
              value={f.hours}
              onChange={(e) => setF({ ...f, hours: e.target.value })}
            />
          </div>
          <SimpleSelect
            id="lt-task"
            label="Task"
            value={f.item_id || "__none__"}
            onChange={(v) => setF({ ...f, item_id: v === "__none__" ? "" : v })}
            options={[
              { value: "__none__", label: "General project work" },
              ...items.map((i) => ({ value: i.id, label: String(i["title"]) })),
            ]}
          />
          {canPickStaff && (
            <SimpleSelect
              id="lt-staff"
              label="Staff"
              value={f.staff_id || "__none__"}
              onChange={(v) => setF({ ...f, staff_id: v === "__none__" ? "" : v })}
              options={[
                { value: "__none__", label: "—" },
                ...staffOptions.map((s) => ({ value: s.id, label: s.full_name })),
              ]}
            />
          )}
          <label
            htmlFor="lt-bill"
            className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm sm:col-span-2"
          >
            Billable hours
            <Switch
              id="lt-bill"
              checked={f.billable}
              onCheckedChange={(c) => setF({ ...f, billable: c })}
            />
          </label>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="lt-note">Note</Label>
            <Input
              id="lt-note"
              maxLength={500}
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="log-timer-form" variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Save time entry
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
