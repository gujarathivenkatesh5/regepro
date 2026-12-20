// Pure rules for the Universal Business Feature Customisation Engine.
// Supports ANY industry, custom category, workflow, conditional field, and multi-day/multi-session scheduling.
// Tests: src/test/customisation-engine-rules.test.ts.

export const OPERATIONAL_MODELS = [
  { id: "multi_day_projects", label: "Multi-day projects & events" },
  { id: "multi_session", label: "Multi-session schedules" },
  { id: "bookings", label: "Appointments & bookings" },
  { id: "dine_in_tables", label: "Dine-in table management" },
  { id: "kitchen_kot", label: "Kitchen order tickets (KOT)" },
  { id: "takeaway_delivery", label: "Takeaway & delivery" },
  { id: "pos_counter", label: "Retail POS counter" },
  { id: "inventory_stock", label: "Inventory & stock control" },
  { id: "resource_allocation", label: "Staff & equipment allocation" },
  { id: "job_cards", label: "Job cards & repair stages" },
  { id: "room_stays", label: "Room stays & housekeeping" },
  { id: "client_approvals", label: "Client approvals & deliverables" },
  { id: "memberships", label: "Memberships & packages" },
  { id: "recurring_billing", label: "Recurring retainers & fees" },
  { id: "online_store", label: "Online storefront" },
] as const;

export const MODULE_SCOPES = [
  { key: "projects", label: "Projects & Multi-Day Events" },
  { key: "services", label: "Services & Packages" },
  { key: "products", label: "Products & Inventory" },
  { key: "menu", label: "Food & Menu Categories" },
  { key: "bookings", label: "Appointments & Sessions" },
  { key: "resources", label: "Equipment & Resources" },
  { key: "job_cards", label: "Job Cards & Repairs" },
  { key: "education", label: "Courses & Batches" },
  { key: "construction", label: "Sites & Phases" },
  { key: "custom", label: "Custom Module" },
] as const;

export const DEFAULT_WORKFLOW_STAGES = [
  {
    stage_key: "draft",
    label: "Draft",
    color: "#64748b",
    requires_approval: false,
    notify_customer: false,
    is_terminal: false,
  },
  {
    stage_key: "confirmed",
    label: "Confirmed",
    color: "#3b82f6",
    requires_approval: false,
    notify_customer: true,
    is_terminal: false,
  },
  {
    stage_key: "scheduled",
    label: "Scheduled",
    color: "#06b6d4",
    requires_approval: false,
    notify_customer: true,
    is_terminal: false,
  },
  {
    stage_key: "in_progress",
    label: "In Progress",
    color: "#f59e0b",
    requires_approval: false,
    notify_customer: false,
    is_terminal: false,
  },
  {
    stage_key: "awaiting_approval",
    label: "Awaiting Approval",
    color: "#a855f7",
    requires_approval: true,
    notify_customer: true,
    is_terminal: false,
  },
  {
    stage_key: "completed",
    label: "Completed",
    color: "#10b981",
    requires_approval: false,
    notify_customer: true,
    is_terminal: true,
  },
  {
    stage_key: "delivered",
    label: "Delivered",
    color: "#059669",
    requires_approval: false,
    notify_customer: true,
    is_terminal: true,
  },
  {
    stage_key: "cancelled",
    label: "Cancelled",
    color: "#ef4444",
    requires_approval: false,
    notify_customer: true,
    is_terminal: true,
  },
] as const;

export const DYNAMIC_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "currency",
  "date",
  "time",
  "datetime",
  "select",
  "multiselect",
  "checkbox",
  "radio",
  "boolean",
  "file",
  "image",
  "video",
  "document",
  "signature",
  "location",
  "staff",
  "customer",
  "product",
  "service",
  "equipment",
] as const;

