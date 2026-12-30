import { createFileRoute, Link } from "@tanstack/react-router";
import { BusinessIdentifiers } from "@/components/ids/BusinessIdentifiers";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import {
  ArrowLeft,
  Award,
  Bell,
  CalendarDays,
  ChevronDown,
  ExternalLink,
  LayoutDashboard,
  MessageSquareText,
  QrCode,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppHeader } from "@/components/AppHeader";
import { FeedbackTab } from "@/components/manage/FeedbackTab";
import { SetupTab } from "@/components/manage/SetupTab";
import { QrTab } from "@/components/manage/QrTab";
import { DraftsTab } from "@/components/manage/DraftsTab";
import { OverviewTab } from "@/components/manage/OverviewTab";
import { ProfileTab } from "@/components/manage/ProfileTab";
import { ChecklistTab } from "@/components/manage/ChecklistTab";
import { AiSettingsTab } from "@/components/manage/AiSettingsTab";
import { ResponsesTab } from "@/components/manage/ResponsesTab";
import { PlatformsTab } from "@/components/manage/PlatformsTab";
import { InsightsTab } from "@/components/manage/InsightsTab";
import { InviteTab } from "@/components/manage/InviteTab";
import { LandingTab } from "@/components/manage/LandingTab";
import { PipelineTab } from "@/components/crm/PipelineTab";
import { CustomersTab } from "@/components/crm/CustomersTab";
import { QuotationsTab } from "@/components/crm/QuotationsTab";
import { CrmDashboardTab } from "@/components/crm/CrmDashboardTab";
import { SalesReportsTab } from "@/components/crm/SalesReportsTab";
import { ContentTab } from "@/components/manage/ContentTab";
import { GrowthTab } from "@/components/manage/GrowthTab";
import { JourneyTab } from "@/components/manage/JourneyTab";
import { PublicReviewDesignTab } from "@/components/manage/PublicReviewDesignTab";
import { PublicLinksTab } from "@/components/manage/PublicLinksTab";
import { UniversalQrMaker } from "@/components/manage/UniversalQrMaker";
import { OrganisationTab } from "@/components/manage/OrganisationTab";
import { LocationsTab } from "@/components/manage/LocationsTab";
import { ActivityTab } from "@/components/manage/ActivityTab";
import { StaffTab } from "@/components/people/StaffTab";
import { RolesTab } from "@/components/people/RolesTab";
import { AttendanceTab } from "@/components/people/AttendanceTab";
import { LeaveTab } from "@/components/people/LeaveTab";
import { ShiftsTab } from "@/components/people/ShiftsTab";
import { AppreciationTab } from "@/components/appreciation/AppreciationTab";
import { AppreciationQrTab } from "@/components/appreciation/AppreciationQrTab";
import { AwardsTab } from "@/components/appreciation/AwardsTab";
import { StaffPerformanceTab } from "@/components/people/StaffPerformanceTab";
import { TasksTab } from "@/components/people/TasksTab";
import { PayrollTab } from "@/components/people/PayrollTab";
import { HrDocumentsTab } from "@/components/people/HrDocumentsTab";
import { AnnouncementsTab } from "@/components/people/AnnouncementsTab";
import { MenuToolsDialog } from "@/components/manage/MenuToolsDialog";
import { MODULES, MODULE_IDS, ModuleView } from "@/components/ops/registry";
import { LiveOpsDeskBanner } from "@/components/ops/LiveOpsDeskBanner";
import { AssignedWorkPanel } from "@/components/ops/AssignedWorkPanel";
import { RoleCalendarPanel } from "@/components/ops/RoleCalendarPanel";
import {
  CATEGORY_MODULE_TOOLS,
  cleanOverrides,
} from "@/lib/category-features";
import {
  customerWordForContext,
  isContextualModuleAllowed,
  isToolVisibleForContext,
} from "@/lib/feature-registry";
import { isModuleAllowedForIndustry } from "@/lib/industry-capabilities";
import { getBusinessCapabilities } from "@/lib/industry-capabilities.functions";
import { getGoogleStatus } from "@/lib/google-reviews.functions";
import { useServerFn } from "@tanstack/react-start";
import { BusinessSwitcher } from "@/components/manage/BusinessSwitcher";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { buildManageNav, splitNavId } from "@/lib/manage-nav";
import { manageGroupIcon, manageItemIcon } from "@/lib/nav-icons";
import { WorkspaceHubBar } from "@/components/manage/WorkspaceHubBar";
import {
  firstAllowedTabInHub,
  MANAGE_HUB_GROUPS,
  resolveManageHubForTab,
  resolveOwnerHubDisplay,
  resolveOwnerSubTabDisplay,
  searchManageHubSubTabs,
} from "@/lib/workspace-hubs";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdmin, useSession, useViewAs } from "@/hooks/use-auth";
import { useLiveAppSync, useLiveSyncStatus } from "@/hooks/use-live-sync";
import { emitLiveSync } from "@/lib/live-sync";
import { hiddenInViewAs } from "@/lib/platform-admin";
import { AssistPanel } from "@/components/view-as/AssistPanel";
import { BillingTab } from "@/components/billing/BillingTab";
import { filterActionablePendingPayments, isPaymentActionNeeded, QuickPayDialog, type PendingPaymentRow } from "@/components/billing/QuickPayDialog";
import { MenuTab } from "@/components/operations/MenuTab";
import { OrdersTab } from "@/components/operations/OrdersTab";
import { RoomsTab } from "@/components/operations/RoomsTab";
import { ShootsTab } from "@/components/operations/ShootsTab";
/** Category settings shape the menu only; every module still uses its real permission checks. */
import { BusinessAiHub } from "@/components/manage/BusinessAiHub";
import { AccessCenterTab } from "@/components/access/AccessCenterTab";
import { useModuleAccess, FeatureOffNotice } from "@/hooks/use-module-access";
import { sectionHidden } from "@/lib/module-catalog";

