// Pure rules & helpers for the unified Role & Category Upcoming Tasks & Calendar view.
// Covered by src/test/calendar-tasks-rules.test.ts.

import {
  extractSessionCategoryTeams,
  normalizeCategoryTeams,
  type CategoryTeamAssignment,
} from "./multi-session-quote";
import { WEEKDAYS } from "./people-rules";
import { TASK_CATEGORIES } from "./task-rules";

export type CalendarSourceType =
  | "task"
  | "lead"
  | "crm_followup"
  | "customer_visit"
  | "quotation"
  | "support_ticket"
  | "invoice"
  | "recurring_billing"
  | "portal_document"
  | "order"
  | "appointment"
  | "reservation"
  | "waitlist"
  | "room_stay"
  | "shoot"
  | "service_job"
  | "asset_allocation"
  | "maintenance"
  | "warranty"
  | "document_expiry"
  | "workflow"
  | "campaign"
  | "stock_expiry"
  | "project"
  | "project_session"
  | "purchase_order"
  | "content"
  | "shift"
  | "leave"
  | "booking_block"
  | "special_day"
  | "visit_pack";

export const CALENDAR_SOURCE_LABELS: Record<CalendarSourceType, string> = {
  task: "Staff task",
  lead: "Lead",
  crm_followup: "CRM follow-up",
  customer_visit: "Client visit",
  quotation: "Quotation",
  support_ticket: "Support ticket",
  invoice: "Invoice due",
  recurring_billing: "Recurring billing",
  portal_document: "Portal document",
  order: "Order",
  appointment: "Appointment",
  reservation: "Table booking",
  waitlist: "Waitlist & queue",
  room_stay: "Room stay",
  shoot: "Photo shoot",
  service_job: "Service job",
  asset_allocation: "Equipment booking",
  maintenance: "Asset maintenance",
  warranty: "Warranty expiry",
  document_expiry: "Document expiry",
  workflow: "Workflow item",
  campaign: "Marketing campaign",
  stock_expiry: "Stock expiry",
  project: "Project milestone",
  project_session: "Event / project session",
  purchase_order: "Purchase order",
  content: "Content post",
  shift: "Work shift",
  leave: "Staff leave",
  booking_block: "Blocked time",
  special_day: "Special / holiday hours",
  visit_pack: "Visit pack expiry",
};

export type CalendarPriority = "urgent" | "high" | "normal" | "low";

export type CalendarCategoryKey =
  | "general"
  | "customer"
  | "tickets"
  | "sales"
  | "marketing"
  | "service"
  | "admin"
  | "bookings"
  | "orders"
  | "dining"
  | "hospitality"
  | "shoots"
  | "projects"
  | "inventory"
  | "finance"
  | "workforce";

export interface CalendarCategoryMeta {
  key: CalendarCategoryKey;
  label: string;
}

export const CALENDAR_CATEGORY_META: Record<CalendarCategoryKey, CalendarCategoryMeta> = {
  general: { key: "general", label: "General" },
  customer: { key: "customer", label: "Customer" },
  tickets: { key: "tickets", label: "Support & Tickets" },
  sales: { key: "sales", label: "Sales & CRM" },
  marketing: { key: "marketing", label: "Marketing & Content" },
  service: { key: "service", label: "Service & Ops" },
  admin: { key: "admin", label: "Admin" },
  bookings: { key: "bookings", label: "Appointments & Queue" },
  orders: { key: "orders", label: "Orders & Fulfillment" },
  dining: { key: "dining", label: "Dining & Tables" },
  hospitality: { key: "hospitality", label: "Rooms & Housekeeping" },
  shoots: { key: "shoots", label: "Shoots & Galleries" },
  projects: { key: "projects", label: "Projects & Milestones" },
  inventory: { key: "inventory", label: "Inventory & POs" },
  finance: { key: "finance", label: "Finance & Invoices" },
  workforce: { key: "workforce", label: "Shifts & Leave" },
};

export interface RoleCalendarItem {
  id: string;
  sourceId: string;
  sourceType: CalendarSourceType;
  categoryKey: CalendarCategoryKey;
  categoryLabel: string;
  date: string; // YYYY-MM-DD
  timeLabel: string;
  title: string;
  subtitle: string;
  priority: CalendarPriority;
  status: string;
  overdue: boolean;
  assignedToMe: boolean;
  assigneeId: string | null;
  assigneeLabel: string;
  relatedStaffIds?: readonly string[] | undefined;
  categoryTeams?: readonly CategoryTeamAssignment[] | undefined;
  assignedCategories?: readonly string[] | undefined;
  branchId?: string | null | undefined;
  branchLabel: string;
  customerName?: string | undefined;
  contactPhone?: string | undefined;
  contactEmail?: string | undefined;
  location?: string | undefined;
  detailNotes?: string | undefined;
  moduleLabel?: string | undefined;
  /** Target tab key in Manage Business (`manage.$businessId`). */
  manageTab: string;
  /** Target view key in My Workplace (`work.$staffId`), if different. */
  workView: string;
  /** True when the item is a mutable `staff_tasks` row for this user. */
  canToggleTask: boolean;
  taskAllowedStatuses: readonly ("todo" | "in_progress" | "done" | "approved")[];
}

export interface CalendarFilterOptions {
  category?: string | undefined;
  bucket?: CalendarAgendaBucket | "all" | undefined;
  day?: string | undefined;
  onlyMine?: boolean | undefined;
  priority?: string | undefined;
  search?: string | undefined;
  todayYmd?: string | undefined;
  assigneeId?: string | undefined;
  staffBranchId?: string | null | undefined;
  sourceType?: string | undefined;
  branchId?: string | undefined;
}

export type CalendarAgendaBucket = "overdue" | "today" | "tomorrow" | "this_week" | "later";

/** Adds `days` (positive or negative) to a YYYY-MM-DD string in UTC calendar space. */
export function addDaysYmd(ymd: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd ?? "").trim());
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return dt.toISOString().slice(0, 10);
}

