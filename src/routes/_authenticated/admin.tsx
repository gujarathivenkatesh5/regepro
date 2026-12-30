import { BUSINESS_ID_RE } from "@/lib/business-id";
import { readAllPages } from "@/lib/complete-read";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Ban,
  Bell,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  Loader2,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BillingAdminPanel,
  MarketplaceAdminPanel,
  PlatformHealthPanel,
} from "@/components/admin/GrowthAdminPanels";
import { EmailDomainAdminPanel } from "@/components/admin/EmailDomainAdminPanel";
import { AdTrackingAdminPanel } from "@/components/admin/AdTrackingAdminPanel";
import { StorageControlPanel } from "@/components/admin/StorageControlPanel";
import { OpsControlTowerPanel } from "@/components/admin/OpsControlTowerPanel";
import { IconBrandManagerPanel } from "@/components/admin/IconBrandManagerPanel";
import { IndustryCapabilitiesAdminPanel } from "@/components/admin/IndustryCapabilitiesAdminPanel";
import { PlansAdminPanel } from "@/components/plans/PlansAdminPanel";
import { PaymentsMonitorPanel } from "@/components/admin/PaymentsMonitorPanel";
import { AdminAiHub, ADMIN_AI_AREAS } from "@/components/admin/AdminAiHub";
import { IndustryCategoriesPanel } from "@/components/admin/IndustryCategoriesPanel";
import { AccessControlPanel } from "@/components/admin/AccessControlPanel";
import { ModulesFeaturesPanel } from "@/components/admin/ModulesFeaturesPanel";
import { LoyaltyCentrePanel } from "@/components/admin/LoyaltyCentrePanel";
import { LoyaltyLimitsPanel } from "@/components/admin/LoyaltyLimitsPanel";
import { ReferralSettingsPanel } from "@/components/admin/ReferralSettingsPanel";
import { WalletManagementPanel } from "@/components/admin/WalletManagementPanel";
import { DigitalWalletsPanel } from "@/components/admin/DigitalWalletsPanel";
import { RedirectManagerPanel } from "@/components/redirects/RedirectManagerPanel";
import { PermissionRequestsPanel } from "@/components/access/PermissionRequestsPanel";
import { AccountsPanel } from "@/components/admin/AccountsPanel";
import { BulkAccessCard } from "@/components/admin/BulkAccessCard";
import { PromotionSuitePanel } from "@/components/admin/PromotionSuitePanel";
import {
  growthSectionsFor,
  canonicalGrowthTarget,
  isGrowthSection,
  type GrowthSection,
} from "@/lib/growth-center";
import { BulkQrAdmin } from "@/components/bulk-qr/AdminPanel";
import { SmartConnectWorkspace } from "@/components/smart-connect/SmartConnectWorkspace";
import { AdminNotificationBell } from "@/components/bulk-qr/distribution/Notifications";
import type { HubFocus } from "@/components/bulk-qr/distribution/DistributionHub";
import { OrganizationsAdminPanel } from "@/components/admin/OrganizationsAdminPanel";
import { PasswordOnce, type OwnerAccountRow } from "@/components/admin/OwnerAccountDialog";
import { BusinessControlDialog } from "@/components/admin/BusinessAccountControl";
import { TemplatesPanel } from "@/components/admin/TemplatesPanel";
import { QrTemplatesPanel } from "@/components/admin/QrTemplatesPanel";
import { ActivityPanel } from "@/components/admin/ActivityPanel";
import { BrandPanel } from "@/components/admin/BrandPanel";
import { AdminTeamPanel } from "@/components/admin/AdminTeamPanel";
import { DirectoryPanel } from "@/components/admin/DirectoryPanel";
import { MasterBiDashboard } from "@/components/admin/MasterBiDashboard";
import { FinancePanel } from "@/components/admin/FinancePanel";
import { DeletedItemsPanel } from "@/components/admin/DeletedItemsPanel";
import { DeletedQrCodes } from "@/components/manage/DeletedQrCodes";
import { PlatformThemePolicyCard } from "@/components/admin/PlatformThemePolicyCard";
import { DataManagementPanel } from "@/components/admin/DataManagementPanels";
import { DeletionRequestsPanel } from "@/components/data/DeletionRequestsPanel";
import { IconCoveragePanel } from "@/components/admin/IconCoveragePanel";
import { SvgRegistryPanel } from "@/components/admin/SvgRegistryPanel";
import { DeleteBusinessDialog } from "@/components/admin/DeleteBusinessDialog";
import { ViewAsSessionsPanel } from "@/components/view-as/ViewAsSessionsPanel";
import {
  ADMIN_TABS,
  hasAnyAdminAccess,
  hasPerm,
  visibleAdminTabs,
  type AdminTab,
} from "@/lib/platform-admin";
import {
  adminSectionIcon,
  adminTabIcon,
  aiSectionIcon,
  apiCenterTabIcon,
  growthSectionIcon,
} from "@/lib/nav-icons";
import { createOwnerAccount } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AppHeader } from "@/components/AppHeader";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdmin, usePlatformAccess, useSession } from "@/hooks/use-auth";
import { useLiveAppSync, useLiveSyncStatus } from "@/hooks/use-live-sync";
import { emitLiveSync } from "@/lib/live-sync";
import { BUSINESS_TYPES, getBusinessType, getDefaultServices } from "@/lib/business-types";
import {
  ACCOUNT_STATUSES,
  classifySetup,
  demoEndDateFrom,
  EMAIL_RE,
  type AccountStatus,
  type SubscriptionStatus,
} from "@/lib/review-rules";
import { isMobileLoginEmail, isValidMobile } from "@/lib/account-rules";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { invitationOrigin } from "@/lib/public-origin";

