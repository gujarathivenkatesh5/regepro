import { Suspense, lazy, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar as CalendarIcon,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  ListTodo,
  RefreshCw,
  Search,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { getBusinessType } from "@/lib/business-types";
import {
  AGENDA_BUCKET_LABELS,
  CALENDAR_CATEGORY_META,
  buildMonthGrid,
  bucketForDate,
  filterCalendarItems,
  recommendedCategoriesForBusiness,
  summarizeByCategory,
  type CalendarAgendaBucket,
  type CalendarCategoryKey,
  type RoleCalendarItem,
} from "@/lib/calendar-tasks-rules";
import {
  getRoleUpcomingCalendar,
  updateCalendarTaskStatus,
} from "@/lib/calendar-tasks.functions";
import { can, type PermissionSet } from "@/lib/people-rules";
import { cn } from "@/lib/utils";

const LazyResourcesScreen = lazy(() =>
  import("./BookingScreens").then((m) => ({ default: m.ResourcesScreen })),
);

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const PRIORITY_BADGE: Record<string, string> = {
  urgent: "border-destructive/50 bg-destructive/10 text-destructive",
  high: "border-primary/40 bg-primary/10 text-primary",
  normal: "border-border bg-muted text-muted-foreground",
  low: "border-border bg-background text-muted-foreground",
};

const TASK_STATUS_LABEL: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  approved: "Approved",
};

const MONTH_LABEL_FMT = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatYmdFriendly(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const dt = new Date(`${ymd}T12:00:00Z`);
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(dt);
}

function shiftMonth(year: number, month0: number, delta: number): { year: number; month0: number } {
  const total = year * 12 + month0 + delta;
  return {
    year: Math.floor(total / 12),
    month0: ((total % 12) + 12) % 12,
  };
}

export interface RoleCalendarPanelProps {
  businessId: string;
  perms?: PermissionSet | undefined;
  timezone?: string | undefined;
  myStaffId?: string | undefined;
  compact?: boolean | undefined;
  isStaffPortal?: boolean | undefined;
  onNavigate?: ((target: string) => void) | undefined;
}