export function bucketForDate(
  date: string,
  todayYmd: string,
  overdueFlag = false,
): CalendarAgendaBucket {
  if (overdueFlag || date < todayYmd) return "overdue";
  if (date === todayYmd) return "today";
  const tomorrow = addDaysYmd(todayYmd, 1);
  if (date === tomorrow) return "tomorrow";
  const weekEnd = addDaysYmd(todayYmd, 7);
  if (date <= weekEnd) return "this_week";
  return "later";
}

export const AGENDA_BUCKET_LABELS: Record<CalendarAgendaBucket, string> = {
  overdue: "Overdue",
  today: "Today",
  tomorrow: "Tomorrow",
  this_week: "Next 7 days",
  later: "Upcoming later",
};

const PRI_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function sortCalendarItems(items: readonly RoleCalendarItem[]): RoleCalendarItem[] {
  return [...items].sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      a.date.localeCompare(b.date) ||
      a.timeLabel.localeCompare(b.timeLabel) ||
      (PRI_RANK[a.priority] ?? 9) - (PRI_RANK[b.priority] ?? 9) ||
      a.title.localeCompare(b.title),
  );
}

export function filterCalendarItems(
  items: readonly RoleCalendarItem[],
  filters: CalendarFilterOptions,
): RoleCalendarItem[] {
  const q = (filters.search ?? "").trim().toLowerCase();
  const todayYmd = filters.todayYmd ?? new Date().toISOString().slice(0, 10);
  const assigneeFilter = filters.assigneeId;
  return sortCalendarItems(
    items.filter((it) => {
      if (filters.category && filters.category !== "all" && it.categoryKey !== filters.category) {
        return false;
      }
      if (filters.sourceType && filters.sourceType !== "all" && it.sourceType !== filters.sourceType) {
        return false;
      }
      if (filters.branchId && filters.branchId !== "all" && it.branchId !== filters.branchId) {
        return false;
      }
      if (filters.bucket && filters.bucket !== "all") {
        if (bucketForDate(it.date, todayYmd, it.overdue) !== filters.bucket) return false;
      }
      if (filters.day && it.date !== filters.day) return false;
      if (filters.onlyMine && !it.assignedToMe) return false;
      if (assigneeFilter && assigneeFilter !== "all") {
        if (assigneeFilter === "__mine__") {
          if (!it.assignedToMe) return false;
        } else if (assigneeFilter === "__unassigned__") {
          if (it.assigneeId || (it.relatedStaffIds && it.relatedStaffIds.length > 0)) {
            return false;
          }
        } else {
          const matchDirect = it.assigneeId === assigneeFilter;
          const matchRelated = Boolean(it.relatedStaffIds?.includes(assigneeFilter));
          const matchBranchTask = Boolean(
            filters.staffBranchId &&
              !it.assigneeId &&
              it.sourceType === "task" &&
              it.branchId === filters.staffBranchId,
          );
          if (!matchDirect && !matchRelated && !matchBranchTask) return false;
        }
      }
      if (filters.priority && filters.priority !== "all" && it.priority !== filters.priority) {
        return false;
      }
      if (q) {
        const catTeamText = (it.categoryTeams ?? [])
          .flatMap((ct) => [ct.category, ...ct.staffNames])
          .join(" ");
        const hay = [
          it.title,
          it.subtitle,
          it.categoryLabel,
          it.assigneeLabel,
          it.customerName,
          it.contactPhone,
          it.location,
          it.moduleLabel,
          it.detailNotes,
          ...(it.assignedCategories ?? []),
          catTeamText,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }),
  );
}

export function summarizeByCategory(
  items: readonly RoleCalendarItem[],
): { key: CalendarCategoryKey; label: string; total: number; overdue: number }[] {
  const map = new Map<
    CalendarCategoryKey,
    { key: CalendarCategoryKey; label: string; total: number; overdue: number }
  >();
  for (const it of items) {
    const cur = map.get(it.categoryKey) ?? {
      key: it.categoryKey,
      label: it.categoryLabel || CALENDAR_CATEGORY_META[it.categoryKey]?.label || it.categoryKey,
      total: 0,
      overdue: 0,
    };
    cur.total += 1;
    if (it.overdue) cur.overdue += 1;
    map.set(it.categoryKey, cur);
  }
  return [...map.values()].sort(
    (a, b) => b.overdue - a.overdue || b.total - a.total || a.label.localeCompare(b.label),
  );
}

/** Maps a `staff_tasks.category` onto our unified category key safely. */
export function taskCategoryKey(raw: string | null | undefined): CalendarCategoryKey {
  const found = TASK_CATEGORIES.find((c) => c.value === raw);
  return found ? (found.value as CalendarCategoryKey) : "general";
}

/** Maps an `industry_module_records` `(industry_key, record_type)` pair to its calendar category. */
export function industryRecordCategory(
  industryKey: string | null | undefined,
  recordType: string | null | undefined,
): CalendarCategoryKey {
  const ind = (industryKey ?? "").trim().toLowerCase();
  const rec = (recordType ?? "").trim().toLowerCase();

  if (
    rec.includes("shoot") ||
    rec.includes("editing") ||
    rec.includes("retouch") ||
    rec.includes("album") ||
    rec.includes("drone")
  ) {
    return "shoots";
  }
  if (rec.includes("housekeeping") || rec.includes("room_") || rec.includes("guest_checkin") || ind === "hotel") {
    return "hospitality";
  }
  if (rec.includes("bill") || rec.includes("installment") || rec.includes("credit_sale") || rec.includes("invoice")) {
    return "finance";
  }
  if (
    rec.includes("expiry") ||
    rec.includes("reconcile") ||
    rec.includes("bulk_pack") ||
    rec.includes("stock") ||
    rec.includes("input_dispatch") ||
    rec.includes("harvest_batch")
  ) {
    return "inventory";
  }
  if (
    rec.includes("return_exchange") ||
    rec.includes("counter_note") ||
    rec.includes("catering") ||
    rec.includes("custom_cake") ||
    rec.includes("garment_batch") ||
    rec.includes("shipment_dispatch") ||
    rec.includes("site_dispatch")
  ) {
    return "orders";
  }
  if (
    rec.includes("installation") ||
    rec.includes("repair") ||
    rec.includes("job_card") ||
    rec.includes("work_order") ||
    rec.includes("it_ticket") ||
    rec.includes("device_repair") ||
    rec.includes("amc_check") ||
    rec.includes("print_") ||
    rec.includes("custom_stitch")
  ) {
    return "service";
  }
  if (rec.includes("site_visit") || rec.includes("viewing") || rec.includes("loan_file")) {
    if (
      ind === "services" ||
      ind === "home_services_repairs" ||
      ind === "automobile" ||
      ind === "automotive" ||
      ind.includes("service")
    ) {
      return "service";
    }
    return "sales";
  }
  if (
    rec.includes("surgery") ||
    rec.includes("doctor_round") ||
    rec.includes("opd_visit") ||
    rec.includes("diagnostic") ||
    rec.includes("bridal") ||
    rec.includes("stylist") ||
    rec.includes("intake") ||
    rec.includes("followup_reminder") ||
    rec.includes("no_show") ||
    rec.includes("pt_session") ||
    rec.includes("hearing") ||
    rec.includes("consultation") ||
    rec.includes("vet_") ||
    rec.includes("pet_") ||
    rec.includes("trial_fitting") ||
    rec.includes("puja_") ||
    rec.includes("astro_") ||
    rec.includes("vastu_")
  ) {
    return "bookings";
  }
  if (
    rec.includes("batch") ||
    rec.includes("checklist") ||
    rec.includes("milestone") ||
    rec.includes("event_") ||
    rec.includes("boq_") ||
    rec.includes("release_sprint") ||
    rec.includes("campaign_sprint") ||
    ind === "events"
  ) {
    return "projects";
  }
  if (ind === "clinic" || ind === "healthcare" || ind === "salon" || ind === "gym") {
    return "bookings";
  }
  if (ind === "retail" || ind === "supermarket") {
    return "inventory";
  }
  if (ind === "real_estate") {
    return "sales";
  }
  if (ind === "education") {
    return "projects";
  }
  return "service";
}

const BUSINESS_TYPE_ALIASES: Record<string, string> = {
  clinic: "healthcare_wellness",
  healthcare: "healthcare_wellness",
  studio: "photography_videography",
  salon: "beauty_personal_care",
  restaurant: "food_beverage",
  hotel: "travel_tourism",
  gym: "healthcare_wellness",
  automobile: "automotive",
  education: "education_coaching",
  retail: "retail_ecommerce",
  services: "business_professional_services",
  events: "events_entertainment",
  real_estate: "real_estate_construction",
};

const BUSINESS_CATEGORY_PROFILES: Record<string, readonly CalendarCategoryKey[]> = {
  photography_videography: ["shoots", "projects", "bookings", "sales", "marketing", "finance", "workforce"],
  healthcare_wellness: ["bookings", "customer", "service", "finance", "sales", "workforce"],
  food_beverage: ["orders", "dining", "inventory", "finance", "marketing", "workforce"],
  retail_ecommerce: ["orders", "inventory", "finance", "sales", "customer", "marketing", "workforce"],
  business_professional_services: ["sales", "bookings", "projects", "finance", "customer", "admin", "workforce"],
  education_coaching: ["bookings", "projects", "sales", "finance", "customer", "marketing", "workforce"],
  automotive: ["service", "bookings", "inventory", "sales", "finance", "customer", "workforce"],
  jewelry_accessories: ["sales", "bookings", "orders", "service", "inventory", "finance", "workforce"],
  real_estate_construction: ["sales", "bookings", "projects", "inventory", "finance", "admin", "workforce"],
  beauty_personal_care: ["bookings", "service", "sales", "customer", "finance", "marketing", "workforce"],
  events_entertainment: ["projects", "shoots", "bookings", "sales", "finance", "marketing", "workforce"],
  manufacturing_industrial: ["inventory", "service", "projects", "sales", "finance", "admin", "workforce"],
  travel_tourism: ["hospitality", "bookings", "dining", "sales", "finance", "customer", "workforce"],
  finance_banking: ["sales", "bookings", "finance", "customer", "projects", "admin", "workforce"],
  technology_communication: ["projects", "customer", "sales", "bookings", "finance", "marketing", "workforce"],
  media_printing_advertising: ["marketing", "projects", "shoots", "sales", "finance", "customer", "workforce"],
  building_materials_hardware: ["orders", "inventory", "sales", "finance", "customer", "workforce"],
  publishing_stationery: ["marketing", "projects", "orders", "inventory", "sales", "finance", "workforce"],
  fashion_lifestyle: ["orders", "bookings", "sales", "inventory", "marketing", "finance", "workforce"],
  pets_agriculture_nature: ["bookings", "orders", "inventory", "sales", "finance", "customer", "workforce"],
  rentals_leasing: ["bookings", "service", "sales", "finance", "customer", "admin", "workforce"],
  legal_notary_compliance: ["bookings", "projects", "sales", "finance", "customer", "admin", "workforce"],
  home_services_repairs: ["service", "bookings", "sales", "inventory", "finance", "customer", "workforce"],
  religious_astrological_spiritual: ["bookings", "customer", "sales", "marketing", "admin", "workforce"],
  government_public_services: ["bookings", "customer", "service", "admin", "workforce"],
  farming_rural_agritech: ["inventory", "orders", "sales", "service", "finance", "workforce"],
  chemical_pharma_distribution: ["inventory", "orders", "sales", "finance", "admin", "workforce"],
  custom: ["general", "customer", "sales", "bookings", "orders", "service", "projects", "finance", "workforce"],
};

const INDUSTRY_CATEGORY_CALENDAR_ADDONS: Record<string, readonly CalendarCategoryKey[]> = {
  electronics_technology_retail: ["orders", "inventory", "finance"],
  wholesale_distribution_supply: ["sales", "inventory", "orders", "finance"],
  construction_building_infrastructure: ["projects", "sales", "inventory", "finance"],
  transport_logistics_delivery: ["orders", "service", "sales"],
  marine_shipping_aviation: ["sales", "service", "finance"],
  e_commerce_online_businesses: ["orders", "inventory", "customer"],
  sports_fitness_wellness: ["bookings", "service", "finance"],
  energy_power_renewables: ["projects", "service", "sales", "finance"],
};

/** Returns the tailored calendar categories relevant to a business type & optional 50-category ID. */
export function recommendedCategoriesForBusiness(
  businessType: string | null | undefined,
  industryCategory?: string | null | undefined,
): CalendarCategoryKey[] {
  const t = (businessType ?? "custom").trim().toLowerCase();
  const resolvedType = BUSINESS_CATEGORY_PROFILES[t]
    ? t
    : (BUSINESS_TYPE_ALIASES[t] ?? "custom");
  const base = BUSINESS_CATEGORY_PROFILES[resolvedType] ?? BUSINESS_CATEGORY_PROFILES["custom"]!;
  const extra = industryCategory ? INDUSTRY_CATEGORY_CALENDAR_ADDONS[industryCategory] ?? [] : [];
  const merged = [...base, ...extra];
  if (!merged.includes("general")) merged.push("general");
  return [...new Set(merged)];
}

const LOWER_WEEKDAYS = WEEKDAYS.map((w) => w.toLowerCase());

function parseWeekdayIndex(w: number | string): number {
  if (typeof w === "number") {
    return Number.isInteger(w) && w >= 0 && w <= 6 ? w : -1;
  }
  const raw = String(w).trim().toLowerCase();
  if (!raw) return -1;
  const idx = LOWER_WEEKDAYS.indexOf(raw.slice(0, 3));
  if (idx >= 0) return idx;
  const num = Number(raw);
  return Number.isInteger(num) && num >= 0 && num <= 6 ? num : -1;
}

/**
 * Generates upcoming shift entries for the next `daysAhead` dates starting from `todayYmd`,
 * excluding dates covered by an approved leave request for the same person.
 * Matches PostgreSQL `EXTRACT(DOW ...)` and `WEEKDAYS` (`0=Sun..6=Sat`).
 */
export function expandUpcomingShiftEntries(opts: {
  todayYmd: string;
  daysAhead?: number | undefined;
  shift: {
    id: string;
    name: string;
    start_time: string;
    end_time: string;
    weekdays: number[] | string[];
  } | null;
  approvedLeaveRanges: readonly { start_date: string; end_date: string }[];
  staffId?: string | null | undefined;
  staffName: string;
  branchId?: string | null | undefined;
  branchLabel: string;
  assignedToMe: boolean;
}): RoleCalendarItem[] {
  if (!opts.shift) return [];
  const days = Math.max(1, Math.min(31, opts.daysAhead ?? 14));
  const wdSet = new Set<number>(
    (opts.shift.weekdays ?? []).map(parseWeekdayIndex).filter((n) => n >= 0 && n <= 6),
  );
  if (wdSet.size === 0) return [];
  const out: RoleCalendarItem[] = [];
  for (let i = 0; i < days; i++) {
    const ymd = addDaysYmd(opts.todayYmd, i);
    const dt = new Date(`${ymd}T12:00:00Z`);
    const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat (matches DB shifts.weekdays & WEEKDAYS)
    if (!wdSet.has(jsDay)) continue;
    const onLeave = opts.approvedLeaveRanges.some(
      (lr) => ymd >= lr.start_date && ymd <= lr.end_date,
    );
    if (onLeave) continue;
    out.push({
      id: `shift:${opts.shift.id}:${ymd}`,
      sourceId: opts.shift.id,
      sourceType: "shift",
      categoryKey: "workforce",
      categoryLabel: CALENDAR_CATEGORY_META.workforce.label,
      date: ymd,
      timeLabel: `${opts.shift.start_time.slice(0, 5)}–${opts.shift.end_time.slice(0, 5)}`,
      title: `Shift: ${opts.shift.name}`,
      subtitle: opts.staffName ? `Scheduled · ${opts.staffName}` : "Scheduled shift",
      priority: "normal",
      status: "scheduled",
      overdue: false,
      assignedToMe: opts.assignedToMe,
      assigneeId: opts.staffId ?? null,
      assigneeLabel: opts.staffName || "Me",
      ...(opts.staffId ? { relatedStaffIds: [opts.staffId] } : {}),
      branchId: opts.branchId ?? null,
      branchLabel: opts.branchLabel,
      moduleLabel: "Shifts",
      manageTab: "shifts",
      workView: "me",
      canToggleTask: false,
      taskAllowedStatuses: [],
    });
  }
  return out;
}

/**
 * Generates daily team-shift coverage summary entries for owners and `shifts.manage` managers
 * across the next `daysAhead` dates (default 7, up to 31), accounting for approved staff leaves.
 */
export function expandTeamShiftSummaries(opts: {
  todayYmd: string;
  daysAhead?: number | undefined;
  shifts: readonly {
    id: string;
    name: string;
    start_time: string;
    end_time: string;
    weekdays: number[] | string[];
    branchId?: string | null | undefined;
    branchLabel: string;
    staffIds: readonly string[];
  }[];
  approvedLeaves: readonly { staff_id: string; start_date: string; end_date: string }[];
}): RoleCalendarItem[] {
  const days = Math.max(1, Math.min(31, opts.daysAhead ?? 7));
  const out: RoleCalendarItem[] = [];
  for (const sh of opts.shifts) {
    const wdSet = new Set<number>(
      (sh.weekdays ?? []).map(parseWeekdayIndex).filter((n) => n >= 0 && n <= 6),
    );
    if (wdSet.size === 0) continue;
    for (let i = 0; i < days; i++) {
      const ymd = addDaysYmd(opts.todayYmd, i);
      const jsDay = new Date(`${ymd}T12:00:00Z`).getUTCDay();
      if (!wdSet.has(jsDay)) continue;
      let onLeaveCount = 0;
      if (sh.staffIds.length > 0) {
        const staffSet = new Set(sh.staffIds);
        const away = new Set<string>();
        for (const lv of opts.approvedLeaves) {
          if (staffSet.has(lv.staff_id) && ymd >= lv.start_date && ymd <= lv.end_date) {
            away.add(lv.staff_id);
          }
        }
        onLeaveCount = away.size;
      }
      const scheduledCount = Math.max(0, sh.staffIds.length - onLeaveCount);
      const rosterHint =
        sh.staffIds.length === 0
          ? "No staff assigned yet"
          : onLeaveCount > 0
            ? `${scheduledCount} scheduled · ${onLeaveCount} on leave`
            : `${scheduledCount} staff scheduled`;
      out.push({
        id: `team-shift:${sh.id}:${ymd}`,
        sourceId: sh.id,
        sourceType: "shift",
        categoryKey: "workforce",
        categoryLabel: CALENDAR_CATEGORY_META.workforce.label,
        date: ymd,
        timeLabel: `${sh.start_time.slice(0, 5)}–${sh.end_time.slice(0, 5)}`,
        title: `Team shift: ${sh.name}`,
        subtitle: rosterHint,
        priority: sh.staffIds.length > 0 && scheduledCount === 0 ? "high" : "normal",
        status: "scheduled",
        overdue: false,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: sh.staffIds.length > 0 ? `${scheduledCount}/${sh.staffIds.length} active` : "Roster",
        ...(sh.staffIds.length > 0 ? { relatedStaffIds: [...sh.staffIds] } : {}),
        branchId: sh.branchId ?? null,
        branchLabel: sh.branchLabel,
        moduleLabel: "Team shifts",
        manageTab: "shifts",
        workView: "shifts",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }
  }
  return out;
}

/** Returns YYYY-MM-DD cells for a 6x7 (or 5x7) calendar month grid (Mon..Sun). */
export function buildMonthGrid(year: number, monthIndex0: number): { ymd: string; inMonth: boolean }[] {
  const first = new Date(Date.UTC(year, monthIndex0, 1));
  const last = new Date(Date.UTC(year, monthIndex0 + 1, 0));
  const startMonOffset = (first.getUTCDay() + 6) % 7; // 0=Mon..6=Sun
  const cells: { ymd: string; inMonth: boolean }[] = [];
  const start = new Date(Date.UTC(year, monthIndex0, 1 - startMonOffset));
  const totalCells = Math.ceil((startMonOffset + last.getUTCDate()) / 7) * 7;
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    cells.push({
      ymd: d.toISOString().slice(0, 10),
      inMonth: d.getUTCMonth() === monthIndex0,
    });
  }
  return cells;
}

const WEEKDAY_SHORT_MON = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Returns 7 consecutive days (Mon..Sun) containing `anchorYmd` in UTC calendar space. */
export function buildWeekGrid(
  anchorYmd: string,
): { ymd: string; weekdayShort: string; dayNum: number }[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((anchorYmd ?? "").trim());
  const anchor = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    : new Date();
  const monOffset = (anchor.getUTCDay() + 6) % 7; // 0=Mon..6=Sun
  const monday = new Date(anchor.getTime() - monOffset * 86_400_000);
  const out: { ymd: string; weekdayShort: string; dayNum: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday.getTime() + i * 86_400_000);
    out.push({
      ymd: d.toISOString().slice(0, 10),
      weekdayShort: WEEKDAY_SHORT_MON[i]!,
      dayNum: d.getUTCDate(),
    });
  }
  return out;
}

export interface TeamMemberWorkloadSummary {
  id: string;
  name: string;
  roleName: string;
  branchId: string | null;
  total: number;
  overdue: number;
  today: number;
  tasks: number;
  leads: number;
  bookings: number;
  shoots: number;
}

function aggregateWorkload(
  matched: readonly RoleCalendarItem[],
  todayYmd: string,
): Omit<TeamMemberWorkloadSummary, "id" | "name" | "roleName" | "branchId"> {
  let overdue = 0;
  let today = 0;
  let tasks = 0;
  let leads = 0;
  let bookings = 0;
  let shoots = 0;
  for (const item of matched) {
    const b = bucketForDate(item.date, todayYmd, item.overdue);
    if (b === "overdue") overdue += 1;
    else if (b === "today") today += 1;

    if (item.sourceType === "task") tasks += 1;
    else if (item.sourceType === "lead" || item.sourceType === "crm_followup") leads += 1;
    else if (
      item.sourceType === "appointment" ||
      item.sourceType === "reservation" ||
      item.sourceType === "room_stay" ||
      item.sourceType === "waitlist"
    ) {
      bookings += 1;
    } else if (
      item.sourceType === "shoot" ||
      (item.sourceType === "project_session" && item.categoryKey === "shoots")
    ) {
      shoots += 1;
    }
  }
  return { total: matched.length, overdue, today, tasks, leads, bookings, shoots };
}

/** Summarizes calendar workload per team member (plus an `__unassigned__` bucket when present). */
export function summarizeByTeamMember(
  items: readonly RoleCalendarItem[],
  members: readonly {
    id: string;
    name: string;
    branchId: string | null;
    roleName?: string | undefined;
  }[],
  todayYmd: string,
): TeamMemberWorkloadSummary[] {
  const result: TeamMemberWorkloadSummary[] = members.map((m) => {
    const matched = items.filter(
      (item) =>
        item.assigneeId === m.id ||
        Boolean(item.relatedStaffIds?.includes(m.id)) ||
        (!item.assigneeId &&
          item.sourceType === "task" &&
          Boolean(m.branchId) &&
          item.branchId === m.branchId),
    );
    return {
      id: m.id,
      name: m.name,
      roleName: m.roleName ?? "",
      branchId: m.branchId,
      ...aggregateWorkload(matched, todayYmd),
    };
  });

  const unassignedItems = items.filter(
    (item) => !item.assigneeId && !(item.relatedStaffIds?.length),
  );
  if (unassignedItems.length > 0) {
    result.push({
      id: "__unassigned__",
      name: "Unassigned / Desk",
      roleName: "Shared queue",
      branchId: null,
      ...aggregateWorkload(unassignedItems, todayYmd),
    });
  }

  return result;
}

export type TimelineSlot = "all_day" | "morning" | "afternoon" | "evening";

export const CALENDAR_GROUP_BUCKETS: readonly {
  key: TimelineSlot;
  label: string;
  emptyHint: string;
}[] = [
  {
    key: "all_day",
    label: "All day / Flex",
    emptyHint: "No unscheduled, due-date, or all-day items for this date.",
  },
  {
    key: "morning",
    label: "Morning (Before 12:00)",
    emptyHint: "No morning sessions, bookings, shifts, or surgeries scheduled.",
  },
  {
    key: "afternoon",
    label: "Afternoon (12:00–17:00)",
    emptyHint: "No afternoon appointments, tasks, or follow-ups scheduled.",
  },
  {
    key: "evening",
    label: "Evening (17:00+)",
    emptyHint: "No evening slots or late shifts scheduled.",
  },
] as const;

function parseClockTime(raw: string): [number, number] | null {
  const hmMatch = /\b(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/i.exec(raw);
  if (hmMatch) {
    let hh = Number(hmMatch[1]);
    const mm = Number(hmMatch[2]);
    const meridiem = hmMatch[3]?.toLowerCase();
    if (!Number.isInteger(hh) || !Number.isInteger(mm) || mm < 0 || mm > 59) return null;
    if (meridiem) {
      if (hh < 1 || hh > 12) return null;
      if (meridiem === "am") hh = hh === 12 ? 0 : hh;
      else hh = hh === 12 ? 12 : hh + 12;
    } else if (hh < 0 || hh > 23) {
      return null;
    }
    return [hh, mm];
  }
  const amPmOnly = /\b(\d{1,2})\s*(am|pm)\b/i.exec(raw);
  if (amPmOnly) {
    let hh = Number(amPmOnly[1]);
    const meridiem = amPmOnly[2]!.toLowerCase();
    if (!Number.isInteger(hh) || hh < 1 || hh > 12) return null;
    if (meridiem === "am") hh = hh === 12 ? 0 : hh;
    else hh = hh === 12 ? 12 : hh + 12;
    return [hh, 0];
  }
  return null;
}

/** Classifies a calendar item's `timeLabel` into a Day Timeline slot. */
export function timelineSlotForTime(timeLabel: string): TimelineSlot {
  const raw = (timeLabel ?? "").trim();
  if (!raw) return "all_day";
  const parsed = parseClockTime(raw);
  if (!parsed) return "all_day";
  const [hh] = parsed;
  if (hh < 12) return "morning";
  if (hh < 17) return "afternoon";
  return "evening";
}

function escapeIcsText(value: string): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function formatIcsUtcStamp(dt: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}` +
    `T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`
  );
}

function parseTimeRangeForIcs(
  timeLabel: string,
): { startHm: [number, number]; endHm: [number, number] | null } | null {
  const raw = (timeLabel ?? "").trim();
  if (!raw) return null;
  const hmMatches = [...raw.matchAll(/\b(\d{1,2}):(\d{2})(?:\s*(am|pm))?\b/gi)];
  const toHm = (m: RegExpMatchArray): [number, number] | null => {
    let hh = Number(m[1]);
    const mm = Number(m[2]);
    const mer = m[3]?.toLowerCase();
    if (!Number.isInteger(hh) || !Number.isInteger(mm) || mm < 0 || mm > 59) return null;
    if (mer) {
      if (hh < 1 || hh > 12) return null;
      if (mer === "am") hh = hh === 12 ? 0 : hh;
      else hh = hh === 12 ? 12 : hh + 12;
    } else if (hh < 0 || hh > 23) {
      return null;
    }
    return [hh, mm];
  };
  if (hmMatches.length > 0) {
    const startHm = toHm(hmMatches[0]!);
    if (!startHm) return null;
    const endHm = hmMatches.length > 1 ? toHm(hmMatches[1]!) : null;
    return { startHm, endHm };
  }
  const amPmOnly = [...raw.matchAll(/\b(\d{1,2})\s*(am|pm)\b/gi)];
  if (amPmOnly.length > 0) {
    const parseHour = (m: RegExpMatchArray): [number, number] | null => {
      let hh = Number(m[1]);
      const mer = m[2]!.toLowerCase();
      if (!Number.isInteger(hh) || hh < 1 || hh > 12) return null;
      if (mer === "am") hh = hh === 12 ? 0 : hh;
      else hh = hh === 12 ? 12 : hh + 12;
      return [hh, 0];
    };
    const startHm = parseHour(amPmOnly[0]!);
    if (!startHm) return null;
    const endHm = amPmOnly.length > 1 ? parseHour(amPmOnly[1]!) : null;
    return { startHm, endHm };
  }
  return null;
}

/** Generates a pure RFC-5545 `.ics` calendar export string for any list of RoleCalendarItems. */
export function buildIcsExport(
  items: readonly RoleCalendarItem[],
  calendarTitle: string,
): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ReviewGeniePro//RoleCalendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarTitle.trim() || "Role Calendar")}`,
  ];
  const nowStamp = formatIcsUtcStamp(new Date());

  for (const item of items) {
    const safeYmd = /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? item.date
      : new Date().toISOString().slice(0, 10);
    const dateCompact = safeYmd.replace(/-/g, "");
    const uidBase = (item.id || `${item.sourceType}-${item.sourceId}`)
      .replace(/[^a-zA-Z0-9._:@-]/g, "-");
    const parsed = parseTimeRangeForIcs(item.timeLabel);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uidBase}@reviewgeniepro`);
    lines.push(`DTSTAMP:${nowStamp}`);

    if (parsed) {
      const [y, mo, d] = safeYmd.split("-").map(Number);
      const startDt = new Date(
        Date.UTC(y!, mo! - 1, d!, parsed.startHm[0], parsed.startHm[1], 0),
      );
      let endDt: Date;
      if (parsed.endHm) {
        endDt = new Date(
          Date.UTC(y!, mo! - 1, d!, parsed.endHm[0], parsed.endHm[1], 0),
        );
        if (endDt.getTime() <= startDt.getTime()) {
          endDt = new Date(endDt.getTime() + 86_400_000);
        }
      } else {
        endDt = new Date(startDt.getTime() + 3_600_000);
      }
      lines.push(`DTSTART:${formatIcsUtcStamp(startDt)}`);
      lines.push(`DTEND:${formatIcsUtcStamp(endDt)}`);
    } else {
      const nextCompact = addDaysYmd(safeYmd, 1).replace(/-/g, "");
      lines.push(`DTSTART;VALUE=DATE:${dateCompact}`);
      lines.push(`DTEND;VALUE=DATE:${nextCompact}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(item.title || "Calendar event")}`);

    const descParts = [
      item.subtitle,
      item.customerName ? `Customer: ${item.customerName}` : "",
      item.contactPhone ? `Phone: ${item.contactPhone}` : "",
      item.assigneeLabel ? `Assigned: ${item.assigneeLabel}` : "",
      item.status ? `Status: ${item.status}` : "",
      item.priority ? `Priority: ${item.priority}` : "",
      item.detailNotes ? item.detailNotes : "",
    ].filter(Boolean);
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`);
    }

    const locText = [item.location, item.branchLabel].filter(Boolean).join(" · ");
    if (locText) {
      lines.push(`LOCATION:${escapeIcsText(locText)}`);
    }

    const cats = [
      ...new Set(
        [item.categoryLabel, item.moduleLabel, ...(item.assignedCategories ?? [])]
          .map((c) => c?.trim())
          .filter((c): c is string => Boolean(c)),
      ),
    ].map(escapeIcsText);
    if (cats.length > 0) {
      lines.push(`CATEGORIES:${cats.join(",")}`);
    }

    lines.push(`STATUS:${item.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

const CALENDAR_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ExtractedCalendarTeam {
  relatedStaffIds: string[];
  categoryTeams: CategoryTeamAssignment[];
  assignedCategories: string[];
  categorySummary: string;
  assigneeLabel: string;
}

function resolveStaffTokenId(
  rawToken: string,
  staffNameMap?: ReadonlyMap<string, string>,
  staffLowerNameMap?: ReadonlyMap<string, string>,
): string | null {
  const token = rawToken.trim();
  if (!token) return null;
  if (staffNameMap?.has(token)) return token;
  const lower = token.toLowerCase();
  const direct = staffLowerNameMap?.get(lower);
  if (direct) return direct;
  const base = token.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
  if (base) {
    const byBase = staffLowerNameMap?.get(base);
    if (byBase) return byBase;
  }
  return CALENDAR_UUID_RE.test(token) ? token : null;
}

/** Resolves human-readable staff & crew names for a single CategoryTeamAssignment. */
export function formatCategoryTeamNames(
  ct: CategoryTeamAssignment,
  staffNameMap?: ReadonlyMap<string, string>,
): string[] {
  const names: string[] = [];
  const seenLower = new Set<string>();
  const pushName = (raw: string) => {
    const clean = raw.trim();
    const key = clean.toLowerCase();
    if (!clean || seenLower.has(key)) return;
    seenLower.add(key);
    names.push(clean);
  };
  for (const id of ct.staffIds) {
    const mapped = staffNameMap?.get(id);
    if (mapped) pushName(mapped);
  }
  for (const nm of ct.staffNames) {
    if (!CALENDAR_UUID_RE.test(nm) && !ct.staffIds.includes(nm)) {
      pushName(nm);
    }
  }
  if (names.length === 0) {
    for (const id of ct.staffIds) pushName(id);
  }
  return names;
}

/** Formats category-wise assignments as e.g. `Traditional Photo: Rahul; Drone: Kiran`. */
export function formatCategoryTeamsSummary(
  categoryTeams: readonly CategoryTeamAssignment[],
  staffNameMap?: ReadonlyMap<string, string>,
): string {
  if (categoryTeams.length === 0) return "";
  return categoryTeams
    .map((ct) => {
      const names = formatCategoryTeamNames(ct, staffNameMap);
      return `${ct.category}: ${names.length > 0 ? names.join(", ") : "Unassigned"}`;
    })
    .join("; ");
}

function resolveCategoryTeams(
  rawTeams: readonly CategoryTeamAssignment[],
  staffNameMap?: ReadonlyMap<string, string>,
  staffLowerNameMap?: ReadonlyMap<string, string>,
): CategoryTeamAssignment[] {
  return rawTeams.map((ct) => {
    const staffIds: string[] = [];
    const seenIds = new Set<string>();
    const rawExternalNames: string[] = [];

    const addId = (id: string) => {
      const clean = id.trim();
      if (!clean || seenIds.has(clean)) return;
      seenIds.add(clean);
      staffIds.push(clean);
    };

    for (const id of ct.staffIds) addId(id);
    for (const nm of ct.staffNames) {
      const clean = nm.trim();
      if (!clean) continue;
      const resolvedId = resolveStaffTokenId(clean, staffNameMap, staffLowerNameMap);
      if (resolvedId) addId(resolvedId);
      else rawExternalNames.push(clean);
    }

    const resolvedNames = formatCategoryTeamNames(
      { category: ct.category, staffIds, staffNames: rawExternalNames },
      staffNameMap,
    );
    return {
      category: ct.category,
      staffIds,
      staffNames: resolvedNames,
    };
  });
}

function dedupeCategories(lists: readonly (readonly unknown[])[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const raw of list) {
      const clean = String(raw ?? "").trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Extracts deduplicated `relatedStaffIds`, resolved `categoryTeams`, `assignedCategories`,
 * and summary labels for a parent `projects` row using `normalizeCategoryTeams`.
 */
export function extractProjectCalendarTeam(opts: {
  managerStaffId?: string | null | undefined;
  custom?: unknown;
  staffNameMap?: ReadonlyMap<string, string> | undefined;
  staffLowerNameMap?: ReadonlyMap<string, string> | undefined;
  fallbackLabel?: string | undefined;
}): ExtractedCalendarTeam {
  const customObj =
    opts.custom && typeof opts.custom === "object" && !Array.isArray(opts.custom)
      ? (opts.custom as Record<string, unknown>)
      : null;
  const categoryTeams = resolveCategoryTeams(
    normalizeCategoryTeams(customObj?.["category_teams"]),
    opts.staffNameMap,
    opts.staffLowerNameMap,
  );

  const relatedStaffIds: string[] = [];
  const seenIds = new Set<string>();
  const addId = (raw: string | null | undefined) => {
    const clean = (raw ?? "").trim();
    if (!clean || seenIds.has(clean)) return;
    seenIds.add(clean);
    relatedStaffIds.push(clean);
  };

  addId(opts.managerStaffId);
  if (Array.isArray(customObj?.["team_ids"])) {
    for (const raw of customObj["team_ids"]) {
      const token = String(raw ?? "").trim();
      if (!token) continue;
      const resolved = resolveStaffTokenId(token, opts.staffNameMap, opts.staffLowerNameMap);
      addId(resolved ?? token);
    }
  }
  for (const ct of categoryTeams) {
    for (const id of ct.staffIds) addId(id);
  }
  if (Array.isArray(customObj?.["team_names"]) && opts.staffLowerNameMap) {
    for (const raw of customObj["team_names"]) {
      const resolved = resolveStaffTokenId(String(raw ?? ""), opts.staffNameMap, opts.staffLowerNameMap);
      if (resolved) addId(resolved);
    }
  }

  const assignedCategories = dedupeCategories([categoryTeams.map((ct) => ct.category)]);
  const categorySummary = formatCategoryTeamsSummary(categoryTeams, opts.staffNameMap);

  let assigneeLabel = categorySummary;
  if (!assigneeLabel) {
    const names: string[] = [];
    const seenNames = new Set<string>();
    const pushName = (raw: string) => {
      const clean = raw.trim();
      const key = clean.toLowerCase();
      if (!clean || seenNames.has(key)) return;
      seenNames.add(key);
      names.push(clean);
    };
    for (const id of relatedStaffIds) {
      const mapped = opts.staffNameMap?.get(id);
      if (mapped) pushName(mapped);
    }
    if (Array.isArray(customObj?.["team_names"])) {
      for (const raw of customObj["team_names"]) {
        const clean = String(raw ?? "").trim();
        if (clean && !CALENDAR_UUID_RE.test(clean)) pushName(clean);
      }
    }
    assigneeLabel = names.join(", ") || opts.fallbackLabel || "Project team";
  }

  return {
    relatedStaffIds,
    categoryTeams,
    assignedCategories,
    categorySummary,
    assigneeLabel,
  };
}

/**
 * Extracts deduplicated `relatedStaffIds`, resolved `categoryTeams`, `assignedCategories`,
 * and summary labels for a `universal_project_sessions` row using `extractSessionCategoryTeams`.
 */
export function extractSessionCalendarTeam(opts: {
  categories?: unknown;
  assignedStaff?: unknown;
  customValues?: unknown;
  staffNameMap?: ReadonlyMap<string, string> | undefined;
  staffLowerNameMap?: ReadonlyMap<string, string> | undefined;
  fallbackLabel?: string | undefined;
}): ExtractedCalendarTeam {
  const rawCategoryTeams = extractSessionCategoryTeams({
    categories: opts.categories,
    assigned_staff: opts.assignedStaff,
    custom_values: opts.customValues,
  });
  const categoryTeams = resolveCategoryTeams(
    rawCategoryTeams,
    opts.staffNameMap,
    opts.staffLowerNameMap,
  );

  const relatedStaffIds: string[] = [];
  const seenIds = new Set<string>();
  const addId = (raw: string | null | undefined) => {
    const clean = (raw ?? "").trim();
    if (!clean || seenIds.has(clean)) return;
    seenIds.add(clean);
    relatedStaffIds.push(clean);
  };

  const catTeamStaffIds = new Set<string>();
  const catTeamStaffNamesLower = new Set<string>();
  for (const ct of categoryTeams) {
    for (const id of ct.staffIds) {
      catTeamStaffIds.add(id);
      addId(id);
    }
    for (const nm of ct.staffNames) {
      catTeamStaffNamesLower.add(nm.trim().toLowerCase());
    }
  }

  const uncategorizedDisplay: string[] = [];
  const seenUncatLower = new Set<string>();
  const pushUncat = (raw: string) => {
    const clean = raw.trim();
    const key = clean.toLowerCase();
    if (!clean || seenUncatLower.has(key)) return;
    seenUncatLower.add(key);
    uncategorizedDisplay.push(clean);
  };

  const rawAssigned = Array.isArray(opts.assignedStaff) ? opts.assignedStaff : [];
  for (const rawStaff of rawAssigned) {
    const token = String(rawStaff ?? "").trim();
    if (!token) continue;
    const resolvedId = resolveStaffTokenId(token, opts.staffNameMap, opts.staffLowerNameMap);
    if (resolvedId) {
      addId(resolvedId);
      if (!catTeamStaffIds.has(resolvedId)) {
        const display = opts.staffNameMap?.get(resolvedId) ?? token;
        if (!catTeamStaffNamesLower.has(display.toLowerCase())) {
          pushUncat(display);
        }
      }
    } else if (!catTeamStaffNamesLower.has(token.toLowerCase())) {
      pushUncat(token);
    }
  }

  const assignedCategories = dedupeCategories([
    categoryTeams.map((ct) => ct.category),
    Array.isArray(opts.categories) ? opts.categories : [],
  ]);
  const categorySummary = formatCategoryTeamsSummary(categoryTeams, opts.staffNameMap);

  let assigneeLabel = categorySummary;
  if (assigneeLabel) {
    if (uncategorizedDisplay.length > 0) {
      assigneeLabel = `${assigneeLabel}; Team: ${uncategorizedDisplay.join(", ")}`;
    }
  } else {
    const names: string[] = [];
    const seenNames = new Set<string>();
    const pushName = (raw: string) => {
      const clean = raw.trim();
      const key = clean.toLowerCase();
      if (!clean || seenNames.has(key)) return;
      seenNames.add(key);
      names.push(clean);
    };
    for (const id of relatedStaffIds) {
      const mapped = opts.staffNameMap?.get(id);
      if (mapped) pushName(mapped);
    }
    for (const u of uncategorizedDisplay) pushName(u);
    assigneeLabel = names.join(", ") || opts.fallbackLabel || "Project team";
  }

  return {
    relatedStaffIds,
    categoryTeams,
    assignedCategories,
    categorySummary,
    assigneeLabel,
  };
}
