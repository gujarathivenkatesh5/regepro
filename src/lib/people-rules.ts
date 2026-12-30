// Stage 2 people rules: permissions, attendance flags, leave days and monthly summaries.
// The database enforces the same rules (staff_check_in, request_leave, has_business_permission); these pure
// versions drive the screens and are covered by src/test/people-rules.test.ts — change both together.

export const PERMISSIONS = [
  { key: "staff.view", module: "People", label: "See the staff directory" },
  { key: "staff.manage", module: "People", label: "Add, edit and remove staff, create their logins" },
  { key: "staff.archive", module: "People", label: "Archive staff profiles" },
  { key: "staff.restore", module: "People", label: "Restore archived or deleted staff profiles" },
  { key: "attendance.view", module: "Attendance", label: "See everyone's attendance" },
  { key: "attendance.add", module: "Attendance", label: "Manually add attendance records" },
  { key: "attendance.approve", module: "Attendance", label: "Review flagged attendance and correction requests" },
  { key: "attendance.delete", module: "Attendance", label: "Delete attendance records" },
  { key: "attendance.archive", module: "Attendance", label: "Archive attendance records" },
  { key: "attendance.restore", module: "Attendance", label: "Restore archived or deleted attendance records" },
  { key: "leave.approve", module: "Attendance", label: "Approve or reject leave requests" },
  { key: "shifts.manage", module: "Attendance", label: "Plan shifts" },
  { key: "attendance.terminals", module: "Attendance", label: "Manage attendance QR terminals and open the live QR display" },
  { key: "crm.view", module: "Sales & CRM", label: "See all customers, leads and quotations" },
  { key: "crm.manage", module: "Sales & CRM", label: "Add, edit, assign and delete customers, leads and quotations" },
  { key: "crm.archive", module: "Sales & CRM", label: "Archive customers, leads and quotations" },
  { key: "crm.restore", module: "Sales & CRM", label: "Restore archived or deleted customers, leads and quotations" },
  { key: "crm.own", module: "Sales & CRM", label: "Work on customers and leads assigned to them" },
  { key: "crm.reports", module: "Sales & CRM", label: "See sales reports and targets" },
  { key: "appreciation.view", module: "Staff appreciation", label: "See all staff appreciation reviews and reports" },
  { key: "appreciation.manage", module: "Staff appreciation", label: "Manage employee QR codes, appreciation settings and awards" },
  { key: "tasks.manage", module: "Tasks & messages", label: "Create, assign and approve staff tasks" },
  { key: "announcements.manage", module: "Tasks & messages", label: "Post team announcements and see who read them" },
  { key: "payroll.manage", module: "Payroll", label: "Set pay details, prepare and approve monthly payroll and payslips" },
  { key: "documents.manage", module: "People", label: "Upload, view and delete staff HR documents" },
  { key: "org.manage", module: "Organisation", label: "Manage regions, zones, teams, invitations, approval rules and staff exits" },
  { key: "approvals.decide", module: "Approvals", label: "Approve or reject requests up to the role's approval limit" },
  { key: "workflows.manage", module: "Workflows", label: "Design workflows and move items through approval stages" },
  { key: "inventory.view", module: "Inventory & purchasing", label: "See products, stock and warehouses" },
  { key: "inventory.manage", module: "Inventory & purchasing", label: "Add products, record stock movements and transfers" },
  { key: "purchasing.manage", module: "Inventory & purchasing", label: "Manage suppliers, purchase orders and supplier bills" },
  { key: "finance.view", module: "Finance", label: "See invoices, payments, expenses and financial reports" },
  { key: "finance.manage", module: "Finance", label: "Create invoices, record payments, manage expenses and budgets" },
  { key: "expenses.approve", module: "Finance", label: "Approve or reject expense claims" },
  { key: "bookings.view", module: "Bookings & queue", label: "See appointments and calendars" },
  { key: "bookings.manage", module: "Bookings & queue", label: "Create, confirm and change appointments" },
  { key: "bookings.delete", module: "Bookings & queue", label: "Delete appointments" },
  { key: "bookings.archive", module: "Bookings & queue", label: "Archive appointments" },
  { key: "bookings.restore", module: "Bookings & queue", label: "Restore archived or deleted appointments" },
  { key: "queue.manage", module: "Bookings & queue", label: "Run queue counters and call tokens" },
  { key: "kitchen.manage", module: "Kitchen & KOT", label: "Run kitchen display (KOT) tickets and prep status" },
  { key: "bar.manage", module: "Kitchen & KOT", label: "Run bar display (BOT) tickets and drink status" },
  { key: "tables.manage", module: "Kitchen & KOT", label: "Run floor tables, runner pass and waiter calls" },
  { key: "orders.manage", module: "Kitchen & KOT", label: "Manage live orders and update order status" },
  { key: "delivery.manage", module: "Kitchen & KOT", label: "Run takeaway and delivery dispatch board" },
  { key: "pos.operate", module: "Finance", label: "Use POS billing, collect payments and manage cash drawer" },
  { key: "rooms.manage", module: "Bookings & queue", label: "Manage rooms, check-ins, check-outs and stays" },
  { key: "housekeeping.manage", module: "Bookings & queue", label: "Run housekeeping and room turnover board" },
  { key: "shoots.manage", module: "Bookings & queue", label: "Manage photo shoots, packages and client galleries" },
  { key: "service_jobs.manage", module: "Bookings & queue", label: "Run service job cards, repairs and field work orders" },
  { key: "projects.view", module: "Projects", label: "See projects, milestones and time" },
  { key: "projects.manage", module: "Projects", label: "Manage projects, milestones and billable time" },
  { key: "support.view", module: "Customer support", label: "See support tickets" },
  { key: "support.manage", module: "Customer support", label: "Handle, assign and close tickets; edit help articles" },
  { key: "loyalty.manage", module: "Loyalty & shop", label: "Full loyalty control: programmes, settings and every action below" },
  { key: "loyalty.view", module: "Loyalty & shop", label: "See loyalty cards, card holders and history (read only)" },
  { key: "loyalty.enrol", module: "Loyalty & shop", label: "Add card holders and issue balance or membership cards" },
  { key: "loyalty.earn", module: "Loyalty & shop", label: "Add stamps, points and rewards credit at the counter" },
  { key: "loyalty.redeem", module: "Loyalty & shop", label: "Redeem rewards, pack visits, balances and personal vouchers" },
  { key: "loyalty.sell", module: "Loyalty & shop", label: "Sell visit packs and load prepaid or gift balances" },
  { key: "loyalty.correct", module: "Loyalty & shop", label: "Correct, undo, refund and cancel loyalty transactions" },
  { key: "loyalty.referrals", module: "Loyalty & shop", label: "Decline, restore and reverse friend referrals" },
  { key: "shop.manage", module: "Loyalty & shop", label: "Manage the online shop and its orders" },
  { key: "promotions.view", module: "Promotions", label: "View vouchers and coupons" },
  { key: "promotions.create", module: "Promotions", label: "Create vouchers and coupons" },
  { key: "promotions.manage", module: "Promotions", label: "Edit, pause, and revoke promotions" },
  { key: "promotions.redeem", module: "Promotions", label: "Redeem vouchers and coupons" },
  { key: "promotions.approve", module: "Promotions", label: "Approve promotional campaigns" },
  { key: "promotions.reports", module: "Promotions", label: "View and export promotion reports" },
  { key: "seo.view", module: "Growth & SEO", label: "See SEO audits, listings and keywords" },
  { key: "seo.manage", module: "Growth & SEO", label: "Run audits, manage listings, keywords and the repair centre" },
  { key: "redirects.view", module: "Growth & SEO", label: "See URL redirects and redirect analytics" },
  { key: "redirects.manage", module: "Growth & SEO", label: "Create, edit, test, import, export and delete URL redirects" },
  { key: "marketing.manage", module: "Growth & SEO", label: "Plan campaigns and the content calendar" },
  { key: "automation.manage", module: "AI & automation", label: "Create and switch automations" },
  { key: "reports.view", module: "AI & automation", label: "See and export business reports" },
  { key: "ai.use", module: "AI & automation", label: "Use the AI Studio assistants" },
  { key: "integrations.manage", module: "Integrations", label: "Manage API keys and webhooks" },
] as const;
export type Permission = (typeof PERMISSIONS)[number]["key"];
export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.key);