export const Route = createFileRoute("/_authenticated/admin")({
  staticData: { sitemap: false },
  validateSearch: (
    s: Record<string, unknown>,
  ): { tab?: string; business?: string; section?: GrowthSection; sub?: string } => ({
    ...(typeof s["tab"] === "string" ? { tab: s["tab"] } : {}),
    ...(typeof s["sub"] === "string" ? { sub: s["sub"] } : {}),
    ...(typeof s["business"] === "string" && BUSINESS_ID_RE.test(s["business"])
      ? { business: s["business"] }
      : {}),
    ...(isGrowthSection(s["section"]) ? { section: s["section"] } : {}),
  }),
  beforeLoad: ({ search }) => {
    if (search.tab === "commercial" || search.tab === "promotions") {
      const target = canonicalGrowthTarget(search.tab, search.section);
      throw redirect({
        to: "/admin",
        search: { ...search, ...target, tab: "growth" },
        replace: true,
      });
    }
  },
  head: () => ({
    meta: [
      { title: "Admin — ReviewGeniePro" },
      { name: "description", content: "Create and manage all ReviewGeniePro businesses." },
      { property: "og:title", content: "Admin — ReviewGeniePro" },
      { property: "og:description", content: "Create and manage all ReviewGeniePro businesses." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPage,
});

type Row = {
  id: string;
  name: string;
  location: string;
  business_type: string;
  setup_completed: boolean;
  subscription_status: SubscriptionStatus;
  account_status: AccountStatus;
  demo_end_date: string | null;
  created_at: string;
  updated_at: string;
  owner_email: string;
  owner_account: OwnerAccountRow;
  feedback_count: number;
};

const ACCOUNT_STATUS_TONE: Record<AccountStatus, "success" | "warning" | "destructive" | "outline"> = {
  active: "success",
  pending: "warning",
  suspended: "destructive",
  inactive: "outline",
  archived: "outline",
};

const STATUS_TONE: Record<SubscriptionStatus, "info" | "warning" | "destructive" | "outline"> = {
  active: "info",
  demo: "warning",
  expired: "destructive",
  inactive: "outline",
};

function AdminPage() {
  const { user } = useSession();
  const { data: isAdmin, isLoading: adminLoading } = useIsAdmin(user?.id);
  const { data: access, isLoading: accessLoading, error: accessError, refetch: refetchAccess } = usePlatformAccess(user?.id);
  const roleLoading = adminLoading || accessLoading;
  const qc = useQueryClient();
  useLiveAppSync({ userId: user?.id ?? null, isAdmin: Boolean(isAdmin) });
  const liveSync = useLiveSyncStatus();
  const urlSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab = urlSearch.tab;
  const setTab = (next: string | undefined) => {
    const target = canonicalGrowthTarget(next);
    const { tab: _oldTab, section: _oldSection, sub: _oldSub, ...rest } = urlSearch;
    void navigate({
      search: {
        ...rest,
        ...(target.tab ? { tab: target.tab } : {}),
        ...(target.section ? { section: target.section } : {}),
      },
    });
  };
  const [bulkFocus, setBulkFocus] = useState<HubFocus | undefined>();
  const [accessTarget, setAccessTarget] = useState<
    { type: "business" | "organization"; id: string; label: string } | undefined
  >(
    urlSearch.business
      ? { type: "business", id: urlSearch.business, label: `Business #${urlSearch.business}` }
      : undefined,
  );
  const [navSearch, setNavSearch] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [controlFor, setControlFor] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [alertsDismissed, setAlertsDismissed] = useState(false);

  useEffect(() => {
    setAccessTarget(
      urlSearch.business
        ? { type: "business", id: urlSearch.business, label: `Business #${urlSearch.business}` }
        : undefined,
    );
  }, [urlSearch.business]);

  const {
    data = [],
    isLoading,
    isError: businessesError,
    refetch: refetchBusinesses,
  } = useQuery({
    queryKey: ["admin-businesses"],
    enabled: !!isAdmin,
    queryFn: async (): Promise<Row[]> => {
      const [b, o, f, a] = await Promise.all([
        supabase
          .from("businesses")
          .select(
            "id, name, location, business_type, setup_completed, subscription_status, account_status, demo_end_date, created_at, updated_at",
          )
          .is("deleted_at", null)
          .is("archived_at", null)
          .neq("account_status", "archived")
          .order("created_at", { ascending: false }),
        supabase.from("business_owners").select("business_id, email"),
        readAllPages<{ business_id: string }>((from, to) =>
          supabase
            .from("feedback")
            .select("business_id")
            .is("deleted_at", null)
            .is("archived_at", null)
            .order("id")
            .range(from, to),
        ),
        supabase
          .from("owner_accounts")
          .select(
            "business_id, full_name, login_email, mobile, must_change_password, credentials_delivered",
          ),
      ]);
      if (b.error) throw b.error;
      if (o.error) throw o.error;
      if (a.error) throw a.error;
      const owners = new Map((o.data ?? []).map((x) => [x.business_id, x.email]));
      const accounts = new Map((a.data ?? []).map((x) => [x.business_id, x]));
      const counts = new Map<string, number>();
      for (const r of f) counts.set(r.business_id, (counts.get(r.business_id) ?? 0) + 1);
      return b.data.map((x) => ({
        ...x,
        account_status: x.account_status as AccountStatus,
        owner_email: owners.get(x.id) ?? "",
        owner_account: accounts.get(x.id) ?? null,
        feedback_count: counts.get(x.id) ?? 0,
      }));
    },
  });

  const { data: usage } = useQuery({
    queryKey: ["admin-usage"],
    enabled: !!isAdmin,
    queryFn: async () => {
      const now = new Date();
      const day = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      ).toISOString();
      const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
      const c = (from?: string) => {
        let q = supabase.from("review_drafts").select("id", { count: "exact", head: true });
        if (from) q = q.gte("created_at", from);
        return q;
      };
      const [t, d, m] = await Promise.all([c(), c(day), c(month)]);
      if (t.error) throw t.error;
      if (d.error) throw d.error;
      if (m.error) throw m.error;
      return { total: t.count ?? 0, today: d.count ?? 0, month: m.count ?? 0 };
    },
  });

  const setAccountStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: AccountStatus }) => {
      const { error } = await supabase
        .from("businesses")
        .update({ account_status: status })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["admin-businesses"] });
      emitLiveSync({ domains: ["admin"] });
      toast.success(v.status === "suspended" ? "Business suspended" : "Business reactivated");
    },
    onError: (e) => toast.error(e.message),
  });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((r) => {
      if (q && !`${r.id} ${r.name} ${r.owner_email}`.toLowerCase().includes(q)) return false;
      if (filter !== "all" && classifySetup(r) !== filter) return false;
      if (statusFilter !== "all" && r.account_status !== statusFilter) return false;
      return true;
    });
  }, [data, search, filter, statusFilter]);

  function exportCsv() {
    const header = [
      "ID",
      "Name",
      "Location",
      "Type",
      "Account status",
      "Setup",
      "Subscription",
      "Demo ends",
      "Owner email",
      "Owner login",
      "Feedback",
      "Created",
      "Updated",
    ];
    const esc = (v: string | number) => {
      const s = String(v);
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const lines = data.map((r) =>
      [
        r.id,
        r.name,
        r.location,
        getBusinessType(r.business_type).label,
        r.account_status,
        classifySetup(r),
        r.subscription_status,
        r.demo_end_date ?? "",
        r.owner_email,
        r.owner_account
          ? r.owner_account.must_change_password
            ? "temporary password"
            : "active"
          : "none",
        r.feedback_count,
        r.created_at,
        r.updated_at,
      ]
        .map(esc)
        .join(","),
    );
    const blob = new Blob([`\uFEFF${[header.map(esc).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reviewgeniepro_businesses_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  if (roleLoading)
    return (
      <div className="min-h-dvh bg-background">
        <AppHeader />
      </div>
    );
  if (accessError) {
    return (
      <div className="min-h-dvh bg-background">
        <AppHeader />
        <main className="mx-auto max-w-xl py-16 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(3rem+env(safe-area-inset-bottom,0px))] text-center">
          <h1 className="text-2xl font-bold">Could not verify admin access</h1>
          <p className="mt-2 text-muted-foreground">
            {accessError instanceof Error ? accessError.message : "Please check your connection and try again."}
          </p>
          <Button className="mt-4" variant="outline" onClick={() => void refetchAccess()}>
            Retry
          </Button>
        </main>
      </div>
    );
  }
  if (!access || !hasAnyAdminAccess(access)) {
    return (
      <div className="min-h-dvh bg-background">
        <AppHeader />
        <main className="mx-auto max-w-xl py-16 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(3rem+env(safe-area-inset-bottom,0px))] text-center">
          <h1 className="text-2xl font-bold">Admins only</h1>
          <p className="mt-2 text-muted-foreground">This page is for the ReviewGeniePro admin.</p>
        </main>
      </div>
    );
  }

  const tabs: AdminTab[] = visibleAdminTabs(access);
  const growthTarget = canonicalGrowthTarget(tab, urlSearch.section);
  const activeTab: AdminTab =
    growthTarget.tab && tabs.includes(growthTarget.tab as AdminTab)
      ? (growthTarget.tab as AdminTab)
      : (tabs[0] ?? "overview");
  const groupedTabs = (() => {
    const visible = ADMIN_TABS.filter(
      (t) =>
        tabs.includes(t.id) &&
        (!navSearch.trim() ||
          `${t.label} ${t.section}`.toLowerCase().includes(navSearch.trim().toLowerCase())),
    );
    const map = new Map<string, typeof visible>();
    for (const item of visible) map.set(item.section, [...(map.get(item.section) ?? []), item]);
    return [...map.entries()];
  })();
  const activeMeta = ADMIN_TABS.find((t) => t.id === activeTab);
  const count = (st: AccountStatus) => data.filter((r) => r.account_status === st).length;
  const monthStart = new Date().toISOString().slice(0, 7);
  const stats = [
    { label: "Total businesses", value: data.length },
    { label: "Active", value: count("active") },
    { label: "Pending", value: count("pending") },
    { label: "Suspended", value: count("suspended") },
    { label: "Inactive / archived", value: count("inactive") + count("archived") },
    { label: "Owner logins", value: data.filter((r) => r.owner_account).length },
    { label: "Review drafts (total)", value: usage?.total ?? "…" },
    { label: "Drafts today", value: usage?.today ?? "…" },
    { label: "Drafts this month", value: usage?.month ?? "…" },
    {
      label: "New businesses this month",
      value: data.filter((r) => r.created_at.slice(0, 7) === monthStart).length,
    },
    {
      label: "Demo subscriptions",
      value: data.filter((r) => r.subscription_status === "demo").length,
    },
    { label: "Total feedback", value: data.reduce((a, r) => a + r.feedback_count, 0) },
  ];
  const alerts = [
    ...data
      .filter((r) => r.account_status === "pending")
      .map((r) => `#${r.id} ${r.name || ""} is pending`),
    ...data
      .filter((r) => r.owner_account && !r.owner_account.credentials_delivered)
      .map((r) => `#${r.id}: owner credentials not marked as delivered`),
    ...data
      .filter(
        (r) =>
          r.subscription_status === "demo" &&
          r.demo_end_date &&
          r.demo_end_date < new Date().toISOString().slice(0, 10),
      )
      .map((r) => `#${r.id}: demo ended on ${r.demo_end_date}`),
  ].slice(0, 6);

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-background">
      <AppHeader />
      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          setTab(v);
          setAccessTarget(undefined);
        }}
        className="flex min-h-[calc(100dvh-4rem)] w-full min-w-0 max-w-full flex-col lg:flex-row"
      >
        <aside
          aria-label="Admin sections"
          className="w-full shrink-0 border-b border-sidebar-border bg-sidebar py-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] text-sidebar-foreground lg:sticky lg:top-[var(--app-header-h,4rem)] lg:h-[calc(100dvh-var(--app-header-h,4rem))] lg:w-64 lg:overflow-y-auto lg:border-b-0 lg:border-r lg:pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <div className="relative mb-4">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search admin navigation"
              placeholder="Find a module..."
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              className="h-9 rounded-lg border-border bg-card pl-9 text-xs text-card-foreground"
            />
          </div>
          <div className="lg:hidden">
            <Label htmlFor="admin-mobile-nav" className="sr-only">
              Admin section
            </Label>
            <Select
              value={activeTab}
              onValueChange={(v) => {
                setTab(v);
                setAccessTarget(undefined);
              }}
            >
              <SelectTrigger id="admin-mobile-nav" aria-label="Admin section" className="h-9 w-full bg-card text-card-foreground">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groupedTabs.map(([section, items]) => {
                  const SectionIcon = adminSectionIcon(section);
                  return (
                    <SelectGroup key={section}>
                      <SelectLabel className="flex items-center gap-1.5">
                        <SectionIcon className="size-3.5 shrink-0 opacity-75" aria-hidden />
                        <span>{section}</span>
                      </SelectLabel>
                      {items.map((t) => {
                        const ItemIcon = adminTabIcon(t.id);
                        return (
                          <SelectItem key={t.id} value={t.id}>
                            <span className="flex min-w-0 items-center gap-2">
                              <ItemIcon className="size-3.5 shrink-0 opacity-75" aria-hidden />
                              <span className="truncate">{t.label}</span>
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
          <nav aria-label="Master Admin modules" className="hidden space-y-4 lg:block">
            {groupedTabs.length === 0 && (
              <p className="px-2 py-4 text-center text-xs text-sidebar-foreground/70">
                No modules match &ldquo;{navSearch.trim()}&rdquo;.
              </p>
            )}
            {groupedTabs.map(([section, items]) => {
              const SectionIcon = adminSectionIcon(section);
              return (
                <details key={section} open className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-1.5 rounded-md px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/65 transition-colors hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring [&::-webkit-details-marker]:hidden">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <SectionIcon className="size-3.5 shrink-0 opacity-75" aria-hidden />
                      <span className="truncate leading-tight">{section}</span>
                    </span>
                    <ChevronDown
                      className="size-3.5 shrink-0 -rotate-90 opacity-70 transition-transform duration-150 group-open:rotate-0"
                      aria-hidden
                    />
                  </summary>
                  <div className="mt-1 grid gap-0.5">
                    {items.map((t) => {
                      const ItemIcon = adminTabIcon(t.id);
                      const active = activeTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setTab(t.id);
                            setAccessTarget(undefined);
                          }}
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
                          <span className="min-w-0 break-words">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </details>
              );
            })}
          </nav>
          {tabs.includes("growth") && (
            <details open={activeTab === "growth"} className="group mt-4 hidden border-t border-sidebar-border pt-3 lg:block">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-1.5 rounded-md px-2 py-1 text-left text-xs font-semibold text-sidebar-foreground/70 transition-colors hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 items-center gap-1.5">
                  <TrendingUp className="size-3.5 shrink-0 opacity-75" aria-hidden />
                  <span className="truncate">Growth &amp; Revenue submodules</span>
                </span>
                <ChevronDown
                  className="size-3.5 shrink-0 -rotate-90 opacity-70 transition-transform duration-150 group-open:rotate-0"
                  aria-hidden
                />
              </summary>
              <nav aria-label="Growth submodules" className="mt-1.5 grid gap-0.5">
                {growthSectionsFor(access.permissions)
                  .filter(
                    (item) =>
                      item.id !== "plans" &&
                      (!navSearch.trim() ||
                        item.label.toLowerCase().includes(navSearch.trim().toLowerCase())),
                  )
                  .map((item) => {
                    const active = activeTab === "growth" && (urlSearch.section ?? "overview") === item.id;
                    const ItemIcon = growthSectionIcon(item.id);
                    return (
                      <Link
                        key={item.id}
                        to="/admin"
                        search={{ tab: "growth", section: item.id }}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "group/nav flex min-h-8 min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                          active
                            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                            : "text-sidebar-foreground/80 hover:bg-sidebar-accent/45 hover:text-sidebar-foreground",
                        )}
                      >
                        <ItemIcon
                          aria-hidden
                          className={cn(
                            "size-3.5 shrink-0 transition-colors",
                            active
                              ? "text-primary"
                              : "text-sidebar-foreground/55 group-hover/nav:text-sidebar-foreground/90",
                          )}
                        />
                        <span className="min-w-0 break-words">{item.label}</span>
                      </Link>
                    );
                  })}
              </nav>
            </details>
          )}
          {tabs.includes("ai") && access.permissions.includes("ai.manage") && (
            <details open={activeTab === "ai"} className="group mt-3 hidden border-t border-sidebar-border pt-3 lg:block">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-1.5 rounded-md px-2 py-1 text-left text-xs font-semibold text-sidebar-foreground/70 transition-colors hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 items-center gap-1.5">
                  <BrainCircuit className="size-3.5 shrink-0 opacity-75" aria-hidden />
                  <span className="truncate">AI submodules</span>
                </span>
                <ChevronDown
                  className="size-3.5 shrink-0 -rotate-90 opacity-70 transition-transform duration-150 group-open:rotate-0"
                  aria-hidden
                />
              </summary>
              <nav aria-label="AI submodules" className="mt-1.5 grid gap-0.5">
                {ADMIN_AI_AREAS.flatMap((area) => [...area.sections])
                  .filter(
                    (item) =>
                      !navSearch.trim() ||
                      item.label.toLowerCase().includes(navSearch.trim().toLowerCase()),
                  )
                  .map((item) => {
                    const active = activeTab === "ai" && urlSearch.sub === item.id;
                    const ItemIcon = aiSectionIcon(item.id);
                    return (
                      <Link
                        key={item.id}
                        to="/admin"
                        search={{ tab: "ai", sub: item.id }}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "group/nav flex min-h-8 min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                          active
                            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                            : "text-sidebar-foreground/80 hover:bg-sidebar-accent/45 hover:text-sidebar-foreground",
                        )}
                      >
                        <ItemIcon
                          aria-hidden
                          className={cn(
                            "size-3.5 shrink-0 transition-colors",
                            active
                              ? "text-primary"
                              : "text-sidebar-foreground/55 group-hover/nav:text-sidebar-foreground/90",
                          )}
                        />
                        <span className="min-w-0 break-words">{item.label}</span>
                      </Link>
                    );
                  })}
              </nav>
            </details>
          )}
          {access.master && (
            <details className="group mt-3 hidden border-t border-sidebar-border pt-3 lg:block">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-1.5 rounded-md px-2 py-1 text-left text-xs font-semibold text-sidebar-foreground/70 transition-colors hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Plug className="size-3.5 shrink-0 opacity-75" aria-hidden />
                  <span className="truncate">API &amp; Integrations Center</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <ExternalLink className="size-3 opacity-60" aria-hidden />
                  <ChevronDown
                    className="size-3.5 -rotate-90 opacity-70 transition-transform duration-150 group-open:rotate-0"
                    aria-hidden
                  />
                </span>
              </summary>
              <nav aria-label="Platform integration settings" className="mt-1.5 grid gap-0.5">
                {(
                  [
                    ["categories", "Integrations"],
                    ["oauth", "Developer applications"],
                    ["shortcuts", "Developer shortcuts"],
                    ["places", "Place IDs"],
                    ["credentials", "API credentials"],
                    ["health", "Integration health"],
                    ["tools", "ID lookup & routes"],
                  ] as const
                )
                  .filter(
                    ([, label]) =>
                      !navSearch.trim() ||
                      label.toLowerCase().includes(navSearch.trim().toLowerCase()),
                  )
                  .map(([tabKey, label]) => {
                    const ItemIcon = apiCenterTabIcon(tabKey);
                    return (
                      <Link
                        key={tabKey}
                        to="/api-center"
                        search={{ tab: tabKey }}
                        className="group/nav flex min-h-8 min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent/45 hover:text-sidebar-foreground"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <ItemIcon
                            aria-hidden
                            className="size-3.5 shrink-0 text-sidebar-foreground/55 group-hover/nav:text-sidebar-foreground/90"
                          />
                          <span className="min-w-0 break-words">{label}</span>
                        </span>
                        <ExternalLink className="size-3 shrink-0 opacity-45" aria-hidden />
                      </Link>
                    );
                  })}
              </nav>
            </details>
          )}
        </aside>
        <main className="min-w-0 max-w-full flex-1 overflow-x-clip pt-5 pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pb-[calc(3rem+env(safe-area-inset-bottom,0px))] sm:pt-6 sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] lg:p-8 lg:pr-[max(2rem,env(safe-area-inset-right))] lg:pb-[max(2rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-[1360px] space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-col gap-1">
                {activeMeta && (
                  <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span>{activeMeta.section}</span>
                    <span>/</span>
                    <span className="font-medium text-foreground">{activeMeta.label}</span>
                  </nav>
                )}
                <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">
                  {activeTab === "overview" ? "Platform overview" : activeMeta?.label ?? "Admin Control Tower"}
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    emitLiveSync({ userId: user?.id, domains: ["admin", "notifications"] });
                    void refetchBusinesses();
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
                <Button asChild variant="outline" size="sm" className="min-h-8 text-xs">
                  <Link to="/account" hash="permissions">
                    <Bell className="size-3.5" /> Device alerts
                  </Link>
                </Button>
                {(isAdmin || hasPerm(access, "bulk.notifications.view")) && (
                  <AdminNotificationBell
                    onOpen={() => {
                      setTab("bulk");
                      setBulkFocus({ section: "notifications", n: Date.now() });
                    }}
                  />
                )}
                {isAdmin && (
                  <>
                    <Button type="button" variant="outline" size="sm" onClick={exportCsv} disabled={!data.length}>
                      <Download className="size-4" /> Export CSV
                    </Button>
                    <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
                      <Plus className="size-4" /> New business
                    </Button>
                  </>
                )}
              </div>
            </div>
            <TabsContent value="overview">
              <MasterBiDashboard onJumpTab={(t) => setTab(t as AdminTab)} />
            </TabsContent>
            <TabsContent value="directory">
              <DirectoryPanel access={access} />
            </TabsContent>
            <TabsContent value="deleted">
              <div className="grid grid-cols-1 gap-4">
                <DeletionRequestsPanel isAdmin canManage />
                <DeletedItemsPanel />
                <DeletedQrCodes />
                <DataManagementPanel />
              </div>
            </TabsContent>
            <TabsContent value="svg">
              <div className="grid grid-cols-1 gap-4">
                <IconCoveragePanel />
                <SvgRegistryPanel />
              </div>
            </TabsContent>
            <TabsContent value="finance">
              <div className="grid grid-cols-1 gap-4">
                <PaymentsMonitorPanel />
                <FinancePanel />
              </div>
            </TabsContent>
            <TabsContent value="viewas">
              {user && <ViewAsSessionsPanel access={access} userId={user.id} />}
            </TabsContent>
            <TabsContent value="team">
              <AdminTeamPanel />
            </TabsContent>
            <TabsContent value="templates">
              <TemplatesPanel />
            </TabsContent>
            <TabsContent value="qr_templates">
              <QrTemplatesPanel />
            </TabsContent>
            <TabsContent value="activity">
              <ActivityPanel />
            </TabsContent>
            <TabsContent value="brand">
              <div className="grid grid-cols-1 gap-4">
                <BrandPanel />
                <PlatformThemePolicyCard />
              </div>
            </TabsContent>
            <TabsContent value="ads">
              <AdTrackingAdminPanel />
            </TabsContent>
            <TabsContent value="marketplace">
              <MarketplaceAdminPanel />
            </TabsContent>
            <TabsContent value="billing">
              <BillingAdminPanel />
            </TabsContent>
            <TabsContent value="plans">
              <PlansAdminPanel />
            </TabsContent>
            <TabsContent value="ai">
              <AdminAiHub
                selectedSection={urlSearch.sub}
                onSectionChange={(sub) =>
                  void navigate({
                    search: { ...urlSearch, tab: "ai", sub },
                    replace: true,
                    resetScroll: false,
                  })
                }
                canManage={access.permissions.includes("ai.manage")}
                onOpenAccess={tabs.includes("access") ? () => setTab("access") : undefined}
              />
            </TabsContent>
            <TabsContent value="categories">
              <IndustryCategoriesPanel />
            </TabsContent>
            <TabsContent value="accounts">
              <AccountsPanel access={access} />
            </TabsContent>
            <TabsContent value="access">
              <div className="grid grid-cols-1 gap-4">
                <AccessControlPanel initial={accessTarget} />
                <BulkAccessCard />
              </div>
            </TabsContent>
            <TabsContent value="requests">
              <PermissionRequestsPanel />
            </TabsContent>
            <TabsContent value="modules">
              <ModulesFeaturesPanel
                onOpenAccess={tabs.includes("access") ? () => setTab("access") : undefined}
              />
            </TabsContent>
            <TabsContent value="growth">
              <PromotionSuitePanel
                permissions={access.permissions}
                {...(growthTarget.section ? { section: growthTarget.section } : {})}
                onSectionChange={(section) => {
                  void navigate({
                    search: { ...urlSearch, tab: "growth", section },
                    replace: true,
                    resetScroll: false,
                  });
                }}
              />
            </TabsContent>
            <TabsContent value="bulk">
              <BulkQrAdmin
                selectedSection={urlSearch.sub}
                onSectionChange={(sub) =>
                  void navigate({
                    search: { ...urlSearch, tab: "bulk", sub },
                    replace: true,
                    resetScroll: false,
                  })
                }
                {...(bulkFocus ? { focus: bulkFocus } : {})}
              />
            </TabsContent>
            <TabsContent value="orgs">
              <OrganizationsAdminPanel
                onOpenAccess={
                  tabs.includes("access")
                    ? (id, label) => {
                        setAccessTarget({ type: "organization", id, label });
                        setTab("access");
                      }
                    : undefined
                }
              />
            </TabsContent>
            <TabsContent value="loyalty">
              <LoyaltyCentrePanel />
            </TabsContent>
            <TabsContent value="loyalty_limits">
              <LoyaltyLimitsPanel />
            </TabsContent>
            <TabsContent value="referral_settings">
              <ReferralSettingsPanel />
            </TabsContent>
            <TabsContent value="wallets">
              <WalletManagementPanel
                canManage={access.permissions.includes("wallets.manage") || access.master}
                isMaster={access.master}
              />
            </TabsContent>
            <TabsContent value="digital_wallets">
              <DigitalWalletsPanel />
            </TabsContent>
            <TabsContent value="redirects">
              <RedirectManagerPanel
                mode="platform"
                canManage={access.master || access.permissions.includes("redirects.manage")}
              />
            </TabsContent>
            <TabsContent value="health">
              <div className="grid gap-4">
                <PlatformHealthPanel />
                <OpsControlTowerPanel />
                <IndustryCapabilitiesAdminPanel />
                <IconBrandManagerPanel />
                <StorageControlPanel />
                <EmailDomainAdminPanel />
              </div>
            </TabsContent>
            <TabsContent value="smart">
              <SmartConnectWorkspace
                embedded
                selectedTab={urlSearch.sub}
                onTabChange={(sub) =>
                  void navigate({
                    search: { ...urlSearch, tab: "smart", sub },
                    replace: true,
                    resetScroll: false,
                  })
                }
              />
            </TabsContent>
            <TabsContent value="businesses" className="space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {stats.map((s) => (
                  <div
                    key={s.label}
                    className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-4"
                  >
                    <p className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-muted-foreground">
                      {s.label}
                    </p>
                    <p className="font-display text-2xl font-normal tabular-nums text-foreground sm:text-3xl">
                      {s.value}
                    </p>
                  </div>
                ))}
              </div>

              {alerts.length > 0 && !alertsDismissed && (
                <div
                  role="alert"
                  className="relative rounded-xl border border-warning/40 bg-warning-container p-4 pr-11 text-sm"
                >
                  <div className="flex items-center gap-2 font-semibold text-foreground">
                    <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
                    <span>Alerts ({alerts.length})</span>
                  </div>
                  <ul className="mt-1.5 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-6 text-xs leading-relaxed text-foreground/85">
                    {alerts.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    aria-label="Dismiss alerts"
                    onClick={() => setAlertsDismissed(true)}
                    className="absolute right-2.5 top-2.5 grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
              )}

              {businessesError && (
                <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5 text-sm">
                  <span>Registered businesses could not be loaded.</span>
                  <Button size="sm" variant="outline" onClick={() => void refetchBusinesses()}>
                    Retry
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
                <div className="relative min-w-56 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input
                    className="h-9 bg-surface-alt pl-9"
                    placeholder="Search by ID, name or owner email"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <Select value={filter} onValueChange={setFilter}>
                  <SelectTrigger className="h-9 w-full bg-surface-alt sm:w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All setup states</SelectItem>
                    <SelectItem value="Setup Completed">Setup completed</SelectItem>
                    <SelectItem value="Partially Setup">Partially set up</SelectItem>
                    <SelectItem value="Un-setup / Empty">Un-setup / empty</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-9 w-full bg-surface-alt sm:w-44" aria-label="Account status filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    {ACCOUNT_STATUSES.map((st) => (
                      <SelectItem key={st} value={st} className="capitalize">
                        {st}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full min-w-[920px] text-sm">
                  <thead className="border-b border-border bg-surface-alt/70 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="p-3">ID</th>
                      <th className="p-3">Business</th>
                      <th className="p-3">Owner</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Setup</th>
                      <th className="p-3">Subscription</th>
                      <th className="p-3 text-right">Feedback</th>
                      <th className="p-3">Created</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading && (
                      <tr>
                        <td colSpan={9} className="p-8 text-center text-muted-foreground">
                          Loading…
                        </td>
                      </tr>
                    )}
                    {!isLoading && rows.length === 0 && (
                      <tr>
                        <td colSpan={9} className="p-8 text-center text-muted-foreground">
                          No businesses yet.
                        </td>
                      </tr>
                    )}
                    {rows.map((r) => (
                      <tr key={r.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-surface-alt/40">
                        <td className="whitespace-nowrap p-3 font-mono text-xs text-muted-foreground">{r.id}</td>
                        <td className="max-w-[260px] p-3">
                          <p className="flex items-center gap-1.5 truncate font-medium text-foreground">
                            <CategoryIcon
                              id={getBusinessType(r.business_type).id}
                              className="size-4 shrink-0 text-primary"
                            />
                            <span className="truncate">{r.name || "Unnamed business"}</span>
                          </p>
                          <p
                            className="truncate pl-[22px] text-xs text-muted-foreground"
                            title={r.location || getBusinessType(r.business_type).label}
                          >
                            {r.location || getBusinessType(r.business_type).label}
                          </p>
                        </td>
                        <td className="max-w-[220px] p-3 text-xs">
                          {r.owner_account ? (
                            <>
                              <p className="truncate font-medium text-foreground">
                                {r.owner_account.full_name ||
                                  (isMobileLoginEmail(r.owner_account.login_email)
                                    ? ""
                                    : r.owner_account.login_email)}
                              </p>
                              <p className="truncate text-muted-foreground">
                                {r.owner_account.mobile ? `+${r.owner_account.mobile} · ` : ""}
                                {r.owner_account.must_change_password
                                  ? "temp password"
                                  : "password set"}
                              </p>
                            </>
                          ) : r.owner_email ? (
                            <span>
                              <span className="block truncate font-medium text-foreground">{r.owner_email}</span>
                              <span className="block text-muted-foreground">own login</span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Not set</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap p-3">
                          <Badge
                            variant={ACCOUNT_STATUS_TONE[r.account_status]}
                            className="capitalize"
                          >
                            {r.account_status}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">{classifySetup(r)}</td>
                        <td className="whitespace-nowrap p-3">
                          <Badge variant={STATUS_TONE[r.subscription_status]} className="capitalize">
                            {r.subscription_status}
                          </Badge>
                          {r.subscription_status === "demo" && r.demo_end_date && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              until {r.demo_end_date}
                            </p>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums">{r.feedback_count}</td>
                        <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">
                          {new Date(r.created_at).toLocaleDateString("en-IN")}
                        </td>
                        <td className="whitespace-nowrap p-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                          <Button asChild variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-foreground" aria-label="Open review page">
                            <a href={`/r/${r.id}`} target="_blank" rel="noreferrer">
                              <ExternalLink className="size-4" />
                            </a>
                          </Button>
                          <Button asChild variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-foreground" aria-label="Manage">
                            <Link to="/manage/$businessId" params={{ businessId: r.id }}>
                              <Settings2 className="size-4" />
                            </Link>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground hover:text-foreground"
                            title="Subscription, setup, plan & owner login"
                            aria-label="Manage subscription, setup, plan and owner login"
                            onClick={() => setControlFor(r)}
                          >
                            <SlidersHorizontal className="size-4" />
                          </Button>
                          {r.account_status === "suspended" ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 text-success hover:bg-success-container hover:text-success"
                              aria-label="Reactivate"
                              onClick={() =>
                                setAccountStatus.mutate({ id: r.id, status: "active" })
                              }
                            >
                              <CheckCircle2 className="size-4" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 text-muted-foreground hover:bg-warning-container hover:text-warning"
                              aria-label="Suspend"
                              onClick={() =>
                                setAccountStatus.mutate({ id: r.id, status: "suspended" })
                              }
                            >
                              <Ban className="size-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground hover:bg-destructive-container hover:text-destructive"
                            aria-label="Delete"
                            onClick={() => setDeleting(r)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TabsContent>
          </div>
        </main>
      </Tabs>
      {controlFor && (
        <BusinessControlDialog
          key={controlFor.id}
          businessId={controlFor.id}
          businessName={controlFor.name}
          onClose={() => setControlFor(null)}
        />
      )}

      <CreateBusinessDialog open={createOpen} onOpenChange={setCreateOpen} />

      {deleting && (
        <DeleteBusinessDialog
          business={{
            id: deleting.id,
            name: deleting.name,
            account_status: deleting.account_status,
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function CreateBusinessDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const [type, setType] = useState<string | null>(null);
  const createOwner = useServerFn(createOwnerAccount);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerMobile, setOwnerMobile] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [reviewUrl, setReviewUrl] = useState("");
  const [status, setStatus] = useState<AccountStatus>("active");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<{ password: string; login: string } | null>(null);
  const [ownerNote, setOwnerNote] = useState<string | null>(null);

  function reset() {
    setType(null);
    setOwnerEmail("");
    setOwnerName("");
    setOwnerMobile("");
    setOwnerPassword("");
    setName("");
    setCity("");
    setPhone("");
    setReviewUrl("");
    setStatus("active");
    setCreated(null);
    setCredentials(null);
    setOwnerNote(null);
  }

  async function create() {
    if (!type) {
      toast.error("Choose a business category");
      return;
    }
    const email = ownerEmail.trim().toLowerCase();
    if (email && !EMAIL_RE.test(email)) {
      toast.error("Enter a valid owner email");
      return;
    }
    if (ownerMobile.trim() && !isValidMobile(ownerMobile)) {
      toast.error("Enter a valid owner mobile number");
      return;
    }
    if (reviewUrl.trim() && !/^https:\/\/\S+$/i.test(reviewUrl.trim())) {
      toast.error("Google review link must start with https://");
      return;
    }
    setBusy(true);
    try {
      const { data: id, error: idErr } = await supabase.rpc("generate_business_id");
      if (idErr || !id) throw idErr ?? new Error("Couldn't create an ID");
      const { error } = await supabase.from("businesses").insert({
        id,
        business_type: type,
        subscription_status: "demo",
        demo_end_date: demoEndDateFrom(new Date()),
        account_status: status,
        name: name.trim().slice(0, 200),
        location: city.trim().slice(0, 200),
        city: city.trim().slice(0, 100),
        phone: phone.trim().slice(0, 30),
        manual_review_url: reviewUrl.trim(),
      });
      if (error) throw error;
      const services = getDefaultServices(type).map((s, i) => ({
        business_id: id,
        name: s.name,
        emoji: s.emoji,
        position: i,
      }));
      const sv = await supabase.from("business_services").insert(services);
      if (sv.error) throw sv.error;
      setCreated(id);
      if (email || ownerMobile.trim()) {
        try {
          const r = await createOwner({
            data: {
              businessId: id,
              password: ownerPassword,
              owner: { fullName: ownerName, email, mobile: ownerMobile },
            },
          });
          if (r.linkedExisting)
            setOwnerNote(
              "This owner already had an account; the business is linked to it and they use their own password.",
            );
          else
            setCredentials({
              password: r.password ?? "",
              login: [email, r.mobile ? `+${r.mobile}` : ""].filter(Boolean).join(" or "),
            });
        } catch (e) {
          setOwnerNote(
            `Business created, but the owner login wasn't: ${e instanceof Error ? e.message : "unknown error"} You can add it from the key button in the list.`,
          );
        }
      }
      qc.invalidateQueries({ queryKey: ["admin-businesses"] });
      emitLiveSync({ domains: ["admin"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the business");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="glass max-h-[90dvh] max-w-3xl overflow-y-auto">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Business #{created} created</DialogTitle>
              <DialogDescription>
                It starts with a 7-day demo. Finish the setup or share the owner login.
              </DialogDescription>
            </DialogHeader>
            {credentials && <PasswordOnce {...credentials} />}
            {ownerNote && (
              <p className="rounded-xl border border-border p-3 text-sm">{ownerNote}</p>
            )}
            <div className="flex gap-2">
              <Input readOnly value={`${invitationOrigin()}/r/${created}`} />
              <Button
                variant="glass"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(`${invitationOrigin()}/r/${created}`)
                    .then(() => toast.success("Copied"))
                }
              >
                Copy
              </Button>
            </div>
            <DialogFooter className="gap-2">
              <Button asChild variant="glass">
                <a href={`/r/${created}`} target="_blank" rel="noreferrer">
                  Preview page
                </a>
              </Button>
              <Button asChild variant="hero">
                <Link
                  to="/manage/$businessId"
                  params={{ businessId: created }}
                  search={{ tab: "setup" }}
                >
                  Complete setup
                </Link>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Create a new business</DialogTitle>
              <DialogDescription>
                Pick a category — it fills in starter services you can edit later.
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {BUSINESS_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setType(t.id)}
                  aria-pressed={type === t.id}
                  className={`rounded-xl border p-3 text-left text-sm transition-colors ${type === t.id ? "border-primary bg-primary/10" : "border-border hover:bg-accent"}`}
                >
                  <CategoryIcon id={t.id} className="size-7 text-primary" />
                  <span className="mt-1 block leading-tight">{t.label}</span>
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="nb-name">Business name (optional)</Label>
                <Input
                  id="nb-name"
                  maxLength={200}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="nb-city">City (optional)</Label>
                <Input
                  id="nb-city"
                  maxLength={100}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="nb-phone">Business phone (optional)</Label>
                <Input
                  id="nb-phone"
                  type="tel"
                  maxLength={30}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Account status</Label>
                <Select value={status} onValueChange={(v) => setStatus(v as AccountStatus)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["active", "pending"] as const).map((st) => (
                      <SelectItem key={st} value={st} className="capitalize">
                        {st}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="nb-review">Google review link (optional)</Label>
                <Input
                  id="nb-review"
                  maxLength={500}
                  placeholder="https://g.page/r/…/review"
                  value={reviewUrl}
                  onChange={(e) => setReviewUrl(e.target.value)}
                />
              </div>
            </div>
            <fieldset className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-2">
              <legend className="px-1 text-sm font-medium">
                Owner login (optional — can be added later)
              </legend>
              <div className="grid gap-1.5">
                <Label htmlFor="owner-name">Owner full name</Label>
                <Input
                  id="owner-name"
                  maxLength={120}
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="owner-email">Login email</Label>
                <Input
                  id="owner-email"
                  type="email"
                  maxLength={255}
                  placeholder="owner@example.com"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="owner-mobile">Login mobile</Label>
                <Input
                  id="owner-mobile"
                  type="tel"
                  maxLength={20}
                  placeholder="98765 43210"
                  value={ownerMobile}
                  onChange={(e) => setOwnerMobile(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="owner-pw">Initial password</Label>
                <Input
                  id="owner-pw"
                  type="text"
                  autoComplete="off"
                  maxLength={200}
                  placeholder="Empty = generate a secure one"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                />
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                The owner signs in with the email or mobile and must change the password the first
                time. The business email shown to customers is set separately in the profile.
              </p>
            </fieldset>
            <DialogFooter>
              <Button variant="hero" onClick={create} disabled={busy || !type}>
                {busy && <Loader2 className="animate-spin" />} Create business
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
