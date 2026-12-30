import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, Bell, CalendarDays, CheckCircle2, Clock, Coffee, Flame, Loader2, LogIn, LogOut, MapPin, Nfc, QrCode, RefreshCw, Shield, ShieldCheck } from "lucide-react";
import { ScanDialog } from "@/components/loyalty/StampCards";
import { attendanceCodeFrom, scanMessage } from "@/lib/attendance-qr";
import {
  calculatePunctualityStreak,
  calculateShiftTimerSummary,
  DEFAULT_ATTENDANCE_POLICY,
} from "@/lib/attendance-policy";
import { haversineMeters } from "@/lib/footfall-rules";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { StaffTab } from "@/components/people/StaffTab";
import { AttendanceTab } from "@/components/people/AttendanceTab";
import { LeaveTab } from "@/components/people/LeaveTab";
import { ShiftsTab } from "@/components/people/ShiftsTab";
import {
  getMyAttendanceScanContext,
  recordPremisesAttendance,
  recordPremisesBreak,
} from "@/lib/attendance-premises.functions";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { BrowserPermissionsCard } from "@/components/shared/BrowserPermissionsCard";
import { errorText } from "@/components/people/usePeopleRefs";
import { PipelineTab } from "@/components/crm/PipelineTab";
import { CustomersTab } from "@/components/crm/CustomersTab";
import { QuotationsTab } from "@/components/crm/QuotationsTab";
import { CrmDashboardTab } from "@/components/crm/CrmDashboardTab";
import { SalesReportsTab } from "@/components/crm/SalesReportsTab";
import { crmAccess, hasCrm } from "@/components/crm/useCrmRefs";
import { AppreciationTab } from "@/components/appreciation/AppreciationTab";
import { AppreciationQrTab } from "@/components/appreciation/AppreciationQrTab";
import { AwardsTab } from "@/components/appreciation/AwardsTab";
import { MyAppreciation } from "@/components/appreciation/MyAppreciation";
import { StaffPerformanceTab } from "@/components/people/StaffPerformanceTab";
import { TasksTab } from "@/components/people/TasksTab";
import { MyPayslipsTab, PayrollTab } from "@/components/people/PayrollTab";
import { HrDocumentsTab, MyDocumentsTab } from "@/components/people/HrDocumentsTab";
import { AnnouncementsTab } from "@/components/people/AnnouncementsTab";
import { MODULES, MODULE_IDS, ModuleView, canSeeModule } from "@/components/ops/registry";
import { LiveOpsDeskBanner } from "@/components/ops/LiveOpsDeskBanner";
import { AssignedWorkPanel } from "@/components/ops/AssignedWorkPanel";
import { RoleCalendarPanel } from "@/components/ops/RoleCalendarPanel";
import { hasStaffAssignedLeads } from "@/lib/crm-leads.functions";
import { getStaffAssignedWork } from "@/lib/ops-suite.functions";
import { getGoogleStatus } from "@/lib/google-reviews.functions";
import { supabase } from "@/integrations/supabase/client";
import { useWorkplaces } from "@/hooks/use-workplaces";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { useLiveAppSync, useLiveSyncStatus } from "@/hooks/use-live-sync";
import { emitLiveSync } from "@/lib/live-sync";
import { hasAnyAdminAccess } from "@/lib/platform-admin";
import {
  can,
  canAny,
  clockIn,
  flagLabel,
  LEAVE_TYPES,
  leaveDays,
  localDateIn,
  monthBounds,
  monthSummary,
  WEEKDAYS,
  workedHours,
  type PermissionSet,
} from "@/lib/people-rules";
import { cn } from "@/lib/utils";
import { manageGroupIcon, workTabIcon } from "@/lib/nav-icons";
import { WorkspaceHubBar } from "@/components/manage/WorkspaceHubBar";
import {
  groupWorkTabs,
  resolveOwnerSubTabDisplay,
  resolveWorkHubForView,
} from "@/lib/workspace-hubs";
import { useModuleAccess } from "@/hooks/use-module-access";
import { sectionHidden } from "@/lib/module-catalog";
import { getBusinessCapabilities } from "@/lib/industry-capabilities.functions";
import { isModuleAllowedForIndustry } from "@/lib/industry-capabilities";
import {
  isContextualModuleAllowed,
  type BusinessFeatureContext,
} from "@/lib/feature-registry";

const VIEWS = [
  "me",
  "calendars",
  "my_tasks",
  "payslips",
  "payroll",
  "my_documents",
  "hr_documents",
  "news",
  "team_tasks",
  "team_news",
  "performance",
  "team_performance",
  "appreciation",
  "staff",
  "attendance",
  "leave",
  "shifts",
  "crm",
  "leads",
  "customers",
  "quotes",
  "reports",
  "team_appreciation",
  "employee_qr",
  "awards",
] as const;
type View = (typeof VIEWS)[number] | (string & {});