export type RolePreset = {
  key: string;
  name: string;
  description: string;
  scope: "business" | "branch";
  permissions: Permission[];
};

export const ROLE_PRESETS: RolePreset[] = [
  {
    key: "head_chef",
    name: "Kitchen / Chef (KOT)",
    description: "Live Kitchen Display (KOT), order prep statuses and stock visibility.",
    scope: "branch",
    permissions: ["kitchen.manage", "orders.manage", "inventory.view"],
  },
  {
    key: "bartender",
    name: "Bartender / Bar (BOT)",
    description: "Live Bar Display (BOT), drink tickets and order status.",
    scope: "branch",
    permissions: ["bar.manage", "orders.manage"],
  },
  {
    key: "waiter",
    name: "Waiter / Captain",
    description: "Floor tables, runner pass, waiter call alerts, reservations and table orders.",
    scope: "branch",
    permissions: ["tables.manage", "orders.manage", "bookings.view", "queue.manage"],
  },
  {
    key: "cashier",
    name: "Cashier / Billing",
    description: "POS billing, split payments, cash drawer shifts, invoices and orders.",
    scope: "branch",
    permissions: ["pos.operate", "orders.manage", "finance.view", "loyalty.earn", "loyalty.redeem", "promotions.redeem"],
  },
  {
    key: "delivery_rider",
    name: "Delivery / Dispatch",
    description: "Takeaway, pickup and delivery dispatch board with live customer updates.",
    scope: "branch",
    permissions: ["delivery.manage", "orders.manage"],
  },
  {
    key: "front_desk",
    name: "Front Desk / Reception",
    description: "Rooms & stays, check-in/out, appointments, reservations and queue tokens.",
    scope: "branch",
    permissions: ["rooms.manage", "bookings.view", "bookings.manage", "queue.manage", "support.view"],
  },
  {
    key: "housekeeping",
    name: "Housekeeping",
    description: "Room turnover board: mark rooms dirty, cleaning, ready or needing maintenance.",
    scope: "branch",
    permissions: ["housekeeping.manage"],
  },
  {
    key: "technician",
    name: "Technician / Field Staff",
    description: "Service job cards, repair work orders, appointments and spare parts view.",
    scope: "branch",
    permissions: ["service_jobs.manage", "bookings.view", "inventory.view", "support.view"],
  },
  {
    key: "storekeeper",
    name: "Storekeeper / Warehouse",
    description: "Products, stock movements, warehouses, suppliers and purchase orders.",
    scope: "branch",
    permissions: ["inventory.view", "inventory.manage", "purchasing.manage"],
  },
  {
    key: "shoot_coordinator",
    name: "Shoot / Event Coordinator",
    description: "Photo/video shoots, multi-day packages, quotations, crew schedules and client galleries.",
    scope: "business",
    permissions: ["shoots.manage", "projects.view", "projects.manage", "bookings.view", "crm.view", "crm.own", "ai.use"],
  },
  {
    key: "multi_day_project_lead",
    name: "Multi-Day Project & Crew Lead",
    description: "Run multi-day events, site phases, salon/clinic plans, team sessions and service delivery.",
    scope: "business",
    permissions: ["projects.view", "projects.manage", "service_jobs.manage", "bookings.view", "crm.view", "crm.own", "ai.use"],
  },
  {
    key: "sales_quotations",
    name: "Sales, CRM & Quotations Executive",
    description: "Manage leads, multi-session estimates, follow-ups, CRM AI drafts and sales pipeline.",
    scope: "business",
    permissions: ["crm.view", "crm.manage", "crm.own", "crm.reports", "projects.view", "bookings.view", "ai.use"],
  },
];

