import { Suspense, lazy, useEffect, useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar as CalendarIcon,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Eye,
  Layers,
  ListTodo,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Search,
  User,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { getBusinessType } from "@/lib/business-types";
import {
  AGENDA_BUCKET_LABELS,
  CALENDAR_CATEGORY_META,
  CALENDAR_GROUP_BUCKETS,
  CALENDAR_SOURCE_LABELS,
  addDaysYmd,
  buildIcsExport,
  buildMonthGrid,
  buildWeekGrid,
  bucketForDate,
  filterCalendarItems,
  formatCategoryTeamNames,
  recommendedCategoriesForBusiness,
  summarizeByCategory,
  summarizeByTeamMember,
  timelineSlotForTime,
  type CalendarAgendaBucket,
  type CalendarCategoryKey,
  type CalendarSourceType,
  type RoleCalendarItem,
  type TimelineSlot,
} from "@/lib/calendar-tasks-rules";
import {
  createQuickCalendarTask,
  getRoleUpcomingCalendar,
  reassignCalendarEntity,
  updateCalendarEntryStatus,
  updateCalendarTaskStatus,
} from "@/lib/calendar-tasks.functions";
import { LIVE_SYNC_LOCAL_EVENT, emitLiveSync, parseLiveSyncPayload } from "@/lib/live-sync";
import { can, type PermissionSet } from "@/lib/people-rules";
import { TASK_CATEGORIES, TASK_PRIORITIES, type TaskPriority } from "@/lib/task-rules";
import { cn } from "@/lib/utils";

const LazyResourcesScreen = lazy(() =>
  import("./BookingScreens").then((m) => ({ default: m.ResourcesScreen })),
);

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const PRIORITY_BADGE: Record<string, string> = {
  urgent: "border-destructive/50 bg-destructive-container text-destructive",
  high: "border-warning/50 bg-warning-container text-warning",
  normal: "border-border bg-muted text-muted-foreground",
  low: "border-border bg-background text-muted-foreground",
};

const TASK_STATUS_LABEL: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  approved: "Approved",
  open: "Open",
  completed: "Completed",
  cancelled: "Cancelled",
  requested: "Requested",
  confirmed: "Confirmed",
  checked_in: "Checked in",
  no_show: "No-show",
};

const SERVICE_JOB_STATUS_OPTIONS = [
  { value: "open", label: "Open / Queued" },
  { value: "in_progress", label: "In progress" },
  { value: "approved", label: "Approved / Ready" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
] as const;

const LEAD_STAGE_OPTIONS = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "qualified", label: "Qualified" },
  { value: "proposal", label: "Proposal" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
] as const;

const UNASSIGNED = "__unassigned__";
const MINE = "__mine__";
const NO_BRANCH = "__none__";

type CalendarViewMode = "timeline" | "week" | "month" | "agenda" | "categories" | "team";
type TaskCategoryValue = (typeof TASK_CATEGORIES)[number]["value"];

interface QuickTaskFormState {
  title: string;
  details: string;
  dueDate: string;
  assignedTo: string;
  branchId: string;
  category: TaskCategoryValue;
  priority: TaskPriority;
}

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

function sourceDisplayLabel(item: RoleCalendarItem): string {
  return (
    item.moduleLabel ||
    CALENDAR_SOURCE_LABELS[item.sourceType] ||
    item.sourceType.replace(/_/g, " ")
  );
}

function statusDisplayLabel(status: string): string {
  return TASK_STATUS_LABEL[status] ?? status.replace(/_/g, " ");
}