export const Route = createFileRoute("/_authenticated/work/$staffId")({
  staticData: { sitemap: false },
  validateSearch: z.object({
    view: z
      .string()
      .max(40)
      .refine((v) => (VIEWS as readonly string[]).includes(v) || MODULE_IDS.has(v))
      .optional()
      .catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: "My workplace — ReviewGeniePro" },
      {
        name: "description",
        content: "Check in and out, see your attendance and shift, and request leave.",
      },
      { property: "og:title", content: "My workplace — ReviewGeniePro" },
      {
        property: "og:description",
        content: "Check in and out, see your attendance and shift, and request leave.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WorkPage,
});

/** Team views on this page → the dashboard section they belong to in Modules & Features. */
const WORK_VIEW_KEY: Record<string, string> = {
  attendance: "attendance",
  leave: "leave",
  staff: "staff",
  team_tasks: "tasks",
  team_news: "announcements",
  team_performance: "performance",
  shifts: "shifts",
  payroll: "payroll",
  hr_documents: "hr_documents",
  crm: "crm",
  leads: "leads",
  customers: "customers",
  quotes: "quotes",
  reports: "sales_reports",
  team_appreciation: "appreciation",
  employee_qr: "appreciation_qr",
  awards: "awards",
};

function WorkPage() {
  const { staffId } = Route.useParams();
  const { view = "me" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = useSession();
  const {
    data: places = [],
    isLoading,
    error: placesError,
    refetch: refetchPlaces,
  } = useWorkplaces();
  const w = places.find((p) => p.staff_id === staffId);
  useLiveAppSync({ businessId: w?.business_id ?? null, userId: user?.id ?? null });
  const liveSync = useLiveSyncStatus();
  const moduleAccess = useModuleAccess(w?.business_id);
  const loadCapsFn = useServerFn(getBusinessCapabilities);
  const capsQ = useQuery({
    queryKey: ["business-capabilities", w?.business_id],
    enabled: Boolean(w?.business_id),
    retry: false,
    queryFn: () => loadCapsFn({ data: { businessId: w!.business_id } }),
  });
  const capAllowed = (id: string) =>
    !capsQ.data ||
    isModuleAllowedForIndustry(
      id,
      capsQ.data.businessType,
      capsQ.data.overrides,
      capsQ.data.defaults,
    );
  const googleStatusFn = useServerFn(getGoogleStatus);
  const canSeo = Boolean(
    w && canAny({ all: false, perms: w.permissions ?? [] }, ["seo.view", "seo.manage"]),
  );
  const googleQ = useQuery({
    queryKey: ["google-status", w?.business_id],
    enabled: Boolean(w?.business_id) && canSeo,
    retry: false,
    queryFn: () => googleStatusFn({ data: { businessId: w!.business_id } }),
  });
  const hasAssignedLeadsFn = useServerFn(hasStaffAssignedLeads);
  const assignedLeadsQ = useQuery({
    queryKey: ["work-assigned-leads-count", w?.business_id],
    enabled: Boolean(w?.business_id),
    retry: false,
    queryFn: () => hasAssignedLeadsFn({ data: { businessId: w!.business_id } }),
  });
  const assignedCount = assignedLeadsQ.data?.assignedCount ?? 0;
  const assignedWorkFn = useServerFn(getStaffAssignedWork);
  const assignedWorkQ = useQuery({
    queryKey: ["staff-assigned-work", w?.business_id],
    enabled: Boolean(w?.business_id),
    retry: false,
    queryFn: () => assignedWorkFn({ data: { businessId: w!.business_id } }),
  });
  const assignedSummary = assignedWorkQ.data?.summary;

  if (isLoading)
    return (
      <Shell>
        <div className="glass h-40 animate-pulse rounded-2xl" />
      </Shell>
    );
  if (placesError)
    return (
      <Shell>
        <div className="glass space-y-3 rounded-2xl p-8 text-center">
          <h1 className="text-xl font-semibold">Couldn't load your workplace</h1>
          <p className="text-sm text-destructive">{errorText(placesError)}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetchPlaces()}>
            Retry
          </Button>
        </div>
      </Shell>
    );
  if (!w)
    return (
      <Shell>
        <div className="glass rounded-2xl p-8 text-center">
          <h1 className="text-xl font-semibold">You don't have access to this workplace</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your access may have been removed. Ask your manager.
          </p>
        </div>
      </Shell>
    );

  const perms: PermissionSet = { all: false, perms: w.permissions };
  const branchId = w.role_scope === "branch" ? w.branch_id : null;
  const crm = crmAccess(perms);
  const coreTabs: { id: View; label: string; show: boolean }[] = [
    { id: "me", label: "Me", show: true },
    { id: "calendars", label: "Calendar & tasks", show: true },
    { id: "my_tasks", label: "My tasks", show: true },
    { id: "news", label: "Announcements", show: true },
    { id: "performance", label: "My performance", show: true },
    { id: "appreciation", label: "My appreciation", show: true },
    { id: "payslips", label: "My payslips", show: true },
    { id: "my_documents", label: "My documents", show: true },
    {
      id: "attendance",
      label: "Team attendance",
      show: canAny(perms, ["attendance.view", "attendance.approve", "attendance.terminals"]),
    },
    { id: "leave", label: "Team leave", show: can(perms, "leave.approve") },
    { id: "staff", label: "Staff", show: canAny(perms, ["staff.view", "staff.manage"]) },
    { id: "team_tasks", label: "Team tasks", show: can(perms, "tasks.manage") },
    { id: "team_news", label: "Post announcements", show: can(perms, "announcements.manage") },
    {
      id: "team_performance",
      label: "Team performance",
      show: canAny(perms, [
        "staff.view",
        "staff.manage",
        "appreciation.view",
        "appreciation.manage",
      ]),
    },
    { id: "shifts", label: "Shifts", show: can(perms, "shifts.manage") },
    { id: "payroll", label: "Payroll", show: can(perms, "payroll.manage") },
    { id: "hr_documents", label: "HR documents", show: can(perms, "documents.manage") },
    { id: "crm", label: "Sales dashboard", show: hasCrm(perms) && (crm.own || crm.seeAll) },
    {
      id: "leads",
      label:
        assignedCount > 0 && !crm.own && !crm.seeAll
          ? `My assigned leads (${assignedCount})`
          : "Leads",
      show: crm.own || crm.seeAll || assignedCount > 0,
    },
    { id: "customers", label: "Customers", show: crm.own || crm.seeAll },
    {
      id: "quotes",
      label: "Quotations",
      show: crm.own || crm.seeAll || (assignedSummary?.quotesCount ?? 0) > 0,
    },
    { id: "reports", label: "Sales reports", show: crm.reports },
    {
      id: "team_appreciation",
      label: "Team appreciation",
      show: canAny(perms, ["appreciation.view", "appreciation.manage"]),
    },
    {
      id: "employee_qr",
      label: "Employee QR codes",
      show: canAny(perms, ["appreciation.manage", "staff.manage"]),
    },
    {
      id: "awards",
      label: "Awards",
      show: canAny(perms, ["appreciation.view", "appreciation.manage"]),
    },
  ];
  const moduleTabs: { id: View; label: string; show: boolean }[] = MODULES.filter(
    (m) => m.id !== "calendars" && (m.id !== "reports" || !crm.reports),
  ).map((m) => {
    const hasAssignedModuleWork =
      (m.id === "projects" && (assignedSummary?.projectsCount ?? 0) > 0) ||
      (m.id === "customisation_engine" && (assignedSummary?.projectsCount ?? 0) > 0) ||
      (m.id === "shoots" && (assignedSummary?.shootsCount ?? 0) > 0) ||
      (m.id === "service_jobs" && (assignedSummary?.customWorkCount ?? 0) > 0) ||
      (m.id === "workflows" && (assignedSummary?.workflowsCount ?? 0) > 0);
    return {
      id: m.id as View,
      label:
        m.everyone && !(m.view ?? []).some((p) => can(perms, p as never))
          ? `My ${m.label.toLowerCase()}`
          : m.label,
      show: canSeeModule(m, perms) || hasAssignedModuleWork,
    };
  });
  const tabs = [...coreTabs, ...moduleTabs];
  // Team views follow the business's Modules & Features settings; personal views (my tasks, payslips…) always stay.
  const workFeatureCtx: BusinessFeatureContext | undefined = capsQ.data
    ? {
        businessType: capsQ.data.businessType,
        industryCategory: capsQ.data.industryCategory,
        operatingStructures: capsQ.data.operatingStructures,
        toolOverrides: capsQ.data.toolOverrides,
        capabilityOverrides: capsQ.data.overrides,
        industryCapabilityDefaults: capsQ.data.defaults,
        moduleAccess,
      }
    : undefined;
  const coreIdSet = new Set(coreTabs.map((c) => c.id));
  const visible = tabs
    .filter((t, i) => {
      if (t.id === "google_profile" && !googleQ.data?.configured) return false;
      const isModule = i >= coreTabs.length;
      if (isModule && !capAllowed(t.id)) return false;
      if (isModule && workFeatureCtx && !isContextualModuleAllowed(t.id, workFeatureCtx)) {
        return false;
      }
      return (
        t.show &&
        !sectionHidden(
          isModule ? t.id : (WORK_VIEW_KEY[t.id] ?? ""),
          moduleAccess,
        )
      );
    })
    .map((t) => {
      if (!workFeatureCtx || coreIdSet.has(t.id)) return t;
      return {
        ...t,
        label: resolveOwnerSubTabDisplay(t.id, workFeatureCtx).label,
      };
    });
  const current = visible.some((t) => t.id === view) ? view : "me";
  const groupedHubs = groupWorkTabs(visible, workFeatureCtx);
  const activeWorkHubId = resolveWorkHubForView(current).id;
  const activeWorkHub = groupedHubs.find((h) => h.id === activeWorkHubId) ?? groupedHubs[0];

  return (
    <Shell>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            {w.business_name}
            {w.branch_name ? ` · ${w.branch_name}` : ""}
          </p>
          <h1 className="text-3xl font-bold">Hi, {w.full_name.split(" ")[0]}</h1>
          <p className="text-muted-foreground">
            {[w.job_title, w.role_name].filter(Boolean).join(" · ") || "Team member"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => emitLiveSync({ businessId: w.business_id, userId: user?.id, domains: ["all"] })}
            title={
              liveSync.lastSyncedAt
                ? `Last synced ${new Date(liveSync.lastSyncedAt).toLocaleTimeString()} — click to sync now`
                : "Live sync active — click to sync now"
            }
            className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-border bg-surface-alt px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                !liveSync.online
                  ? "bg-warning"
                  : liveSync.realtimeConnected
                    ? "bg-success"
                    : "bg-primary",
              )}
            />
            <span>{liveSync.online ? "Live synced" : "Offline"}</span>
            <RefreshCw className="size-3 text-muted-foreground" aria-hidden />
          </button>
          {current !== "calendars" && visible.some((t) => t.id === "calendars") && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-8 text-xs"
              onClick={() => void navigate({ search: { view: "calendars" }, replace: true, resetScroll: false })}
            >
              <CalendarDays className="size-3.5" /> Calendar
            </Button>
          )}
          <Button asChild variant="outline" size="sm" className="min-h-8 text-xs">
            <Link to="/account" hash="permissions">
              <Bell className="size-3.5" /> Device alerts
            </Link>
          </Button>
        </div>
      </div>
      {groupedHubs.length > 1 && (
        <div
          className="mb-3 flex flex-wrap gap-1.5"
          role="tablist"
          aria-label="Workspace categories"
        >
          {groupedHubs.map((hub) => {
            const selected = hub.id === activeWorkHub?.id;
            const repIcon = workTabIcon(hub.items[0]?.id ?? "me", workFeatureCtx);
            const RepIcon = repIcon ?? manageGroupIcon(hub.label, workFeatureCtx);
            return (
              <Button
                key={hub.id}
                type="button"
                role="tab"
                aria-selected={selected}
                size="sm"
                variant={selected ? "hero" : "outline"}
                onClick={() => {
                  const target = hub.items.some((i) => i.id === current)
                    ? current
                    : (hub.items[0]?.id ?? "me");
                  void navigate({ search: { view: target }, replace: true, resetScroll: false });
                }}
                className="gap-1.5 text-left"
              >
                <RepIcon className="size-3.5 shrink-0 opacity-85" aria-hidden />
                <span>{hub.label}</span>
                <Badge
                  variant="secondary"
                  className="ml-0.5 h-4 px-1.5 text-[10px] tabular-nums"
                >
                  {hub.items.length}
                </Badge>
              </Button>
            );
          })}
        </div>
      )}
      {activeWorkHub && activeWorkHub.items.length > 1 && (
        <WorkspaceHubBar
          items={activeWorkHub.items.map((t) => ({ id: t.id, label: t.label }))}
          activeId={current}
          iconMode="work"
          iconCtx={workFeatureCtx}
          onSelect={(id) => {
            void navigate({ search: { view: id }, replace: true, resetScroll: false });
          }}
        />
      )}
      {current === "me" && (
        <div className="space-y-6">
          <LiveOpsDeskBanner
            businessId={w.business_id}
            allowed={(target) => visible.some((t) => t.id === target)}
            onJump={(target) => {
              if (visible.some((t) => t.id === target)) {
                void navigate({ search: { view: target }, replace: true, resetScroll: false });
              }
            }}
          />
          <AssignedWorkPanel
            businessId={w.business_id}
            mode="staff"
            myStaffId={w.staff_id}
            allowed={(target) => visible.some((t) => t.id === target)}
            onNavigate={(target) => {
              if (visible.some((t) => t.id === target)) {
                void navigate({ search: { view: target }, replace: true, resetScroll: false });
              }
            }}
          />
          <RoleCalendarPanel
            businessId={w.business_id}
            perms={perms}
            timezone={w.timezone}
            myStaffId={w.staff_id}
            compact
            isStaffPortal
            onNavigate={(v) => navigate({ search: { view: v }, replace: true, resetScroll: false })}
          />
          <MyDay
            staffId={staffId}
            businessId={w.business_id}
            timezone={w.timezone}
            shift={
              w.shift_name ? { name: w.shift_name, start: w.shift_start, end: w.shift_end } : null
            }
          />
        </div>
      )}
      {current === "attendance" && (
        <AttendanceTab
          businessId={w.business_id}
          perms={perms}
          timezone={w.timezone}
          terminalBranchId={branchId}
        />
      )}
      {current === "leave" && <LeaveTab businessId={w.business_id} perms={perms} />}
      {current === "staff" && (
        <StaffTab businessId={w.business_id} perms={perms} myBranchId={branchId} />
      )}
      {current === "crm" && (
        <CrmDashboardTab
          key={w.business_id}
          businessId={w.business_id}
          perms={perms}
          myStaffId={w.staff_id}
          onGo={(t) => navigate({ search: { view: t }, replace: true, resetScroll: false })}
        />
      )}
      {current === "leads" && <PipelineTab key={w.business_id} businessId={w.business_id} perms={perms} />}
      {current === "customers" && <CustomersTab key={w.business_id} businessId={w.business_id} perms={perms} />}
      {current === "quotes" && <QuotationsTab key={w.business_id} businessId={w.business_id} perms={perms} />}
      {current === "reports" && crm.reports && (
        <SalesReportsTab
          key={w.business_id}
          businessId={w.business_id}
          perms={perms}
          myStaffId={w.staff_id}
        />
      )}
      {current === "calendars" && (
        <RoleCalendarPanel
          businessId={w.business_id}
          perms={perms}
          timezone={w.timezone}
          myStaffId={w.staff_id}
          isStaffPortal
          onNavigate={(v) => navigate({ search: { view: v }, replace: true, resetScroll: false })}
        />
      )}
      {current === "my_tasks" && (
        <TasksTab
          businessId={w.business_id}
          perms={perms}
          timezone={w.timezone}
          myStaffId={staffId}
          myName={w.full_name}
          onOpenCalendar={() =>
            void navigate({ search: { view: "calendars" }, replace: true, resetScroll: false })
          }
        />
      )}
      {current === "team_tasks" && (
        <TasksTab
          businessId={w.business_id}
          perms={perms}
          timezone={w.timezone}
          myName={w.full_name}
          onOpenCalendar={() =>
            void navigate({ search: { view: "calendars" }, replace: true, resetScroll: false })
          }
        />
      )}
      {current === "news" && (
        <AnnouncementsTab businessId={w.business_id} perms={perms} myStaffId={staffId} />
      )}
      {current === "team_news" && <AnnouncementsTab businessId={w.business_id} perms={perms} />}
      {current === "performance" && (
        <StaffPerformanceTab
          businessId={w.business_id}
          timezone={w.timezone}
          onlyStaffId={staffId}
        />
      )}
      {current === "team_performance" && (
        <StaffPerformanceTab businessId={w.business_id} timezone={w.timezone} />
      )}
      {current === "appreciation" && (
        <MyAppreciation staffId={staffId} businessId={w.business_id} timezone={w.timezone} />
      )}
      {current === "team_appreciation" && (
        <AppreciationTab businessId={w.business_id} perms={perms} timezone={w.timezone} />
      )}
      {current === "employee_qr" && <AppreciationQrTab businessId={w.business_id} perms={perms} />}
      {current === "awards" && (
        <AwardsTab businessId={w.business_id} perms={perms} timezone={w.timezone} />
      )}
      {current === "payslips" && <MyPayslipsTab staffId={staffId} businessName={w.business_name} />}
      {current === "payroll" && <PayrollTab businessId={w.business_id} />}
      {current === "my_documents" && <MyDocumentsTab staffId={staffId} />}
      {current === "hr_documents" && <HrDocumentsTab businessId={w.business_id} />}
      {current === "shifts" && (
        <ShiftsTab
          businessId={w.business_id}
          perms={perms}
          timezone={w.timezone}
          myBranchId={branchId}
        />
      )}
      {current !== "calendars" &&
        (current !== "reports" || !crm.reports) &&
        MODULE_IDS.has(current) &&
        (current !== "google_profile" || Boolean(googleQ.data?.configured)) &&
        capAllowed(current) &&
        !sectionHidden(current, moduleAccess) && (
          <ModuleView
            id={current}
            businessId={w.business_id}
            perms={perms}
            timezone={w.timezone}
            myStaffId={staffId}
            onNavigate={(next) => {
              if (visible.some((t) => t.id === next)) {
                void navigate({ search: { view: next }, replace: true, resetScroll: false });
              }
            }}
          />
        )}
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const showAdmin = !!access && hasAnyAdminAccess(access);
  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-5xl pt-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link to="/work">
              <ArrowLeft /> My work
            </Link>
          </Button>
          {showAdmin && (
            <Button asChild variant="outline" size="sm">
              <Link to="/admin">
                <Shield className="size-3.5" /> Back to Admin Control Tower
              </Link>
            </Button>
          )}
        </div>
        {children}
      </main>
    </div>
  );
}