/** What a signed-in person may do in one business. Owners/managers have everything. */
export type PermissionSet = { all: boolean; perms: readonly string[] };
export function can(set: PermissionSet, p: Permission): boolean {
  return set.all || set.perms.includes(p);
}
export function canAny(set: PermissionSet, ps: Permission[]): boolean {
  return ps.some((p) => can(set, p));
}

/** Non-owners may only hand out roles whose permissions they hold themselves. */
export function canAssignRole(caller: PermissionSet, rolePerms: readonly string[]): boolean {
  return caller.all || rolePerms.every((p) => caller.perms.includes(p));
}

export const STAFF_STATUS_LABEL: Record<string, string> = {
  invited: "Invited (no login yet)",
  active: "Active",
  inactive: "Inactive",
  revoked: "Access removed",
};

// ---------- Attendance ----------
export const MAX_GOOD_ACCURACY_M = 150;

/** Great-circle distance in metres (same formula as the database `distance_m`). */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type GeoFix = { lat: number; lng: number; accuracy: number | null } | null;
export type BranchArea = { lat: number | null; lng: number | null; radius: number } | null;
export type ShiftRule = { start: string; graceMinutes: number; weekdays: number[] } | null;

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":");
  return Number(h) * 60 + Number(m);
}

/** Flags for a check-in. `localMinutes` is minutes after midnight in the business time zone, `weekday` 0 = Sunday. */
export function checkInFlags(fix: GeoFix, branch: BranchArea, shift: ShiftRule, localMinutes: number, weekday: number): string[] {
  const flags: string[] = [];
  if (!fix) flags.push("no_location");
  else {
    if (fix.accuracy !== null && fix.accuracy > MAX_GOOD_ACCURACY_M) flags.push("low_accuracy");
    if (branch && branch.lat !== null && branch.lng !== null && distanceMeters(fix.lat, fix.lng, branch.lat, branch.lng) > branch.radius) {
      flags.push("outside_area");
    }
  }
  if (shift && shift.weekdays.includes(weekday) && localMinutes > timeToMinutes(shift.start) + shift.graceMinutes) flags.push("late");
  return flags;
}