const TABS = [
  "overview",
  "feedback",
  "drafts",
  "responses",
  "platforms",
  "insights",
  "qr",
  "print_cards",
  "invite",
  "growth",
  "landing",
  "leads",
  "content",
  "profile",
  "setup",
  "checklist",
  "ai",
  "journey",
  "page_design",
  "links",
  "organisation",
  "locations",
  "activity",
  "staff",
  "roles",
  "attendance",
  "leave",
  "shifts",
  "crm",
  "customers",
  "quotes",
  "sales_reports",
  "appreciation",
  "appreciation_qr",
  "awards",
  "performance",
  "tasks",
  "announcements",
  "payroll",
  "hr_documents",
  "plan",
  "aiconfig",
  "access",
  "menu",
  "orders",
  "rooms",
  "shoots",
] as const;
const OWNER = { all: true, perms: [] as string[] };
type Tab = (typeof TABS)[number] | (string & {});

const BASE_NAV: { group: string; items: { id: Tab; label: string }[] }[] = [
  {
    group: "Reputation",
    items: [
      { id: "overview", label: "Dashboard" },
      { id: "responses", label: "Review reply studio" },
      { id: "platforms", label: "Review platforms" },
      { id: "drafts", label: "Customer review drafts" },
      { id: "feedback", label: "Customer feedback" },
      { id: "insights", label: "Review insights" },
      { id: "qr", label: "QR & Design Studio" },
      { id: "invite", label: "Staff QR & invitations" },
    ],
  },
  {
    group: "Business growth",
    items: [
      { id: "growth", label: "Growth dashboard" },
      { id: "landing", label: "Landing pages" },
    ],
  },
  {
    group: "Sales & CRM",
    items: [
      { id: "crm", label: "Sales dashboard" },
      { id: "leads", label: "Pipeline & leads" },
      { id: "customers", label: "Customers" },
      { id: "quotes", label: "Quotations" },
      { id: "sales_reports", label: "Sales reports" },
    ],
  },
  { group: "AI content", items: [{ id: "content", label: "Content studio" }] },
  {
    group: "Organisation",
    items: [
      { id: "locations", label: "Locations & Service Areas" },
      { id: "organisation", label: "Branches & departments" },
      { id: "activity", label: "Activity log" },
    ],
  },
  {
    group: "People",
    items: [
      { id: "staff", label: "Staff" },
      { id: "performance", label: "Staff performance" },
      { id: "tasks", label: "Tasks" },
      { id: "announcements", label: "Announcements" },
      { id: "attendance", label: "Attendance" },
      { id: "leave", label: "Leave requests" },
      { id: "shifts", label: "Shifts & time zone" },
      { id: "payroll", label: "Payroll" },
      { id: "hr_documents", label: "HR documents" },
      { id: "roles", label: "Roles & permissions" },
    ],
  },
  {
    group: "Staff appreciation",
    items: [
      { id: "appreciation", label: "Appreciation dashboard" },
      { id: "appreciation_qr", label: "Employee QR codes" },
      { id: "awards", label: "Recognition & awards" },
    ],
  },
  {
    group: "Industry tools",
    items: [
      { id: "menu", label: "Menu & catalogue" },
      { id: "orders", label: "Table & online orders" },
      { id: "rooms", label: "Rooms & stays" },
      { id: "shoots", label: "Photo shoots & galleries" },
    ],
  },
  {
    group: "Settings",
    items: [
      { id: "profile", label: "Profile" },
      { id: "plan", label: "Plan & billing" },
      { id: "links", label: "Public links & QR codes" },
      { id: "setup", label: "Business setup" },
      { id: "journey", label: "Customer journey" },
      { id: "page_design", label: "Review page design" },
      { id: "checklist", label: "Review checklist" },
      { id: "ai", label: "AI review settings" },
      { id: "aiconfig", label: "AI & API configuration" },
      { id: "access", label: "Access & permissions" },
    ],
  },
];
// One merged menu: built-in sections plus every registry module, grouped like the product spec's sidebar.
const MODULE_GROUP_TO_SECTION: Record<string, string> = {
  Organisation: "Organisation",
  Operations: "Operations",
  "Inventory & purchasing": "Inventory & purchasing",
  Finance: "Finance",
  Customers: "Customers",
  Growth: "Growth & online presence",
  "AI & automation": "AI Studio & automation",
  "Reports & integrations": "Reports & integrations",
  "Services & agency": "Services & agency",
  Account: "Settings",
};
const BASE_TO_SECTION: Record<string, string> = {
  "Business growth": "Growth & online presence",
  "AI content": "AI Studio & automation",
};
const SECTION_ORDER = [
  "Reputation",
  "Growth & online presence",
  "Sales & CRM",
  "Customers",
  "Operations",
  "Industry tools",
  "Inventory & purchasing",
  "Finance",
  "People",
  "Organisation",
  "AI Studio & automation",
  "Reports & integrations",
  "Services & agency",
  "Staff appreciation",
  "Settings",
];
const BASE_NAV_IDS = new Set<string>(BASE_NAV.flatMap((g) => g.items.map((i) => i.id)));
// `billing` ("Plan & billing") is unified into `plan` so Settings never shows two billing links.
const DUPLICATE_MODULE_NAV_IDS = new Set<string>(["billing"]);
const NAV: { group: string; items: { id: Tab; label: string }[] }[] = SECTION_ORDER.map(
  (group) => ({
    group,
    items: [
      ...BASE_NAV.filter((g) => (BASE_TO_SECTION[g.group] ?? g.group) === group).flatMap(
        (g) => g.items,
      ),
      ...MODULES.filter(
        (m) =>
          MODULE_GROUP_TO_SECTION[m.group] === group &&
          !BASE_NAV_IDS.has(m.id) &&
          !DUPLICATE_MODULE_NAV_IDS.has(m.id),
      ).map((m) => ({
        id: m.id as Tab,
        label: m.label,
      })),
    ],
  }),
).filter((g) => g.items.length > 0);

