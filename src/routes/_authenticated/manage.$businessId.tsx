import { createFileRoute, Link } from "@tanstack/react-router";
import { BusinessIdentifiers } from "@/components/ids/BusinessIdentifiers";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { ArrowLeft, ExternalLink, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppHeader } from "@/components/AppHeader";
import { FeedbackTab } from "@/components/manage/FeedbackTab";
import { SetupTab } from "@/components/manage/SetupTab";
import { QrTab } from "@/components/manage/QrTab";
import { PrintCardsTab } from "@/components/print-cards/PrintCardsTab";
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
import { PublicLinksTab } from "@/components/manage/PublicLinksTab";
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
import { customerWord, toolVisible } from "@/lib/category-features";
import { BusinessSwitcher } from "@/components/manage/BusinessSwitcher";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { buildManageNav, splitNavId } from "@/lib/manage-nav";
import { supabase } from "@/integrations/supabase/client";
import { useSession, useViewAs } from "@/hooks/use-auth";
import { hiddenInViewAs } from "@/lib/platform-admin";
import { AssistPanel } from "@/components/view-as/AssistPanel";
import { BillingTab } from "@/components/billing/BillingTab";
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
  "overview", "feedback", "drafts", "responses", "platforms", "insights", "qr", "print_cards", "invite",
  "growth", "landing", "leads", "content", "profile", "setup", "checklist", "ai", "journey",
  "links", "organisation", "locations", "activity", "staff", "roles", "attendance", "leave", "shifts",
  "crm", "customers", "quotes", "sales_reports", "appreciation", "appreciation_qr", "awards", "performance", "tasks", "announcements", "payroll", "hr_documents", "plan", "aiconfig", "access", "menu", "orders", "rooms", "shoots",
] as const;
const OWNER = { all: true, perms: [] as string[] };
type Tab = (typeof TABS)[number] | (string & {});

const BASE_NAV: { group: string; items: { id: Tab; label: string }[] }[] = [
  { group: "Reputation", items: [
    { id: "overview", label: "Dashboard" },
    { id: "responses", label: "Review reply studio" },
    { id: "platforms", label: "Review platforms" },
    { id: "drafts", label: "Customer review drafts" },
    { id: "feedback", label: "Customer feedback" },
    { id: "insights", label: "Review insights" },
    { id: "invite", label: "Staff QR & invitations" },
    { id: "qr", label: "QR poster & card" },
    { id: "print_cards", label: "Design Studio" },
  ] },
  { group: "Business growth", items: [
    { id: "growth", label: "Growth dashboard" },
    { id: "landing", label: "Landing pages" },
  ] },
  { group: "Sales & CRM", items: [
    { id: "crm", label: "Sales dashboard" },
    { id: "leads", label: "Pipeline & leads" },
    { id: "customers", label: "Customers" },
    { id: "quotes", label: "Quotations" },
    { id: "sales_reports", label: "Sales reports" },
  ] },
  { group: "AI content", items: [{ id: "content", label: "Content studio" }] },
  { group: "Organisation", items: [
    { id: "locations", label: "Locations & Service Areas" },
    { id: "organisation", label: "Branches & departments" },
    { id: "activity", label: "Activity log" },
  ] },
  { group: "People", items: [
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
  ] },
  { group: "Staff appreciation", items: [
    { id: "appreciation", label: "Appreciation dashboard" },
    { id: "appreciation_qr", label: "Employee QR codes" },
    { id: "awards", label: "Recognition & awards" },
  ] },
  { group: "Industry tools", items: [
    { id: "menu", label: "Menu & catalogue" },
    { id: "orders", label: "Table & online orders" },
    { id: "rooms", label: "Rooms & stays" },
    { id: "shoots", label: "Photo shoots & galleries" },
  ] },
  { group: "Settings", items: [
    { id: "profile", label: "Profile" },
    { id: "plan", label: "Plan payments" },
    { id: "links", label: "Public links & QR codes" },
    { id: "setup", label: "Business setup" },
    { id: "journey", label: "Customer journey" },
    { id: "checklist", label: "Review checklist" },
    { id: "ai", label: "AI review settings" },
    { id: "aiconfig", label: "AI & API configuration" },
    { id: "access", label: "Access & permissions" },
  ] },
];
// One merged menu: built-in sections plus every registry module, grouped like the product spec's sidebar.
const MODULE_GROUP_TO_SECTION: Record<string, string> = {
  Organisation: "Organisation", Operations: "Operations", "Inventory & purchasing": "Inventory & purchasing", Finance: "Finance", Customers: "Customers",
  Growth: "Growth & online presence", "AI & automation": "AI Studio & automation", "Reports & integrations": "Reports & integrations", "Services & agency": "Services & agency", Account: "Settings",
};
const BASE_TO_SECTION: Record<string, string> = { "Business growth": "Growth & online presence", "AI content": "AI Studio & automation" };
const SECTION_ORDER = ["Reputation", "Growth & online presence", "Sales & CRM", "Customers", "Operations", "Industry tools", "Inventory & purchasing", "Finance", "People", "Organisation", "AI Studio & automation", "Reports & integrations", "Services & agency", "Staff appreciation", "Settings"];
const NAV: { group: string; items: { id: Tab; label: string }[] }[] = SECTION_ORDER.map((group) => ({
  group,
  items: [
    ...BASE_NAV.filter((g) => (BASE_TO_SECTION[g.group] ?? g.group) === group).flatMap((g) => g.items),
    ...MODULES.filter((m) => MODULE_GROUP_TO_SECTION[m.group] === group).map((m) => ({ id: m.id as Tab, label: m.label })),
  ],
})).filter((g) => g.items.length > 0);