export function RoleCalendarPanel({
  businessId,
  compact = false,
  isStaffPortal = false,
  onNavigate,
}: RoleCalendarPanelProps) {
  const qc = useQueryClient();
  const fetchCalendarFn = useServerFn(getRoleUpcomingCalendar);
  const updateTaskFn = useServerFn(updateCalendarTaskStatus);

  const [daysAhead, setDaysAhead] = useState<string>("30");
  const [viewMode, setViewMode] = useState<"agenda" | "month" | "categories">("agenda");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [bucketFilter, setBucketFilter] = useState<CalendarAgendaBucket | "all">("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [selectedDay, setSelectedDay] = useState<string>("");
  const [onlyMine, setOnlyMine] = useState<boolean>(false);
  const [search, setSearch] = useState<string>("");
  const [monthCursor, setMonthCursor] = useState<{ year: number; month0: number } | null>(null);

  const calQ = useQuery({
    queryKey: ["role-calendar", businessId, daysAhead],
    refetchInterval: 60_000,
    queryFn: () =>
      fetchCalendarFn({
        data: { businessId, daysAhead: Number(daysAhead) || 30 },
      }),
  });

  const statusMut = useMutation({
    mutationFn: (vars: { taskId: string; status: "todo" | "in_progress" | "done" | "approved" }) =>
      updateTaskFn({
        data: {
          businessId,
          taskId: vars.taskId,
          status: vars.status,
        },
      }),
    onSuccess: () => {
      toast.success("Task updated");
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-tasks", businessId] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update task");
    },
  });

  const payload = calQ.data;
  const todayYmd = payload?.todayYmd ?? new Date().toISOString().slice(0, 10);
  const allItems = useMemo(() => payload?.items ?? [], [payload?.items]);

  const activeMonth = useMemo(() => {
    if (monthCursor) return monthCursor;
    const [yStr, mStr] = todayYmd.split("-");
    const y = Number(yStr) || new Date().getUTCFullYear();
    const m0 = Math.max(0, (Number(mStr) || 1) - 1);
    return { year: y, month0: m0 };
  }, [monthCursor, todayYmd]);

  const categorySummary = useMemo(() => summarizeByCategory(allItems), [allItems]);

  const summaryMap = useMemo(
    () => new Map(categorySummary.map((c) => [c.key, c])),
    [categorySummary],
  );

  const bizInfo = getBusinessType(payload?.businessType);
  const businessLabel =
    payload?.classification || payload?.customBusinessTypeName || bizInfo.label;

  const activeCategories = useMemo<CalendarCategoryKey[]>(() => {
    if (payload?.activeCategories?.length) return payload.activeCategories;
    return recommendedCategoriesForBusiness(payload?.businessType, payload?.industryCategory);
  }, [payload?.activeCategories, payload?.businessType, payload?.industryCategory]);

  const departments = useMemo(
    () => (payload?.departments?.length ? payload.departments : bizInfo.departments),
    [payload?.departments, bizInfo.departments],
  );

  const counts = useMemo(() => {
    let overdue = 0;
    let today = 0;
    let week = 0;
    let assigned = 0;
    for (const it of allItems) {
      const b = bucketForDate(it.date, todayYmd, it.overdue);
      if (b === "overdue") overdue += 1;
      else if (b === "today") today += 1;
      if (b === "today" || b === "tomorrow" || b === "this_week") week += 1;
      if (it.assignedToMe) assigned += 1;
    }
    return { overdue, today, week, total: allItems.length, assigned };
  }, [allItems, todayYmd]);

  const filteredItems = useMemo(
    () =>
      filterCalendarItems(allItems, {
        category: categoryFilter,
        bucket: compact ? "all" : bucketFilter,
        ...(viewMode === "month" && selectedDay ? { day: selectedDay } : {}),
        onlyMine,
        priority: priorityFilter,
        search,
        todayYmd,
      }),
    [allItems, categoryFilter, bucketFilter, compact, viewMode, selectedDay, onlyMine, priorityFilter, search, todayYmd],
  );

  const groupedByBucket = useMemo(() => {
    const order: CalendarAgendaBucket[] = ["overdue", "today", "tomorrow", "this_week", "later"];
    const map = new Map<CalendarAgendaBucket, RoleCalendarItem[]>();
    for (const b of order) map.set(b, []);
    for (const it of filteredItems) {
      const b = bucketForDate(it.date, todayYmd, it.overdue);
      map.get(b)?.push(it);
    }
    return order
      .map((bucket) => ({ bucket, items: map.get(bucket) ?? [] }))
      .filter((g) => g.items.length > 0);
  }, [filteredItems, todayYmd]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<string, { key: string; label: string; items: RoleCalendarItem[] }>();
    for (const it of filteredItems) {
      const cur = map.get(it.categoryKey) ?? {
        key: it.categoryKey,
        label: it.categoryLabel,
        items: [],
      };
      cur.items.push(it);
      map.set(it.categoryKey, cur);
    }
    return [...map.values()].sort(
      (a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label),
    );
  }, [filteredItems]);

  const monthCells = useMemo(
    () => buildMonthGrid(activeMonth.year, activeMonth.month0),
    [activeMonth.year, activeMonth.month0],
  );

  const dayStats = useMemo(() => {
    const map = new Map<string, { total: number; overdue: number }>();
    const preDay = filterCalendarItems(allItems, {
      category: categoryFilter,
      onlyMine,
      priority: priorityFilter,
      search,
      todayYmd,
    });
    for (const it of preDay) {
      const cur = map.get(it.date) ?? { total: 0, overdue: 0 };
      cur.total += 1;
      if (it.overdue) cur.overdue += 1;
      map.set(it.date, cur);
    }
    return map;
  }, [allItems, categoryFilter, onlyMine, priorityFilter, search, todayYmd]);

  const jumpToItem = (item: RoleCalendarItem) => {
    if (!onNavigate) return;
    onNavigate(isStaffPortal ? item.workView : item.manageTab);
  };

  const renderProfileRequirementsBar = (maxDepts: number) => {
    if (!payload) return null;
    const shownDepts = departments.slice(0, maxDepts);
    const hiddenDepts = Math.max(0, departments.length - shownDepts.length);
    return (
      <div className="space-y-2 rounded-xl border border-border bg-muted/25 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary" className="gap-1.5 text-xs font-medium">
            <CategoryIcon
              id={payload.industryCategory || payload.businessType}
              className="size-3.5 shrink-0 text-primary"
            />
            <span>{businessLabel}</span>
          </Badge>
          <Badge variant="outline" className="text-xs">
            {payload.roleLabel}
          </Badge>
          {payload.branchLabel && (
            <Badge variant="outline" className="text-xs">
              {payload.branchLabel}
            </Badge>
          )}
          <span className="ml-auto text-[11px] text-muted-foreground">
            {payload.timezone}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Building2 className="size-3 text-primary" />
            Departments:
          </span>
          {shownDepts.map((dept) => (
            <span
              key={dept}
              className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            >
              {dept}
            </span>
          ))}
          {hiddenDepts > 0 && (
            <span className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11px]">
              +{hiddenDepts} more
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">
            Category workflows:
          </span>
          {activeCategories.map((catKey) => {
            const meta = CALENDAR_CATEGORY_META[catKey];
            const stat = summaryMap.get(catKey);
            const active = categoryFilter === catKey;
            return (
              <button
                key={catKey}
                type="button"
                onClick={() => setCategoryFilter(active ? "all" : catKey)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : stat && stat.overdue > 0
                      ? "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15"
                      : stat && stat.total > 0
                        ? "border-primary/35 bg-primary/5 text-foreground hover:bg-primary/10"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{meta.label}</span>
                {stat && stat.total > 0 && (
                  <span className="tabular-nums opacity-85">({stat.total})</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderMonthGridView = (compactMode: boolean) => (
    <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
      <div className="flex items-center justify-between">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label="Previous month"
          onClick={() => setMonthCursor(shiftMonth(activeMonth.year, activeMonth.month0, -1))}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <p className="text-sm font-semibold">
          {MONTH_LABEL_FMT.format(new Date(Date.UTC(activeMonth.year, activeMonth.month0, 1)))}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label="Next month"
          onClick={() => setMonthCursor(shiftMonth(activeMonth.year, activeMonth.month0, 1))}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
        {WEEKDAY_LABELS.map((w) => (
          <div key={w} className="py-1">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {monthCells.map((cell) => {
          const st = dayStats.get(cell.ymd);
          const isToday = cell.ymd === todayYmd;
          const isSelected = selectedDay === cell.ymd;
          return (
            <button
              key={cell.ymd}
              type="button"
              onClick={() => setSelectedDay(isSelected ? "" : cell.ymd)}
              className={cn(
                "flex flex-col items-start justify-between rounded-lg border p-1.5 text-left text-xs transition-colors",
                compactMode ? "min-h-[44px]" : "min-h-[58px]",
                !cell.inMonth && "opacity-45",
                isSelected
                  ? "border-primary bg-primary/15"
                  : isToday
                    ? "border-primary/60 bg-primary/5"
                    : "border-border bg-card hover:bg-muted/50",
              )}
            >
              <span className={cn("font-medium tabular-nums", isToday && "text-primary")}>
                {Number(cell.ymd.slice(8))}
              </span>
              {st && (
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary tabular-nums">
                    {st.total}
                  </span>
                  {st.overdue > 0 && (
                    <span
                      className="h-2 w-2 rounded-full bg-destructive"
                      title={`${st.overdue} overdue`}
                    />
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderViewSwitcher = (isCompactMode: boolean) => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          className={isCompactMode ? "h-7 px-2.5 text-xs" : undefined}
          variant={viewMode === "agenda" ? "default" : "outline"}
          onClick={() => {
            setViewMode("agenda");
            setSelectedDay("");
          }}
        >
          <ListTodo className="mr-1.5 h-3.5 w-3.5" />
          Agenda
        </Button>
        <Button
          type="button"
          size="sm"
          className={isCompactMode ? "h-7 px-2.5 text-xs" : undefined}
          variant={viewMode === "categories" ? "default" : "outline"}
          onClick={() => {
            setViewMode("categories");
            setSelectedDay("");
          }}
        >
          <Layers className="mr-1.5 h-3.5 w-3.5" />
          Category board
        </Button>
        <Button
          type="button"
          size="sm"
          className={isCompactMode ? "h-7 px-2.5 text-xs" : undefined}
          variant={viewMode === "month" ? "default" : "outline"}
          onClick={() => setViewMode("month")}
        >
          <CalendarIcon className="mr-1.5 h-3.5 w-3.5" />
          Month calendar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        Showing {filteredItems.length} item{filteredItems.length === 1 ? "" : "s"}
        {selectedDay ? ` on ${formatYmdFriendly(selectedDay)}` : ""}
      </p>
    </div>
  );

  const renderItemRow = (it: RoleCalendarItem) => {
    const quickDoneAvailable = it.canToggleTask && it.status !== "done" && it.status !== "approved";
    const isBusy = statusMut.isPending && statusMut.variables?.taskId === it.sourceId;
    const isLeadItem = it.sourceType === "lead" || it.sourceType === "crm_followup";
    const isAssignedLead = isLeadItem && it.assignedToMe;
    return (
      <div
        key={it.id}
        className={cn(
          "flex flex-col gap-2 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between",
          it.overdue
            ? "border-destructive/40 bg-destructive/5"
            : isAssignedLead
              ? "border-primary/45 bg-primary/5"
              : "border-border bg-card",
        )}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="text-[11px] font-medium">
              {it.categoryLabel}
            </Badge>
            {isLeadItem && (
              <Badge
                variant={isAssignedLead ? "default" : "secondary"}
                className="gap-1 text-[11px]"
              >
                <UserCheck className="h-3 w-3" />
                {isAssignedLead
                  ? "Assigned lead"
                  : it.sourceType === "lead"
                    ? "Open lead"
                    : "CRM follow-up"}
              </Badge>
            )}
            <span
              className={cn(
                "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium capitalize",
                PRIORITY_BADGE[it.priority] ?? PRIORITY_BADGE["normal"],
              )}
            >
              {it.priority}
            </span>
            {it.overdue && (
              <Badge variant="destructive" className="text-[11px]">
                Overdue
              </Badge>
            )}
            {it.assignedToMe && !isAssignedLead && (
              <Badge variant="secondary" className="text-[11px]">
                Mine
              </Badge>
            )}
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatYmdFriendly(it.date)} · {it.timeLabel}
            </span>
          </div>
          <p className="font-medium text-foreground break-words">{it.title}</p>
          <p className="text-xs text-muted-foreground break-words">
            {it.subtitle ? `${it.subtitle} · ` : ""}
            <span>{it.assigneeLabel}</span>
            {it.branchLabel ? ` · ${it.branchLabel}` : ""}
            {` · ${TASK_STATUS_LABEL[it.status] ?? it.status.replace(/_/g, " ")}`}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {it.canToggleTask && it.taskAllowedStatuses.length > 1 && (
            compact && quickDoneAvailable ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={() => statusMut.mutate({ taskId: it.sourceId, status: "done" })}
              >
                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                Mark done
              </Button>
            ) : (
              <div className="w-32">
                <SimpleSelect
                  id={`cal-status-${it.id}`}
                  value={it.status}
                  onChange={(next) =>
                    statusMut.mutate({
                      taskId: it.sourceId,
                      status: next as "todo" | "in_progress" | "done" | "approved",
                    })
                  }
                  options={it.taskAllowedStatuses.map((s) => ({
                    value: s,
                    label: TASK_STATUS_LABEL[s] ?? s,
                  }))}
                />
              </div>
            )
          )}
          {onNavigate && (
            <Button
              type="button"
              size="sm"
              variant={isAssignedLead ? "outline" : "ghost"}
              onClick={() => jumpToItem(it)}
            >
              {isLeadItem ? "Open lead" : "Open"}
              <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    );
  };

  if (calQ.error) {
    return (
      <div
        role="alert"
        className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm"
      >
        <span>
          Could not load calendar &amp; upcoming tasks:{" "}
          {calQ.error instanceof Error ? calQ.error.message : "Unknown error"}
        </span>
        <Button type="button" size="sm" variant="outline" onClick={() => void calQ.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  if (compact) {
    const compactAgendaItems = filteredItems.slice(0, 6);
    return (
      <SectionCard
        title="Upcoming Tasks & Role Calendar"
        description={
          payload
            ? `${payload.roleLabel}${payload.branchLabel ? ` · ${payload.branchLabel}` : ""} · ${businessLabel}`
            : "Category-wise tasks, follow-ups, bookings, shifts and deadlines for your role."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="Refresh calendar"
              onClick={() => void calQ.refetch()}
              disabled={calQ.isFetching}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", calQ.isFetching && "animate-spin")} />
            </Button>
            {onNavigate && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onNavigate("calendars")}
              >
                <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
                Open full calendar
              </Button>
            )}
          </div>
        }
      >
        {calQ.isLoading ? (
          <div className="h-32 animate-pulse rounded-xl bg-muted/50" />
        ) : (
          <div className="space-y-3">
            {renderProfileRequirementsBar(4)}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div
                className={cn(
                  "rounded-xl border p-2.5",
                  counts.overdue > 0 ? "border-destructive/40 bg-destructive/5" : "border-border bg-muted/30",
                )}
              >
                <p className="text-[11px] text-muted-foreground">Overdue</p>
                <p className={cn("text-lg font-bold tabular-nums", counts.overdue > 0 && "text-destructive")}>
                  {counts.overdue}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                <p className="text-[11px] text-muted-foreground">Due today</p>
                <p className="text-lg font-bold tabular-nums">{counts.today}</p>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                <p className="text-[11px] text-muted-foreground">Next 7 days</p>
                <p className="text-lg font-bold tabular-nums">{counts.week}</p>
              </div>
              <button
                type="button"
                onClick={() => setOnlyMine((v) => !v)}
                className={cn(
                  "rounded-xl border p-2.5 text-left transition-colors",
                  onlyMine ? "border-primary bg-primary/10" : "border-border bg-muted/30",
                )}
              >
                <p className="text-[11px] text-muted-foreground">Assigned to me</p>
                <p className="text-lg font-bold tabular-nums">{counts.assigned}</p>
              </button>
            </div>

            {categorySummary.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={categoryFilter === "all" ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setCategoryFilter("all")}
                >
                  All ({allItems.length})
                </Button>
                {categorySummary.slice(0, 7).map((cat) => (
                  <Button
                    key={cat.key}
                    type="button"
                    size="sm"
                    variant={categoryFilter === cat.key ? "default" : "outline"}
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setCategoryFilter(cat.key)}
                  >
                    {cat.label} ({cat.total})
                    {cat.overdue > 0 ? ` · ${cat.overdue}!` : ""}
                  </Button>
                ))}
              </div>
            )}

            {renderViewSwitcher(true)}

            {viewMode === "month" && renderMonthGridView(true)}

            {filteredItems.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                No upcoming items match this filter for the next {daysAhead} days.
              </p>
            ) : viewMode === "categories" ? (
              <div className="grid gap-3 md:grid-cols-2">
                {groupedByCategory.slice(0, 4).map((group) => (
                  <div key={group.key} className="space-y-2 rounded-xl border border-border bg-muted/20 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">{group.label}</h3>
                      <Badge variant="outline">{group.items.length}</Badge>
                    </div>
                    <div className="space-y-2">{group.items.slice(0, 3).map(renderItemRow)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">{compactAgendaItems.map(renderItemRow)}</div>
            )}
          </div>
        )}
      </SectionCard>
    );
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="Calendars & Upcoming Tasks"
        description={
          payload
            ? `${payload.roleLabel}${payload.branchLabel ? ` · ${payload.branchLabel}` : ""} · Tailored to ${businessLabel} modules & your permissions (${payload.timezone})`
            : "Category-wise tasks, CRM follow-ups, bookings, operations & shifts synced by role."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36">
              <SimpleSelect
                id="cal-horizon"
                value={daysAhead}
                onChange={(v) => setDaysAhead(v)}
                options={[
                  { value: "7", label: "Next 7 days" },
                  { value: "14", label: "Next 14 days" },
                  { value: "30", label: "Next 30 days" },
                  { value: "60", label: "Next 60 days" },
                ]}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void calQ.refetch()}
              disabled={calQ.isFetching}
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", calQ.isFetching && "animate-spin")} />
              Refresh
            </Button>
          </div>
        }
      >
        {calQ.isLoading ? (
          <div className="h-56 animate-pulse rounded-xl bg-muted/50" />
        ) : (
          <div className="space-y-4">
            {(payload?.warnings?.length ?? 0) > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <p className="font-medium text-foreground">Some optional sources reported warnings:</p>
                  <p>{payload?.warnings.join(" · ")}</p>
                </div>
              </div>
            )}

            {renderProfileRequirementsBar(8)}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => setBucketFilter(bucketFilter === "overdue" ? "all" : "overdue")}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  bucketFilter === "overdue"
                    ? "border-destructive bg-destructive/10"
                    : counts.overdue > 0
                      ? "border-destructive/40 bg-destructive/5"
                      : "border-border bg-card",
                )}
              >
                <p className="text-xs text-muted-foreground">Overdue</p>
                <p className={cn("mt-1 text-2xl font-bold tabular-nums", counts.overdue > 0 && "text-destructive")}>
                  {counts.overdue}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setBucketFilter(bucketFilter === "today" ? "all" : "today")}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  bucketFilter === "today" ? "border-primary bg-primary/10" : "border-border bg-card",
                )}
              >
                <p className="text-xs text-muted-foreground">Today</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{counts.today}</p>
              </button>
              <button
                type="button"
                onClick={() => setBucketFilter(bucketFilter === "this_week" ? "all" : "this_week")}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  bucketFilter === "this_week" ? "border-primary bg-primary/10" : "border-border bg-card",
                )}
              >
                <p className="text-xs text-muted-foreground">Within 7 days</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{counts.week}</p>
              </button>
              <button
                type="button"
                onClick={() => setOnlyMine((v) => !v)}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  onlyMine ? "border-primary bg-primary/10" : "border-border bg-card",
                )}
              >
                <p className="text-xs text-muted-foreground">Assigned to me</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{counts.assigned}</p>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={categoryFilter === "all" ? "default" : "outline"}
                  onClick={() => setCategoryFilter("all")}
                >
                  All categories ({allItems.length})
                </Button>
                {categorySummary.map((cat) => (
                  <Button
                    key={cat.key}
                    type="button"
                    size="sm"
                    variant={categoryFilter === cat.key ? "default" : "outline"}
                    onClick={() => setCategoryFilter(cat.key)}
                  >
                    {cat.label} ({cat.total})
                    {cat.overdue > 0 && (
                      <Badge variant="destructive" className="ml-1.5 px-1 py-0 text-[10px]">
                        {cat.overdue}
                      </Badge>
                    )}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search tasks, leads, invoices, orders, tickets, bookings, staff..."
                  className="pl-9"
                />
              </div>
              <div className="w-36">
                <SimpleSelect
                  id="cal-pri"
                  value={priorityFilter}
                  onChange={setPriorityFilter}
                  options={[
                    { value: "all", label: "All priorities" },
                    { value: "urgent", label: "Urgent" },
                    { value: "high", label: "High" },
                    { value: "normal", label: "Normal" },
                    { value: "low", label: "Low" },
                  ]}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant={onlyMine ? "default" : "outline"}
                onClick={() => setOnlyMine((v) => !v)}
              >
                Mine only
              </Button>
              {(categoryFilter !== "all" || bucketFilter !== "all" || priorityFilter !== "all" || selectedDay || onlyMine || search) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setCategoryFilter("all");
                    setBucketFilter("all");
                    setPriorityFilter("all");
                    setSelectedDay("");
                    setOnlyMine(false);
                    setSearch("");
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>

            <div className="border-t border-border pt-3">{renderViewSwitcher(false)}</div>

            {viewMode === "month" && renderMonthGridView(false)}

            {filteredItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center">
                <Clock className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
                <p className="font-medium">Nothing scheduled for this filter</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Upcoming tasks, assigned leads, tickets, invoices, orders, bookings, shifts, and business-specific schedules will appear here automatically.
                </p>
              </div>
            ) : viewMode === "categories" ? (
              <div className="grid gap-4 md:grid-cols-2">
                {groupedByCategory.map((group) => (
                  <div key={group.key} className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold">{group.label}</h3>
                      <Badge variant="outline">{group.items.length}</Badge>
                    </div>
                    <div className="space-y-2">{group.items.map(renderItemRow)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {groupedByBucket.map((g) => (
                  <div key={g.bucket} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <h3
                        className={cn(
                          "text-sm font-semibold",
                          g.bucket === "overdue" ? "text-destructive" : "text-foreground",
                        )}
                      >
                        {AGENDA_BUCKET_LABELS[g.bucket]}
                      </h3>
                      <Badge variant={g.bucket === "overdue" ? "destructive" : "outline"}>
                        {g.items.length}
                      </Badge>
                    </div>
                    <div className="space-y-2">{g.items.map(renderItemRow)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

export function RoleCalendarModuleView({
  businessId,
  perms,
  myStaffId,
  isStaffPortal,
  onNavigate,
}: {
  businessId: string;
  perms: PermissionSet;
  myStaffId?: string | undefined;
  isStaffPortal?: boolean | undefined;
  onNavigate?: ((target: string) => void) | undefined;
}) {
  const canResources = can(perms, "bookings.manage");
  if (!canResources) {
    return (
      <RoleCalendarPanel
        businessId={businessId}
        perms={perms}
        myStaffId={myStaffId}
        isStaffPortal={isStaffPortal}
        onNavigate={onNavigate}
      />
    );
  }
  return (
    <Tabs defaultValue="upcoming" className="space-y-4">
      <TabsList>
        <TabsTrigger value="upcoming">Role Calendar &amp; Tasks</TabsTrigger>
        <TabsTrigger value="resources">Staff &amp; Room Resources</TabsTrigger>
      </TabsList>
      <TabsContent value="upcoming">
        <RoleCalendarPanel
          businessId={businessId}
          perms={perms}
          myStaffId={myStaffId}
          isStaffPortal={isStaffPortal}
          onNavigate={onNavigate}
        />
      </TabsContent>
      <TabsContent value="resources">
        <Suspense fallback={<div className="glass h-48 animate-pulse rounded-2xl" />}>
          <LazyResourcesScreen businessId={businessId} perms={perms} />
        </Suspense>
      </TabsContent>
    </Tabs>
  );
}
