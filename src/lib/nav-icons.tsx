import type { ComponentType } from "react";
import { categoryIcon } from "@/components/icons/CategoryIcon";
import { usesFoodDietaryCategory } from "@/lib/feature-registry";
import {
  Activity,
  AppWindow,
  Award,
  BadgeIndianRupee,
  BadgePercent,
  Banknote,
  BarChart3,
  BedDouble,
  Bell,
  BookOpen,
  Bookmark,
  Bot,
  Boxes,
  BrainCircuit,
  BrickWall,
  Briefcase,
  Brush,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarDays,
  Camera,
  Car,
  CheckCircle2,
  ChefHat,
  Church,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Cog,
  Coins,
  Compass,
  ConciergeBell,
  CreditCard,
  Crown,
  Database,
  DollarSign,
  Dumbbell,
  Eye,
  Factory,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  FolderKanban,
  FolderTree,
  Gauge,
  Gem,
  Gift,
  GitBranch,
  Globe,
  GraduationCap,
  Hammer,
  Handshake,
  HardHat,
  Hash,
  Headset,
  HeartHandshake,
  HeartPulse,
  History,
  Hotel,
  Image,
  KanbanSquare,
  KeyRound,
  Landmark,
  Laptop,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  LineChart,
  Link2,
  ListChecks,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Microscope,
  Network,
  Nfc,
  Package,
  Palette,
  PartyPopper,
  PawPrint,
  Percent,
  PieChart,
  Plane,
  Plug,
  Printer,
  QrCode,
  Radar,
  Receipt,
  Repeat,
  Rocket,
  Scale,
  ScanLine,
  Scissors,
  ScrollText,
  Search,
  Send,
  Settings,
  Settings2,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Stamp,
  Star,
  Stethoscope,
  Store,
  Tag,
  Target,
  Ticket,
  Tractor,
  Trash2,
  TrendingUp,
  Truck,
  UserCheck,
  UserCog,
  UserMinus,
  UserPlus,
  Users,
  Utensils,
  UtensilsCrossed,
  Video,
  Wallet,
  Warehouse,
  Workflow,
  Wrench,
  Zap,
} from "lucide-react";

export type NavIconComponent = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
export type NavIconContext = {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
};

const MANAGE_GROUP_ICONS: Record<string, NavIconComponent> = {
  "Overview & Reputation": LayoutDashboard,
  "Sales, CRM & Loyalty": Handshake,
  "Growth & SEO": Rocket,
  Operations: Layers,
  "Inventory & Finance": Boxes,
  "Team & Organisation": Users,
  "AI & Settings": BrainCircuit,
  Reputation: Star,
  "Growth & online presence": Rocket,
  "Sales & CRM": Handshake,
  Customers: Users,
  "Industry tools": Store,
  "Inventory & purchasing": Boxes,
  Finance: Wallet,
  People: UserCog,
  Organisation: Building2,
  "AI Studio & automation": BrainCircuit,
  "Reports & integrations": BarChart3,
  "Services & agency": Briefcase,
  "Staff appreciation": Award,
  Settings: Settings,
  "More tools (not in your menu)": LayoutGrid,
};