export const Route = createFileRoute("/_authenticated/manage/$businessId")({
  staticData: { sitemap: false },
  validateSearch: z.object({ tab: z.string().max(40).refine((t) => (TABS as readonly string[]).includes(t) || MODULE_IDS.has(t)).optional().catch(undefined), template: z.string().max(60).optional(), plan: z.string().max(30).optional(), months: z.union([z.literal(1), z.literal(12)]).optional() }),
  head: () => ({
    meta: [
      { title: "Manage business — ReviewGeniePro" },
      { name: "description", content: "Run your business: reviews, sales, staff, bookings, stock, invoices, support and growth in one place." },
      { property: "og:title", content: "Manage business — ReviewGeniePro" },
      { property: "og:description", content: "Run your business: reviews, sales, staff, bookings, stock, invoices, support and growth in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ManagePage,
});

function ManagePage() {
  const { businessId } = Route.useParams();
  const { tab, template, plan, months } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const { user } = useSession();
  const { data: viewAs, isLoading: viewAsLoading } = useViewAs(user?.id);
  // Admin View-As: read-only look at this one business; the database decides what can be read and blocks every change.
  const viewing = !!viewAs && viewAs.business_id === businessId;
  const { data, isLoading: dataLoading, error } = useQuery({
    queryKey: ["manage", businessId, viewing],
    queryFn: async () => {
      const [allowed, b, team, services] = await Promise.all([
        supabase.rpc("can_manage_business", { _business_id: businessId }),
        supabase.from("businesses").select("*").eq("id", businessId).maybeSingle(),
        supabase.from("business_team").select("id, name, gender, role").eq("business_id", businessId).order("position"),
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
      return { allowed: !!allowed.data || viewing, business: b.data, team: team.data ?? [], services: services.data ?? [] };
    },
  });

  const isLoading = dataLoading || viewAsLoading;
  const requested: Tab = tab ?? (data?.business?.setup_completed === false && !viewing ? "setup" : "overview");
  const current: Tab = viewing && hiddenInViewAs(requested) ? "overview" : requested;
  const go = (t: Tab, tpl?: string) => {
    const { tab: base, anchor } = splitNavId(t);
    void navigate({ search: tpl ? { tab: base as Tab, template: tpl } : { tab: base as Tab }, ...(anchor ? { hash: anchor } : {}), replace: true });
  };
  // Sections open lazily, so wait for a menu shortcut's target before scrolling to it.
  useEffect(() => {
    const anchor = typeof window === "undefined" ? "" : window.location.hash.slice(1);
    if (!anchor) return;
    let tries = 0; let frame = 0;
    const seek = () => { const el = document.getElementById(anchor); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); else if (tries++ < 120) frame = requestAnimationFrame(seek); };
    frame = requestAnimationFrame(seek);
    return () => cancelAnimationFrame(frame);
  });
  const biz = data?.business;
  const word = customerWord(biz?.business_type);
  const [menuQuery, setMenuQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const moduleAccess = useModuleAccess(data?.allowed ? businessId : undefined);
  const nav = buildManageNav(NAV, {
    current,
    allowed: (id) => !(viewing && hiddenInViewAs(id as Tab)) && !sectionHidden(id, moduleAccess),
    inMenu: (id) => toolVisible(biz?.business_type, id, biz?.tool_overrides),
  }).map((g) => ({ group: g.group, items: g.items.map((i) => (i.id === "customers" ? { ...i, label: word.many } : i)) }));
  const paused = data?.business && !data.allowed && ["suspended", "archived"].includes(data.business.account_status);

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
          <Link to="/dashboard"><ArrowLeft /> All businesses</Link>
        </Button>
        <BusinessSwitcher current={businessId} />
        {isLoading ? (
          <div className="glass h-40 animate-pulse rounded-2xl" />
        ) : paused ? (
          <div className="glass rounded-2xl p-8 text-center">
            <h1 className="text-xl font-semibold">This business account is {data?.business?.account_status}</h1>
            <p className="mt-2 text-sm text-muted-foreground">Managing it is paused. Please contact your ReviewGeniePro admin.</p>
          </div>
        ) : error || !data?.business || !data.allowed ? (
          <div className="glass rounded-2xl p-8 text-center">
            <h1 className="text-xl font-semibold">You don't have access to this business</h1>
            <p className="mt-2 text-sm text-muted-foreground">Ask your admin to register your email for it.</p>
          </div>
        ) : (
          <>
            {viewing && (
              <div className="mb-4 rounded-2xl border border-warning/60 bg-warning/10 p-3 text-sm">
                <b>Read-only view.</b> You see this business as its owner does. Saving, payments, publishing and deleting are blocked. Payroll, HR documents, staff advances, keys and integrations are hidden.
              </div>
            )}
            {data.business.account_status === "pending" && (
              <div className="mb-4 rounded-2xl border border-warning/60 bg-warning/10 p-3 text-sm">
                <b>Waiting for approval.</b> You can finish setting up your business now. Your public review and booking pages will go live once an admin approves your account.
              </div>
            )}
            {viewing && viewAs?.mode === "assist" && <AssistPanel session={viewAs} business={data.business} />}
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <BusinessIdentifiers id={data.business.id} bid={data.business.bid} compact />
                <h1 className="text-3xl font-bold">{data.business.name || "New business"}</h1>
                <p className="text-muted-foreground">{data.business.location}</p>
              </div>
              <Button asChild variant="glass">
                <a href={`/review/${data.business.bid}`} target="_blank" rel="noreferrer"><ExternalLink /> Open review page</a>
              </Button>
            </div>
            <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
              <nav aria-label="Business sections" className="lg:sticky lg:top-4 lg:self-start">
                <div className="lg:hidden">
                  <Select value={current} onValueChange={(v) => go(v as Tab)}>
                    <SelectTrigger aria-label="Section"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {nav.map((g) => (
                        <SelectGroup key={g.group}>
                          <SelectLabel>{g.group}</SelectLabel>
                          {g.items.map((i) => <SelectItem key={i.id} value={i.id}>{i.label}</SelectItem>)}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="hidden max-h-[calc(100vh-2rem)] gap-2 overflow-y-auto rounded-2xl border border-sidebar-border bg-sidebar p-3 text-sidebar-foreground shadow-[var(--shadow-card)] lg:grid">
                  <Input aria-label="Find a section" placeholder="Find a section…" value={menuQuery} onChange={(e) => setMenuQuery(e.target.value)} className="h-8" />
                  {nav.map((g) => {
                    const q = menuQuery.trim().toLowerCase();
                    const items = q ? g.items.filter((i) => i.label.toLowerCase().includes(q) || g.group.toLowerCase().includes(q)) : g.items;
                    if (!items.length) return null;
                    const openGroup = !!q || g.items.some((i) => i.id === current) || !!openGroups[g.group];
                    return (
                      <div key={g.group}>
                        <button type="button" aria-expanded={openGroup} onClick={() => setOpenGroups({ ...openGroups, [g.group]: !openGroup })} className="flex w-full items-center justify-between px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/60 hover:text-sidebar-foreground">
                          {g.group}<span aria-hidden>{openGroup ? "−" : "+"}</span>
                        </button>
                        {openGroup && <ul className="grid gap-0.5">
                          {items.map((i) => (
                            <li key={i.id}>
                              <button
                                type="button"
                                onClick={() => go(i.id as Tab)}
                                aria-current={current === i.id ? "page" : undefined}
                                className={cn("w-full rounded-lg px-2 py-1.5 text-left text-sm transition-colors", current === i.id ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground")}
                              >
                                {i.label}
                              </button>
                            </li>
                          ))}
                        </ul>}
                      </div>
                    );
                  })}
                  <Button type="button" variant="ghost" size="sm" className="justify-start text-muted-foreground" onClick={() => setMenuOpen(true)}>
                    <SlidersHorizontal /> Choose your tools
                  </Button>
                </div>
                <Button type="button" variant="ghost" size="sm" className="mt-2 text-muted-foreground lg:hidden" onClick={() => setMenuOpen(true)}>
                  <SlidersHorizontal /> Choose your tools
                </Button>
                {menuOpen && (
                  <MenuToolsDialog businessId={businessId} businessType={data.business.business_type} overrides={data.business.tool_overrides} open={menuOpen} onOpenChange={setMenuOpen} />
                )}
              </nav>
              <div className="min-w-0">
                {(() => { const g = nav.find((x) => x.items.some((i) => i.id === current)); const it = g?.items.find((i) => i.id === current); return g && it ? <p className="mb-3 text-xs text-muted-foreground" aria-label="Breadcrumb">{data.business.name || "Business"} › {g.group} › <span className="text-foreground">{it.label}</span></p> : null; })()}
                {sectionHidden(current, moduleAccess) ? <FeatureOffNotice /> : <>
                {current === "overview" && <OverviewTab business={data.business} onGo={(t, tpl) => go(t as Tab, tpl)} />}
                {current === "profile" && <ProfileTab key={data.business.updated_at} business={data.business} />}
                {current === "checklist" && <ChecklistTab businessId={businessId} businessType={data.business.business_type} />}
                {current === "ai" && <AiSettingsTab businessId={businessId} />}
                {current === "aiconfig" && <BusinessAiHub businessId={businessId} />}
                {current === "journey" && <JourneyTab businessId={businessId} />}
                {current === "feedback" && <FeedbackTab businessId={businessId} />}
                {current === "drafts" && <DraftsTab businessId={businessId} />}
                {current === "setup" && <SetupTab business={data.business} team={data.team} services={data.services} />}
                {current === "qr" && <QrTab business={data.business} />}
                {current === "print_cards" && <PrintCardsTab business={data.business} team={data.team} />}
                {current === "responses" && <ResponsesTab key={template ?? "all"} businessId={businessId} team={data.team} services={data.services} initialSource={template} />}
                {current === "platforms" && <PlatformsTab businessId={businessId} businessType={data.business.business_type} onReply={(src) => go("responses", src)} />}
                {current === "insights" && <InsightsTab businessId={businessId} />}
                {current === "invite" && <InviteTab business={data.business} team={data.team} services={data.services} />}
                {current === "growth" && <GrowthTab businessId={businessId} />}
                {current === "landing" && <LandingTab business={data.business} services={data.services} initialTemplate={template} />}
                {current === "leads" && <PipelineTab businessId={businessId} perms={OWNER} />}
                {current === "crm" && <CrmDashboardTab businessId={businessId} perms={OWNER} onGo={(t) => go(t)} />}
                {current === "customers" && <CustomersTab businessId={businessId} perms={OWNER} />}
                {current === "quotes" && <QuotationsTab businessId={businessId} perms={OWNER} />}
                {current === "sales_reports" && <SalesReportsTab businessId={businessId} perms={OWNER} />}
                {current === "content" && <ContentTab businessId={businessId} />}
                {current === "links" && <PublicLinksTab business={data.business} />}
                {current === "organisation" && <OrganisationTab businessId={businessId} />}
                {current === "locations" && <LocationsTab businessId={businessId} />}
                {current === "activity" && <ActivityTab businessId={businessId} />}
                {current === "access" && <AccessCenterTab businessId={businessId} />}
                {current === "staff" && <StaffTab businessId={businessId} perms={OWNER} />}
                {current === "roles" && <RolesTab businessId={businessId} />}
                {current === "attendance" && <AttendanceTab businessId={businessId} perms={OWNER} timezone={data.business.timezone} />}
                {current === "leave" && <LeaveTab businessId={businessId} perms={OWNER} />}
                {current === "appreciation" && <AppreciationTab businessId={businessId} perms={OWNER} timezone={data.business.timezone} />}
                {current === "appreciation_qr" && <AppreciationQrTab businessId={businessId} perms={OWNER} />}
                {current === "awards" && <AwardsTab businessId={businessId} perms={OWNER} timezone={data.business.timezone} />}
                {current === "tasks" && <TasksTab businessId={businessId} perms={OWNER} timezone={data.business.timezone} myName={data.business.owner_name || "Owner"} />}
                {current === "announcements" && <AnnouncementsTab businessId={businessId} perms={OWNER} />}
                {current === "performance" && <StaffPerformanceTab businessId={businessId} timezone={data.business.timezone} />}
                {current === "payroll" && <PayrollTab businessId={businessId} />}
                {current === "hr_documents" && <HrDocumentsTab businessId={businessId} />}
                {current === "plan" && <BillingTab businessId={businessId} {...(plan ? { selectedPlan: plan } : {})} {...(months !== undefined ? { selectedMonths: months } : {})} />}
                {current === "menu" && <MenuTab businessId={businessId} businessType={data.business.business_type ?? ""} />}
                {current === "orders" && <OrdersTab businessId={businessId} />}
                {current === "rooms" && <RoomsTab businessId={businessId} />}
                {current === "shoots" && <ShootsTab businessId={businessId} />}
                {current === "shifts" && <ShiftsTab businessId={businessId} perms={OWNER} timezone={data.business.timezone} />}
                {MODULE_IDS.has(current) && <ModuleView id={current} businessId={businessId} perms={OWNER} timezone={data.business.timezone} />}
                </>}
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
