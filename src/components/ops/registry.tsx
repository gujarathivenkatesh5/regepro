// One list of the ReviewGeniePro modules. The owner dashboard and the staff "My work" page both read it,
// so a module shows in the same place for everyone and only for people with one of its permissions.
// Real access is still decided by the database rules; this list only decides what appears in the menu.
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";
import type { ModuleProps } from "./common";
import { can, type Permission, type PermissionSet } from "@/lib/people-rules";

export type ModuleScreenProps = ModuleProps & {
  myStaffId?: string | undefined;
  onNavigate?: ((tab: string) => void) | undefined;
  hubManaged?: boolean | undefined;
  hideHeading?: boolean | undefined;
};
type Screen = LazyExoticComponent<ComponentType<ModuleScreenProps>>;
export type ModuleDef = {
  id: string;
  label: string;
  group: string;
  view: string[];
  screen: Screen;
  everyone?: boolean;
};

function load<T extends Record<string, unknown>>(
  imp: () => Promise<T>,
  name: keyof T,
  extraProps?: Partial<ModuleScreenProps>,
): Screen {
  return lazy(() =>
    imp().then((m) => ({
      default: function LoadedModuleScreen(props: ModuleScreenProps) {
        const Comp = m[name] as ComponentType<ModuleScreenProps>;
        return <Comp {...extraProps} {...props} />;
      },
    })),
  );
}
const fin = () => import("./FinanceScreens");
const inv = () => import("./InventoryScreens");
const bk = () => import("./BookingScreens");
const cal = () => import("./RoleCalendarPanel");
const pj = () => import("./ProjectScreens");
const sp = () => import("./SupportScreens");
const ls = () => import("./LoyaltyShopScreens");
const gr = () => import("./GrowthScreens");
const ai = () => import("./AiScreens");
const aiChat = () => import("./AiChatScreen");
const org = () => import("./OrgScreens");
const sv = () => import("./ServiceScreens");
const dr = () => import("./DataRequestScreens");
const posFloor = () => import("./RestaurantFloorPosPanel");
const kds = () => import("./KitchenBarDisplayPanel");
const runner = () => import("./RunnerDispatchPanel");
const hk = () => import("./HotelHousekeepingPanel");
const svcJobs = () => import("./ServiceDispatchPanel");
const ordersMod = () => import("../operations/OrdersTab");
const roomsMod = () => import("../operations/RoomsTab");
const shootsMod = () => import("../operations/ShootsTab");
const recipes = () => import("./RecipeTaxHardwarePanel");
const indHub = () => import("./IndustryToolsHub");
const brandHub = () => import("../growth/GrowthExpansionHub");
const uniOps = () => import("./UniversalOpsWorkspace");
const indSetup = () => import("../manage/IndustryModuleSetupPanel");
const worldwideHub = () => import("./WorldwideOsHub");
const customEngine = () => import("./FeatureCustomisationEngine");

export const MODULE_GROUPS = [
  "Organisation",
  "Operations",
  "Inventory & purchasing",
  "Finance",
  "Customers",
  "Growth",
  "AI & automation",
  "Reports & integrations",
  "Services & agency",
  "Account",
] as const;