const MANAGE_ITEM_ICONS: Record<string, NavIconComponent> = {
  // Reputation
  overview: LayoutDashboard,
  responses: MessageSquareText,
  platforms: Globe,
  drafts: FileText,
  feedback: MessageSquare,
  insights: BarChart3,
  qr: QrCode,
  print_cards: QrCode,
  invite: Send,
  // Growth & online presence
  growth: TrendingUp,
  landing: LayoutGrid,
  seo_audit: Search,
  google_profile: MapPin,
  listings: Compass,
  keywords: Tag,
  competitors: Radar,
  campaigns: Megaphone,
  content_calendar: CalendarDays,
  media: Image,
  growth_brand_hub: Rocket,
  // Sales & CRM
  crm: PieChart,
  leads: KanbanSquare,
  customers: Users,
  quotes: FileSpreadsheet,
  sales_reports: LineChart,
  // Customers
  tickets: LifeBuoy,
  loyalty: Stamp,
  "loyalty#balance-cards": CreditCard,
  "loyalty#stamp-cards": Stamp,
  "loyalty#visit-packs": CalendarCheck,
  "loyalty#personal-vouchers": Ticket,
  promotions: BadgePercent,
  shop: ShoppingBag,
  data_requests: Database,
  // Operations
  appointments: CalendarCheck,
  calendars: CalendarDays,
  booking_page: Globe,
  booking_rules: SlidersHorizontal,
  queue: Clock,
  reservations: ConciergeBell,
  pos_floor: Utensils,
  pos_billing: Receipt,
  kds_kot: ChefHat,
  kds_bot: ConciergeBell,
  runner_pass: Send,
  dispatch_board: Truck,
  housekeeping: BedDouble,
  service_jobs: Wrench,
  repairs: Wrench,
  projects: FolderKanban,
  recipes_reports: ClipboardList,
  industry_tools: LayoutGrid,
  universal_workspace: Layers,
  industry_setup: Settings2,
  worldwide_hub: Globe,
  customisation_engine: Palette,
  // Industry tools
  menu: Utensils,
  orders: ShoppingCart,
  rooms: BedDouble,
  shoots: Camera,
  // Inventory & purchasing
  products: Package,
  stock: Boxes,
  warehouses: Warehouse,
  suppliers: Truck,
  purchase_orders: ClipboardCheck,
  // Finance
  finance: Wallet,
  invoices: Receipt,
  expenses: BanknoteIconFallback,
  budgets: Calculator,
  advances: Coins,
  // People
  staff: Users,
  performance: Gauge,
  tasks: ListChecks,
  announcements: Megaphone,
  attendance: Clock,
  attendance_insights: LineChart,
  leave: CalendarDays,
  shifts: Repeat,
  payroll: BadgeIndianRupee,
  hr_documents: FileCheck2,
  roles: ShieldCheck,
  // Organisation
  locations: MapPin,
  organisation: Building2,
  org_units: FolderTree,
  invitations: UserPlus,
  exits: UserMinus,
  approvals: CheckCircle2,
  activity: History,
  // AI Studio & automation
  content: Sparkles,
  ai_studio: BrainCircuit,
  ai_chat: Bot,
  automations: Workflow,
  workflows: GitBranch,
  // Reports & integrations
  reports: BarChart3,
  integrations: Plug,
  // Services & agency
  marketplace: Store,
  client_approvals: ClipboardCheck,
  agency: Briefcase,
  // Staff appreciation
  appreciation: HeartHandshake,
  appreciation_qr: QrCode,
  awards: Award,
  // Settings
  profile: Building2,
  plan: CreditCard,
  billing: CreditCard,
  links: Link2,
  setup: Settings2,
  journey: Compass,
  page_design: Palette,
  checklist: ClipboardCheck,
  templates: FileText,
  custom_fields: ListChecks,
  ai: Sparkles,
  aiconfig: KeyRound,
  access: Lock,
};

function BanknoteIconFallback(props: { className?: string; "aria-hidden"?: boolean }) {
  return <DollarSign {...props} />;
}

function catalogueIconForContext(ctx?: NavIconContext): NavIconComponent {
  if (!ctx?.businessType && !ctx?.industryCategory) return Utensils;
  if (usesFoodDietaryCategory(ctx)) return UtensilsCrossed;
  if (ctx.industryCategory === "sports_fitness_wellness") return Dumbbell;
  if (ctx.industryCategory === "hospitality_tourism") return Hotel;
  if (ctx.industryCategory === "print_signage" || ctx.businessType === "media_printing_advertising") {
    return Printer;
  }
  switch (ctx.businessType) {
    case "beauty_personal_care":
      return Scissors;
    case "healthcare_wellness":
      return Stethoscope;
    case "automotive":
      return Car;
    case "photography_videography":
      return Camera;
    case "events_entertainment":
      return PartyPopper;
    case "jewelry_accessories":
      return Gem;
    case "fashion_lifestyle":
      return Shirt;
    case "retail_ecommerce":
      return ShoppingBag;
    case "education_coaching":
      return BookOpen;
    case "travel_tourism":
      return Plane;
    case "real_estate_construction":
      return Building2;
    case "building_materials_hardware":
      return BrickWall;
    case "home_services_repairs":
      return Wrench;
    case "legal_notary_compliance":
      return Scale;
    case "finance_banking":
      return Banknote;
    case "business_professional_services":
      return Briefcase;
    case "technology_communication":
      return Laptop;
    case "manufacturing_industrial":
      return Factory;
    case "pets_agriculture_nature":
      return PawPrint;
    case "farming_rural_agritech":
      return Tractor;
    case "rentals_leasing":
      return KeyRound;
    case "chemical_pharma_distribution":
      return FlaskConical;
    case "publishing_stationery":
      return BookOpen;
    case "government_public_services":
      return Landmark;
    case "religious_astrological_spiritual":
      return Church;
    default:
      return categoryIcon(ctx.industryCategory, ctx.businessType) || Store;
  }
}