export const FLAG_LABEL: Record<string, string> = {
  no_location: "No location shared",
  low_accuracy: "Location not precise",
  outside_area: "Checked in outside branch area",
  late: "Late",
  no_location_out: "No location at check-out",
  outside_area_out: "Checked out outside branch area",
};
export function flagLabel(f: string): string {
  return FLAG_LABEL[f] ?? f.replace(/_/g, " ");
}

/** Hours worked between check-in and check-out, rounded to 2 decimals (0 while still checked in). */
export function workedHours(checkIn: string, checkOut: string | null): number {
  if (!checkOut) return 0;
  const ms = Date.parse(checkOut) - Date.parse(checkIn);
  return ms > 0 ? Math.round((ms / 3_600_000) * 100) / 100 : 0;
}

// ---------- Leave ----------
export const LEAVE_TYPES = [
  { value: "casual", label: "Casual" },
  { value: "sick", label: "Sick" },
  { value: "earned", label: "Earned" },
  { value: "unpaid", label: "Unpaid" },
  { value: "other", label: "Other" },
] as const;

function dayNumber(isoDate: string): number {
  return Math.round(Date.parse(`${isoDate}T00:00:00Z`) / 86_400_000);
}

/** Calendar days of leave, inclusive; a half day counts 0.5. Invalid ranges count 0. */
export function leaveDays(start: string, end: string, halfDay: boolean): number {
  const n = dayNumber(end) - dayNumber(start) + 1;
  if (!(n > 0)) return 0;
  return halfDay && n === 1 ? 0.5 : n;
}

export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && aEnd >= bStart;
}

/** Leave days of one approved request that fall inside a month ("2026-11"). */
export function leaveDaysInMonth(start: string, end: string, halfDay: boolean, month: string): number {
  const first = `${month}-01`;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  if (!rangesOverlap(start, end, first, last)) return 0;
  const s = start < first ? first : start;
  const e = end > last ? last : end;
  return leaveDays(s, e, halfDay && s === start && e === end);
}

// ---------- Monthly summary ----------
export type AttendanceRow = { staff_id: string; work_date: string; check_in_at: string; check_out_at: string | null; flags: string[]; review_status: string };
export type LeaveRow = { staff_id: string; start_date: string; end_date: string; half_day: boolean; status: string };
export type StaffSummary = { present: number; late: number; flagged: number; rejected: number; leaveDays: number; hours: number };

/** Present = days with a check-in that was not rejected. Only approved leave counts. */
export function monthSummary(staffIds: string[], records: AttendanceRow[], leaves: LeaveRow[], month: string): Record<string, StaffSummary> {
  const out: Record<string, StaffSummary> = {};
  for (const id of staffIds) out[id] = { present: 0, late: 0, flagged: 0, rejected: 0, leaveDays: 0, hours: 0 };
  for (const r of records) {
    const s = out[r.staff_id];
    if (!s || !r.work_date.startsWith(month)) continue;
    if (r.review_status === "rejected") { s.rejected++; continue; }
    s.present++;
    if (r.flags.includes("late")) s.late++;
    if (r.review_status === "flagged") s.flagged++;
    s.hours = Math.round((s.hours + workedHours(r.check_in_at, r.check_out_at)) * 100) / 100;
  }
  for (const l of leaves) {
    const s = out[l.staff_id];
    if (!s || l.status !== "approved") continue;
    s.leaveDays += leaveDaysInMonth(l.start_date, l.end_date, l.half_day, month);
  }
  return out;
}

export const COMMON_TIMEZONES = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Kathmandu", "Asia/Dhaka", "Europe/London",
  "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "Africa/Nairobi",
];

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "YYYY-MM-DD" for a moment in the business time zone. */
export function localDateIn(timeZone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Clock time ("09:05") of an ISO timestamp in the business time zone. */
export function clockIn(timeZone: string, iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/** First and last day of a month ("2026-11"). */
export function monthBounds(month: string): { first: string; last: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return { first: `${month}-01`, last: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}