function MyDay({
  staffId,
  businessId,
  timezone,
  shift,
}: {
  staffId: string;
  businessId: string;
  timezone: string;
  shift: { name: string; start: string; end: string } | null;
}) {
  const qc = useQueryClient();
  const today = localDateIn(timezone);
  const month = today.slice(0, 7);
  const { first, last } = monthBounds(month);
  const key = ["my-day", staffId, month];
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [records, leaves, corrections, me] = await Promise.all([
        supabase
          .from("attendance_records")
          .select("*")
          .eq("staff_id", staffId)
          .gte("work_date", first)
          .lte("work_date", last)
          .order("work_date", { ascending: false }),
        supabase
          .from("leave_requests")
          .select("*")
          .eq("staff_id", staffId)
          .order("start_date", { ascending: false })
          .limit(50),
        supabase
          .from("attendance_corrections")
          .select("*")
          .eq("staff_id", staffId)
          .order("created_at", { ascending: false })
          .limit(20),
        supabase.from("staff_members").select("shift_id").eq("id", staffId).maybeSingle(),
      ]);
      if (records.error) throw records.error;
      if (leaves.error) throw leaves.error;
      if (corrections.error) throw corrections.error;
      if (me.error) throw me.error;
      const sh = me.data?.shift_id
        ? await supabase
            .from("shifts")
            .select("weekdays, grace_minutes")
            .eq("id", me.data.shift_id)
            .maybeSingle()
        : null;
      if (sh?.error) throw sh.error;
      return {
        records: records.data ?? [],
        leaves: leaves.data ?? [],
        corrections: corrections.data ?? [],
        weekdays: sh?.data?.weekdays ?? [],
        grace: sh?.data?.grace_minutes ?? 0,
      };
    },
  });
  const [busy, setBusy] = useState(false);
  const [verifiedGps, setVerifiedGps] = useState<CapturedGps | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const recordAttendanceFn = useServerFn(recordPremisesAttendance);
  const scanCtxFn = useServerFn(getMyAttendanceScanContext);
  const recordBreakFn = useServerFn(recordPremisesBreak);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [fixDate, setFixDate] = useState<string | null>(null);

  const scanCtxQ = useQuery({
    queryKey: ["my-attendance-ctx", staffId],
    queryFn: () => scanCtxFn({ data: { staffId } }),
    refetchInterval: 30_000,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["my-day", staffId] });
    qc.invalidateQueries({ queryKey: ["my-attendance-ctx", staffId] });
    qc.invalidateQueries({ queryKey: ["attendance", businessId] });
    emitLiveSync({ businessId, domains: ["tasks", "ops"] });
  };

  async function punch(kind: "in" | "out") {
    setBusy(true);
    try {
      let gps: CapturedGps;
      try {
        gps = await captureDeviceGps({ enableHighAccuracy: true, timeoutMs: 12_000, maximumAgeMs: 0 });
        setVerifiedGps(gps);
      } catch (gpsErr) {
        toast.error(
          gpsErr instanceof Error
            ? gpsErr.message
            : "Location (GPS) is required to check in or out. Enable GPS and try again.",
        );
        return;
      }
      const rec = await recordAttendanceFn({
        data: {
          staffId,
          action: kind,
          mode: "punch",
          coords: gps,
        },
      });
      const flags = rec.flags ?? [];
      if (flags.length) toast.info(`Saved. Marked for review: ${flags.map(flagLabel).join(", ")}`);
      else
        toast.success(
          `${kind === "in" ? "Checked in" : "Checked out"} (${rec.distanceMeters}m from premises)`,
        );
      refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const [scanFor, setScanFor] = useState<"in" | "out" | null>(null);
  async function scanned(kind: "in" | "out", raw: string) {
    setScanFor(null);
    const code = attendanceCodeFrom(raw);
    if (!code) {
      toast.error(scanMessage("invalid"));
      return;
    }
    setBusy(true);
    try {
      let gps: CapturedGps;
      try {
        gps = await captureDeviceGps({ enableHighAccuracy: true, timeoutMs: 12_000, maximumAgeMs: 0 });
        setVerifiedGps(gps);
      } catch (gpsErr) {
        toast.error(
          gpsErr instanceof Error
            ? gpsErr.message
            : "Location (GPS) is required to scan attendance QR. Enable GPS and try again.",
        );
        return;
      }
      const r = await recordAttendanceFn({
        data: {
          staffId,
          action: kind,
          mode: "qr",
          qrToken: code,
          coords: gps,
        },
      });
      if (!r.ok) {
        const reason = "reason" in r ? (r.reason ?? "") : "";
        toast.error(scanMessage(reason));
        if (reason === "already_in" || reason === "already_out") refresh();
        return;
      }
      const loc = "location" in r ? r.location : null;
      const where = loc ? ` at ${loc}` : "";
      if (r.flags?.length)
        toast.info(
          `${kind === "in" ? "Checked in" : "Checked out"}${where}. Marked for review: ${r.flags.map(flagLabel).join(", ")}`,
        );
      else
        toast.success(
          `${kind === "in" ? "Checked in" : "Checked out"}${where} (${r.distanceMeters}m from premises)`,
        );
      refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function tapNfc(kind: "in" | "out") {
    const NdefCtor = (
      window as unknown as {
        NDEFReader?: new () => {
          scan: (opts?: { signal?: AbortSignal }) => Promise<void>;
          addEventListener: (
            type: "reading" | "readingerror",
            listener: (ev: { serialNumber?: string; message?: { records?: { data?: DataView }[] } }) => void,
            opts?: { once?: boolean },
          ) => void;
        };
      }
    ).NDEFReader;
    if (!NdefCtor) {
      toast.error("Web NFC is not supported on this browser/device. Use Scan Attendance QR instead.");
      return;
    }
    setBusy(true);
    try {
      const reader = new NdefCtor();
      const ctrl = new AbortController();
      const timeout = window.setTimeout(() => ctrl.abort(), 15_000);
      toast.info("Hold your phone near the workplace NFC tag now…");
      const tagData = await new Promise<{ uid: string; secret: string }>((resolve, reject) => {
        reader.addEventListener(
          "reading",
          (ev) => {
            window.clearTimeout(timeout);
            const uid = (ev.serialNumber ?? "").trim().toUpperCase();
            let secret = "";
            try {
              const first = ev.message?.records?.[0]?.data;
              if (first) secret = new TextDecoder().decode(first).trim();
            } catch {
              secret = "";
            }
            ctrl.abort();
            resolve({ uid, secret });
          },
          { once: true },
        );
        reader.addEventListener(
          "readingerror",
          () => {
            window.clearTimeout(timeout);
            ctrl.abort();
            reject(new Error("Could not read NFC tag. Hold phone steady against the tag."));
          },
          { once: true },
        );
        void reader.scan({ signal: ctrl.signal }).catch((e) => {
          window.clearTimeout(timeout);
          reject(e);
        });
      });
      const gps = await captureDeviceGps({ enableHighAccuracy: true, timeoutMs: 12_000, maximumAgeMs: 0 });
      setVerifiedGps(gps);
      const res = await recordAttendanceFn({
        data: {
          staffId,
          action: kind,
          mode: "nfc",
          nfcTagUid: tagData.uid || undefined,
          nfcTagSecret: tagData.secret || undefined,
          coords: gps,
        },
      });
      if (!res.ok) {
        const reason = "reason" in res ? (res.reason ?? "") : "";
        toast.error(scanMessage(reason));
        refresh();
        return;
      }
      const where = "location" in res && res.location ? ` (${res.location})` : "";
      toast.success(
        `${kind === "in" ? "Checked in" : "Checked out"} via NFC${where} · ${res.distanceMeters}m from premises`,
      );
      refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleBreak(action: "start" | "end") {
    setBusy(true);
    try {
      const gps = await captureDeviceGps({ enableHighAccuracy: true, timeoutMs: 12_000, maximumAgeMs: 0 });
      setVerifiedGps(gps);
      const res = await recordBreakFn({
        data: { staffId, action, coords: gps },
      });
      toast.success(
        action === "start"
          ? `Break started (${res.distanceMeters}m from premises)`
          : `Break ended (${res.distanceMeters}m from premises)`,
      );
      refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancelLeave(id: string) {
    if (!confirm("Cancel this leave request?")) return;
    const { error } = await supabase.rpc("cancel_leave", { _id: id });
    if (error) toast.error(errorText(error));
    else {
      toast.success("Cancelled");
      refresh();
    }
  }

  const recordsList = useMemo(() => data?.records ?? [], [data?.records]);
  const todayRec = recordsList.find((r) => r.work_date === today);
  const scanCtx = scanCtxQ.data;
  const policy = scanCtx?.policy ?? DEFAULT_ATTENDANCE_POLICY;
  const isCheckedInActive = Boolean(todayRec?.check_in_at && !todayRec.check_out_at);

  useEffect(() => {
    if (!isCheckedInActive) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isCheckedInActive]);

  const shiftTimer = useMemo(
    () =>
      calculateShiftTimerSummary({
        checkInAt: todayRec?.check_in_at ?? null,
        checkOutAt: todayRec?.check_out_at ?? null,
        breaks: scanCtx?.breaks ?? [],
        nowMs: nowTick,
      }),
    [todayRec?.check_in_at, todayRec?.check_out_at, scanCtx?.breaks, nowTick],
  );
  const streak = useMemo(
    () => calculatePunctualityStreak(recordsList, today),
    [recordsList, today],
  );

  if (isLoading) return <div className="glass h-40 animate-pulse rounded-2xl" />;
  if (error || !data)
    return (
      <SectionCard title="Today" description={`${today} · ${timezone}`}>
        <div className="space-y-2 text-sm text-destructive">
          <p>{error ? errorText(error) : "Couldn't load your attendance."}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      </SectionCard>
    );
  const sum = monthSummary([staffId], data.records, data.leaves, month)[staffId]!;
  const pendingFix = new Set(
    data.corrections.filter((c) => c.status === "pending").map((c) => c.work_date),
  );

  const liveDistanceMeters =
    verifiedGps &&
    scanCtx?.premisesLat != null &&
    scanCtx?.premisesLng != null
      ? Math.round(
          haversineMeters(
            scanCtx.premisesLat,
            scanCtx.premisesLng,
            verifiedGps.lat,
            verifiedGps.lng,
          ),
        )
      : null;
  const withinPremises =
    liveDistanceMeters != null && scanCtx
      ? liveDistanceMeters <= scanCtx.radiusMeters
      : null;
  const supportsWebNfc =
    typeof window !== "undefined" &&
    "NDEFReader" in (window as unknown as Record<string, unknown>);
  const showNfcButton = Boolean(policy.allowNfcScan && scanCtx?.hasNfcTags && supportsWebNfc);

  return (
    <div className="space-y-6">
      <SectionCard
        title="Today"
        description={`${today} · ${timezone}`}
        actions={
          streak > 0 ? (
            <Badge variant="success" className="gap-1">
              <Flame className="size-3.5" /> {streak} day streak
            </Badge>
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2">
              <Clock className="size-4 text-primary" />
              {shift
                ? `${shift.name}: ${shift.start.slice(0, 5)}–${shift.end.slice(0, 5)}${data.weekdays.length ? ` (${data.weekdays.map((d) => WEEKDAYS[d]).join(", ")})` : ""}`
                : "No shift assigned"}
            </p>
            <p>
              {todayRec ? (
                <>
                  Checked in at <strong>{clockIn(timezone, todayRec.check_in_at)}</strong>
                  {todayRec.in_distance_m != null && (
                    <span className="text-xs text-muted-foreground"> ({todayRec.in_distance_m}m)</span>
                  )}
                  {todayRec.check_out_at && (
                    <>
                      {" "}
                      · out at <strong>{clockIn(timezone, todayRec.check_out_at)}</strong>
                      {todayRec.out_distance_m != null && (
                        <span className="text-xs text-muted-foreground"> ({todayRec.out_distance_m}m)</span>
                      )}
                    </>
                  )}
                </>
              ) : (
                "Not checked in yet"
              )}
            </p>

            {todayRec && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="rounded-xl border border-border bg-surface-alt/60 px-3 py-1.5 text-xs">
                  <span className="text-muted-foreground">
                    {todayRec.check_out_at ? "Net shift:" : "Live shift timer:"}{" "}
                  </span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {shiftTimer.formattedNet}
                  </span>
                  {shiftTimer.breakMinutes > 0 && (
                    <span className="ml-2 text-muted-foreground">
                      (Break: {shiftTimer.breakMinutes}m)
                    </span>
                  )}
                </div>
                {todayRec.in_terminal_id && (
                  <Badge variant="success" className="gap-1 text-xs">
                    <ShieldCheck className="size-3" /> In: QR verified
                  </Badge>
                )}
                {todayRec.out_terminal_id && (
                  <Badge variant="success" className="gap-1 text-xs">
                    <ShieldCheck className="size-3" /> Out: QR verified
                  </Badge>
                )}
                {shiftTimer.activeBreakStartedAt && (
                  <Badge variant="warning" className="gap-1 text-xs">
                    <Coffee className="size-3" /> On break now
                  </Badge>
                )}
              </div>
            )}

            {todayRec && todayRec.flags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {todayRec.flags.map((f) => (
                  <Badge key={f} variant="outline">
                    {flagLabel(f)}
                  </Badge>
                ))}
              </div>
            )}

            {liveDistanceMeters != null && scanCtx && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${withinPremises ? "border-success/40 bg-success/10 text-success" : "border-destructive/40 bg-destructive/10 text-destructive"}`}
              >
                <MapPin className="size-3.5" />
                {withinPremises
                  ? `Inside premises: ${liveDistanceMeters}m away (max ${scanCtx.radiusMeters}m)`
                  : `Outside premises: ${liveDistanceMeters}m away — move within ${scanCtx.radiusMeters}m to scan`}
              </div>
            )}

            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Shield className="size-3.5 text-primary" />
              {policy.scanOnlyCheckIn && policy.scanOnlyCheckOut
                ? "Strict Scan-Only + Premises GPS active for both check-in and check-out."
                : "Your location is verified on the business premises whenever you scan or punch."}
            </p>
          </div>
          {!todayRec ? (
            <div className="flex flex-wrap gap-2">
              {policy.allowQrScan && (
                <Button type="button" variant="hero" size="lg" disabled={busy} onClick={() => setScanFor("in")}>
                  <QrCode /> Scan QR to check in
                </Button>
              )}
              {showNfcButton && (
                <Button type="button" variant="glass" size="lg" disabled={busy} onClick={() => void tapNfc("in")}>
                  <Nfc /> Tap NFC to check in
                </Button>
              )}
              {!policy.scanOnlyCheckIn && (
                <Button type="button" variant="outline" size="lg" disabled={busy} onClick={() => punch("in")}>
                  {busy ? <Loader2 className="animate-spin" /> : <LogIn />} Check in
                </Button>
              )}
            </div>
          ) : !todayRec.check_out_at ? (
            <div className="flex flex-wrap gap-2">
              {policy.allowQrScan && (
                <Button type="button" variant="hero" size="lg" disabled={busy} onClick={() => setScanFor("out")}>
                  <QrCode /> Scan QR to check out
                </Button>
              )}
              {showNfcButton && (
                <Button type="button" variant="glass" size="lg" disabled={busy} onClick={() => void tapNfc("out")}>
                  <Nfc /> Tap NFC to check out
                </Button>
              )}
              {policy.breakTrackingEnabled && (
                <Button
                  type="button"
                  variant={shiftTimer.activeBreakStartedAt ? "secondary" : "outline"}
                  size="lg"
                  disabled={busy}
                  onClick={() => void toggleBreak(shiftTimer.activeBreakStartedAt ? "end" : "start")}
                >
                  <Coffee />
                  {shiftTimer.activeBreakStartedAt ? "End break" : "Start break"}
                </Button>
              )}
              {!policy.scanOnlyCheckOut && (
                <Button type="button" variant="glass" size="lg" disabled={busy} onClick={() => punch("out")}>
                  {busy ? <Loader2 className="animate-spin" /> : <LogOut />} Check out
                </Button>
              )}
            </div>
          ) : (
            <Badge variant="success" className="gap-1">
              <CheckCircle2 className="size-3.5" /> Done for today
            </Badge>
          )}
          {scanFor && (
            <ScanDialog
              title={scanFor === "in" ? "Scan QR to check in" : "Scan QR to check out"}
              description="Point the camera at the live 15-second attendance QR on your workplace screen while inside business premises."
              allowManualCode={false}
              statusBadge={
                liveDistanceMeters != null && scanCtx ? (
                  <Badge variant={withinPremises ? "success" : "destructive"} className="text-xs">
                    {withinPremises
                      ? `GPS Verified · ${liveDistanceMeters}m`
                      : `Outside zone (${liveDistanceMeters}m / ${scanCtx.radiusMeters}m)`}
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-xs">
                    GPS verified on scan
                  </Badge>
                )
              }
              onClose={() => setScanFor(null)}
              onCode={(text) => void scanned(scanFor, text)}
            />
          )}
        </div>
        <div className="mt-4 space-y-3">
          <PremisesLocationGate
            title="Workplace premises location (required for check-in, break & check-out)"
            coords={verifiedGps}
            onCaptured={setVerifiedGps}
          />
          <BrowserPermissionsCard
            compact
            title="Device permissions (GPS, Camera, Notifications & Sound)"
            onLocationCaptured={(lat, lng, accuracy) => setVerifiedGps({ lat, lng, accuracy })}
          />
        </div>
      </SectionCard>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Days present" value={sum.present} hint="This month" />
        <Stat label="Late" value={sum.late} />
        <Stat label="Hours" value={sum.hours} hint={streak > 0 ? `${streak}d streak` : undefined} />
        <Stat label="Leave taken" value={sum.leaveDays} hint="Approved days" />
      </div>

      <SectionCard
        title="My attendance this month"
        actions={
          <Button type="button" size="sm" variant="ghost" onClick={() => setFixDate(today)}>
            Request a correction
          </Button>
        }
      >
        {data.records.length === 0 ? (
          <p className="text-sm text-muted-foreground">No entries yet this month.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {data.records.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
              >
                <span className="flex flex-wrap items-center gap-1.5">
                  <span>
                    {r.work_date} · {clockIn(timezone, r.check_in_at)} →{" "}
                    {clockIn(timezone, r.check_out_at)} · {workedHours(r.check_in_at, r.check_out_at)}{" "}
                    h
                  </span>
                  {r.in_terminal_id && (
                    <Badge variant="outline" className="text-[10px]">
                      QR In{r.in_distance_m != null ? ` · ${r.in_distance_m}m` : ""}
                    </Badge>
                  )}
                  {r.out_terminal_id && (
                    <Badge variant="outline" className="text-[10px]">
                      QR Out{r.out_distance_m != null ? ` · ${r.out_distance_m}m` : ""}
                    </Badge>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  {r.review_status !== "ok" && (
                    <Badge variant={r.review_status === "rejected" ? "destructive" : "secondary"}>
                      {r.review_status === "flagged" ? "Under review" : r.review_status}
                    </Badge>
                  )}
                  {pendingFix.has(r.work_date) ? (
                    <span className="text-xs text-muted-foreground">Correction pending</span>
                  ) : (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setFixDate(r.work_date)}>
                      Fix
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title="My leave"
        actions={
          <Button type="button" size="sm" variant="hero" onClick={() => setLeaveOpen(true)}>
            Request leave
          </Button>
        }
      >
        {data.leaves.length === 0 ? (
          <p className="text-sm text-muted-foreground">No leave requests yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {data.leaves.map((l) => (
              <li
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
              >
                <span>
                  {LEAVE_TYPES.find((t) => t.value === l.leave_type)?.label} · {l.start_date}
                  {l.end_date !== l.start_date ? ` → ${l.end_date}` : ""} ·{" "}
                  {leaveDays(l.start_date, l.end_date, l.half_day)} day(s)
                  {l.decision_note ? ` — ${l.decision_note}` : ""}
                </span>
                <span className="flex items-center gap-2">
                  <Badge variant={l.status === "approved" ? "default" : "secondary"}>
                    {l.status}
                  </Badge>
                  {(l.status === "pending" ||
                    (l.status === "approved" && l.start_date > today)) && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => cancelLeave(l.id)}>
                      Cancel
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {leaveOpen && (
        <LeaveDialog
          staffId={staffId}
          today={today}
          onClose={() => setLeaveOpen(false)}
          onDone={() => {
            setLeaveOpen(false);
            refresh();
          }}
        />
      )}
      {fixDate && (
        <CorrectionDialog
          staffId={staffId}
          date={fixDate}
          today={today}
          existing={data.records.find((r) => r.work_date === fixDate) ?? null}
          timezone={timezone}
          onClose={() => setFixDate(null)}
          onDone={() => {
            setFixDate(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function LeaveDialog({
  staffId,
  today,
  onClose,
  onDone,
}: {
  staffId: string;
  today: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({ type: "casual", start: today, end: today, half: false, reason: "" });
  const [busy, setBusy] = useState(false);
  const days = leaveDays(f.start, f.end, f.half);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (days <= 0) {
      toast.error("The end date must be on or after the start date");
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("request_leave", {
      _staff_id: staffId,
      _type: f.type,
      _start: f.start,
      _end: f.end,
      _half_day: f.half && f.start === f.end,
      _reason: f.reason.trim(),
    });
    setBusy(false);
    if (error) toast.error(errorText(error));
    else {
      toast.success("Leave requested");
      onDone();
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request leave</DialogTitle>
          <DialogDescription>Your manager approves or rejects it.</DialogDescription>
        </DialogHeader>
        <form id="leave-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <SimpleSelect
            id="lv-type"
            label="Type"
            value={f.type}
            onChange={(v) => setF({ ...f, type: v })}
            options={LEAVE_TYPES.map((t) => ({ value: t.value, label: t.label }))}
          />
          <div />
          <div className="grid gap-1.5">
            <Label htmlFor="lv-start">From</Label>
            <Input
              id="lv-start"
              type="date"
              value={f.start}
              onChange={(e) =>
                setF({
                  ...f,
                  start: e.target.value,
                  end: e.target.value > f.end ? e.target.value : f.end,
                })
              }
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="lv-end">To</Label>
            <Input
              id="lv-end"
              type="date"
              min={f.start}
              value={f.end}
              onChange={(e) => setF({ ...f, end: e.target.value })}
            />
          </div>
          {f.start === f.end && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={f.half} onCheckedChange={(c) => setF({ ...f, half: !!c })} /> Half
              day
            </label>
          )}
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="lv-reason">Reason</Label>
            <Textarea
              id="lv-reason"
              maxLength={500}
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value })}
            />
          </div>
          <p className="text-sm text-muted-foreground sm:col-span-2">
            {days > 0 ? `${days} day(s)` : "Check the dates"}
          </p>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="leave-form" variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Times are typed in the business time zone; we convert using that zone's current offset. */
function toIso(date: string, time: string, timeZone: string): string {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(guess);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asLocal = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
  return new Date(guess.getTime() - (asLocal - guess.getTime())).toISOString();
}

function CorrectionDialog({
  staffId,
  date,
  today,
  existing,
  timezone,
  onClose,
  onDone,
}: {
  staffId: string;
  date: string;
  today: string;
  timezone: string;
  existing: { check_in_at: string; check_out_at: string | null } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({
    date,
    in: existing ? clockIn(timezone, existing.check_in_at) : "09:00",
    out: existing?.check_out_at ? clockIn(timezone, existing.check_out_at) : "18:00",
    reason: "",
  });
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (f.reason.trim().length < 3) {
      toast.error("Tell your manager why");
      return;
    }
    if (f.out <= f.in) {
      toast.error("Check-out must be after check-in");
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("request_attendance_correction", {
      _staff_id: staffId,
      _work_date: f.date,
      _check_in: toIso(f.date, f.in, timezone),
      _check_out: toIso(f.date, f.out, timezone),
      _reason: f.reason.trim(),
    });
    setBusy(false);
    if (error) toast.error(errorText(error));
    else {
      toast.success("Correction sent to your manager");
      onDone();
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request a correction</DialogTitle>
          <DialogDescription>
            Forgot to check in or out? Your manager will review this.
          </DialogDescription>
        </DialogHeader>
        <form id="fix-form" onSubmit={submit} className={cn("grid gap-3 sm:grid-cols-3")}>
          <div className="grid gap-1.5">
            <Label htmlFor="fx-date">Date</Label>
            <Input
              id="fx-date"
              type="date"
              max={today}
              value={f.date}
              onChange={(e) => setF({ ...f, date: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fx-in">Check in</Label>
            <Input
              id="fx-in"
              type="time"
              value={f.in}
              onChange={(e) => setF({ ...f, in: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fx-out">Check out</Label>
            <Input
              id="fx-out"
              type="time"
              value={f.out}
              onChange={(e) => setF({ ...f, out: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-3">
            <Label htmlFor="fx-reason">Reason *</Label>
            <Textarea
              id="fx-reason"
              maxLength={300}
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value })}
            />
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="fix-form" variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