function resolveContextualNavIcon(id: string, ctx?: NavIconContext): NavIconComponent | null {
  if (!ctx || (!ctx.businessType && !ctx.industryCategory)) return null;
  const isFood = usesFoodDietaryCategory(ctx);
  if (id === "menu") return catalogueIconForContext(ctx);
  if (id === "pos_floor" || id === "pos_tables") {
    return isFood ? Utensils : catalogueIconForContext(ctx);
  }
  if (id === "kds_kot") return isFood ? ChefHat : Truck;
  if (id === "kds_bot") return isFood ? ConciergeBell : Package;
  if (id === "runner_pass") return isFood ? Send : Truck;
  if (id === "verticals" || id === "industry_tools") {
    if (ctx.industryCategory === "sports_fitness_wellness") return Dumbbell;
    return categoryIcon(ctx.industryCategory, ctx.businessType);
  }
  if (id === "universal_workspace") {
    if (ctx.businessType === "beauty_personal_care") return Brush;
    if (ctx.businessType === "healthcare_wellness") return Microscope;
    if (ctx.businessType === "automotive") return Cog;
    if (ctx.businessType === "photography_videography") return Video;
    if (ctx.industryCategory === "sports_fitness_wellness") return Dumbbell;
    return Layers;
  }
  if (id === "service_jobs") {
    if (ctx.businessType === "beauty_personal_care") return Sparkles;
    if (ctx.businessType === "healthcare_wellness") return HeartPulse;
    if (ctx.businessType === "automotive") return Wrench;
    if (ctx.businessType === "photography_videography") return Video;
    return Wrench;
  }
  if (id === "projects") {
    if (ctx.businessType === "photography_videography") return Camera;
    if (ctx.businessType === "beauty_personal_care") return Crown;
    if (ctx.businessType === "healthcare_wellness") return HeartPulse;
    if (ctx.businessType === "automotive") return Wrench;
    if (ctx.businessType === "education_coaching") return GraduationCap;
    if (ctx.businessType === "events_entertainment") return PartyPopper;
    if (ctx.businessType === "real_estate_construction") return HardHat;
    if (ctx.businessType === "media_printing_advertising") return Megaphone;
    if (ctx.businessType === "technology_communication") return Laptop;
    return FolderKanban;
  }
  if (id === "queue") {
    if (ctx.businessType === "healthcare_wellness") return Stethoscope;
    if (ctx.businessType === "beauty_personal_care") return Scissors;
    return Clock;
  }
  if (id === "appointments") {
    if (ctx.businessType === "beauty_personal_care") return Sparkles;
    if (ctx.businessType === "healthcare_wellness") return Stethoscope;
    return CalendarCheck;
  }
  return null;
}

export function manageGroupIcon(group: string, ctx?: NavIconContext): NavIconComponent {
  if (group === "Industry tools" && ctx && (ctx.businessType || ctx.industryCategory)) {
    return categoryIcon(ctx.industryCategory, ctx.businessType);
  }
  return MANAGE_GROUP_ICONS[group] ?? Layers;
}

export function manageItemIcon(id: string, ctx?: NavIconContext): NavIconComponent {
  const contextual = resolveContextualNavIcon(id, ctx);
  if (contextual) return contextual;
  return MANAGE_ITEM_ICONS[id] ?? LayoutGrid;
}

// ---------- Master Admin sidebar icons ----------

const ADMIN_SECTION_ICONS: Record<string, NavIconComponent> = {
  "Overview & Accounts": LayoutDashboard,
  "Businesses & Organizations": Building2,
  "Finance & Commercial": Wallet,
  "Security & Audit": ShieldCheck,
  "Platform & AI": BrainCircuit,
};