export const MODULES: ModuleDef[] = [
  {
    id: "appointments",
    label: "Appointments",
    group: "Operations",
    view: ["bookings.view", "bookings.manage"],
    screen: load(bk, "AppointmentsScreen"),
  },
  {
    id: "pos_floor",
    label: "Floor & tables",
    group: "Operations",
    view: ["tables.manage", "bookings.view", "bookings.manage", "finance.manage"],
    screen: load(posFloor, "PosFloorScreen", { hubManaged: true }),
  },
  {
    id: "pos_billing",
    label: "POS billing",
    group: "Operations",
    view: ["pos.operate", "finance.view", "finance.manage", "bookings.manage"],
    screen: load(posFloor, "PosBillingScreen", { hubManaged: true }),
  },
  {
    id: "kds_kot",
    label: "Kitchen display (KOT)",
    group: "Operations",
    view: ["kitchen.manage", "orders.manage", "bookings.view", "bookings.manage", "queue.manage"],
    screen: load(kds, "KotScreen", { hubManaged: true }),
  },
  {
    id: "kds_bot",
    label: "Bar display (BOT)",
    group: "Operations",
    view: ["bar.manage", "orders.manage", "bookings.view", "bookings.manage", "queue.manage"],
    screen: load(kds, "BotScreen", { hubManaged: true }),
  },
  {
    id: "runner_pass",
    label: "Waiter pass & calls",
    group: "Operations",
    view: ["tables.manage", "kitchen.manage", "bar.manage", "orders.manage", "bookings.manage"],
    screen: load(runner, "RunnerPassScreen"),
  },
  {
    id: "dispatch_board",
    label: "Delivery & pickup dispatch",
    group: "Operations",
    view: ["delivery.manage", "orders.manage", "tables.manage", "pos.operate", "shop.manage"],
    screen: load(runner, "DispatchBoardScreen"),
  },
  {
    id: "orders",
    label: "Table & online orders",
    group: "Operations",
    view: ["orders.manage", "delivery.manage", "tables.manage", "kitchen.manage", "bar.manage", "pos.operate", "shop.manage"],
    screen: lazy(() =>
      ordersMod().then((m) => ({
        default: function OrdersScreenWrapper(props: ModuleScreenProps) {
          return (
            <m.OrdersTab
              businessId={props.businessId}
              {...(props.hideHeading !== undefined ? { hideHeading: props.hideHeading } : {})}
            />
          );
        },
      })),
    ),
  },
  {
    id: "rooms",
    label: "Rooms & stays",
    group: "Operations",
    view: ["rooms.manage", "bookings.view", "bookings.manage"],
    screen: lazy(() =>
      roomsMod().then((m) => ({
        default: function RoomsScreenWrapper(props: ModuleScreenProps) {
          return (
            <m.RoomsTab
              businessId={props.businessId}
              {...(props.hideHeading !== undefined ? { hideHeading: props.hideHeading } : {})}
            />
          );
        },
      })),
    ),
  },
  {
    id: "housekeeping",
    label: "Housekeeping & turnovers",
    group: "Operations",
    view: ["housekeeping.manage", "rooms.manage", "bookings.manage"],
    screen: load(hk, "HousekeepingScreen"),
  },
  {
    id: "shoots",
    label: "Photo shoots & galleries",
    group: "Operations",
    view: ["shoots.manage", "projects.view", "projects.manage"],
    screen: lazy(() =>
      shootsMod().then((m) => ({
        default: function ShootsScreenWrapper(props: ModuleScreenProps) {
          return (
            <m.ShootsTab
              businessId={props.businessId}
              {...(props.hideHeading !== undefined ? { hideHeading: props.hideHeading } : {})}
              {...(props.onNavigate ? { onNavigate: props.onNavigate } : {})}
            />
          );
        },
      })),
    ),
  },
  {
    id: "service_jobs",
    label: "Service jobs & work orders",
    group: "Operations",
    view: ["service_jobs.manage", "bookings.manage", "projects.manage"],
    screen: load(svcJobs, "ServiceJobsScreen"),
  },
  {
    id: "reservations",
    label: "Reservations & waitlist",
    group: "Operations",
    view: ["tables.manage", "bookings.view", "bookings.manage", "queue.manage"],
    screen: load(posFloor, "ReservationsScreen", { hubManaged: true }),
  },
  {
    id: "recipes_reports",
    label: "Recipes, GST & printers",
    group: "Operations",
    view: ["inventory.view", "inventory.manage", "finance.manage"],
    screen: load(recipes, "OpsRecipesReportsScreen"),
  },
  {
    id: "industry_tools",
    label: "Industry tools hub",
    group: "Operations",
    view: [
      "service_jobs.manage",
      "bookings.view",
      "bookings.manage",
      "projects.view",
      "projects.manage",
      "shoots.manage",
      "rooms.manage",
      "housekeeping.manage",
      "orders.manage",
      "pos.operate",
      "inventory.view",
      "inventory.manage",
    ],
    screen: lazy(() =>
      indHub().then((m) => ({
        default: function IndustryToolsScreenWrapper(props: ModuleScreenProps) {
          return (
            <m.IndustryToolsHub
              businessId={props.businessId}
              perms={props.perms}
              myStaffId={props.myStaffId}
              {...(props.onNavigate ? { onNavigate: props.onNavigate } : {})}
            />
          );
        },
      })),
    ),
  },
  {
    id: "universal_workspace",
    label: "Assets, kits & blueprints",
    group: "Operations",
    view: [
      "projects.view",
      "projects.manage",
      "shoots.manage",
      "service_jobs.manage",
      "inventory.view",
      "inventory.manage",
      "rooms.manage",
      "bookings.manage",
    ],
    screen: load(uniOps, "UniversalWorkspaceScreen"),
  },
  {
    id: "industry_setup",
    label: "Industry & module setup",
    group: "Account",
    view: [],
    screen: lazy(() =>
      indSetup().then((m) => ({
        default: function IndustrySetupScreenWrapper(props: ModuleScreenProps) {
          return (
            <m.IndustryModuleSetupPanel
              businessId={props.businessId}
              {...(props.onNavigate ? { onOpenTab: props.onNavigate } : {})}
            />
          );
        },
      })),
    ),
  },
  {
    id: "worldwide_hub",
    label: "Inbox, portal & billing",
    group: "Customers",
    view: [
      "crm.view",
      "crm.own",
      "crm.manage",
      "quotes.manage",
      "finance.view",
      "finance.manage",
      "marketing.manage",
      "integrations.manage",
      "workflows.manage",
    ],
    screen: load(worldwideHub, "WorldwideOsHub"),
  },
  {
    id: "customisation_engine",
    label: "Feature customisation",
    group: "Account",
    view: ["projects.manage", "shoots.manage", "bookings.manage", "crm.manage"],
    screen: load(customEngine, "FeatureCustomisationEngine"),
  },
  {
    id: "calendars",
    label: "Calendars & upcoming tasks",
    group: "Operations",
    view: [],
    everyone: true,
    screen: load(cal, "RoleCalendarModuleView"),
  },
  {
    id: "booking_page",
    label: "Online booking page",
    group: "Operations",
    view: ["bookings.manage"],
    screen: load(bk, "BookingSettingsScreen"),
  },
  {
    id: "booking_rules",
    label: "Blocked times & special days",
    group: "Operations",
    view: ["bookings.manage"],
    screen: load(bk, "BookingCalendarRulesScreen"),
  },
  {
    id: "queue",
    label: "Queue tokens",
    group: "Operations",
    view: ["queue.manage", "bookings.view"],
    screen: load(bk, "QueueScreen"),
  },
  {
    id: "projects",
    label: "Projects",
    group: "Operations",
    view: ["projects.view", "projects.manage"],
    screen: load(pj, "ProjectsScreen"),
  },
  {
    id: "products",
    label: "Products & services",
    group: "Inventory & purchasing",
    view: ["inventory.view", "inventory.manage"],
    screen: load(inv, "ProductsScreen"),
  },
  {
    id: "stock",
    label: "Stock & ledger",
    group: "Inventory & purchasing",
    view: ["inventory.view", "inventory.manage"],
    screen: load(inv, "StockScreen"),
  },
  {
    id: "warehouses",
    label: "Warehouses",
    group: "Inventory & purchasing",
    view: ["inventory.view", "inventory.manage"],
    screen: load(inv, "WarehousesScreen"),
  },
  {
    id: "suppliers",
    label: "Suppliers",
    group: "Inventory & purchasing",
    view: ["purchasing.manage", "inventory.view"],
    screen: load(inv, "SuppliersScreen"),
  },
  {
    id: "purchase_orders",
    label: "Purchase orders",
    group: "Inventory & purchasing",
    view: ["purchasing.manage", "inventory.view"],
    screen: load(inv, "PurchaseOrdersScreen"),
  },
  {
    id: "finance",
    label: "Finance dashboard",
    group: "Finance",
    view: ["finance.view", "finance.manage"],
    screen: load(fin, "FinanceDashboard"),
  },
  {
    id: "invoices",
    label: "Invoices & payments",
    group: "Finance",
    view: ["finance.view", "finance.manage"],
    screen: load(fin, "InvoicesScreen"),
  },
  {
    id: "expenses",
    label: "Expenses",
    group: "Finance",
    view: ["finance.view", "finance.manage", "expenses.approve"],
    screen: load(fin, "ExpensesScreen"),
    everyone: true,
  },
  {
    id: "budgets",
    label: "Budgets",
    group: "Finance",
    view: ["finance.view", "finance.manage"],
    screen: load(fin, "BudgetsScreen"),
  },
  {
    id: "advances",
    label: "Staff advances & loans",
    group: "Finance",
    view: ["finance.manage", "payroll.manage"],
    screen: load(fin, "AdvancesScreen"),
  },
  {
    id: "tickets",
    label: "Support tickets",
    group: "Customers",
    view: ["support.view", "support.manage"],
    screen: load(sp, "TicketsScreen"),
  },
  {
    id: "loyalty",
    label: "Loyalty & referrals",
    group: "Customers",
    view: [
      "loyalty.manage",
      "loyalty.view",
      "loyalty.enrol",
      "loyalty.earn",
      "loyalty.redeem",
      "loyalty.sell",
      "loyalty.correct",
      "loyalty.referrals",
    ],
    screen: load(ls, "LoyaltyScreen"),
  },
  {
    id: "promotions",
    label: "Vouchers & coupons",
    group: "Customers",
    view: [
      "promotions.view",
      "promotions.create",
      "promotions.manage",
      "promotions.redeem",
      "promotions.approve",
      "promotions.reports",
      "loyalty.manage",
    ],
    screen: load(() => import("./BusinessPromotionsPanel"), "PromotionsScreen"),
  },
  {
    id: "shop",
    label: "Online shop",
    group: "Customers",
    view: ["shop.manage"],
    screen: load(ls, "ShopScreen"),
  },
  {
    id: "approvals",
    label: "Approvals",
    group: "Organisation",
    view: ["approvals.decide"],
    screen: load(org, "ApprovalsScreen"),
    everyone: true,
  },
  {
    id: "org_units",
    label: "Regions, zones & teams",
    group: "Organisation",
    view: ["org.manage", "staff.view"],
    screen: load(org, "OrgUnitsScreen"),
  },
  {
    id: "invitations",
    label: "Staff invitations",
    group: "Organisation",
    view: ["staff.manage"],
    screen: load(org, "InvitationsScreen"),
  },
  {
    id: "exits",
    label: "Exits & handover",
    group: "Organisation",
    view: ["org.manage", "staff.view"],
    screen: load(org, "ExitsScreen"),
  },
  {
    id: "workflows",
    label: "Workflows",
    group: "Organisation",
    view: ["workflows.manage"],
    screen: load(org, "WorkflowsScreen"),
    everyone: true,
  },
  {
    id: "templates",
    label: "Industry templates",
    group: "Organisation",
    view: ["org.manage"],
    screen: load(org, "IndustryTemplatesScreen"),
  },
  {
    id: "custom_fields",
    label: "Custom fields",
    group: "Organisation",
    view: [],
    screen: load(org, "CustomFieldsScreen"),
  },
  {
    id: "seo_audit",
    label: "Website check (SEO)",
    group: "Growth",
    view: ["seo.view", "seo.manage"],
    screen: load(gr, "SeoAuditScreen"),
  },
  {
    id: "repairs",
    label: "Repair Centre",
    group: "Growth",
    view: ["seo.view", "seo.manage"],
    screen: load(gr, "RepairCentreScreen"),
  },
  {
    id: "google_profile",
    label: "Google Business Profile",
    group: "Growth",
    view: ["seo.view", "seo.manage"],
    screen: load(gr, "GoogleProfileScreen"),
  },
  {
    id: "listings",
    label: "Listings manager",
    group: "Growth",
    view: ["seo.view", "seo.manage"],
    screen: load(gr, "ListingsScreen"),
  },
  {
    id: "keywords",
    label: "Keywords & rank tracking",
    group: "Growth",
    view: ["seo.view", "seo.manage"],
    screen: load(gr, "KeywordsScreen"),
  },
  {
    id: "competitors",
    label: "Competitors",
    group: "Growth",
    view: ["seo.view", "seo.manage"],
    screen: load(gr, "CompetitorsScreen"),
  },
  {
    id: "campaigns",
    label: "Campaigns",
    group: "Growth",
    view: ["marketing.manage"],
    screen: load(gr, "CampaignsScreen"),
  },
  {
    id: "content_calendar",
    label: "Content calendar",
    group: "Growth",
    view: ["marketing.manage"],
    screen: load(gr, "ContentCalendarScreen"),
  },
  {
    id: "media",
    label: "Media library",
    group: "Growth",
    view: ["marketing.manage"],
    screen: load(gr, "MediaLibraryScreen"),
  },
  {
    id: "growth_brand_hub",
    label: "Growth & Brand Studio",
    group: "Growth",
    view: ["marketing.manage", "seo.manage"],
    screen: load(brandHub, "GrowthBrandStudioScreen"),
  },
  {
    id: "ai_studio",
    label: "AI Studio",
    group: "AI & automation",
    view: ["ai.use"],
    screen: load(ai, "AiStudioScreen"),
  },
  {
    id: "ai_chat",
    label: "AI Chat",
    group: "AI & automation",
    view: ["ai.use"],
    screen: load(aiChat, "AiChatScreen"),
  },
  {
    id: "attendance_insights",
    label: "Attendance insights",
    group: "AI & automation",
    view: ["attendance.approve", "attendance.view"],
    screen: load(ai, "AttendanceInsightsScreen"),
  },
  {
    id: "automations",
    label: "Automations",
    group: "AI & automation",
    view: ["automation.manage"],
    screen: load(ai, "AutomationsScreen"),
  },
  {
    id: "reports",
    label: "Report builder",
    group: "Reports & integrations",
    view: ["reports.view"],
    screen: load(ai, "ReportsScreen"),
  },
  {
    id: "integrations",
    label: "Integrations & Social Media",
    group: "Reports & integrations",
    view: ["integrations.manage"],
    screen: load(ai, "IntegrationsScreen"),
  },
  {
    id: "marketplace",
    label: "Professional services",
    group: "Services & agency",
    view: [],
    screen: load(sv, "MarketplaceScreen"),
  },
  {
    id: "client_approvals",
    label: "Client approvals",
    group: "Services & agency",
    view: ["marketing.manage"],
    screen: load(sv, "ClientApprovalsScreen"),
  },
  {
    id: "agency",
    label: "Agency & franchise",
    group: "Services & agency",
    view: [],
    screen: load(sv, "AgencyScreen"),
  },
  {
    id: "billing",
    label: "Plan & billing",
    group: "Account",
    view: [],
    screen: load(sv, "BillingScreen"),
  },
  {
    id: "data_requests",
    label: "Data & deletion requests",
    group: "Account",
    view: ["crm.manage", "staff.manage"],
    screen: load(dr, "DataRequestsScreen"),
  },
];

export const MODULE_IDS = new Set(MODULES.map((m) => m.id));

export function canSeeModule(m: ModuleDef, perms: PermissionSet): boolean {
  return perms.all || !!m.everyone || m.view.some((p) => can(perms, p as Permission));
}

export function ModuleView({ id, ...props }: ModuleScreenProps & { id: string }) {
  const m = MODULES.find((x) => x.id === id);
  if (!m) return null;
  const S = m.screen;
  return (
    <Suspense fallback={<div className="glass h-48 animate-pulse rounded-2xl" />}>
      <S {...props} />
    </Suspense>
  );
}