export const SMART_DASHBOARD_WIDGETS = [
  { id: "upcoming_shoots", label: "Upcoming shoots" },
  { id: "events_today", label: "Events today" },
  { id: "equipment_availability", label: "Equipment availability" },
  { id: "editing_pending", label: "Editing pending" },
  { id: "deliverables_pending", label: "Deliverables pending" },
  { id: "project_revenue", label: "Project revenue" },
  { id: "live_orders", label: "Live orders" },
  { id: "kot_queue", label: "KOT queue" },
  { id: "tables_occupied", label: "Tables occupied" },
  { id: "reservations_today", label: "Reservations today" },
  { id: "inventory_alerts", label: "Inventory alerts" },
  { id: "daily_sales", label: "Daily sales" },
  { id: "appointments_today", label: "Today's appointments" },
  { id: "staff_availability", label: "Staff availability" },
  { id: "services_completed", label: "Services completed" },
  { id: "pending_customers", label: "Pending customers" },
  { id: "commissions_due", label: "Commissions due" },
  { id: "classes_today", label: "Classes today" },
  { id: "attendance_rate", label: "Attendance rate" },
  { id: "pending_assignments", label: "Pending assignments" },
  { id: "upcoming_exams", label: "Upcoming exams" },
  { id: "fees_collected", label: "Fee collections" },
  { id: "active_job_cards", label: "Active job cards" },
  { id: "bays_occupied", label: "Service bays occupied" },
  { id: "active_projects", label: "Active projects" },
  { id: "milestones_due", label: "Milestones due" },
  { id: "overdue_invoices", label: "Overdue invoices" },
  { id: "retainer_mrr", label: "Retainer MRR" },
] as const;

export const SETUP_WIZARD_STEPS = [
  { step: 1, title: "Industry", optional: false },
  { step: 2, title: "Category", optional: false },
  { step: 3, title: "Business model", optional: false },
  { step: 4, title: "Modules", optional: false },
  { step: 5, title: "Categories", optional: true },
  { step: 6, title: "Services / products", optional: true },
  { step: 7, title: "Workflows", optional: true },
  { step: 8, title: "Departments & teams", optional: true },
  { step: 9, title: "Resources", optional: true },
  { step: 10, title: "Schedules", optional: true },
  { step: 11, title: "Custom fields", optional: true },
  { step: 12, title: "Automation", optional: true },
  { step: 13, title: "Review & activate", optional: false },
] as const;

export type SessionWindow = {
  id: string;
  session_name: string;
  day_date: string | null;
  start_time: string | null;
  end_time: string | null;
  status: string;
  assigned_staff: string[];
  assigned_resources: string[];
};

export type SessionConflict = {
  sessionA: string;
  sessionB: string;
  dayDate: string;
  overlappingStaff: string[];
  overlappingResources: string[];
};

function toMinutes(t: string | null): number | null {
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Pure conflict detector for staff and resource double-booking on the same date. */
export function detectSessionConflicts(sessions: SessionWindow[]): SessionConflict[] {
  const active = sessions.filter(
    (s) => !["cancelled", "completed", "delivered"].includes(s.status) && s.day_date,
  );
  const out: SessionConflict[] = [];
  for (let i = 0; i < active.length; i++) {
    const a = active[i]!;
    const aStart = toMinutes(a.start_time);
    const aEnd = toMinutes(a.end_time);
    if (aStart === null || aEnd === null || aEnd <= aStart) continue;
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j]!;
      if (a.day_date !== b.day_date) continue;
      const bStart = toMinutes(b.start_time);
      const bEnd = toMinutes(b.end_time);
      if (bStart === null || bEnd === null || bEnd <= bStart) continue;
      if (!(aStart < bEnd && bStart < aEnd)) continue;
      const bStaff = new Set(b.assigned_staff.map((x) => x.toLowerCase()));
      const bRes = new Set(b.assigned_resources.map((x) => x.toLowerCase()));
      const overlappingStaff = a.assigned_staff.filter((x) => bStaff.has(x.toLowerCase()));
      const overlappingResources = a.assigned_resources.filter((x) => bRes.has(x.toLowerCase()));
      if (overlappingStaff.length || overlappingResources.length) {
        out.push({
          sessionA: a.session_name,
          sessionB: b.session_name,
          dayDate: a.day_date!,
          overlappingStaff,
          overlappingResources,
        });
      }
    }
  }
  return out;
}

/** Evaluates whether a conditional custom field should be shown for the given record values. */
export function isFieldVisible(
  field: { condition_key?: string; condition_value?: string },
  values: Record<string, unknown>,
): boolean {
  const key = (field.condition_key ?? "").trim();
  if (!key) return true;
  const expected = (field.condition_value ?? "").trim().toLowerCase();
  const actual = String(values[key] ?? "")
    .trim()
    .toLowerCase();
  return expected ? actual === expected : actual.length > 0;
}

/** Ensures a business with no KOT capability never displays KOT widgets even if saved manually. */
export function filterWidgetsForModels(widgets: string[], models: string[]): string[] {
  const hasKot = models.includes("kitchen_kot");
  const hasTables = models.includes("dine_in_tables");
  return widgets.filter((w) => {
    if (w === "kot_queue" && !hasKot) return false;
    if (w === "tables_occupied" && !hasTables) return false;
    return true;
  });
}

export function slugStageKey(label: string): string {
  return (
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 40) || "stage"
  );
}