export const Route = createFileRoute("/_authenticated/manage/$businessId")({
  staticData: { sitemap: false },
  validateSearch: z.object({
    tab: z
      .string()
      .max(40)
      .refine((t) => (TABS as readonly string[]).includes(t) || MODULE_IDS.has(t))
      .optional()
      .catch(undefined),
    template: z.string().max(60).optional(),
    plan: z.string().max(30).optional(),
    months: z.union([z.literal(1), z.literal(12)]).optional(),
    code: z.string().max(40).optional(),
  }),
  head: () => ({
    meta: [
      { title: "Manage business — ReviewGeniePro" },
      {
        name: "description",
        content:
          "Run your business: reviews, sales, staff, bookings, stock, invoices, support and growth in one place.",
      },
      { property: "og:title", content: "Manage business — ReviewGeniePro" },
      {
        property: "og:description",
        content:
          "Run your business: reviews, sales, staff, bookings, stock, invoices, support and growth in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ManagePage,
});

function ManagePage() {
  const { businessId } = Route.useParams();
  const { tab, template, plan, months, code } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [quickPayOpen, setQuickPayOpen] = useState(false);
  const [payBannerDismissed, setPayBannerDismissed] = useState(false);
  const [approvalBannerDismissed, setApprovalBannerDismissed] = useState(false);
  useEffect(() => {
    setPayBannerDismissed(false);
    setApprovalBannerDismissed(false);
  }, [businessId]);
  const { user } = useSession();
  const { data: isAdmin = false, isLoading: adminLoading } = useIsAdmin(user?.id);
  const { data: viewAs, isLoading: viewAsLoading } = useViewAs(user?.id);
  useLiveAppSync({ businessId, userId: user?.id });
  const liveSync = useLiveSyncStatus();
  // Admin View-As: read-only look at this one business; the database decides what can be read and blocks every change.
  const viewing = !!viewAs && viewAs.business_id === businessId;
  const {
    data,
    isLoading: dataLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["manage", businessId, viewing],
    queryFn: async () => {
      const [allowed, b, team, services] = await Promise.all([
        supabase.rpc("can_manage_business", { _business_id: businessId }),
        supabase.from("businesses").select("*").eq("id", businessId).maybeSingle(),
        supabase
          .from("business_team")
          .select("id, name, gender, role")
          .eq("business_id", businessId)
          .order("position"),
        supabase
          .from("business_services")
          .select("emoji, name, description, service_type, service_category, sub_services")
          .eq("business_id", businessId)
          .order("position"),
      ]);
      if (allowed.error) throw allowed.error;
      if (b.error) throw b.error;
      if (team.error) throw team.error;
      if (services.error) throw services.error;
      return {
        allowed: !!allowed.data || viewing,
        business: b.data,
        team: team.data ?? [],
        services: services.data ?? [],
      };
    },
  });

  const isLoading = dataLoading || viewAsLoading;
  const requested: Tab =
    tab ?? (data?.business?.setup_completed === false && !viewing ? "setup" : "overview");
  const current: Tab = viewing && hiddenInViewAs(requested) ? "overview" : requested;
  const go = (t: Tab, tpl?: string) => {
    const { tab: base, anchor } = splitNavId(t);
    void navigate({
      search: tpl ? { tab: base as Tab, template: tpl } : { tab: base as Tab },
      ...(anchor ? { hash: anchor } : {}),
      replace: true,
    });
  };
  // Sections open lazily, so wait for a menu shortcut's target before scrolling to it.
  useEffect(() => {
    const anchor = typeof window === "undefined" ? "" : window.location.hash.slice(1);
    if (!anchor) return;
    let tries = 0;
    let frame = 0;
    const seek = () => {
      const el = document.getElementById(anchor);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      else if (tries++ < 120) frame = requestAnimationFrame(seek);
    };
    frame = requestAnimationFrame(seek);
    return () => cancelAnimationFrame(frame);
  }, [current, tab]);
  const biz = data?.business;
  const { data: pendingPayments = [], error: pendingPaymentsError } = useQuery({
    queryKey: ["pending-payments", businessId, biz?.subscription_status, biz?.paid_until],
    queryFn: async () => {
      if (!biz) return [];
      const sinceIso = new Date(Date.now() - 24 * 3600_000).toISOString();
      const [pendRes, paidRes] = await Promise.all([
        supabase
          .from("subscription_payments")
          .select("id, plan_id, months, amount_paise, status, change_kind, failure_reason, created_at")
          .eq("business_id", businessId)
          .eq("status", "pending")
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .limit(5),
        supabase
          .from("subscription_payments")
          .select("paid_at, created_at")
          .eq("business_id", businessId)
          .eq("status", "paid")
          .order("paid_at", { ascending: false })
          .limit(1),
      ]);
      if (pendRes.error) throw new Error(`Could not load pending payments: ${pendRes.error.message}`);
      if (paidRes.error) throw new Error(`Could not load paid payment history: ${paidRes.error.message}`);
      const latestPaidRaw = paidRes.data?.[0]?.paid_at ?? paidRes.data?.[0]?.created_at ?? null;
      const latestPaidMs = latestPaidRaw ? Date.parse(latestPaidRaw) : null;
      return filterActionablePendingPayments(biz, (pendRes.data ?? []) as PendingPaymentRow[], latestPaidMs);
    },
    enabled: !!biz && !!data?.allowed && !viewing,
    staleTime: 60_000,
  });
  const payReason = biz && !viewing
    ? isPaymentActionNeeded(biz, pendingPayments.length)
    : null;
  useEffect(() => {
    if (!biz || !data?.allowed || viewing || adminLoading || isAdmin || !payReason || current === "plan") return;
    const key = `rgp.quickpay.${businessId}.${payReason}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    setQuickPayOpen(true);
  }, [biz, data?.allowed, viewing, adminLoading, isAdmin, payReason, current, businessId]);
  const word = customerWordForContext({
    businessType: biz?.business_type,
    industryCategory: biz?.industry_category,
  });
  const [menuQuery, setMenuQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const moduleAccess = useModuleAccess(data?.allowed ? businessId : undefined);
  const loadCapsFn = useServerFn(getBusinessCapabilities);
  const capsQ = useQuery({
    queryKey: ["business-capabilities", businessId],
    enabled: !!data?.allowed,
    queryFn: () => loadCapsFn({ data: { businessId } }),
  });
  const googleStatusFn = useServerFn(getGoogleStatus);
  const googleQ = useQuery({
    queryKey: ["google-status", businessId],
    enabled: !!data?.allowed,
    queryFn: () => googleStatusFn({ data: { businessId } }),
  });
  const capAllowed = (id: string) =>
    (id !== "google_profile" || Boolean(googleQ.data?.configured)) &&
    isModuleAllowedForIndustry(id, biz?.business_type, capsQ.data?.overrides, capsQ.data?.defaults);
  // Hide unavailable Google Business Profile route cleanly until Master Admin configures the API.
  useEffect(() => {
    if (current === "google_profile" && googleQ.isSuccess && !googleQ.data?.configured) {
      go("overview");
    }
  }, [current, googleQ.isSuccess, googleQ.data?.configured]);
  const ownerOverrides = cleanOverrides(biz?.tool_overrides);
  const categoryModuleIds = new Set<string>(CATEGORY_MODULE_TOOLS.map((t) => t.id));
  const featureCtx = {
    businessType: biz?.business_type,
    industryCategory: biz?.industry_category,
    industrySubcategory: biz?.industry_subcategory,
    operatingStructures: biz?.operating_structures,
    services: data?.services,
    toolOverrides: biz?.tool_overrides,
    capabilityOverrides: capsQ.data?.overrides,
    industryCapabilityDefaults: capsQ.data?.defaults,
    moduleAccess,
    accountStatus: biz?.account_status,
  };
  const canAccessTab = (id: string) =>
    !(viewing && hiddenInViewAs(id as Tab)) &&
    !sectionHidden(id, moduleAccess) &&
    capAllowed(id) &&
    isContextualModuleAllowed(id, featureCtx);
  const isHubToolAllowed = (id: string) =>
    canAccessTab(id) && (id !== "google_profile" || Boolean(googleQ.data?.configured));
  const activeHub = resolveManageHubForTab(current);
  const contextualHubGroups = MANAGE_HUB_GROUPS.map((g) => ({
    ...g,
    items: g.items.map((item) => {
      const hub = resolveManageHubForTab(item.id);
      const activeSubIds = hub.subTabs.filter((s) => isHubToolAllowed(s.id)).map((s) => s.id);
      const display = resolveOwnerHubDisplay(hub.id, featureCtx, activeSubIds);
      return { ...item, label: display.label };
    }),
  }));
  const nav = buildManageNav(contextualHubGroups, {
    current: activeHub.id,
    allowed: (hubId) =>
      resolveManageHubForTab(hubId).subTabs.some((s) => isHubToolAllowed(s.id)),
    inMenu: (hubId) =>
      resolveManageHubForTab(hubId)
        .subTabs.filter((s) => isHubToolAllowed(s.id))
        .some((s) => isToolVisibleForContext(featureCtx, s.id)),
    // Completely hide hubs where every sub-tool was explicitly switched off or incompatible
    // instead of dumping them into "More tools (not in your menu)".
    keepHidden: (hubId) =>
      resolveManageHubForTab(hubId).subTabs.every((s) => {
        if (!isHubToolAllowed(s.id)) return true;
        const ov = ownerOverrides[s.id as keyof typeof ownerOverrides];
        if (ov === false) return true;
        if (categoryModuleIds.has(s.id) && ov !== true) return true;
        return false;
      }),
    skipLoyaltyShortcuts: true,
  });
  const goToHub = (hubId: string) => {
    const hub = resolveManageHubForTab(hubId);
    go(firstAllowedTabInHub(hub, canAccessTab) as Tab);
  };
  const paused =
    data?.business &&
    !data.allowed &&
    ["suspended", "archived"].includes(data.business.account_status);

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-background">
      <AppHeader />
      <div className="flex min-h-[calc(100dvh-4rem)] w-full min-w-0 max-w-full flex-col lg:flex-row">
        {!isLoading && !paused && data?.business && data.allowed && (
          <aside
            aria-label="Business sections"
            className="print:hidden w-full shrink-0 border-b border-sidebar-border bg-sidebar py-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] text-sidebar-foreground lg:sticky lg:top-[var(--app-header-h,4rem)] lg:h-[calc(100dvh-var(--app-header-h,4rem))] lg:w-64 lg:overflow-y-auto lg:border-b-0 lg:border-r lg:pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <Link
              to="/dashboard"
              className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-sidebar-foreground/75 transition-colors hover:text-sidebar-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden /> All businesses
            </Link>
            <BusinessSwitcher
              current={businessId}
              fallbackName={data.business.name}
              fallbackLocation={data.business.location}
              accountStatus={data.business.account_status}
            />
            <div className="lg:hidden">
              <Select value={activeHub.id} onValueChange={(v) => goToHub(v)}>
                <SelectTrigger aria-label="Section" className="bg-card text-card-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {nav.map((g) => {
                    const GroupIcon = manageGroupIcon(g.group, featureCtx);
                    return (
                      <SelectGroup key={g.group}>
                        <SelectLabel className="flex items-center gap-1.5">
                          <GroupIcon className="size-3.5 shrink-0 opacity-75" aria-hidden />
                          <span>{g.group}</span>
                        </SelectLabel>
                        {g.items.map((i) => {
                          const ItemIcon = manageItemIcon(i.id, featureCtx);
                          return (
                            <SelectItem key={i.id} value={i.id}>
                              <span className="flex min-w-0 items-center gap-2">
                                <ItemIcon className="size-3.5 shrink-0 opacity-75" aria-hidden />
                                <span className="truncate">{i.label}</span>
                              </span>
                            </SelectItem>
                          );
                        })}
                      </SelectGroup>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="hidden flex-col gap-3 lg:flex">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  aria-label="Find a section"
                  placeholder="Find any tool or section..."
                  value={menuQuery}
                  onChange={(e) => setMenuQuery(e.target.value)}
                  className="h-9 rounded-lg border-border bg-card pl-9 text-xs text-card-foreground"
                />
              </div>
              {(() => {
                const q = menuQuery.trim().toLowerCase();
                if (q) {
                  const hits = searchManageHubSubTabs(
                    q,
                    (id) => isHubToolAllowed(id),
                    featureCtx,
                  ).map((h) => (h.id === "customers" ? { ...h, label: word.many } : h));
                  if (hits.length === 0) {
                    return (
                      <p className="px-2 py-4 text-center text-xs text-sidebar-foreground/70">
                        No sections match &ldquo;{menuQuery.trim()}&rdquo;.
                      </p>
                    );
                  }
                  return (
                    <ul className="grid gap-1">
                      {hits.map((hit) => {
                        const ItemIcon = manageItemIcon(hit.id, featureCtx);
                        const active = current === hit.id;
                        return (
                          <li key={hit.id}>
                            <button
                              type="button"
                              onClick={() => go(hit.id as Tab)}
                              aria-current={active ? "page" : undefined}
                              className={cn(
                                "group/nav flex min-h-9 w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm leading-snug transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                                active
                                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                                  : "text-sidebar-foreground/80 hover:bg-sidebar-accent/45 hover:text-sidebar-foreground",
                              )}
                            >
                              <ItemIcon
                                aria-hidden
                                className={cn(
                                  "size-4 shrink-0 transition-colors",
                                  active
                                    ? "text-sidebar-accent-foreground"
                                    : "text-sidebar-foreground/55 group-hover/nav:text-sidebar-foreground/90",
                                )}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate">{hit.label}</span>
                                <span className="block truncate text-[10px] opacity-65">
                                  {hit.hubLabel}
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  );
                }
                return nav.map((g, idx) => {
                  const openGroup = g.items.some((i) => i.id === activeHub.id) || !!openGroups[g.group];
                  const GroupIcon = manageGroupIcon(g.group, featureCtx);
                  return (
                    <div key={g.group} className={idx > 0 ? "border-t border-sidebar-border pt-3" : ""}>
                      <button
                        type="button"
                        aria-expanded={openGroup}
                        onClick={() => setOpenGroups({ ...openGroups, [g.group]: !openGroup })}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/65 transition-colors hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <GroupIcon className="size-3.5 shrink-0 opacity-75" aria-hidden />
                          <span className="truncate">{g.group}</span>
                        </span>
                        <ChevronDown
                          aria-hidden
                          className={cn(
                            "size-3.5 shrink-0 opacity-70 transition-transform duration-150",
                            !openGroup && "-rotate-90",
                          )}
                        />
                      </button>
                      {openGroup && (
                        <ul className="mt-1 grid gap-0.5">
                          {g.items.map((i) => {
                            const ItemIcon = manageItemIcon(i.id, featureCtx);
                            const active = activeHub.id === i.id;
                            return (
                              <li key={i.id}>
                                <button
                                  type="button"
                                  onClick={() => goToHub(i.id)}
                                  aria-current={active ? "page" : undefined}
                                  className={cn(
                                    "group/nav flex min-h-9 w-full min-w-0 items-center gap-2.5 rounded-lg py-1.5 pl-2.5 pr-3 text-left text-sm leading-snug transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                                    active
                                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent/45 hover:text-sidebar-foreground",
                                  )}
                                >
                                  <ItemIcon
                                    aria-hidden
                                    className={cn(
                                      "size-4 shrink-0 transition-colors",
                                      active
                                        ? "text-sidebar-accent-foreground"
                                        : "text-sidebar-foreground/55 group-hover/nav:text-sidebar-foreground/90",
                                    )}
                                  />
                                  <span className="min-w-0 break-words">{i.label}</span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                });
              })()}
              <div className="space-y-1 border-t border-sidebar-border pt-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-xs text-sidebar-foreground/75 hover:bg-sidebar-accent/45 hover:text-sidebar-foreground"
                  onClick={() => setMenuOpen(true)}
                >
                  <SlidersHorizontal className="size-3.5" /> Choose your tools
                </Button>
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-xs text-sidebar-foreground/75 hover:bg-sidebar-accent/45 hover:text-sidebar-foreground"
                >
                  <Link to="/account" hash="permissions">
                    <Bell className="size-3.5" /> Device alerts &amp; permissions
                  </Link>
                </Button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 lg:hidden">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                onClick={() => setMenuOpen(true)}
              >
                <SlidersHorizontal /> Choose your tools
              </Button>
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              >
                <Link to="/account" hash="permissions">
                  <Bell className="size-3.5" /> Device alerts
                </Link>
              </Button>
            </div>
            {menuOpen && (
              <MenuToolsDialog
                businessId={businessId}
                businessType={data.business.business_type}
                industryCategory={data.business.industry_category}
                operatingStructures={data.business.operating_structures}
                services={data.services}
                overrides={data.business.tool_overrides}
                open={menuOpen}
                onOpenChange={setMenuOpen}
              />
            )}
          </aside>
        )}
        <main className="min-w-0 w-full max-w-full flex-1 overflow-x-clip pt-5 pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] sm:pt-6 sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] lg:p-8 lg:pr-[max(2rem,env(safe-area-inset-right))] lg:pb-[max(2rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto w-full min-w-0 max-w-[1360px]">
            {isLoading ? (
              <div className="h-40 animate-pulse rounded-xl border border-border bg-card" />
            ) : paused ? (
              <div className="rounded-xl border border-border bg-card p-8 text-center">
                <h1 className="text-xl font-semibold">
                  This business account is {data?.business?.account_status}
                </h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  Managing it is paused. Please contact your ReviewGeniePro admin.
                </p>
              </div>
            ) : error ? (
              <div role="alert" className="rounded-xl border border-border bg-card p-8 text-center">
                <h1 className="text-xl font-semibold">Couldn&apos;t load this business</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  {error instanceof Error ? error.message : "Please try again."}
                </p>
                <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => void refetch()}>
                  Retry
                </Button>
              </div>
            ) : !data?.business || !data.allowed ? (
              <div className="rounded-xl border border-border bg-card p-8 text-center">
                <h1 className="text-xl font-semibold">You don't have access to this business</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  Ask your admin to register your email for it.
                </p>
              </div>
            ) : (
              <>
                {viewing && (
                  <div
                    role="alert"
                    className="alert-clear-warning mb-4 rounded-xl border p-3.5 text-sm"
                  >
                    <b>Read-only view.</b> You see this business as its owner does. Saving, payments,
                    publishing and deleting are blocked. Payroll, HR documents, staff advances, keys and
                    integrations are hidden.
                  </div>
                )}
                {data.business.account_status === "pending" && !approvalBannerDismissed && (
                  <div
                    role="alert"
                    className="alert-clear-warning mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-sm"
                  >
                    <span>
                      <b>Waiting for approval.</b>{" "}
                      {isAdmin
                        ? "Admin notice: This business is waiting for approval before its public pages go live."
                        : "You can finish setting up your business now. Your public review and booking pages will go live once an admin approves your account."}
                    </span>
                    <div className="flex items-center gap-2">
                      {isAdmin && (
                        <Button asChild size="sm" variant="outline">
                          <Link to="/admin" search={{ tab: "businesses" }}>Review in Admin</Link>
                        </Button>
                      )}
                      <Button type="button" size="icon" variant="ghost" aria-label="Close approval notice" onClick={() => setApprovalBannerDismissed(true)}>
                        <X className="size-4" />
                      </Button>
                    </div>
                  </div>
                )}
                {(() => {
                  if (viewing || payBannerDismissed) return null;
                  if (pendingPaymentsError) {
                    return (
                      <div
                        role="alert"
                        className="alert-clear-error mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm"
                      >
                        <span>
                          <b>Payment status unavailable:</b> {pendingPaymentsError instanceof Error ? pendingPaymentsError.message : "Could not check pending payments."}
                        </span>
                        <Button type="button" size="icon" variant="ghost" aria-label="Close payment notice" onClick={() => setPayBannerDismissed(true)}>
                          <X className="size-4" />
                        </Button>
                      </div>
                    );
                  }
                  if (pendingPayments.length > 0) {
                    return (
                      <div
                        role="status"
                        className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-container px-4 py-2.5 text-sm"
                      >
                        <span>
                          {isAdmin ? (
                            <><b>Admin notice:</b> {data.business.bid} has {pendingPayments.length} unfinished plan checkout{pendingPayments.length === 1 ? "" : "s"}.</>
                          ) : (
                            <><b>Pending payment:</b> You have {pendingPayments.length} unfinished plan checkout{pendingPayments.length === 1 ? "" : "s"}. Finish paying in one click.</>
                          )}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {isAdmin ? (
                            <>
                              <Button asChild size="sm" variant="outline">
                                <Link to="/admin" search={{ tab: "finance" }}>Payments &amp; Renewals</Link>
                              </Button>
                              <Button type="button" size="sm" variant="outline" onClick={() => go("plan")}>
                                Open billing
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button type="button" size="sm" onClick={() => setQuickPayOpen(true)}>
                                Complete payment
                              </Button>
                              <Button type="button" size="sm" variant="outline" onClick={() => go("plan")}>
                                View plans
                              </Button>
                            </>
                          )}
                          <Button type="button" size="icon" variant="ghost" aria-label="Close payment notice" onClick={() => setPayBannerDismissed(true)}>
                            <X className="size-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  }
                  if (payReason === "plan_expired") {
                    return (
                      <div
                        role="status"
                        className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive-container px-4 py-2.5 text-sm text-destructive"
                      >
                        <span>
                          {isAdmin
                            ? "Admin notice: This business's paid plan period has ended."
                            : "Your paid plan period has ended. Renew now to keep all features active."}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {isAdmin ? (
                            <Button type="button" size="sm" variant="outline" onClick={() => go("plan")}>
                              Open billing
                            </Button>
                          ) : (
                            <>
                              <Button type="button" size="sm" variant="destructive" onClick={() => setQuickPayOpen(true)}>
                                Pay now
                              </Button>
                              <Button type="button" size="sm" variant="outline" onClick={() => go("plan")}>
                                View plans
                              </Button>
                            </>
                          )}
                          <Button type="button" size="icon" variant="ghost" aria-label="Close payment notice" onClick={() => setPayBannerDismissed(true)}>
                            <X className="size-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  }
                  if (data.business.subscription_status !== "demo" || !data.business.demo_end_date) return null;
                  const daysLeft = Math.ceil((Date.parse(data.business.demo_end_date) - Date.now()) / 86_400_000);
                  if (!Number.isFinite(daysLeft) || daysLeft > 7) return null;
                  const expired = daysLeft <= 0;
                  return (
                    <div
                      role="status"
                      className={cn(
                        "mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm",
                        expired ? "border-destructive/40 bg-destructive-container text-destructive" : "alert-clear-warning",
                      )}
                    >
                      <span>
                        {isAdmin
                          ? expired
                            ? "Admin notice: This business's free trial has ended."
                            : `Admin notice: This business's free trial ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}.`
                          : expired
                            ? "Your free trial has ended. Upgrade now to keep all growth tools active."
                            : `Your free trial ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}.`}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {isAdmin ? (
                          <Button type="button" size="sm" variant="outline" onClick={() => go("plan")}>
                            Open billing
                          </Button>
                        ) : (
                          <>
                            <Button type="button" size="sm" variant={expired ? "destructive" : "default"} onClick={() => setQuickPayOpen(true)}>
                              Pay now
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => go("plan")}>
                              View plans
                            </Button>
                          </>
                        )}
                        <Button type="button" size="icon" variant="ghost" aria-label="Close trial notice" onClick={() => setPayBannerDismissed(true)}>
                          <X className="size-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })()}
                {!viewing && (
                  <QuickPayDialog
                    open={quickPayOpen}
                    onOpenChange={setQuickPayOpen}
                    businessId={businessId}
                    businessName={data.business.name || "your business"}
                    reason={payReason ?? (data.business.subscription_status === "demo" ? "trial_ending" : null)}
                    pendingPayments={pendingPayments}
                    {...(code ? { initialCode: code } : {})}
                    onOpenFullBilling={() => go("plan")}
                  />
                )}
                {viewing && viewAs?.mode === "assist" && (
                  <AssistPanel session={viewAs} business={data.business} />
                )}
                {(() => {
                  const g = nav.find((x) => x.items.some((i) => i.id === activeHub.id));
                  const it = g?.items.find((i) => i.id === activeHub.id);
                  const customHeaderTabs = new Set(["overview", "insights", "qr", "print_cards", "invite"]);
                  const hubSubTabs = activeHub.subTabs
                    .filter((s) => isHubToolAllowed(s.id))
                    .map((s) => ({
                      id: s.id,
                      label:
                        s.id === "customers"
                          ? word.many
                          : resolveOwnerSubTabDisplay(s.id, featureCtx).label,
                    }));
                  const activeSub = hubSubTabs.find((s) => s.id === current);
                  return (
                    <div className="mb-5 space-y-3">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">{data.business.name || "Business"}</span>
                            {g && (
                              <>
                                <span>/</span>
                                <span>{g.group}</span>
                              </>
                            )}
                            {it && (
                              <>
                                <span>/</span>
                                <span className="font-medium text-foreground">{it.label}</span>
                              </>
                            )}
                            {hubSubTabs.length > 1 && activeSub && activeSub.label !== it?.label && (
                              <>
                                <span>/</span>
                                <span>{activeSub.label}</span>
                              </>
                            )}
                          </nav>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                emitLiveSync({ businessId, userId: user?.id, domains: ["all"] });
                                void refetch();
                              }}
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
                            {current !== "calendars" && canAccessTab("calendars") && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="min-h-8 text-xs"
                                onClick={() => go("calendars")}
                              >
                                <CalendarDays className="size-3.5" /> Calendar
                              </Button>
                            )}
                            <BusinessIdentifiers id={data.business.id} bid={data.business.bid} compact />
                            {!customHeaderTabs.has(current) && (
                              <Button asChild variant="outline" size="sm" className="min-h-8 text-xs">
                                <a href={`/review/${data.business.bid}`} target="_blank" rel="noreferrer">
                                  <ExternalLink className="size-3.5" /> Open review page
                                </a>
                              </Button>
                            )}
                          </div>
                        </div>
                        {!customHeaderTabs.has(current) && (
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                            <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">
                              {activeSub?.label ?? it?.label ?? data.business.name ?? "Manage business"}
                            </h1>
                            {data.business.location && (
                              <span className="text-xs text-muted-foreground">{data.business.location}</span>
                            )}
                          </div>
                        )}
                      </div>
                      {hubSubTabs.length > 1 && (
                        <WorkspaceHubBar
                          items={hubSubTabs}
                          activeId={current}
                          iconCtx={featureCtx}
                          onSelect={(id) => go(id as Tab)}
                        />
                      )}
                    </div>
                  );
                })()}
                <div key={businessId} className="min-w-0">
                {sectionHidden(current, moduleAccess) ? (
                  <FeatureOffNotice />
                ) : current === "google_profile" && !googleQ.data?.configured ? null : !capAllowed(current) ? (
                  <div className="alert-clear-warning space-y-3 rounded-2xl p-6">
                    <h2 className="text-lg font-bold">
                      Module not enabled for this business industry
                    </h2>
                    <p className="text-sm">
                      This tool is not active for{" "}
                      <strong className="capitalize">
                        {(biz?.business_type ?? "this business").replace(/_/g, " ")}
                      </strong>{" "}
                      businesses (for example, restaurant KOT/BOT/tables are restricted to food
                      &amp; hospitality operations).
                    </p>
                    <Button type="button" size="sm" variant="hero" onClick={() => go("industry_setup" as Tab)}>
                      Open Industry &amp; Module Setup
                    </Button>
                  </div>
                ) : (
                  <>
                    {current === "overview" && (
                      <div className="min-w-0 space-y-6">
                        <OverviewTab
                          business={data.business}
                          onGo={(t, tpl) => go(t as Tab, tpl)}
                          opsDesk={
                            <div className="space-y-6">
                              <LiveOpsDeskBanner
                                businessId={businessId}
                                allowed={(target) => capAllowed(target) && !sectionHidden(target, moduleAccess)}
                                onJump={(t) => go(t as Tab)}
                                title="Active queues & tools"
                                description="Updates every 15 seconds while visible."
                              />
                              <AssignedWorkPanel
                                businessId={businessId}
                                mode="owner"
                                allowed={(target) => capAllowed(target) && !sectionHidden(target, moduleAccess)}
                                onNavigate={(t) => go(t as Tab)}
                              />
                              <RoleCalendarPanel
                                businessId={businessId}
                                perms={OWNER}
                                timezone={data.business.timezone}
                                compact
                                onNavigate={(t) => go(t as Tab)}
                              />
                            </div>
                          }
                        />
                      </div>
                    )}
                    {current === "profile" && (
                      <ProfileTab key={data.business.updated_at} business={data.business} />
                    )}
                    {current === "checklist" && (
                      <ChecklistTab
                        businessId={businessId}
                        businessType={data.business.business_type}
                      />
                    )}
                    {current === "ai" && <AiSettingsTab businessId={businessId} />}
                    {current === "aiconfig" && <BusinessAiHub businessId={businessId} />}
                    {current === "journey" && <JourneyTab businessId={businessId} />}
                    {current === "page_design" && <PublicReviewDesignTab businessId={businessId} />}
                    {current === "feedback" && <FeedbackTab businessId={businessId} />}
                    {current === "drafts" && <DraftsTab businessId={businessId} />}
                    {current === "setup" && (
                      <SetupTab
                        business={data.business}
                        team={data.team}
                        services={data.services}
                        onOpenTab={(t) => go(t as Tab)}
                      />
                    )}
                    {(current === "qr" || current === "print_cards") && (
                      <QrTab
                        business={data.business}
                        team={data.team}
                        canUseStudio={!sectionHidden("print_cards", moduleAccess) && capAllowed("print_cards")}
                        studioLockedNotice={<FeatureOffNotice />}
                      />
                    )}
                    {current === "responses" && (
                      <ResponsesTab
                        key={template ?? "all"}
                        businessId={businessId}
                        team={data.team}
                        services={data.services}
                        initialSource={template}
                      />
                    )}
                    {current === "platforms" && (
                      <PlatformsTab
                        businessId={businessId}
                        businessType={data.business.business_type}
                        onReply={(src) => go("responses", src)}
                      />
                    )}
                    {current === "insights" && <InsightsTab businessId={businessId} />}
                    {current === "invite" && (
                      <InviteTab
                        business={data.business}
                        team={data.team}
                        services={data.services}
                      />
                    )}
                    {current === "growth" && <GrowthTab businessId={businessId} />}
                    {current === "landing" && (
                      <LandingTab
                        business={data.business}
                        services={data.services}
                        initialTemplate={template}
                      />
                    )}
                    {current === "leads" && <PipelineTab key={businessId} businessId={businessId} perms={OWNER} />}
                    {current === "crm" && (
                      <CrmDashboardTab key={businessId} businessId={businessId} perms={OWNER} onGo={(t) => go(t)} />
                    )}
                    {current === "customers" && (
                      <CustomersTab key={businessId} businessId={businessId} perms={OWNER} />
                    )}
                    {current === "quotes" && (
                      <QuotationsTab key={businessId} businessId={businessId} perms={OWNER} />
                    )}
                    {current === "sales_reports" && (
                      <SalesReportsTab key={businessId} businessId={businessId} perms={OWNER} />
                    )}
                    {current === "content" && <ContentTab businessId={businessId} />}
                    {current === "links" && (
                      <div className="min-w-0 space-y-6">
                        <PublicLinksTab business={data.business} />
                        <UniversalQrMaker defaultBusinessName={data.business.name ?? ""} />
                      </div>
                    )}
                    {current === "organisation" && <OrganisationTab businessId={businessId} />}
                    {current === "locations" && <LocationsTab businessId={businessId} />}
                    {current === "activity" && <ActivityTab businessId={businessId} />}
                    {current === "access" && <AccessCenterTab businessId={businessId} />}
                    {current === "staff" && <StaffTab businessId={businessId} perms={OWNER} />}
                    {current === "roles" && <RolesTab businessId={businessId} />}
                    {current === "attendance" && (
                      <AttendanceTab
                        businessId={businessId}
                        perms={OWNER}
                        timezone={data.business.timezone}
                      />
                    )}
                    {current === "leave" && <LeaveTab businessId={businessId} perms={OWNER} />}
                    {current === "appreciation" && (
                      <AppreciationTab
                        businessId={businessId}
                        perms={OWNER}
                        timezone={data.business.timezone}
                      />
                    )}
                    {current === "appreciation_qr" && (
                      <AppreciationQrTab businessId={businessId} perms={OWNER} />
                    )}
                    {current === "awards" && (
                      <AwardsTab
                        businessId={businessId}
                        perms={OWNER}
                        timezone={data.business.timezone}
                      />
                    )}
                    {current === "tasks" && (
                      <TasksTab
                        businessId={businessId}
                        perms={OWNER}
                        timezone={data.business.timezone}
                        myName={data.business.owner_name || "Owner"}
                        onOpenCalendar={() => go("calendars")}
                      />
                    )}
                    {current === "announcements" && (
                      <AnnouncementsTab businessId={businessId} perms={OWNER} />
                    )}
                    {current === "performance" && (
                      <StaffPerformanceTab
                        businessId={businessId}
                        timezone={data.business.timezone}
                      />
                    )}
                    {current === "payroll" && <PayrollTab businessId={businessId} />}
                    {current === "hr_documents" && <HrDocumentsTab businessId={businessId} />}
                    {(current === "plan" || current === "billing") && (
                      <BillingTab
                        businessId={businessId}
                        {...(plan ? { selectedPlan: plan } : {})}
                        {...(months !== undefined ? { selectedMonths: months } : {})}
                        {...(code ? { initialCode: code } : {})}
                      />
                    )}
                    {current === "menu" && (
                      <MenuTab
                        businessId={businessId}
                        businessType={data.business.business_type ?? ""}
                      />
                    )}
                    {current === "orders" && <OrdersTab businessId={businessId} hideHeading />}
                    {current === "rooms" && <RoomsTab businessId={businessId} hideHeading />}
                    {current === "shoots" && (
                      <ShootsTab
                        businessId={businessId}
                        hideHeading
                        onNavigate={(t) => go(t as Tab)}
                      />
                    )}
                    {current === "shifts" && (
                      <ShiftsTab
                        businessId={businessId}
                        perms={OWNER}
                        timezone={data.business.timezone}
                      />
                    )}
                    {MODULE_IDS.has(current) &&
                      !BASE_NAV_IDS.has(current) &&
                      !DUPLICATE_MODULE_NAV_IDS.has(current) &&
                      (current !== "google_profile" || Boolean(googleQ.data?.configured)) && (
                        <ModuleView
                          id={current}
                          businessId={businessId}
                          perms={OWNER}
                          timezone={data.business.timezone}
                          hideHeading={current === "worldwide_hub"}
                          onNavigate={(t) => go(t as Tab)}
                        />
                      )}
                  </>
                )}
              </div>
              </>
            )}
          </div>
        </main>
      </div>
      <nav
        aria-label="Quick mobile navigation"
        className="print:hidden fixed inset-x-0 bottom-0 z-30 transform-gpu border-t border-border bg-surface-alt pt-1.5 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] shadow-[0_12px_0_0_var(--color-surface-alt)] lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {(
            [
              { id: "overview", label: "Home", Icon: LayoutDashboard },
              { id: "responses", label: "Replies", Icon: MessageSquareText },
              { id: "qr", label: "QR", Icon: QrCode },
              { id: "loyalty", label: "Loyalty", Icon: Award },
              { id: "customers", label: "CRM", Icon: Users },
            ] as const
          )
            .filter(({ id }) => id === "overview" || id === "responses" || id === "qr" || (data?.allowed && !sectionHidden(id, moduleAccess) && capAllowed(id)))
            .map(({ id, label, Icon }) => {
              const active = current === id || (id === "qr" && current === "print_cards");
            return (
              <button
                key={id}
                type="button"
                onClick={() => go(id as Tab)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-10 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-medium transition-colors duration-150",
                  active
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span className="max-w-full truncate leading-tight">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