function CategoryTeamBadges({
  item,
  staffNameMap,
  myStaffId,
  maxBadges,
}: {
  item: RoleCalendarItem;
  staffNameMap: ReadonlyMap<string, string>;
  myStaffId: string | null;
  maxBadges?: number | undefined;
}) {
  if (item.sourceType !== "project" && item.sourceType !== "project_session") {
    return null;
  }
  const catTeams = item.categoryTeams ?? [];
  const teamCategoryKeys = new Set(catTeams.map((ct) => ct.category.toLowerCase()));
  const extraCats = (item.assignedCategories ?? []).filter(
    (c) => c.trim() && !teamCategoryKeys.has(c.trim().toLowerCase()),
  );
  if (catTeams.length === 0 && extraCats.length === 0) return null;

  const shownTeams = maxBadges ? catTeams.slice(0, maxBadges) : catTeams;
  const remainingCount = maxBadges ? Math.max(0, catTeams.length - shownTeams.length) : 0;

  return (
    <div className="flex flex-wrap gap-1 pt-0.5">
      {shownTeams.map((ct) => {
        const names = formatCategoryTeamNames(ct, staffNameMap);
        const isMeHere = Boolean(myStaffId && ct.staffIds.includes(myStaffId));
        return (
          <Badge
            key={ct.category}
            variant={isMeHere ? "default" : "secondary"}
            className="text-[10px]"
          >
            {ct.category}: {names.length > 0 ? names.join(", ") : "Open"}
          </Badge>
        );
      })}
      {!maxBadges &&
        extraCats.map((cat) => (
          <Badge key={`cat-${cat}`} variant="outline" className="text-[10px]">
            {cat}
          </Badge>
        ))}
      {remainingCount > 0 && (
        <Badge variant="outline" className="text-[10px]">
          +{remainingCount} more
        </Badge>
      )}
    </div>
  );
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
  perms,
  myStaffId,
  compact = false,
  isStaffPortal = false,
  onNavigate,
}: RoleCalendarPanelProps) {
  const qc = useQueryClient();
  const panelInstanceId = useId();
  const fetchCalendarFn = useServerFn(getRoleUpcomingCalendar);
  const updateTaskFn = useServerFn(updateCalendarTaskStatus);
  const updateEntryStatusFn = useServerFn(updateCalendarEntryStatus);
  const reassignFn = useServerFn(reassignCalendarEntity);
  const createTaskFn = useServerFn(createQuickCalendarTask);

  const [daysAhead, setDaysAhead] = useState<"7" | "14" | "30" | "60" | "90">("30");
  const [viewMode, setViewMode] = useState<CalendarViewMode>("agenda");
  const [selectedAssignee, setSelectedAssignee] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<CalendarSourceType | "all">("all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [bucketFilter, setBucketFilter] = useState<CalendarAgendaBucket | "all">("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [selectedDay, setSelectedDay] = useState<string>("");
  const [timelineDay, setTimelineDay] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [monthCursor, setMonthCursor] = useState<{ year: number; month0: number } | null>(null);
  const [weekAnchorYmd, setWeekAnchorYmd] = useState<string>("");
  const [warningsOpen, setWarningsOpen] = useState<boolean>(false);

  const [selectedItem, setSelectedItem] = useState<RoleCalendarItem | null>(null);
  const [addTaskDate, setAddTaskDate] = useState<string | null>(null);
  const [taskForm, setTaskForm] = useState<QuickTaskFormState>({
    title: "",
    details: "",
    dueDate: "",
    assignedTo: UNASSIGNED,
    branchId: NO_BRANCH,
    category: "general",
    priority: "normal",
  });

  useEffect(() => {
    setSelectedAssignee("all");
    setSourceFilter("all");
    setBranchFilter("all");
    setCategoryFilter("all");
    setBucketFilter("all");
    setPriorityFilter("all");
    setSelectedDay("");
    setTimelineDay("");
    setSearch("");
    setMonthCursor(null);
    setWeekAnchorYmd("");
    setWarningsOpen(false);
    setSelectedItem(null);
    setAddTaskDate(null);
  }, [businessId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleMutated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ businessId?: string; origin?: string }>).detail;
      if (detail?.origin === panelInstanceId) return;
      if (!detail?.businessId || detail.businessId === businessId) {
        void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
      }
    };
    const handleLiveSync = (ev: Event) => {
      const parsed = parseLiveSyncPayload((ev as CustomEvent).detail);
      if (!parsed) return;
      if (parsed.businessId && parsed.businessId !== businessId) return;
      const affectsCalendar = parsed.domains.some((d) =>
        ["calendar", "ops", "shoots", "crm", "leads", "tasks", "bookings", "all"].includes(d),
      );
      if (affectsCalendar) {
        void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
      }
    };
    window.addEventListener("rgp:calendar-mutated", handleMutated);
    window.addEventListener(LIVE_SYNC_LOCAL_EVENT, handleLiveSync);
    return () => {
      window.removeEventListener("rgp:calendar-mutated", handleMutated);
      window.removeEventListener(LIVE_SYNC_LOCAL_EVENT, handleLiveSync);
    };
  }, [businessId, panelInstanceId, qc]);

  const invalidateCalendarCaches = () => {
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    void qc.invalidateQueries({ queryKey: ["uni-projects", businessId] });
    void qc.invalidateQueries({ queryKey: ["uni-timeline", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-projects", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-assigned-work", businessId] });
    void qc.invalidateQueries({ queryKey: ["shoots-workspace", businessId] });
    void qc.invalidateQueries({ queryKey: ["appt-day", businessId] });
    void qc.invalidateQueries({ queryKey: ["records", "appointments", businessId] });
    void qc.invalidateQueries({ queryKey: ["leads", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-leads-board", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
    void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["work-assigned-leads-count", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-tasks", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("rgp:calendar-mutated", {
          detail: { businessId, origin: panelInstanceId },
        }),
      );
    }
    emitLiveSync({
      businessId,
      domains: ["calendar", "tasks", "crm", "leads", "ops", "shoots", "bookings", "notifications"],
    });
  };

  const calQ = useQuery({
    queryKey: ["role-calendar", businessId, daysAhead],
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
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
    onSuccess: (_res, vars) => {
      toast.success("Task updated");
      setSelectedItem((prev) =>
        prev && prev.sourceId === vars.taskId && prev.sourceType === "task"
          ? { ...prev, status: vars.status }
          : prev,
      );
      invalidateCalendarCaches();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update task");
    },
  });

  const entryStatusMut = useMutation({
    mutationFn: (vars: {
      sourceType: "task" | "service_job" | "appointment" | "crm_followup" | "lead";
      sourceId: string;
      nextStatus: string;
      outcome?: string;
    }) =>
      updateEntryStatusFn({
        data: {
          businessId,
          sourceType: vars.sourceType,
          sourceId: vars.sourceId,
          nextStatus: vars.nextStatus,
          ...(vars.outcome ? { outcome: vars.outcome } : {}),
        },
      }),
    onSuccess: (_res, vars) => {
      const msg =
        vars.sourceType === "crm_followup"
          ? "Follow-up marked done"
          : vars.sourceType === "lead"
            ? "Lead stage updated"
            : vars.sourceType === "appointment"
              ? "Appointment updated"
              : "Record status updated";
      toast.success(msg);
      const closesFromCalendar =
        vars.sourceType === "crm_followup" ||
        (vars.sourceType === "lead" && (vars.nextStatus === "won" || vars.nextStatus === "lost")) ||
        (vars.sourceType === "service_job" &&
          (vars.nextStatus === "completed" || vars.nextStatus === "cancelled")) ||
        (vars.sourceType === "appointment" &&
          (vars.nextStatus === "completed" ||
            vars.nextStatus === "no_show" ||
            vars.nextStatus === "cancelled"));
      setSelectedItem((prev) => {
        if (!prev || prev.sourceId !== vars.sourceId || prev.sourceType !== vars.sourceType) {
          return prev;
        }
        return closesFromCalendar ? null : { ...prev, status: vars.nextStatus };
      });
      invalidateCalendarCaches();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update item status");
    },
  });

  const reassignMut = useMutation({
    mutationFn: (vars: {
      entityType: "task" | "lead";
      entityId: string;
      staffId: string | null;
      staffLabel: string;
    }) =>
      reassignFn({
        data: {
          businessId,
          entityType: vars.entityType,
          entityId: vars.entityId,
          staffId: vars.staffId,
        },
      }),
    onSuccess: (_res, vars) => {
      toast.success("Assignment updated");
      setSelectedItem((prev) =>
        prev && prev.sourceId === vars.entityId && prev.sourceType === vars.entityType
          ? {
              ...prev,
              assigneeId: vars.staffId,
              assigneeLabel: vars.staffLabel,
              assignedToMe: Boolean(resolvedMyStaffId && vars.staffId === resolvedMyStaffId),
            }
          : prev,
      );
      invalidateCalendarCaches();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update assignment");
    },
  });

  const createTaskMut = useMutation({
    mutationFn: (vars: {
      title: string;
      details: string;
      dueDate: string;
      assignedTo: string | null;
      branchId: string | null;
      category: TaskCategoryValue;
      priority: TaskPriority;
    }) =>
      createTaskFn({
        data: {
          businessId,
          title: vars.title,
          details: vars.details,
          dueDate: vars.dueDate,
          assignedTo: vars.assignedTo,
          branchId: vars.branchId,
          category: vars.category,
          priority: vars.priority,
        },
      }),
    onSuccess: () => {
      toast.success("Scheduled task added");
      setAddTaskDate(null);
      invalidateCalendarCaches();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not create task");
    },
  });

  const payload = calQ.data;
  const todayYmd = payload?.todayYmd ?? new Date().toISOString().slice(0, 10);
  const allItems = useMemo(() => payload?.items ?? [], [payload?.items]);
  const teamMembers = useMemo(() => payload?.teamMembers ?? [], [payload?.teamMembers]);
  const branches = useMemo(() => payload?.branches ?? [], [payload?.branches]);
  const resolvedMyStaffId = payload?.myStaffId ?? myStaffId ?? null;
  const canManageTasks = payload?.canManageTasks ?? (perms ? can(perms, "tasks.manage") : false);
  const canManageLeads = payload?.canManageLeads ?? (perms ? can(perms, "crm.manage") : false);

  const staffNameMap = useMemo(
    () => new Map<string, string>(teamMembers.map((m) => [m.id, m.name])),
    [teamMembers],
  );
  const branchNameMap = useMemo(
    () => new Map<string, string>(branches.map((b) => [b.id, b.name])),
    [branches],
  );

  const onlyMine = selectedAssignee === MINE;

  const selectedStaffBranchId = useMemo(() => {
    if (
      selectedAssignee === "all" ||
      selectedAssignee === MINE ||
      selectedAssignee === UNASSIGNED
    ) {
      return null;
    }
    return teamMembers.find((m) => m.id === selectedAssignee)?.branchId ?? null;
  }, [selectedAssignee, teamMembers]);

  const assigneeOptions = useMemo(() => {
    const opts: { value: string; label: string }[] = [
      { value: "all", label: "Everyone (Full team)" },
    ];
    if (resolvedMyStaffId) {
      opts.push({ value: MINE, label: "Assigned to me" });
    }
    opts.push({ value: UNASSIGNED, label: "Unassigned / Whole branch" });
    for (const m of teamMembers) {
      opts.push({
        value: m.id,
        label: `${m.name}${m.roleName ? ` (${m.roleName})` : ""}`,
      });
    }
    return opts;
  }, [resolvedMyStaffId, teamMembers]);

  const effectiveViewMode: CalendarViewMode =
    viewMode === "team" && teamMembers.length === 0 ? "agenda" : viewMode;

  const activeMonth = useMemo(() => {
    if (monthCursor) return monthCursor;
    const [yStr, mStr] = todayYmd.split("-");
    const y = Number(yStr) || new Date().getUTCFullYear();
    const m0 = Math.max(0, (Number(mStr) || 1) - 1);
    return { year: y, month0: m0 };
  }, [monthCursor, todayYmd]);

  const activeWeekAnchor = weekAnchorYmd || todayYmd;
  const weekDays = useMemo(() => buildWeekGrid(activeWeekAnchor), [activeWeekAnchor]);

  const preSourceItems = useMemo(
    () =>
      filterCalendarItems(allItems, {
        assigneeId: selectedAssignee,
        staffBranchId: selectedStaffBranchId,
        branchId: branchFilter,
        onlyMine,
        todayYmd,
      }),
    [allItems, selectedAssignee, selectedStaffBranchId, branchFilter, onlyMine, todayYmd],
  );

  const sourceSummary = useMemo(() => {
    const map = new Map<CalendarSourceType, number>();
    for (const it of preSourceItems) {
      map.set(it.sourceType, (map.get(it.sourceType) ?? 0) + 1);
    }
    const list = [...map.entries()]
      .map(([type, count]) => ({
        type,
        label: CALENDAR_SOURCE_LABELS[type] ?? type.replace(/_/g, " "),
        count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    if (sourceFilter !== "all" && !map.has(sourceFilter)) {
      list.push({
        type: sourceFilter,
        label: CALENDAR_SOURCE_LABELS[sourceFilter] ?? sourceFilter.replace(/_/g, " "),
        count: 0,
      });
    }
    return list;
  }, [preSourceItems, sourceFilter]);

  const preCategoryItems = useMemo(
    () =>
      filterCalendarItems(allItems, {
        assigneeId: selectedAssignee,
        staffBranchId: selectedStaffBranchId,
        sourceType: sourceFilter,
        branchId: branchFilter,
        onlyMine,
        todayYmd,
      }),
    [
      allItems,
      selectedAssignee,
      selectedStaffBranchId,
      sourceFilter,
      branchFilter,
      onlyMine,
      todayYmd,
    ],
  );

  const categorySummary = useMemo(() => summarizeByCategory(preCategoryItems), [preCategoryItems]);

  const summaryMap = useMemo(
    () => new Map(categorySummary.map((c) => [c.key, c])),
    [categorySummary],
  );

  const bizInfo = getBusinessType(payload?.businessType);
  const businessLabel = payload?.classification || payload?.customBusinessTypeName || bizInfo.label;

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
    for (const it of preCategoryItems) {
      const b = bucketForDate(it.date, todayYmd, it.overdue);
      if (b === "overdue") overdue += 1;
      else if (b === "today") today += 1;
      if (b === "today" || b === "tomorrow" || b === "this_week") week += 1;
    }
    let assigned = 0;
    for (const it of allItems) {
      if (it.assignedToMe) assigned += 1;
    }
    return {
      overdue,
      today,
      week,
      total: preCategoryItems.length,
      overallTotal: allItems.length,
      assigned,
    };
  }, [preCategoryItems, allItems, todayYmd]);

  const filteredItems = useMemo(
    () =>
      filterCalendarItems(allItems, {
        category: categoryFilter,
        bucket: compact ? "all" : bucketFilter,
        ...(effectiveViewMode === "month" && selectedDay ? { day: selectedDay } : {}),
        onlyMine,
        assigneeId: selectedAssignee,
        staffBranchId: selectedStaffBranchId,
        sourceType: sourceFilter,
        branchId: branchFilter,
        priority: priorityFilter,
        search,
        todayYmd,
      }),
    [
      allItems,
      categoryFilter,
      compact,
      bucketFilter,
      effectiveViewMode,
      selectedDay,
      onlyMine,
      selectedAssignee,
      selectedStaffBranchId,
      sourceFilter,
      branchFilter,
      priorityFilter,
      search,
      todayYmd,
    ],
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

  const { preBucketItems, dayStats, dayItemsMap } = useMemo(() => {
    const stats = new Map<string, { total: number; overdue: number }>();
    const byDay = new Map<string, RoleCalendarItem[]>();
    const preDay = filterCalendarItems(allItems, {
      category: categoryFilter,
      onlyMine,
      assigneeId: selectedAssignee,
      staffBranchId: selectedStaffBranchId,
      sourceType: sourceFilter,
      branchId: branchFilter,
      priority: priorityFilter,
      search,
      todayYmd,
    });
    for (const it of preDay) {
      const cur = stats.get(it.date) ?? { total: 0, overdue: 0 };
      cur.total += 1;
      if (it.overdue) cur.overdue += 1;
      stats.set(it.date, cur);
      const list = byDay.get(it.date) ?? [];
      list.push(it);
      byDay.set(it.date, list);
    }
    return { preBucketItems: preDay, dayStats: stats, dayItemsMap: byDay };
  }, [
    allItems,
    categoryFilter,
    onlyMine,
    selectedAssignee,
    selectedStaffBranchId,
    sourceFilter,
    branchFilter,
    priorityFilter,
    search,
    todayYmd,
  ]);

  const activeTimelineDay = timelineDay || todayYmd;

  const timelineGroups = useMemo(() => {
    const dayItems = dayItemsMap.get(activeTimelineDay) ?? [];
    const carriedOverdue =
      activeTimelineDay === todayYmd
        ? preBucketItems.filter((it) => it.overdue && it.date < activeTimelineDay)
        : [];
    const slotMap: Record<TimelineSlot, RoleCalendarItem[]> = {
      all_day: [],
      morning: [],
      afternoon: [],
      evening: [],
    };
    for (const it of dayItems) {
      slotMap[timelineSlotForTime(it.timeLabel)].push(it);
    }
    return { carriedOverdue, slotMap, totalDayCount: dayItems.length };
  }, [activeTimelineDay, dayItemsMap, preBucketItems, todayYmd]);

  const selectedDayItems = useMemo(
    () => (selectedDay ? (dayItemsMap.get(selectedDay) ?? []) : []),
    [dayItemsMap, selectedDay],
  );

  const workloadItems = useMemo(
    () =>
      filterCalendarItems(allItems, {
        category: categoryFilter,
        bucket: bucketFilter,
        sourceType: sourceFilter,
        branchId: branchFilter,
        priority: priorityFilter,
        search,
        todayYmd,
      }),
    [
      allItems,
      categoryFilter,
      bucketFilter,
      sourceFilter,
      branchFilter,
      priorityFilter,
      search,
      todayYmd,
    ],
  );

  const teamWorkload = useMemo(
    () => summarizeByTeamMember(workloadItems, teamMembers, todayYmd),
    [workloadItems, teamMembers, todayYmd],
  );

  const liveSelectedItem = useMemo(() => {
    if (!selectedItem) return null;
    return allItems.find((i) => i.id === selectedItem.id) ?? selectedItem;
  }, [allItems, selectedItem]);

  const reassignOptions = useMemo(() => {
    if (!liveSelectedItem) return [];
    const sorted =
      liveSelectedItem.sourceType === "lead"
        ? [...teamMembers].sort(
            (a, b) => Number(b.canOwnCrm) - Number(a.canOwnCrm) || a.name.localeCompare(b.name),
          )
        : teamMembers;
    const opts: { value: string; label: string }[] = [
      { value: UNASSIGNED, label: "Unassigned" },
      ...sorted.map((m) => ({
        value: m.id,
        label:
          liveSelectedItem.sourceType === "lead" && !m.canOwnCrm
            ? `${m.name}${m.roleName ? ` (${m.roleName})` : ""} · non-CRM role`
            : `${m.name}${m.roleName ? ` (${m.roleName})` : ""}`,
      })),
    ];
    if (liveSelectedItem.assigneeId && !opts.some((o) => o.value === liveSelectedItem.assigneeId)) {
      opts.push({
        value: liveSelectedItem.assigneeId,
        label: liveSelectedItem.assigneeLabel || "Current assignee",
      });
    }
    return opts;
  }, [liveSelectedItem, teamMembers]);

  const jumpToItem = (item: RoleCalendarItem) => {
    if (!onNavigate) return;
    onNavigate(isStaffPortal ? item.workView : item.manageTab);
  };

  const openAddTaskDialog = (dateYmd?: string) => {
    const due = dateYmd || selectedDay || todayYmd;
    const defaultAssignee =
      selectedAssignee === MINE
        ? (resolvedMyStaffId ?? UNASSIGNED)
        : selectedAssignee !== "all" && selectedAssignee !== UNASSIGNED
          ? selectedAssignee
          : UNASSIGNED;
    const defaultBranch =
      branchFilter !== "all" ? branchFilter : (selectedStaffBranchId ?? NO_BRANCH);
    const defaultCat = TASK_CATEGORIES.find((c) => c.value === categoryFilter)?.value ?? "general";
    const defaultPri: TaskPriority =
      priorityFilter === "urgent" ||
      priorityFilter === "high" ||
      priorityFilter === "normal" ||
      priorityFilter === "low"
        ? priorityFilter
        : "normal";

    setTaskForm({
      title: "",
      details: "",
      dueDate: due,
      assignedTo: defaultAssignee,
      branchId: defaultBranch,
      category: defaultCat,
      priority: defaultPri,
    });
    setAddTaskDate(due);
  };

  const toggleMineFilter = () => {
    if (!resolvedMyStaffId) return;
    setSelectedAssignee((prev) => (prev === MINE ? "all" : MINE));
  };

  const hasActiveFilters =
    categoryFilter !== "all" ||
    bucketFilter !== "all" ||
    priorityFilter !== "all" ||
    selectedAssignee !== "all" ||
    sourceFilter !== "all" ||
    branchFilter !== "all" ||
    Boolean(selectedDay) ||
    Boolean(search);

  const clearAllFilters = () => {
    setCategoryFilter("all");
    setBucketFilter("all");
    setPriorityFilter("all");
    setSelectedAssignee("all");
    setSourceFilter("all");
    setBranchFilter("all");
    setSelectedDay("");
    setSearch("");
  };

  const renderWarningsBanner = () => {
    const warnings = payload?.warnings ?? [];
    if (warnings.length === 0) return null;
    return (
      <Collapsible open={warningsOpen} onOpenChange={setWarningsOpen}>
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-warning/40 bg-warning-container/40 px-3 py-2 text-xs text-foreground"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
              <span className="font-medium">
                {warnings.length} optional calendar source warning
                {warnings.length === 1 ? "" : "s"}
              </span>
            </div>
            <CollapsibleTrigger asChild>
              <Button type="button" size="sm" variant="ghost" className="min-h-7 px-2 text-xs">
                {warningsOpen ? (
                  <>
                    Hide <ChevronUp className="ml-1 h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    View details <ChevronDown className="ml-1 h-3.5 w-3.5" />
                  </>
                )}
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent className="mt-2 space-y-1 border-t border-border/60 pt-2 text-muted-foreground">
            {warnings.map((w, idx) => (
              <p key={`${idx}-${w.slice(0, 24)}`} className="break-words">
                • {w}
              </p>
            ))}
          </CollapsibleContent>
        </div>
      </Collapsible>
    );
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
          <span className="ml-auto text-[11px] text-muted-foreground">{payload.timezone}</span>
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
          <span className="text-[11px] font-medium text-muted-foreground">Category workflows:</span>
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
                      ? "border-destructive/40 bg-destructive-container/60 text-destructive hover:bg-destructive-container"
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

  const renderItemRow = (it: RoleCalendarItem) => {
    const quickDoneAvailable = it.canToggleTask && it.status !== "done" && it.status !== "approved";
    const isBusy = statusMut.isPending && statusMut.variables?.taskId === it.sourceId;
    const isLeadItem = it.sourceType === "lead" || it.sourceType === "crm_followup";
    const isAssignedLead = isLeadItem && it.assignedToMe;
    const modLabel = sourceDisplayLabel(it);
    return (
      <div
        key={it.id}
        className={cn(
          "flex flex-col gap-2 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between",
          it.overdue
            ? "border-destructive/40 bg-destructive-container/35"
            : isAssignedLead
              ? "border-primary/45 bg-primary/5"
              : "border-border bg-card",
        )}
      >
        <button
          type="button"
          onClick={() => setSelectedItem(it)}
          className="min-w-0 flex-1 space-y-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="text-[11px] font-medium">
              {it.categoryLabel}
            </Badge>
            <Badge variant={isAssignedLead ? "default" : "secondary"} className="gap-1 text-[11px]">
              {isLeadItem && <UserCheck className="h-3 w-3" />}
              {isAssignedLead ? `Assigned lead` : modLabel}
            </Badge>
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
            {it.customerName ? `${it.customerName} · ` : ""}
            {it.subtitle ? `${it.subtitle} · ` : ""}
            <span>{it.assigneeLabel}</span>
            {it.location ? ` · ${it.location}` : ""}
            {it.branchLabel ? ` · ${it.branchLabel}` : ""}
            {` · ${statusDisplayLabel(it.status)}`}
          </p>
          <CategoryTeamBadges
            item={it}
            staffNameMap={staffNameMap}
            myStaffId={resolvedMyStaffId}
          />
        </button>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {it.canToggleTask &&
            it.taskAllowedStatuses.length > 1 &&
            (compact && quickDoneAvailable ? (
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
            ))}
          <Button type="button" size="sm" variant="outline" onClick={() => setSelectedItem(it)}>
            <Eye className="mr-1 h-3.5 w-3.5" />
            Details
          </Button>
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

  const renderWeekView = (compactMode: boolean) => {
    const firstDay = weekDays[0];
    const lastDay = weekDays[weekDays.length - 1];
    const weekYmdSet = new Set(weekDays.map((d) => d.ymd));
    const hiddenOverdue = filteredItems.filter(
      (it) => it.overdue && !weekYmdSet.has(it.date),
    ).length;
    const horizonEndYmd = addDaysYmd(todayYmd, Number(daysAhead) || 30);
    const beyondHorizon = Boolean(firstDay && firstDay.ymd > horizonEndYmd);

    return (
      <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Previous week"
              onClick={() => setWeekAnchorYmd(addDaysYmd(activeWeekAnchor, -7))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeWeekAnchor === todayYmd ? "secondary" : "outline"}
              onClick={() => setWeekAnchorYmd("")}
            >
              This week
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Next week"
              onClick={() => setWeekAnchorYmd(addDaysYmd(activeWeekAnchor, 7))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-sm font-semibold">
            {firstDay && lastDay
              ? `${formatYmdFriendly(firstDay.ymd)} – ${formatYmdFriendly(lastDay.ymd)}`
              : "Week schedule"}
          </p>
        </div>

        {hiddenOverdue > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive-container/45 px-3 py-2 text-xs text-destructive">
            <span>
              {hiddenOverdue} overdue item{hiddenOverdue === 1 ? "" : "s"} from earlier dates
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-7 px-2.5 text-xs"
              onClick={() => {
                setBucketFilter("overdue");
                setViewMode("agenda");
              }}
            >
              View overdue
            </Button>
          </div>
        )}

        {beyondHorizon && (
          <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            This week starts past the current {daysAhead}-day window. Increase the horizon selector
            above to load further ahead.
          </p>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-7">
          {weekDays.map((day) => {
            const items = dayItemsMap.get(day.ymd) ?? [];
            const overdueCount = items.filter((it) => it.overdue).length;
            const isToday = day.ymd === todayYmd;
            const visibleItems = compactMode ? items.slice(0, 4) : items;
            return (
              <div
                key={day.ymd}
                className={cn(
                  "flex min-h-[140px] flex-col gap-2 rounded-xl border p-2",
                  isToday ? "border-primary bg-primary/5" : "border-border bg-card",
                )}
              >
                <div className="flex items-center justify-between gap-1 border-b border-border/60 pb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "text-xs font-semibold",
                        isToday ? "text-primary" : "text-foreground",
                      )}
                    >
                      {day.weekdayShort} {day.dayNum}
                    </span>
                    {isToday && (
                      <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                        Today
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {overdueCount > 0 && (
                      <span
                        className="h-2 w-2 rounded-full bg-destructive"
                        title={`${overdueCount} overdue`}
                      />
                    )}
                    {items.length > 0 && (
                      <Badge variant="outline" className="px-1.5 py-0 text-[10px] tabular-nums">
                        {items.length}
                      </Badge>
                    )}
                    {canManageTasks && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        aria-label={`Schedule task on ${formatYmdFriendly(day.ymd)}`}
                        onClick={() => openAddTaskDialog(day.ymd)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                {visibleItems.length === 0 ? (
                  <p className="py-4 text-center text-[11px] text-muted-foreground">No items</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {visibleItems.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => setSelectedItem(it)}
                        className={cn(
                          "w-full rounded-lg border p-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          it.overdue
                            ? "border-destructive/45 bg-destructive-container/40 hover:bg-destructive-container/70"
                            : it.assignedToMe
                              ? "border-primary/35 bg-primary/5 hover:bg-primary/10"
                              : "border-border bg-surface-alt hover:bg-muted",
                        )}
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                          <span className="truncate font-medium tabular-nums">{it.timeLabel}</span>
                          <span className="truncate">{sourceDisplayLabel(it)}</span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 font-medium text-foreground break-words">
                          {it.title}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                          {it.customerName || it.assigneeLabel}
                        </p>
                        <CategoryTeamBadges
                          item={it}
                          staffNameMap={staffNameMap}
                          myStaffId={resolvedMyStaffId}
                          maxBadges={2}
                        />
                      </button>
                    ))}
                    {compactMode && items.length > visibleItems.length && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDay(day.ymd);
                          setViewMode("month");
                        }}
                        className="text-left text-[11px] font-medium text-primary hover:underline"
                      >
                        +{items.length - visibleItems.length} more
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderExpandedDaySchedule = () => {
    if (!selectedDay) return null;
    return (
      <div className="space-y-3 rounded-xl border border-primary/40 bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">
              Expanded day schedule · {formatYmdFriendly(selectedDay)}
            </h3>
            <Badge variant="secondary" className="tabular-nums">
              {selectedDayItems.length} item{selectedDayItems.length === 1 ? "" : "s"}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManageTasks && (
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={() => openAddTaskDialog(selectedDay)}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Schedule task on {formatYmdFriendly(selectedDay)}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedDay("")}>
              Clear day
            </Button>
          </div>
        </div>

        {selectedDayItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
            Nothing scheduled for {formatYmdFriendly(selectedDay)} under current filters.
          </div>
        ) : (
          <div className="space-y-2">{selectedDayItems.map(renderItemRow)}</div>
        )}
      </div>
    );
  };

  const renderMonthGridView = (compactMode: boolean) => (
    <div className="space-y-3">
      <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label="Previous month"
            onClick={() => setMonthCursor(shiftMonth(activeMonth.year, activeMonth.month0, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold">
              {MONTH_LABEL_FMT.format(new Date(Date.UTC(activeMonth.year, activeMonth.month0, 1)))}
            </p>
            {monthCursor && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-7 px-2 text-xs"
                onClick={() => setMonthCursor(null)}
              >
                Today
              </Button>
            )}
          </div>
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
            const cellItems = dayItemsMap.get(cell.ymd) ?? [];
            const isToday = cell.ymd === todayYmd;
            const isSelected = selectedDay === cell.ymd;
            return (
              <div
                key={cell.ymd}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border p-1.5 text-left text-xs transition-colors",
                  compactMode ? "min-h-[48px]" : "min-h-[96px]",
                  !cell.inMonth && "opacity-45",
                  isSelected
                    ? "border-primary bg-primary/10"
                    : isToday
                      ? "border-primary/60 bg-primary/5"
                      : "border-border bg-card",
                )}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`Select ${formatYmdFriendly(cell.ymd)}${st ? `, ${st.total} items` : ""}`}
                  onClick={() => setSelectedDay(isSelected ? "" : cell.ymd)}
                  className="flex w-full items-center justify-between gap-1 rounded px-0.5 py-0.5 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className={cn("font-semibold tabular-nums", isToday && "text-primary")}>
                    {Number(cell.ymd.slice(8))}
                  </span>
                  {st && (
                    <span className="flex items-center gap-1">
                      {st.overdue > 0 && (
                        <span
                          className="h-2 w-2 rounded-full bg-destructive"
                          title={`${st.overdue} overdue`}
                        />
                      )}
                      <span className="rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary tabular-nums">
                        {st.total}
                      </span>
                    </span>
                  )}
                </button>

                {!compactMode && cellItems.length > 0 && (
                  <div className="flex flex-col gap-1">
                    {cellItems.slice(0, 3).map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => setSelectedItem(it)}
                        title={`${it.timeLabel} · ${it.title}`}
                        className={cn(
                          "w-full truncate rounded border px-1.5 py-0.5 text-left text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          it.overdue
                            ? "border-destructive/40 bg-destructive-container/60 text-destructive hover:bg-destructive-container"
                            : it.assignedToMe
                              ? "border-primary/35 bg-primary/10 text-primary hover:bg-primary/15"
                              : "border-border bg-surface-alt text-foreground hover:bg-muted",
                        )}
                      >
                        {it.timeLabel !== "All day" ? `${it.timeLabel} ` : ""}
                        {it.title}
                      </button>
                    ))}
                    {cellItems.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setSelectedDay(cell.ymd)}
                        className="px-1 text-left text-[10px] font-medium text-primary hover:underline"
                      >
                        +{cellItems.length - 3} more
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {renderExpandedDaySchedule()}
    </div>
  );

  const renderTeamWorkloadView = () => {
    if (teamMembers.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No active team members found for this business.
        </div>
      );
    }

    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {teamWorkload.map((member) => {
          const isActive = selectedAssignee === member.id;
          const isUnassignedBucket = member.id === UNASSIGNED;
          const bName = member.branchId ? branchNameMap.get(member.branchId) : undefined;
          return (
            <button
              key={member.id}
              type="button"
              onClick={() => {
                setSelectedAssignee(member.id);
                setSelectedDay("");
                setViewMode("agenda");
              }}
              className={cn(
                "flex flex-col gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isUnassignedBucket && "border-dashed",
                isActive
                  ? "border-primary bg-primary/10"
                  : member.overdue > 0
                    ? "border-destructive/35 bg-destructive-container/20 hover:border-primary/50"
                    : isUnassignedBucket
                      ? "border-border bg-muted/30 hover:border-primary/50"
                      : "border-border bg-card hover:border-primary/50",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">{member.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {member.roleName || "Team member"}
                    {bName ? ` · ${bName}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {member.overdue > 0 && (
                    <Badge variant="destructive" className="tabular-nums">
                      {member.overdue} overdue
                    </Badge>
                  )}
                  <Badge variant={isActive ? "default" : "secondary"} className="tabular-nums">
                    {member.total} total
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1.5 text-center">
                <div className="rounded-lg border border-border/70 bg-surface-alt px-1.5 py-1">
                  <p className="text-[10px] text-muted-foreground">Today</p>
                  <p className="text-sm font-semibold tabular-nums">{member.today}</p>
                </div>
                <div className="rounded-lg border border-border/70 bg-surface-alt px-1.5 py-1">
                  <p className="text-[10px] text-muted-foreground">Tasks</p>
                  <p className="text-sm font-semibold tabular-nums">{member.tasks}</p>
                </div>
                <div className="rounded-lg border border-border/70 bg-surface-alt px-1.5 py-1">
                  <p className="text-[10px] text-muted-foreground">Leads</p>
                  <p className="text-sm font-semibold tabular-nums">{member.leads}</p>
                </div>
                <div className="rounded-lg border border-border/70 bg-surface-alt px-1.5 py-1">
                  <p className="text-[10px] text-muted-foreground">Bookings</p>
                  <p className="text-sm font-semibold tabular-nums">{member.bookings}</p>
                </div>
                <div className="rounded-lg border border-border/70 bg-surface-alt px-1.5 py-1">
                  <p className="text-[10px] text-muted-foreground">Shoots</p>
                  <p className="text-sm font-semibold tabular-nums">{member.shoots}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  const renderDayTimelineView = (compactMode: boolean) => {
    const { carriedOverdue, slotMap, totalDayCount } = timelineGroups;
    const isViewingToday = activeTimelineDay === todayYmd;
    const showOverdueBand = isViewingToday || carriedOverdue.length > 0;

    return (
      <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setTimelineDay(addDaysYmd(activeTimelineDay, -1))}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Prev day
            </Button>
            <Input
              type="date"
              aria-label="Timeline date"
              className="h-8 w-36 bg-background text-xs"
              value={activeTimelineDay}
              onChange={(e) => setTimelineDay(e.target.value || "")}
            />
            <Button
              type="button"
              size="sm"
              variant={isViewingToday ? "secondary" : "outline"}
              onClick={() => setTimelineDay("")}
            >
              Today
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setTimelineDay(addDaysYmd(activeTimelineDay, 1))}
            >
              Next day
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-foreground">
              {formatYmdFriendly(activeTimelineDay)}
            </p>
            <Badge variant="outline" className="tabular-nums">
              {totalDayCount} item{totalDayCount === 1 ? "" : "s"}
            </Badge>
            {canManageTasks && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openAddTaskDialog(activeTimelineDay)}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add task
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-3">
          {showOverdueBand && (
            <div
              className={cn(
                "space-y-2 rounded-xl border p-3",
                carriedOverdue.length > 0
                  ? "border-destructive/40 bg-destructive-container/25"
                  : "border-border bg-card",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    "text-xs font-semibold uppercase tracking-wide",
                    carriedOverdue.length > 0 ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  Overdue / Carried forward
                </span>
                <Badge
                  variant={carriedOverdue.length > 0 ? "destructive" : "outline"}
                  className="tabular-nums"
                >
                  {carriedOverdue.length}
                </Badge>
              </div>
              {carriedOverdue.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  All earlier deadlines and follow-ups are up to date.
                </p>
              ) : (
                <div className="space-y-2">
                  {(compactMode ? carriedOverdue.slice(0, 4) : carriedOverdue).map(renderItemRow)}
                </div>
              )}
            </div>
          )}

          {CALENDAR_GROUP_BUCKETS.map((slot) => {
            const slotItems = slotMap[slot.key];
            const visibleSlotItems = compactMode ? slotItems.slice(0, 4) : slotItems;
            return (
              <div key={slot.key} className="space-y-2 rounded-xl border border-border bg-card p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-primary" />
                    <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      {slot.label}
                    </span>
                  </div>
                  <Badge variant={slotItems.length > 0 ? "secondary" : "outline"} className="tabular-nums">
                    {slotItems.length}
                  </Badge>
                </div>
                {slotItems.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{slot.emptyHint}</p>
                ) : (
                  <div className="space-y-2">{visibleSlotItems.map(renderItemRow)}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderViewSwitcher = (isCompactMode: boolean) => {
    const btnClass = isCompactMode ? "h-7 px-2.5 text-xs" : undefined;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            className={btnClass}
            variant={effectiveViewMode === "timeline" ? "default" : "outline"}
            onClick={() => {
              setViewMode("timeline");
              setSelectedDay("");
            }}
          >
            <Clock className="mr-1.5 h-3.5 w-3.5" />
            Day timeline
          </Button>
          <Button
            type="button"
            size="sm"
            className={btnClass}
            variant={effectiveViewMode === "week" ? "default" : "outline"}
            onClick={() => {
              setViewMode("week");
              setSelectedDay("");
            }}
          >
            <CalendarRange className="mr-1.5 h-3.5 w-3.5" />
            Week
          </Button>
          <Button
            type="button"
            size="sm"
            className={btnClass}
            variant={effectiveViewMode === "month" ? "default" : "outline"}
            onClick={() => setViewMode("month")}
          >
            <CalendarIcon className="mr-1.5 h-3.5 w-3.5" />
            Month calendar
          </Button>
          <Button
            type="button"
            size="sm"
            className={btnClass}
            variant={effectiveViewMode === "agenda" ? "default" : "outline"}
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
            className={btnClass}
            variant={effectiveViewMode === "categories" ? "default" : "outline"}
            onClick={() => {
              setViewMode("categories");
              setSelectedDay("");
            }}
          >
            <Layers className="mr-1.5 h-3.5 w-3.5" />
            Category board
          </Button>
          {!isCompactMode && teamMembers.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant={effectiveViewMode === "team" ? "default" : "outline"}
              onClick={() => {
                setViewMode("team");
                setSelectedDay("");
              }}
            >
              <Users className="mr-1.5 h-3.5 w-3.5" />
              Team workload
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          Showing {filteredItems.length} item{filteredItems.length === 1 ? "" : "s"}
          {selectedDay ? ` on ${formatYmdFriendly(selectedDay)}` : ""}
        </p>
      </div>
    );
  };

  const renderDetailDialog = () => {
    if (!liveSelectedItem) return null;
    const isReassignable =
      (liveSelectedItem.sourceType === "task" && canManageTasks) ||
      (liveSelectedItem.sourceType === "lead" && canManageLeads);
    const entityTypeForReassign: "task" | "lead" | null =
      liveSelectedItem.sourceType === "task"
        ? "task"
        : liveSelectedItem.sourceType === "lead"
          ? "lead"
          : null;
    const relatedNames = (liveSelectedItem.relatedStaffIds ?? [])
      .map((id) => staffNameMap.get(id))
      .filter((name): name is string => Boolean(name));
    const notesText = liveSelectedItem.detailNotes || liveSelectedItem.subtitle;

    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) setSelectedItem(null);
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <div className="mb-1 flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{liveSelectedItem.categoryLabel}</Badge>
              <Badge variant="secondary">{sourceDisplayLabel(liveSelectedItem)}</Badge>
              <span
                className={cn(
                  "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium capitalize",
                  PRIORITY_BADGE[liveSelectedItem.priority] ?? PRIORITY_BADGE["normal"],
                )}
              >
                {liveSelectedItem.priority}
              </span>
              <Badge variant="outline">{statusDisplayLabel(liveSelectedItem.status)}</Badge>
              {liveSelectedItem.overdue && <Badge variant="destructive">Overdue</Badge>}
            </div>
            <DialogTitle className="break-words">{liveSelectedItem.title}</DialogTitle>
            <DialogDescription>
              {formatYmdFriendly(liveSelectedItem.date)} · {liveSelectedItem.timeLabel}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 rounded-xl border border-border bg-surface-alt p-3.5 text-sm sm:grid-cols-2">
            <div className="flex items-start gap-2">
              <CalendarIcon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Date &amp; time</p>
                <p className="font-medium text-foreground">
                  {formatYmdFriendly(liveSelectedItem.date)} ({liveSelectedItem.date}) ·{" "}
                  {liveSelectedItem.timeLabel}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <User className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Assigned to</p>
                <p className="font-medium text-foreground break-words">
                  {liveSelectedItem.assigneeLabel || "Unassigned"}
                </p>
                {relatedNames.length > 0 && (
                  <p className="text-xs text-muted-foreground break-words">
                    Team: {relatedNames.join(", ")}
                  </p>
                )}
              </div>
            </div>

            {liveSelectedItem.customerName && (
              <div className="flex items-start gap-2">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Customer</p>
                  <p className="font-medium text-foreground break-words">
                    {liveSelectedItem.customerName}
                  </p>
                </div>
              </div>
            )}

            {liveSelectedItem.contactPhone && (
              <div className="flex items-start gap-2">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Phone</p>
                  <a
                    href={`tel:${liveSelectedItem.contactPhone.trim()}`}
                    className="font-medium text-primary underline-offset-4 hover:underline break-all"
                  >
                    {liveSelectedItem.contactPhone}
                  </a>
                </div>
              </div>
            )}

            {liveSelectedItem.contactEmail && (
              <div className="flex items-start gap-2">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Email</p>
                  <a
                    href={`mailto:${liveSelectedItem.contactEmail.trim()}`}
                    className="font-medium text-primary underline-offset-4 hover:underline break-all"
                  >
                    {liveSelectedItem.contactEmail}
                  </a>
                </div>
              </div>
            )}

            {liveSelectedItem.location && (
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Location</p>
                  <p className="font-medium text-foreground break-words">
                    {liveSelectedItem.location}
                  </p>
                </div>
              </div>
            )}

            {liveSelectedItem.branchLabel && (
              <div className="flex items-start gap-2">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Branch</p>
                  <p className="font-medium text-foreground break-words">
                    {liveSelectedItem.branchLabel}
                  </p>
                </div>
              </div>
            )}
          </div>

          {(liveSelectedItem.sourceType === "project" ||
            liveSelectedItem.sourceType === "project_session") &&
            ((liveSelectedItem.categoryTeams?.length ?? 0) > 0 ||
              (liveSelectedItem.assignedCategories?.length ?? 0) > 0) && (
              <div className="space-y-1.5 rounded-xl border border-border bg-background p-3 text-sm">
                <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Users className="h-3.5 w-3.5 text-primary" />
                  <span>Category-wise team &amp; roles</span>
                </div>
                <CategoryTeamBadges
                  item={liveSelectedItem}
                  staffNameMap={staffNameMap}
                  myStaffId={resolvedMyStaffId}
                />
              </div>
            )}

          {notesText && (
            <div className="space-y-1 rounded-xl border border-border bg-background p-3 text-sm">
              <p className="text-xs font-medium text-muted-foreground">Notes</p>
              <p className="whitespace-pre-line break-words text-foreground">{notesText}</p>
            </div>
          )}

          {(() => {
            const canEditServiceJob =
              liveSelectedItem.sourceType === "service_job" &&
              Boolean(
                payload?.canManage ||
                  liveSelectedItem.assignedToMe ||
                  (perms &&
                    (can(perms, "service_jobs.manage") ||
                      can(perms, "bookings.manage") ||
                      can(perms, "housekeeping.manage") ||
                      can(perms, "rooms.manage") ||
                      can(perms, "projects.manage"))),
              );
            const canEditAppointment =
              liveSelectedItem.sourceType === "appointment" &&
              Boolean(
                payload?.canManage ||
                  liveSelectedItem.assignedToMe ||
                  (perms && can(perms, "bookings.manage")),
              );
            const canEditCrmFollowup =
              liveSelectedItem.sourceType === "crm_followup" &&
              Boolean(payload?.canManage || canManageLeads || liveSelectedItem.assignedToMe);
            const canEditLead =
              liveSelectedItem.sourceType === "lead" &&
              Boolean(payload?.canManage || canManageLeads || liveSelectedItem.assignedToMe);

            const hasTaskControls =
              liveSelectedItem.canToggleTask && liveSelectedItem.taskAllowedStatuses.length > 0;
            const showActionBox =
              hasTaskControls ||
              isReassignable ||
              canEditServiceJob ||
              canEditAppointment ||
              canEditCrmFollowup ||
              canEditLead;

            if (!showActionBox) return null;

            const leadOptions = LEAD_STAGE_OPTIONS.some((o) => o.value === liveSelectedItem.status)
              ? [...LEAD_STAGE_OPTIONS]
              : [
                  {
                    value: liveSelectedItem.status,
                    label: statusDisplayLabel(liveSelectedItem.status),
                  },
                  ...LEAD_STAGE_OPTIONS,
                ];

            const serviceJobOptions = SERVICE_JOB_STATUS_OPTIONS.some(
              (o) => o.value === liveSelectedItem.status,
            )
              ? [...SERVICE_JOB_STATUS_OPTIONS]
              : [
                  {
                    value: liveSelectedItem.status,
                    label: statusDisplayLabel(liveSelectedItem.status),
                  },
                  ...SERVICE_JOB_STATUS_OPTIONS,
                ];

            return (
              <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-2">
                {hasTaskControls && (
                  <SimpleSelect
                    id="cal-detail-status"
                    label="Task status"
                    value={liveSelectedItem.status}
                    disabled={
                      statusMut.isPending || liveSelectedItem.taskAllowedStatuses.length <= 1
                    }
                    onChange={(next) =>
                      statusMut.mutate({
                        taskId: liveSelectedItem.sourceId,
                        status: next as "todo" | "in_progress" | "done" | "approved",
                      })
                    }
                    options={(liveSelectedItem.taskAllowedStatuses.includes(
                      liveSelectedItem.status as "todo" | "in_progress" | "done" | "approved",
                    )
                      ? liveSelectedItem.taskAllowedStatuses
                      : [
                          liveSelectedItem.status as "todo" | "in_progress" | "done" | "approved",
                          ...liveSelectedItem.taskAllowedStatuses,
                        ]
                    ).map((s) => ({
                      value: s,
                      label: TASK_STATUS_LABEL[s] ?? s,
                    }))}
                  />
                )}

                {canEditServiceJob && (
                  <SimpleSelect
                    id="cal-detail-service-status"
                    label="Job / procedure status"
                    value={liveSelectedItem.status}
                    disabled={entryStatusMut.isPending}
                    onChange={(next) =>
                      entryStatusMut.mutate({
                        sourceType: "service_job",
                        sourceId: liveSelectedItem.sourceId,
                        nextStatus: next,
                      })
                    }
                    options={serviceJobOptions}
                  />
                )}

                {canEditAppointment && (
                  <div className="space-y-1.5 sm:col-span-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      Quick appointment actions
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { status: "confirmed", label: "Confirm" },
                          { status: "checked_in", label: "Check in" },
                          { status: "completed", label: "Mark done" },
                          { status: "no_show", label: "No-show" },
                        ] as const
                      ).map((btn) => (
                        <Button
                          key={btn.status}
                          type="button"
                          size="sm"
                          variant={liveSelectedItem.status === btn.status ? "default" : "outline"}
                          disabled={
                            entryStatusMut.isPending || liveSelectedItem.status === btn.status
                          }
                          onClick={() =>
                            entryStatusMut.mutate({
                              sourceType: "appointment",
                              sourceId: liveSelectedItem.sourceId,
                              nextStatus: btn.status,
                            })
                          }
                        >
                          {btn.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                {canEditCrmFollowup && (
                  <div className="flex items-end">
                    <Button
                      type="button"
                      size="sm"
                      disabled={entryStatusMut.isPending}
                      onClick={() =>
                        entryStatusMut.mutate({
                          sourceType: "crm_followup",
                          sourceId: liveSelectedItem.sourceId,
                          nextStatus: "completed",
                          outcome: "completed",
                        })
                      }
                    >
                      <CheckCircle2 className="mr-1.5 h-4 w-4" />
                      Mark follow-up done
                    </Button>
                  </div>
                )}

                {canEditLead && (
                  <SimpleSelect
                    id="cal-detail-lead-stage"
                    label="Lead stage"
                    value={liveSelectedItem.status}
                    disabled={entryStatusMut.isPending}
                    onChange={(next) =>
                      entryStatusMut.mutate({
                        sourceType: "lead",
                        sourceId: liveSelectedItem.sourceId,
                        nextStatus: next,
                      })
                    }
                    options={leadOptions}
                  />
                )}

                {isReassignable && entityTypeForReassign && (
                  <SimpleSelect
                    id="cal-detail-reassign"
                    label={
                      entityTypeForReassign === "lead"
                        ? "Assign / Reassign lead"
                        : "Assign / Reassign task"
                    }
                    value={liveSelectedItem.assigneeId ?? UNASSIGNED}
                    disabled={reassignMut.isPending}
                    onChange={(next) => {
                      const nextStaffId = next === UNASSIGNED ? null : next;
                      const nextLabel = nextStaffId
                        ? (staffNameMap.get(nextStaffId) ?? "Staff")
                        : "Unassigned";
                      reassignMut.mutate({
                        entityType: entityTypeForReassign,
                        entityId: liveSelectedItem.sourceId,
                        staffId: nextStaffId,
                        staffLabel: nextLabel,
                      });
                    }}
                    options={reassignOptions}
                  />
                )}
              </div>
            );
          })()}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setSelectedItem(null)}>
              Close
            </Button>
            {onNavigate && (
              <Button
                type="button"
                onClick={() => {
                  const target = liveSelectedItem;
                  setSelectedItem(null);
                  jumpToItem(target);
                }}
              >
                Open in module
                <ArrowUpRight className="ml-1.5 h-4 w-4" />
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  };

  const renderQuickTaskDialog = () => {
    if (!addTaskDate || !canManageTasks) return null;
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) setAddTaskDate(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Add scheduled task</DialogTitle>
            <DialogDescription>
              Create a team or branch task directly on the calendar.
            </DialogDescription>
          </DialogHeader>

          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const title = taskForm.title.trim();
              if (!title) {
                toast.error("Give the task a title");
                return;
              }
              if (!taskForm.dueDate) {
                toast.error("Pick a due date");
                return;
              }
              createTaskMut.mutate({
                title,
                details: taskForm.details.trim(),
                dueDate: taskForm.dueDate,
                assignedTo: taskForm.assignedTo === UNASSIGNED ? null : taskForm.assignedTo,
                branchId: taskForm.branchId === NO_BRANCH ? null : taskForm.branchId,
                category: taskForm.category,
                priority: taskForm.priority,
              });
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="cal-new-task-title">Title</Label>
              <Input
                id="cal-new-task-title"
                maxLength={160}
                placeholder={
                  calQ.data?.businessType === "photography_videography"
                    ? "e.g. Confirm shoot checklist or backup camera batteries"
                    : calQ.data?.businessType === "beauty_personal_care"
                      ? "e.g. Confirm bridal trial or restock keratin kit"
                      : calQ.data?.businessType === "healthcare_wellness"
                        ? "e.g. Confirm OT schedule or follow up lab report"
                        : calQ.data?.businessType === "automotive"
                          ? "e.g. Confirm parts delivery or bay inspection"
                          : "e.g. Follow up client proposal or prepare checklist"
                }
                value={taskForm.title}
                onChange={(e) => setTaskForm((f) => ({ ...f, title: e.target.value }))}
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="cal-new-task-details">Details</Label>
              <Textarea
                id="cal-new-task-details"
                rows={3}
                maxLength={3000}
                placeholder="Optional instructions or context..."
                value={taskForm.details}
                onChange={(e) => setTaskForm((f) => ({ ...f, details: e.target.value }))}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="cal-new-task-due">Due date</Label>
                <Input
                  id="cal-new-task-due"
                  type="date"
                  value={taskForm.dueDate}
                  onChange={(e) => setTaskForm((f) => ({ ...f, dueDate: e.target.value }))}
                />
              </div>

              <SimpleSelect
                id="cal-new-task-assignee"
                label="Assigned to"
                value={taskForm.assignedTo}
                onChange={(next) => setTaskForm((f) => ({ ...f, assignedTo: next }))}
                options={[
                  { value: UNASSIGNED, label: "Unassigned / Whole branch" },
                  ...teamMembers.map((m) => ({
                    value: m.id,
                    label: `${m.name}${m.roleName ? ` (${m.roleName})` : ""}`,
                  })),
                ]}
              />

              <SimpleSelect
                id="cal-new-task-cat"
                label="Category"
                value={taskForm.category}
                onChange={(next) =>
                  setTaskForm((f) => ({ ...f, category: next as TaskCategoryValue }))
                }
                options={TASK_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
              />

              <SimpleSelect
                id="cal-new-task-pri"
                label="Priority"
                value={taskForm.priority}
                onChange={(next) => setTaskForm((f) => ({ ...f, priority: next as TaskPriority }))}
                options={TASK_PRIORITIES.map((p) => ({ value: p.value, label: p.label }))}
              />
            </div>

            {branches.length > 0 && (
              <SimpleSelect
                id="cal-new-task-branch"
                label="Branch"
                value={taskForm.branchId}
                onChange={(next) => setTaskForm((f) => ({ ...f, branchId: next }))}
                options={[
                  { value: NO_BRANCH, label: "No specific branch" },
                  ...branches.map((b) => ({ value: b.id, label: b.name })),
                ]}
              />
            )}

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setAddTaskDate(null)}
                disabled={createTaskMut.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createTaskMut.isPending}>
                {createTaskMut.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Save scheduled task
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  };

  const renderAgendaBuckets = (emptyHint: string) => {
    if (filteredItems.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-border p-8 text-center">
          <Clock className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <p className="font-medium">Nothing scheduled for this filter</p>
          <p className="mt-1 text-sm text-muted-foreground">{emptyHint}</p>
        </div>
      );
    }
    return (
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
    );
  };

  const handleExportIcs = () => {
    if (filteredItems.length === 0) return;
    const ics = buildIcsExport(filteredItems, `${businessLabel} — Role Calendar`);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const slug = (businessLabel || "role-calendar")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    link.href = url;
    link.download = `${slug || "role-calendar"}-${todayYmd}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(
      `Exported ${filteredItems.length} calendar item${filteredItems.length === 1 ? "" : "s"} (.ics)`,
    );
  };

  const liveBadge = (
    <Badge
      variant="outline"
      className="gap-1.5 border-success/40 bg-success-container/60 text-success text-xs font-medium"
    >
      <span className="h-2 w-2 rounded-full bg-success animate-pulse" />
      Live
    </Badge>
  );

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
    const compactAgendaItems = filteredItems.slice(0, 8);
    return (
      <>
        <SectionCard
          title="Upcoming Tasks & Role Calendar"
          description={
            payload
              ? `${payload.roleLabel}${payload.branchLabel ? ` · ${payload.branchLabel}` : ""} · ${businessLabel}`
              : "Category-wise tasks, follow-ups, bookings, shifts and deadlines for your role."
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {liveBadge}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Sync now"
                onClick={() => void calQ.refetch()}
                disabled={calQ.isFetching}
              >
                <RefreshCw className={cn("mr-1 h-3.5 w-3.5", calQ.isFetching && "animate-spin")} />
                Sync now
              </Button>
              {canManageTasks && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openAddTaskDialog(todayYmd)}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add task
                </Button>
              )}
              {onNavigate && (
                <Button
                  type="button"
                  size="sm"
                  variant="hero"
                  onClick={() => onNavigate("calendars")}
                >
                  <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
                  Expand full calendar
                </Button>
              )}
            </div>
          }
        >
          {calQ.isLoading ? (
            <div className="h-32 animate-pulse rounded-xl bg-muted/50" />
          ) : (
            <div className="space-y-3">
              {renderWarningsBanner()}
              {renderProfileRequirementsBar(4)}

              {(teamMembers.length > 0 || branches.length > 0) && (
                <div className="flex flex-wrap items-end gap-2">
                  {teamMembers.length > 0 && (
                    <div className="min-w-[200px] flex-1 sm:max-w-xs">
                      <SimpleSelect
                        id="cal-assignee"
                        label="Team member"
                        value={selectedAssignee}
                        onChange={setSelectedAssignee}
                        options={assigneeOptions}
                      />
                    </div>
                  )}
                  {branches.length > 0 && (
                    <div className="w-44">
                      <SimpleSelect
                        id="cal-branch"
                        label="Branch"
                        value={branchFilter}
                        onChange={setBranchFilter}
                        options={[
                          { value: "all", label: "All branches" },
                          ...branches.map((b) => ({ value: b.id, label: b.name })),
                        ]}
                      />
                    </div>
                  )}
                  {hasActiveFilters && (
                    <Button type="button" size="sm" variant="ghost" onClick={clearAllFilters}>
                      Clear filters
                    </Button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div
                  className={cn(
                    "rounded-xl border p-2.5",
                    counts.overdue > 0
                      ? "border-destructive/40 bg-destructive-container/35"
                      : "border-border bg-muted/30",
                  )}
                >
                  <p className="text-[11px] text-muted-foreground">Overdue</p>
                  <p
                    className={cn(
                      "text-lg font-bold tabular-nums",
                      counts.overdue > 0 && "text-destructive",
                    )}
                  >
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
                  disabled={!resolvedMyStaffId}
                  onClick={toggleMineFilter}
                  className={cn(
                    "rounded-xl border p-2.5 text-left transition-colors disabled:cursor-default disabled:opacity-75",
                    onlyMine ? "border-primary bg-primary/10" : "border-border bg-muted/30",
                  )}
                >
                  <p className="text-[11px] text-muted-foreground">Assigned to me</p>
                  <p className="text-lg font-bold tabular-nums">{counts.assigned}</p>
                </button>
              </div>

              {sourceSummary.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">Modules:</span>
                  <Button
                    type="button"
                    size="sm"
                    variant={sourceFilter === "all" ? "default" : "outline"}
                    className="min-h-7 px-2.5 text-xs"
                    onClick={() => setSourceFilter("all")}
                  >
                    All ({preSourceItems.length})
                  </Button>
                  {sourceSummary.slice(0, 7).map((mod) => (
                    <Button
                      key={mod.type}
                      type="button"
                      size="sm"
                      variant={sourceFilter === mod.type ? "default" : "outline"}
                      className="min-h-7 px-2.5 text-xs"
                      onClick={() =>
                        setSourceFilter((prev) => (prev === mod.type ? "all" : mod.type))
                      }
                    >
                      {mod.label} ({mod.count})
                    </Button>
                  ))}
                </div>
              )}

              {categorySummary.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={categoryFilter === "all" ? "default" : "outline"}
                    className="min-h-7 px-2.5 text-xs"
                    onClick={() => setCategoryFilter("all")}
                  >
                    All categories ({counts.total})
                  </Button>
                  {categorySummary.slice(0, 7).map((cat) => (
                    <Button
                      key={cat.key}
                      type="button"
                      size="sm"
                      variant={categoryFilter === cat.key ? "default" : "outline"}
                      className="min-h-7 px-2.5 text-xs"
                      onClick={() =>
                        setCategoryFilter((prev) => (prev === cat.key ? "all" : cat.key))
                      }
                    >
                      {cat.label} ({cat.total}){cat.overdue > 0 ? ` · ${cat.overdue}!` : ""}
                    </Button>
                  ))}
                </div>
              )}

              {renderViewSwitcher(true)}

              {effectiveViewMode === "timeline" ? (
                renderDayTimelineView(true)
              ) : effectiveViewMode === "week" ? (
                renderWeekView(true)
              ) : effectiveViewMode === "month" ? (
                renderMonthGridView(true)
              ) : filteredItems.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                  No upcoming items match this filter for the next {daysAhead} days.
                </p>
              ) : effectiveViewMode === "categories" ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {groupedByCategory.slice(0, 4).map((group) => (
                    <div
                      key={group.key}
                      className="space-y-2 rounded-xl border border-border bg-muted/20 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold">{group.label}</h3>
                        <Badge variant="outline">{group.items.length}</Badge>
                      </div>
                      <div className="space-y-2">{group.items.slice(0, 3).map(renderItemRow)}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {compactAgendaItems.map(renderItemRow)}
                  {filteredItems.length > compactAgendaItems.length && onNavigate && (
                    <div className="flex items-center justify-between rounded-xl border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                      <span>
                        Showing {compactAgendaItems.length} of {filteredItems.length} upcoming items
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-7 px-2 text-xs text-primary"
                        onClick={() => onNavigate("calendars")}
                      >
                        View all {filteredItems.length}
                        <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </SectionCard>
        {renderDetailDialog()}
        {renderQuickTaskDialog()}
      </>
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
            {liveBadge}
            {canManageTasks && (
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={() => openAddTaskDialog(selectedDay || todayYmd)}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add scheduled task
              </Button>
            )}
            <div className="w-36">
              <SimpleSelect
                id="cal-horizon"
                value={daysAhead}
                onChange={(v) => setDaysAhead(v as "7" | "14" | "30" | "60" | "90")}
                options={[
                  { value: "7", label: "Next 7 days" },
                  { value: "14", label: "Next 14 days" },
                  { value: "30", label: "Next 30 days" },
                  { value: "60", label: "Next 60 days" },
                  { value: "90", label: "Next 90 days" },
                ]}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={calQ.isLoading || filteredItems.length === 0}
              onClick={handleExportIcs}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Export .ics
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => window.print()}
            >
              <Printer className="mr-1.5 h-3.5 w-3.5" />
              Print
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void calQ.refetch()}
              disabled={calQ.isFetching}
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", calQ.isFetching && "animate-spin")} />
              Sync now
            </Button>
          </div>
        }
      >
        {calQ.isLoading ? (
          <div className="h-56 animate-pulse rounded-xl bg-muted/50" />
        ) : (
          <div className="space-y-4">
            {renderWarningsBanner()}
            {renderProfileRequirementsBar(8)}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => setBucketFilter(bucketFilter === "overdue" ? "all" : "overdue")}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  bucketFilter === "overdue"
                    ? "border-destructive bg-destructive-container/60"
                    : counts.overdue > 0
                      ? "border-destructive/40 bg-destructive-container/30"
                      : "border-border bg-card",
                )}
              >
                <p className="text-xs text-muted-foreground">Overdue</p>
                <p
                  className={cn(
                    "mt-1 text-2xl font-bold tabular-nums",
                    counts.overdue > 0 && "text-destructive",
                  )}
                >
                  {counts.overdue}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setBucketFilter(bucketFilter === "today" ? "all" : "today")}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  bucketFilter === "today"
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card",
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
                  bucketFilter === "this_week"
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card",
                )}
              >
                <p className="text-xs text-muted-foreground">Within 7 days</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{counts.week}</p>
              </button>
              <button
                type="button"
                disabled={!resolvedMyStaffId}
                onClick={toggleMineFilter}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors disabled:cursor-default disabled:opacity-75",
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
                  All categories ({counts.total})
                </Button>
                {categorySummary.map((cat) => (
                  <Button
                    key={cat.key}
                    type="button"
                    size="sm"
                    variant={categoryFilter === cat.key ? "default" : "outline"}
                    onClick={() =>
                      setCategoryFilter((prev) => (prev === cat.key ? "all" : cat.key))
                    }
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

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
              <div className="relative lg:col-span-4">
                <Label htmlFor="cal-search" className="mb-1.5 block">
                  Search
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="cal-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Tasks, leads, shoots, visits, bookings, staff..."
                    className="pl-9"
                  />
                </div>
              </div>

              <div className="lg:col-span-3">
                <SimpleSelect
                  id="cal-assignee"
                  label="Team member"
                  value={selectedAssignee}
                  onChange={setSelectedAssignee}
                  options={assigneeOptions}
                />
              </div>

              <div className="lg:col-span-3">
                <SimpleSelect
                  id="cal-source"
                  label="Module"
                  value={sourceFilter}
                  onChange={(v) => setSourceFilter(v as CalendarSourceType | "all")}
                  options={[
                    { value: "all", label: `All modules (${preSourceItems.length})` },
                    ...sourceSummary.map((s) => ({
                      value: s.type,
                      label: `${s.label} (${s.count})`,
                    })),
                  ]}
                />
              </div>

              <div className="lg:col-span-2">
                <SimpleSelect
                  id="cal-pri"
                  label="Priority"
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

              {branches.length > 0 && (
                <div className="lg:col-span-3">
                  <SimpleSelect
                    id="cal-branch"
                    label="Branch"
                    value={branchFilter}
                    onChange={setBranchFilter}
                    options={[
                      { value: "all", label: "All branches" },
                      ...branches.map((b) => ({ value: b.id, label: b.name })),
                    ]}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 lg:col-span-9">
                <Button
                  type="button"
                  size="sm"
                  disabled={!resolvedMyStaffId}
                  variant={onlyMine ? "default" : "outline"}
                  onClick={toggleMineFilter}
                >
                  Mine only
                </Button>
                {hasActiveFilters && (
                  <Button type="button" size="sm" variant="ghost" onClick={clearAllFilters}>
                    Clear filters
                  </Button>
                )}
              </div>
            </div>

            <div className="border-t border-border pt-3">{renderViewSwitcher(false)}</div>

            {effectiveViewMode === "team" ? (
              renderTeamWorkloadView()
            ) : effectiveViewMode === "timeline" ? (
              renderDayTimelineView(false)
            ) : effectiveViewMode === "week" ? (
              renderWeekView(false)
            ) : effectiveViewMode === "month" ? (
              <>
                {renderMonthGridView(false)}
                {!selectedDay &&
                  renderAgendaBuckets(
                    "Click any date in the month grid above to inspect or schedule tasks on that day.",
                  )}
              </>
            ) : effectiveViewMode === "categories" ? (
              filteredItems.length === 0 ? (
                renderAgendaBuckets(
                  "Upcoming tasks, assigned leads, tickets, invoices, orders, bookings, shifts, and business-specific schedules will appear here automatically.",
                )
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {groupedByCategory.map((group) => (
                    <div
                      key={group.key}
                      className="space-y-2 rounded-xl border border-border bg-muted/20 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold">{group.label}</h3>
                        <Badge variant="outline">{group.items.length}</Badge>
                      </div>
                      <div className="space-y-2">{group.items.map(renderItemRow)}</div>
                    </div>
                  ))}
                </div>
              )
            ) : (
              renderAgendaBuckets(
                "Upcoming tasks, assigned leads, tickets, invoices, orders, bookings, shifts, and business-specific schedules will appear here automatically.",
              )
            )}
          </div>
        )}
      </SectionCard>
      {renderDetailDialog()}
      {renderQuickTaskDialog()}
    </div>
  );
}

export function RoleCalendarModuleView({
  businessId,
  perms,
  timezone,
  myStaffId,
  isStaffPortal,
  onNavigate,
}: {
  businessId: string;
  perms: PermissionSet;
  timezone?: string | undefined;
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
        timezone={timezone}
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
          timezone={timezone}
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