const ADMIN_TAB_ICONS: Record<string, NavIconComponent> = {
  overview: LayoutDashboard,
  accounts: UserCog,
  businesses: Store,
  directory: Eye,
  orgs: Network,
  deleted: Trash2,
  finance: BadgeIndianRupee,
  plans: CreditCard,
  billing: Receipt,
  growth: TrendingUp,
  commercial: DollarSign,
  promotions: BadgePercent,
  loyalty: Stamp,
  loyalty_limits: Scale,
  referral_settings: Share2,
  wallets: Wallet,
  digital_wallets: Smartphone,
  modules: Layers,
  redirects: Link2,
  access: Lock,
  requests: ShieldAlert,
  team: Users,
  activity: History,
  viewas: Eye,
  health: Activity,
  ai: BrainCircuit,
  categories: FolderTree,
  smart: Nfc,
  bulk: QrCode,
  svg: Palette,
  qr_templates: ScanLine,
  templates: ClipboardList,
  brand: Megaphone,
  ads: Target,
  marketplace: ShoppingBag,
};

export function adminSectionIcon(section: string): NavIconComponent {
  return ADMIN_SECTION_ICONS[section] ?? Layers;
}

export function adminTabIcon(tab: string): NavIconComponent {
  return ADMIN_TAB_ICONS[tab] ?? LayoutGrid;
}

const GROWTH_SECTION_ICONS: Record<string, NavIconComponent> = {
  overview: BarChart3,
  gifts: Gift,
  offers: Ticket,
  coupons: BadgePercent,
  vouchers: Ticket,
  discounts: Percent,
  campaigns: Megaphone,
  marketing: Rocket,
  deals: Handshake,
  plans: CreditCard,
  referrals: Share2,
  wallet: Wallet,
  affiliates: Users,
  disputes: ShieldAlert,
  attribution: Compass,
  "commission-rules": Scale,
  "affiliate-leads": KanbanSquare,
  "coupon-report": FileSpreadsheet,
  fraud: Shield,
};

export function growthSectionIcon(id: string): NavIconComponent {
  return GROWTH_SECTION_ICONS[id] ?? TrendingUp;
}

const AI_SECTION_ICONS: Record<string, NavIconComponent> = {
  overview: Gauge,
  speed: Zap,
  winners: Target,
  schedule: Clock,
  custom_policy: SlidersHorizontal,
  directory: Compass,
  connected: KeyRound,
  saved: Database,
  diagnostics: Activity,
  playground: Zap,
  logs: ScrollText,
  access: ShieldCheck,
  routing: Workflow,
  permissions: Lock,
  general: Settings2,
};

export function aiSectionIcon(id: string): NavIconComponent {
  return AI_SECTION_ICONS[id] ?? BrainCircuit;
}

const API_CENTER_ICONS: Record<string, NavIconComponent> = {
  categories: Plug,
  oauth: AppWindow,
  shortcuts: Bookmark,
  places: MapPin,
  credentials: KeyRound,
  health: Activity,
  tools: Hash,
  accounts: Link2,
};

export function apiCenterTabIcon(id: string): NavIconComponent {
  return API_CENTER_ICONS[id] ?? Plug;
}

// ---------- Staff Workplace tabs ----------

const WORK_TAB_ICONS: Record<string, NavIconComponent> = {
  me: LayoutDashboard,
  my_tasks: ListChecks,
  news: Megaphone,
  performance: Gauge,
  appreciation: HeartHandshake,
  payslips: BadgeIndianRupee,
  my_documents: FileCheck2,
  attendance: Clock,
  leave: CalendarDays,
  staff: Users,
  team_tasks: ClipboardCheck,
  team_news: Mail,
  team_performance: BarChart3,
  shifts: Repeat,
  payroll: Wallet,
  hr_documents: FileText,
  crm: PieChart,
  leads: KanbanSquare,
  customers: UserCheck,
  quotes: FileSpreadsheet,
  reports: LineChart,
  team_appreciation: Award,
  employee_qr: QrCode,
  awards: Award,
  tickets: Headset,
  campaigns: MessageCircle,
  landmark: Landmark,
};

const INDUSTRY_MODULE_ICONS: Record<string, NavIconComponent> = {
  retail: ShoppingBag,
  supermarket: ShoppingCart,
  salon: Scissors,
  clinic: Stethoscope,
  gym: Dumbbell,
  hotel: Hotel,
  education: GraduationCap,
  jewellery: Gem,
  automobile: Car,
  services: Wrench,
};

export function industryModuleIcon(key: string): NavIconComponent {
  return INDUSTRY_MODULE_ICONS[key] ?? Wrench;
}

export function workTabIcon(id: string, ctx?: NavIconContext): NavIconComponent {
  const contextual = resolveContextualNavIcon(id, ctx);
  if (contextual) return contextual;
  return WORK_TAB_ICONS[id] ?? MANAGE_ITEM_ICONS[id] ?? LayoutGrid;
}
