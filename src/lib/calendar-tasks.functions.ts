import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "./business-id";
import { getDefaultDepartments } from "./business-types";
import {
  addDaysYmd,
  CALENDAR_CATEGORY_META,
  expandTeamShiftSummaries,
  expandUpcomingShiftEntries,
  extractProjectCalendarTeam,
  extractSessionCalendarTeam,
  industryRecordCategory,
  recommendedCategoriesForBusiness,
  sortCalendarItems,
  taskCategoryKey,
  type CalendarCategoryKey,
  type CalendarPriority,
  type RoleCalendarItem,
} from "./calendar-tasks-rules";
import { chunkIds } from "./chunk";
import { readAllPages } from "./complete-read";
import { isDeletedLead } from "./crm-lead-assistant";
import { formatMoney, stageLabel } from "./crm-rules";
import { hasCapability, isModuleAllowedForIndustry } from "./industry-capabilities";
import { classificationLabel } from "./industry-directory";
import { sectionHidden } from "./module-catalog";
import { INDUSTRY_MODULES } from "./ops-suite-rules";
import { localDateIn } from "./people-rules";
import { staffStatusOptions, TASK_CATEGORIES, type TaskStatus } from "./task-rules";
import { asUntypedDb } from "./untyped-db";

const bizIdSchema = z.string().regex(BUSINESS_ID_RE);

function isMissingSchemaError(err: { message?: string } | null | undefined): boolean {
  const m = err?.message ?? "";
  return /does not exist|schema cache|relation/i.test(m);
}

function isoDateIn(isoOrDate: string | null | undefined, tz: string, fallbackToday: string): string {
  if (!isoOrDate) return fallbackToday;
  const s = String(isoOrDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dt = new Date(s);
  if (!Number.isFinite(dt.getTime())) return fallbackToday;
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(dt);
  } catch {
    return s.slice(0, 10);
  }
}

function isoTimeIn(isoOrTime: string | null | undefined, tz: string): string {
  if (!isoOrTime) return "All day";
  const s = String(isoOrTime).trim();
  if (/^\d{2}:\d{2}/.test(s)) return s.slice(0, 5);
  const dt = new Date(s);
  if (!Number.isFinite(dt.getTime())) return "All day";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(dt);
  } catch {
    return "All day";
  }
}

function toPriority(p: string | null | undefined): CalendarPriority {
  if (p === "urgent" || p === "high" || p === "normal" || p === "low") return p;
  return "normal";
}

function asMetaRecord(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function readMetaStr(meta: Record<string, unknown>, key: string): string {
  const val = meta[key];
  return typeof val === "string" ? val.trim() : "";
}

function titleCaseSlug(raw: string): string {
  return raw
    .trim()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const INDUSTRY_LABEL_OVERRIDES: Record<string, string> = {
  clinic: "Clinic",
  healthcare: "Healthcare",
  salon: "Salon & Spa",
  hotel: "Hotel",
  automobile: "Auto Service",
  services: "Field Service",
  retail: "Retail",
  supermarket: "Supermarket",
  gym: "Gym & Fitness",
  education: "Education",
  jewellery: "Jewellery",
  real_estate: "Real Estate",
  events: "Events",
};

const RECORD_TYPE_LABEL_OVERRIDES: Record<string, string> = {
  surgery_schedule: "Surgery / Procedure Schedule",
  surgery: "Surgery",
  doctor_round: "Doctor Round",
  opd_visit: "OPD Visit",
  diagnostic_slot: "Diagnostic Slot",
  bridal_booking: "Bridal Booking",
  stylist_session: "Stylist Session",
  site_visit: "Site Visit",
  installation: "Installation",
  shoot_assignment: "Shoot Assignment",
  editing_retouch: "Editing & Retouching",
  album_delivery: "Album / Print Delivery",
  drone_coverage: "Drone / Aerial Coverage",
  event_stage: "Event / Stage Production",
  site_viewing: "Property Viewing / Tour",
  boq_phase: "Site Work / BOQ Phase",
  itinerary_trip: "Tour / Package Departure",
  ticket_visa: "Ticketing / Visa Filing",
  transfer_dispatch: "Airport / Cab Transfer",
  print_job: "Print / Signage Job",
  campaign_sprint: "Ad Campaign / Reel",
  design_proof: "Client Artwork Proof",
  release_sprint: "Sprint / Feature Release",
  it_ticket: "IT Support / Network Fix",
  engagement_task: "Client Engagement / Retainer",
  tax_filing: "GST / Tax / ROC Filing",
  audit_review: "Audit / Compliance Review",
  loan_file: "Loan / Credit File",
  policy_renewal: "Insurance / Renewal",
  kyc_verify: "KYC & Document Check",
  legal_filing: "Hearing / Court Date",
  notary_deed: "Notary / Deed Drafting",
  compliance_audit: "Regulatory Filing",
  vet_checkup: "Vet Consultation / Vaccine",
  pet_grooming: "Pet Grooming / Spa",
  pet_boarding: "Pet Boarding / Training",
  nursery_order: "Garden / Nursery Care",
  crop_visit: "Agronomy / Field Visit",
  input_dispatch: "Seed / Fertilizer Supply",
  agri_machinery: "Tractor / Drone Operation",
  harvest_batch: "Harvest / Cold-Storage Lot",
  rental_issue: "Rental Checkout",
  rental_return: "Return & QC Inspection",
  lease_renewal: "Monthly Lease Renewal",
  batch_run: "Production Batch Run",
  qc_check: "QC & Testing Inspection",
  maintenance_job: "Machine Maintenance",
  dispatch_lot: "Wholesale / OEM Dispatch",
  amc_check: "AMC Preventive Visit",
  site_dispatch: "Site Lorry Dispatch",
  bulk_quote: "Bulk BOQ / Trade Supply",
  editorial_proof: "Editorial / Layout Proof",
  print_run: "Book / Stationery Print Run",
  bulk_supply: "School / Office Bulk Order",
  custom_stitch: "Bespoke Stitching Order",
  trial_fitting: "Trial / Fitting Session",
  alteration: "Alteration & Finishing",
  cold_dispatch: "Cold-Chain Dispatch",
  qa_compliance: "COA / MSDS Compliance",
  permit_app: "Permit Application",
  field_verify: "Field Inspection",
  public_grievance: "Citizen Grievance",
  puja_seva: "Pooja / Homam / Seva",
  astro_consult: "Astrology / Kundali",
  vastu_visit: "Vastu Consultation",
  hall_booking: "Mandapam / Ceremony Slot",
  catering_event: "Catering / Bulk Order",
  custom_cake: "Custom Cake / Pastry",
  kitchen_prep: "Prep / Kitchen Handover",
  shipment_dispatch: "Consignment Dispatch",
  fleet_service: "Vehicle Trip / Fuel Log",
  pod_verify: "POD Settlement",
  garment_batch: "Laundry / Dry-Clean Order",
  express_press: "Express Steam / Ironing",
  stain_care: "Delicate / Silk Care",
  device_repair: "Device Repair Job Sheet",
  warranty_claim: "Warranty / Swap Claim",
};

for (const mod of INDUSTRY_MODULES) {
  for (const rt of mod.recordTypes) {
    if (!RECORD_TYPE_LABEL_OVERRIDES[rt.key]) {
      RECORD_TYPE_LABEL_OVERRIDES[rt.key] = rt.label;
    }
  }
}

function formatIndustryLabel(industryKey: string): string {
  const clean = (industryKey ?? "").trim().toLowerCase();
  return INDUSTRY_LABEL_OVERRIDES[clean] ?? (titleCaseSlug(clean) || "Operations");
}

function formatRecordTypeLabel(recordType: string): string {
  const clean = (recordType ?? "").trim().toLowerCase();
  return RECORD_TYPE_LABEL_OVERRIDES[clean] ?? (titleCaseSlug(clean) || "Record");
}

async function readAllPagesSafe<T>(
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  try {
    const rows = await readAllPages<T>(fetchPage);
    return { data: rows, error: null };
  } catch (err) {
    return {
      data: [],
      error: { message: err instanceof Error ? err.message : "Query failed" },
    };
  }
}

export interface CalendarTeamMember {
  id: string;
  name: string;
  roleName: string;
  branchId: string | null;
  canOwnCrm: boolean;
}

export interface RoleCalendarPayload {
  todayYmd: string;
  timezone: string;
  businessType: string;
  customBusinessTypeName: string;
  industryCategory: string | null;
  classification: string;
  departments: string[];
  activeCategories: CalendarCategoryKey[];
  roleLabel: string;
  roleScope: "owner" | "manager" | "branch" | "staff";
  branchLabel: string;
  myStaffId: string | null;
  canManage: boolean;
  canManageTasks: boolean;
  canManageLeads: boolean;
  canViewCrmAll: boolean;
  teamMembers: CalendarTeamMember[];
  branches: { id: string; name: string }[];
  items: RoleCalendarItem[];
  warnings: string[];
}

/**
 * Fetches upcoming tasks and schedule items tailored to the signed-in user's role,
 * branch scope, permissions, and the business's enabled industry/category capabilities.
 */
export const getRoleUpcomingCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizIdSchema,
        daysAhead: z.number().int().min(7).max(90).default(30),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<RoleCalendarPayload> => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    if (!userId) throw new Error("Not authenticated.");

    const [canBizRes, isAdminRes, staffRes] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      context.supabase
        .from("staff_members")
        .select("id, full_name, display_name, branch_id, shift_id, status, role_id, business_roles(name, scope, permissions)")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
    ]);
    if (canBizRes.error) throw new Error(canBizRes.error.message);
    if (isAdminRes.error) throw new Error(isAdminRes.error.message);
    if (staffRes.error) throw new Error(staffRes.error.message);

    const canManage = canBizRes.data === true || isAdminRes.data === true;
    const staffRow = staffRes.data as {
      id: string;
      full_name: string;
      display_name?: string | null;
      branch_id: string | null;
      shift_id: string | null;
      business_roles?: { name?: string; scope?: string; permissions?: string[] } | null;
    } | null;

    if (!canManage && !staffRow) {
      throw new Error("You don't have access to this business's calendar.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    const rolePerms = new Set<string>(staffRow?.business_roles?.permissions ?? []);
    const hasPerm = (...ps: string[]) => canManage || ps.some((p) => rolePerms.has(p));
    const myStaffId = staffRow?.id ?? null;
    const myBranchId =
      !canManage && staffRow?.business_roles?.scope === "branch" ? staffRow.branch_id : null;
    const staffOwnBranch = staffRow?.branch_id ?? null;

    const [bizRes, capRowsRes, modAccessRes, branchesRes, deptsRes, allStaffRes, allResourcesRes] = await Promise.all([
      db
        .from<{
          id: string;
          business_type: string | null;
          custom_business_type_name: string | null;
          industry_category: string | null;
          industry_subcategory: string | null;
          industry_item: string | null;
          custom_subcategory: string | null;
          timezone: string | null;
        }>("businesses")
        .select("id, business_type, custom_business_type_name, industry_category, industry_subcategory, industry_item, custom_subcategory, timezone")
        .eq("id", data.businessId)
        .is("deleted_at", null)
        .maybeSingle(),
      db
        .from<{ capability_key: string; enabled: boolean }>("business_capabilities")
        .select("capability_key, enabled")
        .eq("business_id", data.businessId),
      context.supabase.rpc("business_module_access", { _business_id: data.businessId }),
      db
        .from<{ id: string; name: string; is_active?: boolean; position?: number }>("branches")
        .select("id, name, is_active, position")
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("position"),
      db
        .from<{ id: string; name: string }>("departments")
        .select("id, name")
        .eq("business_id", data.businessId)
        .eq("is_active", true)
        .order("position"),
      db
        .from<{
          id: string;
          user_id: string | null;
          full_name: string;
          display_name?: string | null;
          branch_id: string | null;
          shift_id: string | null;
          status: string;
          archived_at: string | null;
          role_id: string | null;
          business_roles?:
            | { name?: string | null; permissions?: string[] | null }
            | { name?: string | null; permissions?: string[] | null }[]
            | null;
        }>("staff_members")
        .select("id, user_id, full_name, display_name, branch_id, shift_id, status, archived_at, role_id, business_roles(name, permissions)")
        .eq("business_id", data.businessId)
        .is("deleted_at", null),
      db
        .from<{
          id: string;
          name: string;
          staff_id: string | null;
          branch_id: string | null;
        }>("resources")
        .select("id, name, staff_id, branch_id")
        .eq("business_id", data.businessId),
    ]);

    if (bizRes.error) throw new Error(bizRes.error.message);
    if (!bizRes.data) throw new Error("Business not found.");

    const businessType = bizRes.data.business_type ?? "custom";
    const customBusinessTypeName = (bizRes.data.custom_business_type_name ?? "").trim();
    const industryCategory = bizRes.data.industry_category ?? null;
    const classification = classificationLabel({
      industry_category: bizRes.data.industry_category,
      industry_subcategory: bizRes.data.industry_subcategory,
      industry_item: bizRes.data.industry_item,
      custom_subcategory: bizRes.data.custom_subcategory,
    });
    const timezone = bizRes.data.timezone || "UTC";
    const todayYmd = localDateIn(timezone);
    const horizonYmd = addDaysYmd(todayYmd, data.daysAhead);
    // Widen UTC bounds by +/-1 day so non-UTC timezones (e.g. IST UTC+5:30 or US UTC-5) never miss midnight boundary rows.
    const tsUpperBound = `${addDaysYmd(horizonYmd, 1)}T23:59:59Z`;
    const monthStartYmd = `${todayYmd.slice(0, 7)}-01`;
    const yesterdayYmd = addDaysYmd(todayYmd, -1);
    const apptLowerYmd = yesterdayYmd < monthStartYmd ? yesterdayYmd : monthStartYmd;
    const apptLowerIso = `${apptLowerYmd}T00:00:00Z`;
    const visitsLowerYmd = addDaysYmd(todayYmd, -14);
    const visitsLowerIso = `${addDaysYmd(todayYmd, -15)}T00:00:00Z`;

    const capOverrides: Record<string, boolean> = {};
    if (!capRowsRes.error) {
      for (const c of capRowsRes.data ?? []) capOverrides[c.capability_key] = Boolean(c.enabled);
    }
    const capAllowed = (mod: string) =>
      isModuleAllowedForIndustry(mod, businessType, capOverrides, undefined);
    const modAccess =
      modAccessRes.data && typeof modAccessRes.data === "object" && !Array.isArray(modAccessRes.data)
        ? (modAccessRes.data as Record<string, boolean>)
        : undefined;
    const modOpen = (mod: string) => capAllowed(mod) && !sectionHidden(mod, modAccess);

    const branchRows = branchesRes.data ?? [];
    const branchMap = new Map(branchRows.map((b) => [b.id, b.name]));
    const payloadBranches = branchRows
      .filter((b) => b.is_active !== false && (!myBranchId || b.id === myBranchId))
      .map((b) => ({ id: b.id, name: b.name }));

    const staffNameMap = new Map<string, string>();
    const staffRoleMap = new Map<string, string>();
    const staffBranchMap = new Map<string, string | null>();
    const staffByUserIdMap = new Map<string, string>();
    const staffLowerNameMap = new Map<string, string>();
    const activeShiftStaff = new Map<string, string[]>();
    const teamMembers: CalendarTeamMember[] = [];
    for (const s of allStaffRes.data ?? []) {
      const displayName = (s.display_name?.trim() || s.full_name).trim();
      const br = Array.isArray(s.business_roles) ? s.business_roles[0] : s.business_roles;
      const roleName = br?.name?.trim() || "";
      staffNameMap.set(s.id, displayName);
      if (roleName) staffRoleMap.set(s.id, roleName);
      staffBranchMap.set(s.id, s.branch_id ?? null);
      if (s.user_id) staffByUserIdMap.set(s.user_id, s.id);
      const isActiveStaffRow = s.status === "active" && !s.archived_at;
      if (isActiveStaffRow) {
        staffLowerNameMap.set(displayName.toLowerCase(), s.id);
        staffLowerNameMap.set(s.full_name.trim().toLowerCase(), s.id);
      } else {
        if (!staffLowerNameMap.has(displayName.toLowerCase())) {
          staffLowerNameMap.set(displayName.toLowerCase(), s.id);
        }
        if (!staffLowerNameMap.has(s.full_name.trim().toLowerCase())) {
          staffLowerNameMap.set(s.full_name.trim().toLowerCase(), s.id);
        }
      }
      if (isActiveStaffRow) {
        if (s.shift_id && (!myBranchId || s.branch_id === myBranchId)) {
          const list = activeShiftStaff.get(s.shift_id) ?? [];
          list.push(s.id);
          activeShiftStaff.set(s.shift_id, list);
        }
        if (!myBranchId || s.branch_id === myBranchId) {
          const perms = Array.isArray(br?.permissions) ? br.permissions : [];
          teamMembers.push({
            id: s.id,
            name: displayName,
            roleName: roleName || "Staff",
            branchId: s.branch_id ?? null,
            canOwnCrm: perms.includes("crm.own") || perms.includes("crm.manage") || canManage,
          });
        }
      }
    }
    teamMembers.sort((a, b) => a.name.localeCompare(b.name));

    const myBranchName = staffOwnBranch ? (branchMap.get(staffOwnBranch) ?? "") : "";
    const savedDepts = !deptsRes.error
      ? (deptsRes.data ?? []).map((d) => d.name.trim()).filter(Boolean)
      : [];
    const departments =
      savedDepts.length > 0 ? [...new Set(savedDepts)] : getDefaultDepartments(businessType);

    /** Strict branch-scope helper: when `myBranchId` is set, require `branch_id === myBranchId` OR `assignedToMe`. */
    const allowBranchScoped = (
      rowBranchId: string | null | undefined,
      assignedToMe: boolean,
      assigneeStaffId?: string | null,
    ): boolean => {
      if (!myBranchId) return true;
      if (assignedToMe) return true;
      if (rowBranchId !== undefined) return rowBranchId === myBranchId;
      if (assigneeStaffId !== undefined) {
        return assigneeStaffId ? staffBranchMap.get(assigneeStaffId) === myBranchId : false;
      }
      return true;
    };

    const resourceMap = new Map<
      string,
      { id: string; name: string; staff_id: string | null; branch_id: string | null }
    >();
    const resourceStaffMap = new Map<string, string>();
    const myResourceIds: string[] = [];
    for (const r of allResourcesRes.data ?? []) {
      resourceMap.set(r.id, r);
      if (r.staff_id) {
        resourceStaffMap.set(r.id, r.staff_id);
        if (myStaffId && r.staff_id === myStaffId) myResourceIds.push(r.id);
      }
    }

    const seeTasksManager = hasPerm("tasks.manage");
    const seeCrmAll = hasPerm("crm.view", "crm.manage");
    const seeCrmOwn = hasPerm("crm.own");
    const seeLeads = (seeCrmAll || Boolean(myStaffId)) && modOpen("leads");
    const seeCrmActivities =
      (seeCrmAll || seeCrmOwn || Boolean(myStaffId)) && (modOpen("crm") || modOpen("leads"));
    const seeQuotes = (seeCrmAll || seeCrmOwn || Boolean(myStaffId)) && modOpen("quotes");
    const seeSupportAll = hasPerm("support.view", "support.manage") && modOpen("tickets");
    const seeSupportOwn = Boolean(myStaffId) && modOpen("tickets");
    const seeInvoices = hasPerm("finance.view", "finance.manage", "pos.operate") && modOpen("invoices");
    const seeBillingHub =
      hasPerm("finance.view", "finance.manage", "pos.operate") &&
      (modOpen("worldwide_hub") || modOpen("invoices"));
    const seePortalDocs =
      hasPerm("finance.view", "finance.manage", "crm.view", "crm.manage") && modOpen("worldwide_hub");
    const seeOrders =
      hasPerm("orders.manage", "kitchen.manage", "bar.manage", "delivery.manage", "pos.operate", "tables.manage") &&
      (modOpen("orders") || modOpen("pos_floor") || modOpen("kds_kot") || modOpen("kds_bot") || modOpen("dispatch_board"));
    const seeShopOrders = hasPerm("shop.manage") && modOpen("shop");
    const seeBookings =
      (hasPerm("bookings.view", "bookings.manage") || myResourceIds.length > 0) && modOpen("appointments");
    const seeReservations =
      hasPerm("tables.manage", "bookings.view", "bookings.manage", "queue.manage") &&
      modOpen("reservations") &&
      hasCapability(businessType, "food_reservations", capOverrides);
    const seeRooms = hasPerm("rooms.manage", "bookings.view", "bookings.manage") && modOpen("rooms");
    const seeShoots =
      hasPerm("shoots.manage", "projects.view", "projects.manage") &&
      modOpen("shoots") &&
      hasCapability(businessType, "photo_studio", capOverrides);
    const seeServiceJobs =
      (hasPerm(
        "service_jobs.manage",
        "bookings.manage",
        "bookings.view",
        "housekeeping.manage",
        "rooms.manage",
        "projects.manage",
        "inventory.manage",
        "purchasing.manage",
      ) ||
        Boolean(myStaffId)) &&
      (modOpen("service_jobs") ||
        modOpen("industry_tools") ||
        modOpen("housekeeping") ||
        modOpen("universal_workspace") ||
        modOpen("appointments"));
    const seeProjects = hasPerm("projects.view", "projects.manage") && modOpen("projects");
    const seePOs = hasPerm("purchasing.manage", "inventory.view") && modOpen("purchase_orders");
    const seeStockExpiry = hasPerm("inventory.view", "inventory.manage") && modOpen("stock");
    const seeContent = hasPerm("marketing.manage") && modOpen("content_calendar");
    const seeCampaigns = hasPerm("marketing.manage") && modOpen("campaigns");
    const seeUniversalOps =
      (canManage || Boolean(myStaffId)) &&
      modOpen("universal_workspace") &&
      hasCapability(businessType, "equipment_assets", capOverrides);
    const seeHrDocsManager = hasPerm("documents.manage") && modOpen("hr_documents");
    const seeOwnHrDocs = Boolean(myStaffId) && !seeHrDocsManager;
    const seeWorkflowsAll = hasPerm("workflows.manage") && modOpen("workflows");
    const seeWorkflows = (seeWorkflowsAll || Boolean(myStaffId)) && modOpen("workflows");
    const seeAllLeaves = hasPerm("leave.approve", "shifts.manage");
    const seeTeamShifts = hasPerm("shifts.manage") && modOpen("shifts");
    const seeCustomerVisitsAll =
      seeCrmAll ||
      hasPerm("loyalty.view", "loyalty.manage", "bookings.view", "bookings.manage", "pos.operate");
    const seeCustomerVisits = seeCustomerVisitsAll || seeCrmOwn || Boolean(myStaffId);
    const seeProjectsOrSessions = seeProjects || seeShoots || Boolean(myStaffId);
    const seeBookingRules = seeBookings;
    const seeWaitlist = seeReservations;
    const seeQueue =
      modOpen("live_queues") &&
      modOpen("queue") &&
      (hasPerm("queue.manage", "bookings.view", "bookings.manage") || Boolean(myStaffId));
    const seeVisitPacks =
      hasPerm("loyalty.view", "loyalty.manage", "crm.view", "crm.manage") && modOpen("loyalty");

    const tasksRes = await readAllPagesSafe<{
      id: string;
      title: string;
      details: string;
      category: string;
      priority: string;
      status: string;
      due_date: string | null;
      assigned_to: string | null;
      branch_id: string | null;
      needs_approval: boolean;
    }>((from, to) => {
      let q = db
        .from("staff_tasks")
        .select("id, title, details, category, priority, status, due_date, assigned_to, branch_id, needs_approval")
        .eq("business_id", data.businessId)
        .in("status", ["todo", "in_progress", "done"])
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("id")
        .range(from, to);
      if (myBranchId) {
        q = myStaffId
          ? q.or(`branch_id.eq.${myBranchId},assigned_to.eq.${myStaffId}`)
          : q.eq("branch_id", myBranchId);
      }
      return q as unknown as Promise<{ data: never[] | null; error: { message: string } | null }>;
    });
    if (tasksRes.error && !isMissingSchemaError(tasksRes.error)) {
      throw new Error(tasksRes.error.message);
    }
    const tasksQ = tasksRes.data;

    const [
      crmActsRes,
      leadsRes,
      quotesRes,
      ticketsRes,
      invoicesRes,
      recurringRes,
      portalDocsRes,
      ordersRes,
      shopOrdersRes,
      apptsRes,
      resvRes,
      roomsRes,
      shootsRes,
      shootCrewRes,
      indRes,
      projItemsRes,
      poRes,
      stockExpiryRes,
      contentRes,
      campaignsRes,
      assetAllocRes,
      assetMaintRes,
      assetWarrantyRes,
      bizDocsRes,
      staffDocsRes,
      workflowItemsRes,
      myShiftRes,
      allShiftsRes,
      leavesRes,
      customerVisitsRes,
      projectsRes,
      projectDaysRes,
      projectSessionsRes,
      bookingBlocksRes,
      specialDaysRes,
      waitlistsRes,
      queueTokensRes,
      visitPacksRes,
    ] = await Promise.all([
      seeCrmActivities
        ? readAllPagesSafe<{
            id: string;
            kind: string;
            summary: string;
            outcome: string;
            due_at: string | null;
            assigned_staff_id: string | null;
            lead_id: string | null;
            customer_id: string | null;
          }>((from, to) => {
            let q = db
              .from("crm_activities")
              .select("id, kind, summary, outcome, due_at, assigned_staff_id, lead_id, customer_id")
              .eq("business_id", data.businessId)
              .is("done_at", null)
              .not("due_at", "is", null)
              .lte("due_at", tsUpperBound)
              .order("due_at", { ascending: true })
              .order("id")
              .range(from, to);
            if (!seeCrmAll && myStaffId) q = q.eq("assigned_staff_id", myStaffId);
            return q as unknown as Promise<{
              data: never[] | null;
              error: { message: string } | null;
            }>;
          })
        : Promise.resolve({ data: [], error: null }),
      seeLeads
        ? readAllPagesSafe<{
            id: string;
            name: string;
            phone: string;
            email: string;
            status: string;
            interest: string;
            notes: string;
            expected_close: string | null;
            assigned_staff_id: string | null;
            branch_id: string | null;
            custom: unknown;
            created_at: string;
            updated_at: string;
          }>((from, to) => {
            let q = db
              .from("leads")
              .select("id, name, phone, email, status, interest, notes, expected_close, assigned_staff_id, branch_id, custom, created_at, updated_at")
              .eq("business_id", data.businessId)
              .not("status", "in", '("won","lost")')
              .order("id")
              .range(from, to);
            if (!seeCrmAll && myStaffId) {
              q = q.eq("assigned_staff_id", myStaffId);
            }
            return q as unknown as Promise<{ data: never[] | null; error: { message: string } | null }>;
          })
        : Promise.resolve({ data: [], error: null }),
      seeQuotes
        ? db
            .from<{
              id: string;
              number: string;
              title: string;
              status: string;
              valid_until: string | null;
              total: number;
              currency: string;
              assigned_staff_id: string | null;
              branch_id: string | null;
              customer_id: string | null;
              notes: string;
              items: unknown;
            }>("quotations")
            .select("id, number, title, status, valid_until, total, currency, assigned_staff_id, branch_id, customer_id, notes, items")
            .eq("business_id", data.businessId)
            .in("status", ["draft", "sent", "accepted"])
            .order("valid_until", { ascending: true, nullsFirst: false })
            .limit(120)
        : Promise.resolve({ data: [], error: null }),
      seeSupportAll || seeSupportOwn
        ? (() => {
            let q = db
              .from<{
                id: string;
                number: string;
                subject: string;
                name: string;
                phone?: string;
                email?: string;
                description?: string;
                priority: string;
                status: string;
                assignee_staff_id: string | null;
                customer_id?: string | null;
                branch_id?: string | null;
                due_at: string | null;
                created_at: string;
                updated_at: string;
              }>("support_tickets")
              .select("*")
              .eq("business_id", data.businessId)
              .not("status", "in", '("resolved","closed","cancelled")')
              .order("due_at", { ascending: true, nullsFirst: false })
              .limit(200);
            if (!seeSupportAll && myStaffId) {
              q = q.eq("assignee_staff_id", myStaffId);
            }
            return q;
          })()
        : Promise.resolve({ data: [], error: null }),
      seeInvoices
        ? db
            .from<{
              id: string;
              number: string;
              kind: string;
              customer_id: string | null;
              customer_name: string;
              balance: number;
              total: number;
              currency: string;
              status: string;
              due_date: string | null;
              branch_id: string | null;
              notes: string;
            }>("invoices")
            .select("id, number, kind, customer_id, customer_name, balance, total, currency, status, due_date, branch_id, notes")
            .eq("business_id", data.businessId)
            .in("status", ["issued", "partially_paid", "sent", "partial", "overdue", "unpaid"])
            .not("due_date", "is", null)
            .lte("due_date", horizonYmd)
            .order("due_date", { ascending: true })
            .limit(200)
        : Promise.resolve({ data: [], error: null }),
      seeBillingHub
        ? db
            .from<{
              id: string;
              title: string;
              customer_name: string;
              customer_email?: string;
              amount: number;
              currency: string;
              cadence: string;
              next_bill_date: string;
              status: string;
              branch_id?: string | null;
            }>("recurring_billing_plans")
            .select("*")
            .eq("business_id", data.businessId)
            .eq("status", "active")
            .lte("next_bill_date", horizonYmd)
            .order("next_bill_date", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seePortalDocs
        ? db
            .from<{
              id: string;
              doc_type: string;
              title: string;
              customer_name: string;
              customer_email?: string;
              amount: number;
              currency: string;
              status: string;
              expires_at: string | null;
              branch_id?: string | null;
            }>("client_portal_documents")
            .select("*")
            .eq("business_id", data.businessId)
            .not("status", "in", '("paid","expired","void","cancelled")')
            .not("expires_at", "is", null)
            .lte("expires_at", tsUpperBound)
            .order("expires_at", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeOrders
        ? db
            .from<{
              id: string;
              order_no: number;
              mode: string;
              customer_name: string;
              customer_phone?: string | null;
              address?: string | null;
              table_label: string;
              status: string;
              subtotal: number;
              grand_total?: number | null;
              note: string;
              branch_id?: string | null;
              scheduled_at?: string | null;
              created_at: string;
            }>("customer_orders")
            .select("*")
            .eq("business_id", data.businessId)
            .in("status", ["placed", "accepted", "preparing", "ready", "served"])
            .order("created_at", { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [], error: null }),
      seeShopOrders
        ? db
            .from<{
              id: string;
              number: string;
              customer_name: string;
              phone?: string | null;
              email?: string | null;
              address?: string | null;
              notes?: string | null;
              fulfilment: string;
              status: string;
              total: number;
              branch_id?: string | null;
              created_at: string;
            }>("shop_orders")
            .select("*")
            .eq("business_id", data.businessId)
            .in("status", ["new", "confirmed", "packed", "shipped"])
            .order("created_at", { ascending: false })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeBookings
        ? readAllPagesSafe<{
            id: string;
            number: string;
            customer_name: string;
            customer_phone: string;
            customer_email: string;
            service_name: string;
            starts_at: string;
            ends_at: string;
            guests: number;
            notes: string;
            status: string;
            resource_id: string | null;
            branch_id: string | null;
          }>((from, to) =>
            db
              .from("appointments")
              .select("id, number, customer_name, customer_phone, customer_email, service_name, starts_at, ends_at, guests, notes, status, resource_id, branch_id")
              .eq("business_id", data.businessId)
              .in("status", ["requested", "confirmed", "checked_in", "waitlist"])
              .gte("starts_at", apptLowerIso)
              .lte("starts_at", tsUpperBound)
              .order("starts_at", { ascending: true })
              .order("id")
              .range(from, to) as unknown as Promise<{
              data: never[] | null;
              error: { message: string } | null;
            }>,
          )
        : Promise.resolve({ data: [], error: null }),
      seeReservations
        ? db
            .from<{
              id: string;
              customer_name: string;
              customer_phone?: string;
              reservation_date: string;
              reservation_time: string;
              party_size: number;
              special_request?: string;
              status: string;
              branch_id: string | null;
            }>("restaurant_reservations")
            .select("id, customer_name, customer_phone, reservation_date, reservation_time, party_size, special_request, status, branch_id")
            .eq("business_id", data.businessId)
            .in("status", ["pending", "confirmed", "seated"])
            .gte("reservation_date", yesterdayYmd)
            .lte("reservation_date", horizonYmd)
            .order("reservation_date", { ascending: true })
            .limit(150)
        : Promise.resolve({ data: [], error: null }),
      seeRooms
        ? db
            .from<{
              id: string;
              guest_name: string;
              guest_phone?: string;
              guest_email?: string;
              check_in: string;
              check_out: string;
              rooms: number;
              note?: string;
              status: string;
              branch_id?: string | null;
            }>("room_reservations")
            .select("*")
            .eq("business_id", data.businessId)
            .in("status", ["enquiry", "requested", "confirmed", "checked_in"])
            .lte("check_in", horizonYmd)
            .gte("check_out", todayYmd)
            .order("check_in", { ascending: true })
            .limit(150)
        : Promise.resolve({ data: [], error: null }),
      seeShoots || Boolean(myStaffId)
        ? readAllPagesSafe<{
            id: string;
            title: string;
            client_name: string;
            client_phone?: string;
            client_email?: string;
            shoot_date: string | null;
            shoot_time: string | null;
            location: string;
            notes?: string;
            status: string;
            branch_id?: string | null;
          }>((from, to) =>
            db
              .from("studio_shoots")
              .select("*")
              .eq("business_id", data.businessId)
              .not("status", "in", '("delivered","cancelled")')
              .not("shoot_date", "is", null)
              .lte("shoot_date", horizonYmd)
              .order("shoot_date", { ascending: true })
              .order("id")
              .range(from, to) as unknown as Promise<{
              data: never[] | null;
              error: { message: string } | null;
            }>,
          )
        : Promise.resolve({ data: [], error: null }),
      seeShoots || Boolean(myStaffId)
        ? readAllPagesSafe<{
            id: string;
            staff_id: string | null;
            status: string;
            meta: unknown;
          }>((from, to) =>
            db
              .from("industry_module_records")
              .select("id, staff_id, status, meta")
              .eq("business_id", data.businessId)
              .eq("record_type", "shoot_crew")
              .order("id")
              .range(from, to) as unknown as Promise<{
              data: never[] | null;
              error: { message: string } | null;
            }>,
          )
        : Promise.resolve({ data: [], error: null }),
      seeServiceJobs || Boolean(myStaffId)
        ? readAllPagesSafe<{
            id: string;
            title: string;
            industry_key: string;
            record_type: string;
            status: string;
            amount: number | null;
            due_date: string | null;
            customer_id?: string | null;
            staff_id: string | null;
            branch_id: string | null;
            meta: unknown;
            created_at: string;
          }>((from, to) =>
            db
              .from("industry_module_records")
              .select("id, title, industry_key, record_type, status, amount, due_date, staff_id, customer_id, branch_id, meta, created_at")
              .eq("business_id", data.businessId)
              .in("status", ["open", "in_progress", "approved"])
              .order("due_date", { ascending: true, nullsFirst: false })
              .order("id")
              .range(from, to) as unknown as Promise<{
              data: never[] | null;
              error: { message: string } | null;
            }>,
          )
        : Promise.resolve({ data: [], error: null }),
      seeProjects || Boolean(myStaffId)
        ? db
            .from<{
              id: string;
              title: string;
              kind: string;
              due_date: string | null;
              status: string;
              assignee_staff_id: string | null;
              branch_id?: string | null;
            }>("project_items")
            .select("*")
            .eq("business_id", data.businessId)
            .in("status", ["todo", "in_progress", "blocked"])
            .not("due_date", "is", null)
            .lte("due_date", horizonYmd)
            .order("due_date", { ascending: true })
            .limit(150)
        : Promise.resolve({ data: [], error: null }),
      seePOs
        ? db
            .from<{
              id: string;
              number: string;
              expected_date: string | null;
              status: string;
              branch_id: string | null;
              notes?: string;
            }>("purchase_orders")
            .select("id, number, expected_date, status, branch_id, notes")
            .eq("business_id", data.businessId)
            .in("status", ["draft", "ordered", "partial"])
            .not("expected_date", "is", null)
            .lte("expected_date", horizonYmd)
            .order("expected_date", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeStockExpiry
        ? db
            .from<{
              id: string;
              product_id: string;
              batch: string;
              qty: number;
              expiry_date: string | null;
              note?: string;
              products?: { name?: string | null } | { name?: string | null }[] | null;
            }>("stock_movements")
            .select("id, product_id, batch, qty, expiry_date, note, products(name)")
            .eq("business_id", data.businessId)
            .not("expiry_date", "is", null)
            .gte("expiry_date", addDaysYmd(todayYmd, -7))
            .lte("expiry_date", horizonYmd)
            .order("expiry_date", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeContent
        ? db
            .from<{
              id: string;
              title: string;
              channel: string;
              caption?: string;
              scheduled_for: string | null;
              status: string;
              branch_id?: string | null;
            }>("content_calendar")
            .select("*")
            .eq("business_id", data.businessId)
            .in("status", ["idea", "draft", "ready"])
            .not("scheduled_for", "is", null)
            .lte("scheduled_for", tsUpperBound)
            .order("scheduled_for", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeCampaigns
        ? db
            .from<{
              id: string;
              name: string;
              channel: string;
              goal?: string;
              notes?: string;
              status: string;
              start_date: string | null;
              end_date: string | null;
              branch_id?: string | null;
            }>("marketing_campaigns")
            .select("*")
            .eq("business_id", data.businessId)
            .not("status", "in", '("completed","cancelled","archived")')
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeUniversalOps
        ? (() => {
            let q = db
              .from<{
                id: string;
                purpose: string;
                start_at: string;
                end_at: string;
                status: string;
                staff_id: string | null;
                shoot_id: string | null;
              }>("asset_allocations")
              .select("id, purpose, start_at, end_at, status, staff_id, shoot_id")
              .eq("business_id", data.businessId)
              .in("status", ["reserved", "checked_out"])
              .lte("start_at", tsUpperBound)
              .order("start_at", { ascending: true })
              .limit(100);
            if (!canManage && myStaffId) q = q.eq("staff_id", myStaffId);
            return q;
          })()
        : Promise.resolve({ data: [], error: null }),
      seeUniversalOps && hasPerm("service_jobs.manage", "inventory.manage")
        ? db
            .from<{
              id: string;
              asset_id: string;
              log_kind: string;
              summary: string;
              next_due_date: string | null;
            }>("asset_maintenance_logs")
            .select("id, asset_id, log_kind, summary, next_due_date")
            .eq("business_id", data.businessId)
            .not("next_due_date", "is", null)
            .lte("next_due_date", horizonYmd)
            .order("next_due_date", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeUniversalOps && hasPerm("inventory.view", "inventory.manage")
        ? db
            .from<{
              id: string;
              asset_code: string;
              name: string;
              category: string;
              status: string;
              warranty_until: string | null;
            }>("business_assets")
            .select("id, asset_code, name, category, status, warranty_until")
            .eq("business_id", data.businessId)
            .not("status", "in", '("retired","disposed")')
            .not("warranty_until", "is", null)
            .lte("warranty_until", horizonYmd)
            .order("warranty_until", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeUniversalOps && (canManage || hasPerm("documents.manage"))
        ? db
            .from<{
              id: string;
              title: string;
              doc_kind: string;
              status: string;
              expires_on: string | null;
              notes?: string;
            }>("business_documents")
            .select("id, title, doc_kind, status, expires_on, notes")
            .eq("business_id", data.businessId)
            .neq("status", "archived")
            .not("expires_on", "is", null)
            .lte("expires_on", horizonYmd)
            .order("expires_on", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeHrDocsManager || seeOwnHrDocs
        ? (() => {
            let q = db
              .from<{
                id: string;
                staff_id: string;
                title: string;
                category: string;
                expires_on: string | null;
                visible_to_staff: boolean;
              }>("staff_documents")
              .select("id, staff_id, title, category, expires_on, visible_to_staff")
              .eq("business_id", data.businessId)
              .not("expires_on", "is", null)
              .lte("expires_on", horizonYmd)
              .order("expires_on", { ascending: true })
              .limit(100);
            if (!seeHrDocsManager && myStaffId) {
              q = q.eq("staff_id", myStaffId).eq("visible_to_staff", true);
            }
            return q;
          })()
        : Promise.resolve({ data: [], error: null }),
      seeWorkflows
        ? (() => {
            let q = db
              .from<{
                id: string;
                title: string;
                details: string;
                status: string;
                assignee_staff_id: string | null;
                due_at: string | null;
              }>("workflow_items")
              .select("id, title, details, status, assignee_staff_id, due_at")
              .eq("business_id", data.businessId)
              .not("status", "in", '("completed","done","cancelled","rejected","closed")')
              .not("due_at", "is", null)
              .lte("due_at", tsUpperBound)
              .order("due_at", { ascending: true })
              .limit(100);
            if (!seeWorkflowsAll && myStaffId) {
              q = q.eq("assignee_staff_id", myStaffId);
            }
            return q;
          })()
        : Promise.resolve({ data: [], error: null }),
      staffRow?.shift_id
        ? db
            .from<{
              id: string;
              name: string;
              start_time: string;
              end_time: string;
              weekdays: number[];
            }>("shifts")
            .select("id, name, start_time, end_time, weekdays")
            .eq("id", staffRow.shift_id)
            .eq("business_id", data.businessId)
            .eq("is_active", true)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      seeTeamShifts
        ? db
            .from<{
              id: string;
              name: string;
              start_time: string;
              end_time: string;
              weekdays: number[];
              branch_id: string | null;
            }>("shifts")
            .select("id, name, start_time, end_time, weekdays, branch_id")
            .eq("business_id", data.businessId)
            .eq("is_active", true)
            .order("name")
            .limit(50)
        : Promise.resolve({ data: [], error: null }),
      db
        .from<{
          id: string;
          staff_id: string;
          leave_type: string;
          start_date: string;
          end_date: string;
          status: string;
          branch_id: string | null;
          reason?: string;
        }>("leave_requests")
        .select("id, staff_id, leave_type, start_date, end_date, status, branch_id, reason")
        .eq("business_id", data.businessId)
        .eq("status", "approved")
        .gte("end_date", todayYmd)
        .lte("start_date", horizonYmd)
        .order("start_date", { ascending: true })
        .limit(150),
      seeCustomerVisits
        ? (() => {
            let q = db
              .from<{
                id: string;
                branch_id: string | null;
                customer_id: string | null;
                customer_name: string;
                verification_method: string;
                staff_id: string | null;
                purchase_amount: number | null;
                notes: string;
                visited_at: string;
              }>("customer_visits")
              .select("id, branch_id, customer_id, customer_name, verification_method, staff_id, purchase_amount, notes, visited_at")
              .eq("business_id", data.businessId)
              .gte("visited_at", visitsLowerIso)
              .lte("visited_at", tsUpperBound)
              .order("visited_at", { ascending: false })
              .limit(200);
            if (!seeCustomerVisitsAll && myStaffId) {
              q = q.in("staff_id", [myStaffId, userId]);
            }
            return q;
          })()
        : Promise.resolve({ data: [], error: null }),
      seeProjectsOrSessions
        ? db
            .from<{
              id: string;
              name: string;
              number: string;
              status: string;
              start_date: string | null;
              due_date: string | null;
              manager_staff_id: string | null;
              customer_id: string | null;
              description: string;
              custom: unknown;
            }>("projects")
            .select("id, name, number, status, start_date, due_date, manager_staff_id, customer_id, description, custom")
            .eq("business_id", data.businessId)
            .not("status", "in", '("completed","cancelled","archived")')
            .order("due_date", { ascending: true, nullsFirst: false })
            .limit(200)
        : Promise.resolve({ data: [], error: null }),
      seeProjectsOrSessions
        ? db
            .from<{
              id: string;
              project_id: string;
              day_number: number;
              day_date: string | null;
              label: string;
              location: string;
              notes: string;
            }>("universal_project_days")
            .select("id, project_id, day_number, day_date, label, location, notes")
            .eq("business_id", data.businessId)
            .order("day_date", { ascending: true, nullsFirst: false })
            .limit(300)
        : Promise.resolve({ data: [], error: null }),
      seeProjectsOrSessions
        ? db
            .from<{
              id: string;
              project_id: string;
              day_id: string | null;
              session_number: number;
              session_name: string;
              session_type: string;
              categories: string[] | null;
              start_time: string | null;
              end_time: string | null;
              location: string;
              status: string;
              assigned_staff: string[];
              notes: string;
              custom_values: unknown;
            }>("universal_project_sessions")
            .select("id, project_id, day_id, session_number, session_name, session_type, categories, start_time, end_time, location, status, assigned_staff, notes, custom_values")
            .eq("business_id", data.businessId)
            .not("status", "in", '("completed","cancelled","archived","done")')
            .order("session_number", { ascending: true })
            .limit(300)
        : Promise.resolve({ data: [], error: null }),
      seeBookingRules
        ? db
            .from<{
              id: string;
              starts_at: string;
              ends_at: string;
              reason: string;
            }>("booking_blocks")
            .select("id, starts_at, ends_at, reason")
            .eq("business_id", data.businessId)
            .gte("ends_at", apptLowerIso)
            .lte("starts_at", tsUpperBound)
            .order("starts_at", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeBookingRules
        ? db
            .from<{
              id: string;
              day: string;
              closed: boolean;
              open_time: string | null;
              close_time: string | null;
              capacity: number | null;
              note: string;
            }>("booking_special_days")
            .select("id, day, closed, open_time, close_time, capacity, note")
            .eq("business_id", data.businessId)
            .gte("day", todayYmd)
            .lte("day", horizonYmd)
            .order("day", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeWaitlist
        ? db
            .from<{
              id: string;
              branch_id: string | null;
              queue_no: number;
              customer_name: string;
              customer_phone: string;
              party_size: number;
              estimated_wait_min: number;
              status: string;
              joined_at: string;
            }>("restaurant_waitlists")
            .select("id, branch_id, queue_no, customer_name, customer_phone, party_size, estimated_wait_min, status, joined_at")
            .eq("business_id", data.businessId)
            .in("status", ["waiting", "notified"])
            .order("joined_at", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeQueue
        ? db
            .from<{
              id: string;
              counter_id: string;
              display: string;
              name: string;
              phone: string;
              served_by: string | null;
              status: string;
              token_date: string;
              created_at: string;
              called_at: string | null;
              queue_counters?:
                | { name?: string | null; branch_id?: string | null }
                | { name?: string | null; branch_id?: string | null }[]
                | null;
            }>("queue_tokens")
            .select("id, counter_id, display, name, phone, served_by, status, token_date, created_at, called_at, queue_counters(name, branch_id)")
            .eq("business_id", data.businessId)
            .eq("token_date", todayYmd)
            .in("status", ["waiting", "called"])
            .order("token_no", { ascending: true })
            .limit(150)
        : Promise.resolve({ data: [], error: null }),
      seeVisitPacks
        ? db
            .from<{
              id: string;
              code: string;
              customer_id: string | null;
              expires_at: string | null;
              name: string;
              phone: string;
              visits_total: number;
              visits_used: number;
              status: string;
              loyalty_programs?:
                | { name?: string | null; reward?: string | null }
                | { name?: string | null; reward?: string | null }[]
                | null;
            }>("loyalty_visit_packs")
            .select("id, code, customer_id, expires_at, name, phone, visits_total, visits_used, status, loyalty_programs(name, reward)")
            .eq("business_id", data.businessId)
            .eq("status", "active")
            .not("expires_at", "is", null)
            .lte("expires_at", tsUpperBound)
            .order("expires_at", { ascending: true })
            .limit(150)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const warnings: string[] = [];
    if (modAccessRes.error) {
      warnings.push(`Module access: ${modAccessRes.error.message}`);
    }
    const optionalChecks: [string, { error?: { message: string } | null }][] = [
      ["Resources", allResourcesRes],
      ["CRM follow-ups", crmActsRes],
      ["Leads", leadsRes],
      ["Quotations", quotesRes],
      ["Support tickets", ticketsRes],
      ["Invoices", invoicesRes],
      ["Recurring billing", recurringRes],
      ["Portal documents", portalDocsRes],
      ["Customer orders", ordersRes],
      ["Online shop orders", shopOrdersRes],
      ["Appointments", apptsRes],
      ["Reservations", resvRes],
      ["Room stays", roomsRes],
      ["Photo shoots", shootsRes],
      ["Shoot crew", shootCrewRes],
      ["Service jobs", indRes],
      ["Projects", projItemsRes],
      ["Parent projects", projectsRes],
      ["Project days", projectDaysRes],
      ["Project sessions", projectSessionsRes],
      ["Booking blocks", bookingBlocksRes],
      ["Special days", specialDaysRes],
      ["Dining waitlist", waitlistsRes],
      ["Queue tokens", queueTokensRes],
      ["Customer visits", customerVisitsRes],
      ["Visit packs", visitPacksRes],
      ["Purchase orders", poRes],
      ["Stock expiries", stockExpiryRes],
      ["Content calendar", contentRes],
      ["Marketing campaigns", campaignsRes],
      ["Equipment bookings", assetAllocRes],
      ["Asset maintenance", assetMaintRes],
      ["Asset warranties", assetWarrantyRes],
      ["Document expiries", bizDocsRes],
      ["HR document expiries", staffDocsRes],
      ["Workflow items", workflowItemsRes],
      ["Shifts", myShiftRes],
      ["Team shifts", allShiftsRes],
      ["Leave schedule", leavesRes],
    ];
    for (const [lbl, r] of optionalChecks) {
      if (r.error && !isMissingSchemaError(r.error)) {
        warnings.push(`${lbl}: ${r.error.message}`);
      }
    }

    // Build lead & customer enrichment maps for CRM activities, quotes, visits, projects & visit packs
    type LeadRef = {
      id: string;
      name: string;
      phone: string;
      email: string;
      branch_id: string | null;
      custom: unknown;
    };
    const leadById = new Map<string, LeadRef>();
    for (const l of leadsRes.data ?? []) {
      leadById.set(l.id, l);
    }
    const missingLeadIds = [
      ...new Set(
        (crmActsRes.data ?? [])
          .map((a) => a.lead_id)
          .filter((id): id is string => Boolean(id && !leadById.has(id))),
      ),
    ];
    const neededCustomerIds = [
      ...new Set(
        [
          ...(crmActsRes.data ?? []).map((a) => a.customer_id),
          ...(quotesRes.data ?? []).map((q) => q.customer_id),
          ...(ticketsRes.data ?? []).map((t) => t.customer_id),
          ...(invoicesRes.data ?? []).map((i) => i.customer_id),
          ...(indRes.data ?? []).map((r) => r.customer_id),
          ...(customerVisitsRes.data ?? []).map((v) => v.customer_id),
          ...(projectsRes.data ?? []).map((p) => p.customer_id),
          ...(visitPacksRes.data ?? []).map((vp) => vp.customer_id),
        ].filter((id): id is string => Boolean(id)),
      ),
    ];

    type CustomerRef = {
      id: string;
      name: string;
      phone: string;
      email: string;
      branch_id: string | null;
      assigned_staff_id: string | null;
    };
    const customerMap = new Map<string, CustomerRef>();
    if (missingLeadIds.length > 0 || neededCustomerIds.length > 0) {
      const [extraLeads, extraCusts] = await Promise.all([
        Promise.all(
          chunkIds(missingLeadIds, 100).map((chunk) =>
            db
              .from<LeadRef>("leads")
              .select("id, name, phone, email, branch_id, custom")
              .eq("business_id", data.businessId)
              .in("id", chunk),
          ),
        ),
        Promise.all(
          chunkIds(neededCustomerIds, 100).map((chunk) =>
            db
              .from<CustomerRef>("customers")
              .select("id, name, phone, email, branch_id, assigned_staff_id")
              .eq("business_id", data.businessId)
              .in("id", chunk),
          ),
        ),
      ]);
      for (const r of extraLeads) {
        if (r.error && !isMissingSchemaError(r.error)) warnings.push(`Lead lookup: ${r.error.message}`);
        for (const row of r.data ?? []) leadById.set(row.id, row);
      }
      for (const r of extraCusts) {
        if (r.error && !isMissingSchemaError(r.error)) warnings.push(`Customer lookup: ${r.error.message}`);
        for (const row of r.data ?? []) customerMap.set(row.id, row);
      }
    }

    const items: RoleCalendarItem[] = [];

    // 1. Staff Tasks (exclude completed "done" tasks unless awaiting manager approval)
    for (const t of tasksQ) {
      if (t.status === "done" && !t.needs_approval) continue;
      const assignedToMe = Boolean(myStaffId && t.assigned_to === myStaffId);
      const branchMatch = Boolean(myStaffId && !t.assigned_to && t.branch_id && t.branch_id === staffOwnBranch);
      if (!seeTasksManager && !assignedToMe && !branchMatch) continue;
      if (!allowBranchScoped(t.branch_id, assignedToMe || branchMatch)) continue;
      const dateYmd = t.due_date || todayYmd;
      if (t.due_date && dateYmd > horizonYmd) continue;
      const overdue = Boolean(t.due_date && t.due_date < todayYmd && ["todo", "in_progress"].includes(t.status));
      const cKey = taskCategoryKey(t.category);
      const allowedStatuses: ("todo" | "in_progress" | "done" | "approved")[] = seeTasksManager
        ? ["todo", "in_progress", "done", "approved"]
        : staffStatusOptions(t.status as TaskStatus).filter(
            (s): s is "todo" | "in_progress" | "done" | "approved" => s !== "cancelled",
          );
      items.push({
        id: `task:${t.id}`,
        sourceId: t.id,
        sourceType: "task",
        categoryKey: cKey,
        categoryLabel: CALENDAR_CATEGORY_META[cKey].label,
        date: dateYmd,
        timeLabel: t.due_date ? "Due date" : "Unscheduled",
        title: t.title,
        subtitle: t.needs_approval && t.status === "done"
          ? "Waiting for manager approval"
          : t.details?.slice(0, 120) || "Staff task",
        priority: toPriority(t.priority),
        status: t.status,
        overdue,
        assignedToMe: assignedToMe || branchMatch,
        assigneeId: t.assigned_to ?? null,
        assigneeLabel: t.assigned_to
          ? (staffNameMap.get(t.assigned_to) ?? "Staff")
          : t.branch_id
            ? `Branch · ${branchMap.get(t.branch_id) ?? "All"}`
            : "Unassigned",
        branchId: t.branch_id ?? null,
        branchLabel: t.branch_id ? (branchMap.get(t.branch_id) ?? "") : "",
        ...(t.details?.trim() ? { detailNotes: t.details.trim() } : {}),
        moduleLabel: "Staff Tasks",
        manageTab: "tasks",
        workView: seeTasksManager ? "team_tasks" : "my_tasks",
        canToggleTask: seeTasksManager || assignedToMe || branchMatch,
        taskAllowedStatuses: allowedStatuses,
      });
    }

    // 2. CRM Follow-ups (crm_activities)
    const leadsWithScheduledActKey = new Set<string>();
    for (const a of crmActsRes.data ?? []) {
      const linkedLead = a.lead_id ? leadById.get(a.lead_id) : undefined;
      if (linkedLead && isDeletedLead(linkedLead)) continue;
      const linkedCust = a.customer_id ? customerMap.get(a.customer_id) : undefined;
      const resolvedBranchId =
        linkedLead?.branch_id ??
        linkedCust?.branch_id ??
        (a.assigned_staff_id ? (staffBranchMap.get(a.assigned_staff_id) ?? null) : null);

      const assignedToMe = Boolean(myStaffId && a.assigned_staff_id === myStaffId);
      if (!seeCrmAll && !assignedToMe) continue;
      if (!allowBranchScoped(resolvedBranchId, assignedToMe, a.assigned_staff_id)) continue;
      if (!a.due_at) continue;
      const dateYmd = isoDateIn(a.due_at, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;

      if (a.lead_id) {
        leadsWithScheduledActKey.add(`${a.lead_id}:${a.assigned_staff_id ?? ""}`);
      }

      const contactName = linkedLead?.name || linkedCust?.name || "";
      const contactPhone = linkedLead?.phone || linkedCust?.phone || "";
      const contactEmail = linkedLead?.email || linkedCust?.email || "";
      const detailNotes = a.outcome?.trim() || a.summary?.trim() || "";
      const kindLabel = a.kind.replace(/_/g, " ");

      items.push({
        id: `crm:${a.id}`,
        sourceId: a.id,
        sourceType: "crm_followup",
        categoryKey: "sales",
        categoryLabel: CALENDAR_CATEGORY_META.sales.label,
        date: dateYmd,
        timeLabel: isoTimeIn(a.due_at, timezone),
        title: a.summary?.trim() || (contactName ? `Follow-up: ${contactName}` : `Follow-up (${kindLabel})`),
        subtitle: `${contactName ? `${contactName} · ` : ""}CRM ${kindLabel}${a.outcome?.trim() ? ` · ${a.outcome.trim().slice(0, 60)}` : ""}`,
        priority: dateYmd < todayYmd ? "high" : "normal",
        status: "scheduled",
        overdue: dateYmd < todayYmd,
        assignedToMe,
        assigneeId: a.assigned_staff_id ?? null,
        assigneeLabel: a.assigned_staff_id ? (staffNameMap.get(a.assigned_staff_id) ?? "Sales") : "Team",
        branchId: resolvedBranchId,
        branchLabel: resolvedBranchId ? (branchMap.get(resolvedBranchId) ?? "") : "",
        ...(contactName ? { customerName: contactName } : {}),
        ...(contactPhone ? { contactPhone } : {}),
        ...(contactEmail ? { contactEmail } : {}),
        ...(detailNotes ? { detailNotes } : {}),
        moduleLabel: "CRM Follow-ups",
        manageTab: "leads",
        workView: "leads",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 3. Assigned & Open Leads (leads table directly — works with or without crm.own)
    const nowMs = Date.now();
    for (const l of leadsRes.data ?? []) {
      if (isDeletedLead(l)) continue;
      const assignedToMe = Boolean(myStaffId && l.assigned_staff_id === myStaffId);
      if (!assignedToMe && !seeCrmAll) continue;
      if (!allowBranchScoped(l.branch_id, assignedToMe)) continue;
      const summaryParts = [stageLabel(l.status), l.interest?.trim(), l.phone?.trim()].filter(Boolean);
      const leadSummary = summaryParts.join(" · ") || "Open lead";

      if (l.expected_close) {
        if (l.expected_close > horizonYmd) continue;
        const overdue = l.expected_close < todayYmd;
        items.push({
          id: `lead-close:${l.id}`,
          sourceId: l.id,
          sourceType: "lead",
          categoryKey: "sales",
          categoryLabel: CALENDAR_CATEGORY_META.sales.label,
          date: l.expected_close,
          timeLabel: "Expected close",
          title: assignedToMe ? `Assigned lead: ${l.name}` : `Lead close: ${l.name}`,
          subtitle: leadSummary,
          priority: overdue ? "high" : "normal",
          status: l.status,
          overdue,
          assignedToMe,
          assigneeId: l.assigned_staff_id ?? null,
          assigneeLabel: l.assigned_staff_id
            ? (staffNameMap.get(l.assigned_staff_id) ?? "Sales")
            : "Unassigned",
          branchId: l.branch_id ?? null,
          branchLabel: l.branch_id ? (branchMap.get(l.branch_id) ?? "") : "",
          ...(l.name ? { customerName: l.name } : {}),
          ...(l.phone ? { contactPhone: l.phone } : {}),
          ...(l.email ? { contactEmail: l.email } : {}),
          ...(l.notes ? { detailNotes: l.notes } : {}),
          moduleLabel: "Leads & CRM",
          manageTab: "leads",
          workView: "leads",
          canToggleTask: false,
          taskAllowedStatuses: [],
        });
      } else if (
        l.assigned_staff_id &&
        !leadsWithScheduledActKey.has(`${l.id}:${l.assigned_staff_id}`) &&
        !leadsWithScheduledActKey.has(`${l.id}:`)
      ) {
        const touchStamp = l.updated_at || l.created_at;
        const parsedTouch = Date.parse(touchStamp || "");
        const untouchedMs = Number.isFinite(parsedTouch) ? nowMs - parsedTouch : 0;
        const overdue = Number.isFinite(parsedTouch) && untouchedMs > 7 * 86_400_000;
        const priority: CalendarPriority =
          Number.isFinite(parsedTouch) && untouchedMs > 24 * 3_600_000 ? "high" : "normal";
        items.push({
          id: `lead-assigned:${l.id}`,
          sourceId: l.id,
          sourceType: "lead",
          categoryKey: "sales",
          categoryLabel: CALENDAR_CATEGORY_META.sales.label,
          date: todayYmd,
          timeLabel: "Follow up",
          title: `Assigned lead: ${l.name}`,
          subtitle: leadSummary,
          priority,
          status: l.status,
          overdue,
          assignedToMe,
          assigneeId: l.assigned_staff_id,
          assigneeLabel: staffNameMap.get(l.assigned_staff_id) ?? "Sales",
          branchId: l.branch_id ?? null,
          branchLabel: l.branch_id ? (branchMap.get(l.branch_id) ?? "") : "",
          ...(l.name ? { customerName: l.name } : {}),
          ...(l.phone ? { contactPhone: l.phone } : {}),
          ...(l.email ? { contactEmail: l.email } : {}),
          ...(l.notes ? { detailNotes: l.notes } : {}),
          moduleLabel: "Leads & CRM",
          manageTab: "leads",
          workView: "leads",
          canToggleTask: false,
          taskAllowedStatuses: [],
        });
      }
    }

    // 4. Open Quotations expiring in horizon & dated multi-day quotation sessions
    const { formatQuoteScheduleDigest, groupQuoteItemsBySession } = await import("./multi-session-quote");
    for (const qt of quotesRes.data ?? []) {
      const assignedToMe = Boolean(myStaffId && qt.assigned_staff_id === myStaffId);
      const digest = formatQuoteScheduleDigest(qt.items);
      const msAnalysis = groupQuoteItemsBySession(qt.items);
      const linkedCust = qt.customer_id ? customerMap.get(qt.customer_id) : undefined;

      if (qt.valid_until && qt.valid_until <= horizonYmd && ["draft", "sent"].includes(qt.status)) {
        if (seeCrmAll || assignedToMe) {
          if (allowBranchScoped(qt.branch_id, assignedToMe)) {
            const overdue = qt.valid_until < todayYmd;
            items.push({
              id: `quote:${qt.id}`,
              sourceId: qt.id,
              sourceType: "quotation",
              categoryKey: "sales",
              categoryLabel: CALENDAR_CATEGORY_META.sales.label,
              date: qt.valid_until,
              timeLabel: "Quote expiry",
              title: `Quote ${qt.number || ""}${qt.title ? ` · ${qt.title}` : ""}`.trim(),
              subtitle: `${formatMoney(Number(qt.total ?? 0), qt.currency || "INR")} · ${qt.status}${msAnalysis.isMultiSession ? ` · ${msAnalysis.totalDays}d/${msAnalysis.totalSessions}s` : ""}`,
              priority: overdue ? "high" : "normal",
              status: qt.status,
              overdue,
              assignedToMe,
              assigneeId: qt.assigned_staff_id ?? null,
              assigneeLabel: qt.assigned_staff_id ? (staffNameMap.get(qt.assigned_staff_id) ?? "Sales") : "Sales",
              branchId: qt.branch_id ?? null,
              branchLabel: qt.branch_id ? (branchMap.get(qt.branch_id) ?? "") : "",
              ...(linkedCust?.name ? { customerName: linkedCust.name } : {}),
              ...(linkedCust?.phone ? { contactPhone: linkedCust.phone } : {}),
              ...(linkedCust?.email ? { contactEmail: linkedCust.email } : {}),
              ...(digest || qt.notes ? { detailNotes: [digest, qt.notes].filter(Boolean).join("\n") } : {}),
              moduleLabel: "Quotations",
              manageTab: "quotes",
              workView: "quotes",
              canToggleTask: false,
              taskAllowedStatuses: [],
            });
          }
        }
      }

      if (msAnalysis.isMultiSession && ["sent", "accepted"].includes(qt.status)) {
        for (const day of msAnalysis.days) {
          if (!day.dayDate || day.dayDate > horizonYmd) continue;
          for (const ses of day.sessions) {
            const sesStaffIds = ses.staffIds;
            const sesMine = Boolean(myStaffId && (assignedToMe || sesStaffIds.includes(myStaffId)));
            if (!seeCrmAll && !sesMine) continue;
            if (!allowBranchScoped(qt.branch_id, sesMine)) continue;
            const timeLabel = ses.startTime
              ? ses.endTime
                ? `${ses.startTime.slice(0, 5)}–${ses.endTime.slice(0, 5)}`
                : ses.startTime.slice(0, 5)
              : day.dayLabel;
            const loc = ses.location || day.location || "";
            const roles = ses.items.map((x) => `${x.qty}× ${x.name}`).join(", ");
            items.push({
              id: `quote-ses:${qt.id}:${ses.sessionKey}`,
              sourceId: qt.id,
              sourceType: "quotation",
              categoryKey: "sales",
              categoryLabel: CALENDAR_CATEGORY_META.sales.label,
              date: day.dayDate,
              timeLabel,
              title: `${qt.number ? `${qt.number}: ` : ""}${day.dayLabel} — ${ses.sessionName}`,
              subtitle: `${roles || ses.sessionType || "Quoted session"} (${qt.status})`,
              priority: day.dayDate < todayYmd ? "high" : "normal",
              status: qt.status,
              overdue: day.dayDate < todayYmd,
              assignedToMe: sesMine,
              assigneeId: sesStaffIds[0] ?? qt.assigned_staff_id ?? null,
              assigneeLabel: ses.staffNames.join(", ") || (qt.assigned_staff_id ? (staffNameMap.get(qt.assigned_staff_id) ?? "Sales") : "Quoted team"),
              ...(sesStaffIds.length > 0 ? { relatedStaffIds: sesStaffIds } : {}),
              branchId: qt.branch_id ?? null,
              branchLabel: qt.branch_id ? (branchMap.get(qt.branch_id) ?? "") : "",
              ...(linkedCust?.name ? { customerName: linkedCust.name } : {}),
              ...(linkedCust?.phone ? { contactPhone: linkedCust.phone } : {}),
              ...(linkedCust?.email ? { contactEmail: linkedCust.email } : {}),
              ...(loc ? { location: loc } : {}),
              ...(roles ? { detailNotes: `Quoted deliverables: ${roles}${qt.notes ? `\n${qt.notes}` : ""}` } : {}),
              moduleLabel: "Multi-Day Quote Schedule",
              manageTab: "quotes",
              workView: "quotes",
              canToggleTask: false,
              taskAllowedStatuses: [],
            });
          }
        }
      }
    }

    // 5. Support Tickets
    for (const tk of ticketsRes.data ?? []) {
      const assignedToMe = Boolean(myStaffId && tk.assignee_staff_id === myStaffId);
      if (!seeSupportAll && !assignedToMe) continue;
      if (myBranchId && !assignedToMe && tk.branch_id !== undefined && tk.branch_id !== myBranchId) continue;
      const dueRef = tk.due_at || tk.updated_at || tk.created_at;
      const dateYmd = isoDateIn(dueRef, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      const dueMs = tk.due_at ? Date.parse(tk.due_at) : Number.NaN;
      const overdue = Boolean(dateYmd < todayYmd || (Number.isFinite(dueMs) && dueMs < nowMs));
      const tkBranchId =
        tk.branch_id ?? (tk.assignee_staff_id ? (staffBranchMap.get(tk.assignee_staff_id) ?? null) : null);
      items.push({
        id: `ticket:${tk.id}`,
        sourceId: tk.id,
        sourceType: "support_ticket",
        categoryKey: "customer",
        categoryLabel: CALENDAR_CATEGORY_META.customer.label,
        date: dateYmd,
        timeLabel: tk.due_at ? `SLA ${isoTimeIn(tk.due_at, timezone)}` : "Open ticket",
        title: `${tk.number ? `${tk.number} · ` : ""}${tk.subject}`,
        subtitle: `${tk.name} · Support (${tk.status})`,
        priority: tk.priority === "urgent" ? "urgent" : overdue || tk.priority === "high" ? "high" : toPriority(tk.priority),
        status: tk.status,
        overdue,
        assignedToMe,
        assigneeId: tk.assignee_staff_id ?? null,
        assigneeLabel: tk.assignee_staff_id ? (staffNameMap.get(tk.assignee_staff_id) ?? "Support") : "Support desk",
        branchId: tkBranchId,
        branchLabel: tkBranchId ? (branchMap.get(tkBranchId) ?? "") : "",
        ...(tk.name ? { customerName: tk.name } : {}),
        ...(tk.phone ? { contactPhone: tk.phone } : {}),
        ...(tk.email ? { contactEmail: tk.email } : {}),
        ...(tk.description ? { detailNotes: tk.description } : {}),
        moduleLabel: "Support Tickets",
        manageTab: "tickets",
        workView: "tickets",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 6. Pending & Upcoming Invoices, Recurring Billing Plans & Client Portal Expiries
    for (const inv of invoicesRes.data ?? []) {
      if (!inv.due_date || inv.kind === "credit_note") continue;
      if (!allowBranchScoped(inv.branch_id, false)) continue;
      const dueAmt = Number(inv.balance ?? inv.total ?? 0);
      if (dueAmt <= 0 && inv.status === "paid") continue;
      const overdue = inv.due_date < todayYmd;
      const linkedCust = inv.customer_id ? customerMap.get(inv.customer_id) : undefined;
      const custName = inv.customer_name || linkedCust?.name || "";
      items.push({
        id: `invoice:${inv.id}`,
        sourceId: inv.id,
        sourceType: "invoice",
        categoryKey: "finance",
        categoryLabel: CALENDAR_CATEGORY_META.finance.label,
        date: inv.due_date,
        timeLabel: overdue ? "Overdue due date" : "Payment due",
        title: `Invoice ${inv.number || ""} · ${custName || "Customer"}`.trim(),
        subtitle: `Due ${formatMoney(dueAmt, inv.currency || "INR")} · ${inv.status.replace(/_/g, " ")}`,
        priority: overdue ? "high" : "normal",
        status: inv.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Finance & Billing",
        branchId: inv.branch_id ?? null,
        branchLabel: inv.branch_id ? (branchMap.get(inv.branch_id) ?? "") : "",
        ...(custName ? { customerName: custName } : {}),
        ...(linkedCust?.phone ? { contactPhone: linkedCust.phone } : {}),
        ...(linkedCust?.email ? { contactEmail: linkedCust.email } : {}),
        ...(inv.notes ? { detailNotes: inv.notes } : {}),
        moduleLabel: "Invoices",
        manageTab: "invoices",
        workView: "invoices",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const rb of recurringRes.data ?? []) {
      if (myBranchId && rb.branch_id !== undefined && rb.branch_id !== myBranchId) continue;
      const overdue = rb.next_bill_date < todayYmd;
      const targetTab = modOpen("worldwide_hub") ? "worldwide_hub" : "invoices";
      items.push({
        id: `recurring:${rb.id}`,
        sourceId: rb.id,
        sourceType: "recurring_billing",
        categoryKey: "finance",
        categoryLabel: CALENDAR_CATEGORY_META.finance.label,
        date: rb.next_bill_date,
        timeLabel: `Auto-bill (${rb.cadence})`,
        title: `Recurring billing: ${rb.title} · ${rb.customer_name}`,
        subtitle: `${formatMoney(Number(rb.amount ?? 0), rb.currency || "INR")} · ${rb.cadence}`,
        priority: overdue ? "high" : "normal",
        status: rb.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Finance & Billing",
        branchId: rb.branch_id ?? null,
        branchLabel: rb.branch_id ? (branchMap.get(rb.branch_id) ?? "") : "",
        ...(rb.customer_name ? { customerName: rb.customer_name } : {}),
        ...(rb.customer_email ? { contactEmail: rb.customer_email } : {}),
        moduleLabel: "Recurring Billing",
        manageTab: targetTab,
        workView: targetTab,
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const pd of portalDocsRes.data ?? []) {
      if (!pd.expires_at) continue;
      if (myBranchId && pd.branch_id !== undefined && pd.branch_id !== myBranchId) continue;
      const dateYmd = isoDateIn(pd.expires_at, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      const overdue = dateYmd < todayYmd;
      items.push({
        id: `portal-doc:${pd.id}`,
        sourceId: pd.id,
        sourceType: "portal_document",
        categoryKey: "finance",
        categoryLabel: CALENDAR_CATEGORY_META.finance.label,
        date: dateYmd,
        timeLabel: "Portal expiry",
        title: `${pd.doc_type.replace(/_/g, " ")}: ${pd.title} · ${pd.customer_name}`,
        subtitle: `${pd.amount > 0 ? `${formatMoney(Number(pd.amount), pd.currency || "INR")} · ` : ""}${pd.status}`,
        priority: overdue ? "high" : "normal",
        status: pd.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Client Portal",
        branchId: pd.branch_id ?? null,
        branchLabel: pd.branch_id ? (branchMap.get(pd.branch_id) ?? "") : "",
        ...(pd.customer_name ? { customerName: pd.customer_name } : {}),
        ...(pd.customer_email ? { contactEmail: pd.customer_email } : {}),
        moduleLabel: "Client Portal",
        manageTab: "worldwide_hub",
        workView: "worldwide_hub",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 7. Customer Orders & Online Shop Orders
    const pickOrderTab = (mode: string): string => {
      if (!hasPerm("orders.manage")) {
        if (hasPerm("kitchen.manage") && modOpen("kds_kot")) return "kds_kot";
        if (hasPerm("bar.manage") && modOpen("kds_bot")) return "kds_bot";
        if (["delivery", "pickup", "takeaway", "online"].includes(mode) && hasPerm("delivery.manage") && modOpen("dispatch_board")) {
          return "dispatch_board";
        }
        if (mode === "dine_in" && hasPerm("tables.manage") && modOpen("pos_floor")) return "pos_floor";
      }
      if (modOpen("orders")) return "orders";
      if (modOpen("pos_floor")) return "pos_floor";
      if (modOpen("dispatch_board")) return "dispatch_board";
      return "orders";
    };

    for (const o of ordersRes.data ?? []) {
      if (myBranchId && o.branch_id !== undefined && o.branch_id !== myBranchId) continue;
      const sched = typeof o.scheduled_at === "string" && o.scheduled_at.trim() ? o.scheduled_at : null;
      const dateYmd = isoDateIn(sched ?? o.created_at, timezone, todayYmd);
      if (sched) {
        if (dateYmd > horizonYmd) continue;
      } else if (dateYmd !== todayYmd) {
        continue;
      }
      const overdue = Boolean(sched && dateYmd < todayYmd);
      const targetTab = pickOrderTab(o.mode);
      const totalAmt = Number(o.grand_total ?? o.subtotal ?? 0);
      const ordLoc = o.table_label ? `Table ${o.table_label}` : o.address || "";
      items.push({
        id: `order:${o.id}`,
        sourceId: o.id,
        sourceType: "order",
        categoryKey: "orders",
        categoryLabel: CALENDAR_CATEGORY_META.orders.label,
        date: dateYmd,
        timeLabel: isoTimeIn(sched ?? o.created_at, timezone),
        title: `Order #${o.order_no}${o.customer_name ? ` · ${o.customer_name}` : o.table_label ? ` · Table ${o.table_label}` : ""}`,
        subtitle: `${o.mode.replace(/_/g, " ")} · ${o.status.replace(/_/g, " ")}${totalAmt > 0 ? ` · ${formatMoney(totalAmt)}` : ""}${o.note ? ` · ${o.note.slice(0, 60)}` : ""}`,
        priority: o.status === "placed" || overdue ? "high" : "normal",
        status: o.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: targetTab === "kds_kot" ? "Kitchen" : targetTab === "kds_bot" ? "Bar" : targetTab === "dispatch_board" ? "Dispatch" : "Orders desk",
        branchId: o.branch_id ?? null,
        branchLabel: o.branch_id ? (branchMap.get(o.branch_id) ?? "") : "",
        ...(o.customer_name ? { customerName: o.customer_name } : {}),
        ...(o.customer_phone ? { contactPhone: o.customer_phone } : {}),
        ...(ordLoc ? { location: ordLoc } : {}),
        ...(o.note ? { detailNotes: o.note } : {}),
        moduleLabel: "Orders",
        manageTab: targetTab,
        workView: targetTab,
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    const shopCutoffYmd = addDaysYmd(todayYmd, -7);
    for (const so of shopOrdersRes.data ?? []) {
      if (myBranchId && so.branch_id !== undefined && so.branch_id !== myBranchId) continue;
      const dateYmd = isoDateIn(so.created_at, timezone, todayYmd);
      if (dateYmd < shopCutoffYmd || dateYmd > horizonYmd) continue;
      const overdue = dateYmd < todayYmd && so.status === "new";
      items.push({
        id: `shop-order:${so.id}`,
        sourceId: so.id,
        sourceType: "order",
        categoryKey: "orders",
        categoryLabel: CALENDAR_CATEGORY_META.orders.label,
        date: dateYmd,
        timeLabel: isoTimeIn(so.created_at, timezone),
        title: `Shop order ${so.number || ""} · ${so.customer_name}`.trim(),
        subtitle: `${so.fulfilment} · ${so.status} · ${formatMoney(Number(so.total ?? 0))}`,
        priority: so.status === "new" || overdue ? "high" : "normal",
        status: so.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Online store",
        branchId: so.branch_id ?? null,
        branchLabel: so.branch_id ? (branchMap.get(so.branch_id) ?? "") : "",
        ...(so.customer_name ? { customerName: so.customer_name } : {}),
        ...(so.phone ? { contactPhone: so.phone } : {}),
        ...(so.email ? { contactEmail: so.email } : {}),
        ...(so.address ? { location: so.address } : {}),
        ...(so.notes ? { detailNotes: so.notes } : {}),
        moduleLabel: "Online Shop",
        manageTab: "shop",
        workView: "shop",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 8. Appointments (timezone-safe + past-due non-completed appointments)
    for (const ap of apptsRes.data ?? []) {
      const resStaffId = ap.resource_id ? (resourceStaffMap.get(ap.resource_id) ?? null) : null;
      const resObj = ap.resource_id ? resourceMap.get(ap.resource_id) : undefined;
      const isMine = Boolean(
        (ap.resource_id && myResourceIds.includes(ap.resource_id)) ||
          (myStaffId && resStaffId === myStaffId),
      );
      if (!hasPerm("bookings.view", "bookings.manage") && !isMine) continue;
      const resolvedBranchId = ap.branch_id ?? resObj?.branch_id ?? null;
      if (!allowBranchScoped(resolvedBranchId, isMine, resStaffId)) continue;
      const dateYmd = isoDateIn(ap.starts_at, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      if (dateYmd < todayYmd && !["requested", "confirmed", "checked_in"].includes(ap.status)) {
        continue;
      }
      const overdue = dateYmd < todayYmd;
      const startHm = isoTimeIn(ap.starts_at, timezone);
      const endHm = ap.ends_at ? isoTimeIn(ap.ends_at, timezone) : "";
      const timeLabel =
        endHm && endHm !== "All day" && startHm !== "All day" ? `${startHm}–${endHm}` : startHm;
      const assigneeLabel =
        (resStaffId ? staffNameMap.get(resStaffId) : undefined) ||
        resObj?.name ||
        (isMine ? "Assigned calendar" : "Bookings desk");
      items.push({
        id: `appt:${ap.id}`,
        sourceId: ap.id,
        sourceType: "appointment",
        categoryKey: "bookings",
        categoryLabel: CALENDAR_CATEGORY_META.bookings.label,
        date: dateYmd,
        timeLabel,
        title: `${ap.customer_name}${ap.service_name ? ` — ${ap.service_name}` : ""}`,
        subtitle: `Appointment ${ap.number || ""}${ap.guests > 1 ? ` · ${ap.guests} guests` : ""}`.trim(),
        priority: ap.status === "requested" || overdue ? "high" : "normal",
        status: ap.status,
        overdue,
        assignedToMe: isMine,
        assigneeId: resStaffId,
        assigneeLabel,
        branchId: resolvedBranchId,
        branchLabel: resolvedBranchId ? (branchMap.get(resolvedBranchId) ?? "") : "",
        ...(ap.customer_name ? { customerName: ap.customer_name } : {}),
        ...(ap.customer_phone ? { contactPhone: ap.customer_phone } : {}),
        ...(ap.customer_email ? { contactEmail: ap.customer_email } : {}),
        ...(resObj?.name ? { location: resObj.name } : {}),
        ...(ap.notes ? { detailNotes: ap.notes } : {}),
        moduleLabel: "Appointments",
        manageTab: "appointments",
        workView: "appointments",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 9. Table Reservations
    for (const r of resvRes.data ?? []) {
      if (!allowBranchScoped(r.branch_id, false)) continue;
      const overdue = r.reservation_date < todayYmd;
      items.push({
        id: `resv:${r.id}`,
        sourceId: r.id,
        sourceType: "reservation",
        categoryKey: "dining",
        categoryLabel: CALENDAR_CATEGORY_META.dining.label,
        date: r.reservation_date,
        timeLabel: (r.reservation_time || "").slice(0, 5) || "TBD",
        title: `Table booking: ${r.customer_name} (${r.party_size} guests)`,
        subtitle: "Dining reservation",
        priority: r.status === "pending" || overdue ? "high" : "normal",
        status: r.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Floor & Host",
        branchId: r.branch_id ?? null,
        branchLabel: r.branch_id ? (branchMap.get(r.branch_id) ?? "") : "",
        ...(r.customer_name ? { customerName: r.customer_name } : {}),
        ...(r.customer_phone ? { contactPhone: r.customer_phone } : {}),
        ...(r.special_request ? { detailNotes: r.special_request } : {}),
        moduleLabel: "Table Reservations",
        manageTab: "reservations",
        workView: "reservations",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 10. Room Stays (check-ins / check-outs)
    for (const rm of roomsRes.data ?? []) {
      if (myBranchId && rm.branch_id !== undefined && rm.branch_id !== myBranchId) continue;
      const action =
        rm.check_in >= todayYmd && rm.check_in <= horizonYmd
          ? { date: rm.check_in, label: "Check-in" }
          : rm.check_in < todayYmd && rm.status !== "checked_in"
            ? { date: rm.check_in, label: "Check-in" }
            : { date: rm.check_out, label: "Check-out" };
      const overdue = action.date < todayYmd;
      items.push({
        id: `room:${rm.id}`,
        sourceId: rm.id,
        sourceType: "room_stay",
        categoryKey: "hospitality",
        categoryLabel: CALENDAR_CATEGORY_META.hospitality.label,
        date: action.date,
        timeLabel: action.label,
        title: `${action.label}: ${rm.guest_name} (${rm.rooms} room${rm.rooms === 1 ? "" : "s"})`,
        subtitle: `Stay ${rm.check_in} → ${rm.check_out}`,
        priority: rm.status === "enquiry" || rm.status === "requested" || overdue ? "high" : "normal",
        status: rm.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Front desk",
        branchId: rm.branch_id ?? null,
        branchLabel: rm.branch_id ? (branchMap.get(rm.branch_id) ?? "") : "",
        ...(rm.guest_name ? { customerName: rm.guest_name } : {}),
        ...(rm.guest_phone ? { contactPhone: rm.guest_phone } : {}),
        ...(rm.guest_email ? { contactEmail: rm.guest_email } : {}),
        ...(rm.note ? { detailNotes: rm.note } : {}),
        moduleLabel: "Rooms & Stays",
        manageTab: "rooms",
        workView: "rooms",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 11. Photo Shoots & Category-Wise Shoot Crew Attribution
    const crewByShootId = new Map<
      string,
      { staffIds: string[]; labels: string[]; shootCategory: string }
    >();
    const myCrewShootIds = new Set<string>();
    for (const crew of shootCrewRes.data ?? []) {
      if (crew.status === "cancelled") continue;
      const meta = asMetaRecord(crew.meta);
      const shootId = readMetaStr(meta, "shoot_id");
      if (!shootId) continue;
      const staffId = crew.staff_id ?? (readMetaStr(meta, "staff_id") || null);
      const shootCategory = readMetaStr(meta, "shoot_category");
      const roleCategory = readMetaStr(meta, "role_category");
      const entry = crewByShootId.get(shootId) ?? {
        staffIds: [],
        labels: [],
        shootCategory: "",
      };
      if (shootCategory && !entry.shootCategory) {
        entry.shootCategory = shootCategory;
      }
      if (staffId) {
        if (!entry.staffIds.includes(staffId)) {
          entry.staffIds.push(staffId);
          const name = staffNameMap.get(staffId) ?? (readMetaStr(meta, "staff_name") || "Crew");
          entry.labels.push(roleCategory ? `${name} (${roleCategory})` : name);
        }
        if (myStaffId && staffId === myStaffId) {
          myCrewShootIds.add(shootId);
        }
      } else if (roleCategory && !entry.labels.includes(roleCategory)) {
        entry.labels.push(roleCategory);
      }
      crewByShootId.set(shootId, entry);
    }

    for (const sh of shootsRes.data ?? []) {
      if (!sh.shoot_date) continue;
      const crew = crewByShootId.get(sh.id);
      const relatedStaffIds = crew?.staffIds ?? [];
      const isCrewMember = Boolean(
        myStaffId && (myCrewShootIds.has(sh.id) || relatedStaffIds.includes(myStaffId)),
      );
      if (!seeShoots && !isCrewMember) continue;
      if (myBranchId && !isCrewMember && sh.branch_id !== undefined && sh.branch_id !== myBranchId) continue;
      const primaryAssigneeId = relatedStaffIds[0] ?? null;
      const assigneeLabel =
        crew && crew.labels.length > 0 ? crew.labels.join(", ") : "Studio team";
      const shootCategory = crew?.shootCategory ?? "";
      const moduleLabel = shootCategory ? `Shoot · ${shootCategory}` : "Photo shoot";
      items.push({
        id: `shoot:${sh.id}`,
        sourceId: sh.id,
        sourceType: "shoot",
        categoryKey: "shoots",
        categoryLabel: CALENDAR_CATEGORY_META.shoots.label,
        date: sh.shoot_date,
        timeLabel: sh.shoot_time?.trim() || "Shoot day",
        title: sh.title || sh.client_name,
        subtitle: `${sh.client_name}${sh.location ? ` · ${sh.location}` : ""}`,
        priority: sh.shoot_date < todayYmd ? "high" : "normal",
        status: sh.status,
        overdue: sh.shoot_date < todayYmd,
        assignedToMe: isCrewMember,
        assigneeId: primaryAssigneeId,
        assigneeLabel,
        ...(relatedStaffIds.length > 0 ? { relatedStaffIds } : {}),
        branchId: sh.branch_id ?? null,
        branchLabel: sh.branch_id ? (branchMap.get(sh.branch_id) ?? "") : "",
        ...(sh.client_name ? { customerName: sh.client_name } : {}),
        ...(sh.client_phone ? { contactPhone: sh.client_phone } : {}),
        ...(sh.client_email ? { contactEmail: sh.client_email } : {}),
        ...(sh.location ? { location: sh.location } : {}),
        ...(sh.notes ? { detailNotes: sh.notes } : {}),
        moduleLabel,
        manageTab: "shoots",
        workView: "shoots",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 12. Industry Module Records (surgeries, doctors, clinic, salon, auto, field service, housekeeping, etc.)
    const hasIndustryReadPerm = hasPerm(
      "service_jobs.manage",
      "bookings.manage",
      "bookings.view",
      "housekeeping.manage",
      "rooms.manage",
      "projects.manage",
      "inventory.manage",
      "purchasing.manage",
    );
    for (const rec of indRes.data ?? []) {
      if (rec.record_type === "shoot_crew") continue;
      const isMine = Boolean(myStaffId && rec.staff_id === myStaffId);
      if (!hasIndustryReadPerm && !isMine) continue;
      if (!allowBranchScoped(rec.branch_id, isMine)) continue;
      if (rec.due_date && rec.due_date > horizonYmd) continue;
      const dateYmd = rec.due_date || todayYmd;
      const overdue = Boolean(rec.due_date && rec.due_date < todayYmd);
      const catKey = industryRecordCategory(rec.industry_key, rec.record_type);
      const isHk = catKey === "hospitality" || rec.record_type.includes("housekeeping") || rec.industry_key === "hotel";
      const canHkTab = hasPerm("housekeeping.manage", "rooms.manage", "bookings.manage") && modOpen("housekeeping");
      const canSvcTab = hasPerm("service_jobs.manage", "bookings.manage", "projects.manage") && modOpen("service_jobs");
      const targetTab =
        isHk && canHkTab
          ? "housekeeping"
          : canSvcTab
            ? "service_jobs"
            : modOpen("industry_tools")
              ? "industry_tools"
              : "universal_workspace";
      const meta = asMetaRecord(rec.meta);
      const scheduledTime = readMetaStr(meta, "scheduled_time");
      const metaLocation = readMetaStr(meta, "location");
      const metaPriority = readMetaStr(meta, "priority");
      const metaNotes = readMetaStr(meta, "notes");
      const metaTag = readMetaStr(meta, "tag");
      const metaCustomerName = readMetaStr(meta, "customer_name");
      const metaCustomerPhone = readMetaStr(meta, "customer_phone");
      const linkedCust = rec.customer_id ? customerMap.get(rec.customer_id) : undefined;
      const customerName = linkedCust?.name || metaCustomerName;
      const contactPhone = linkedCust?.phone || metaCustomerPhone;
      const contactEmail = linkedCust?.email || "";
      const indLabel = formatIndustryLabel(rec.industry_key);
      const recTypeLabel = formatRecordTypeLabel(rec.record_type);
      const moduleLabel = `${indLabel} · ${recTypeLabel}`;
      const staffName = rec.staff_id ? (staffNameMap.get(rec.staff_id) ?? "Assigned") : "";
      const staffRole = rec.staff_id ? staffRoleMap.get(rec.staff_id) : undefined;
      const assigneeLabel = rec.staff_id
        ? (staffRole ? `${staffName} (${staffRole})` : staffName)
        : "Ops";
      const amountNum = Number(rec.amount ?? 0);
      const subtitle =
        [
          indLabel,
          recTypeLabel,
          metaTag,
          amountNum > 0 ? formatMoney(amountNum) : "",
        ]
          .filter(Boolean)
          .join(" · ") || `${rec.industry_key} · ${rec.record_type.replace(/_/g, " ")}`;
      const detailNotes = [
        metaNotes,
        metaTag && !metaNotes.includes(metaTag) ? `Tag: ${metaTag}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      items.push({
        id: `job:${rec.id}`,
        sourceId: rec.id,
        sourceType: "service_job",
        categoryKey: catKey,
        categoryLabel: CALENDAR_CATEGORY_META[catKey].label,
        date: dateYmd,
        timeLabel: scheduledTime || (rec.due_date ? "Due" : "Active"),
        title: rec.title,
        subtitle,
        priority: toPriority(metaPriority || (overdue ? "high" : "normal")),
        status: rec.status,
        overdue,
        assignedToMe: isMine,
        assigneeId: rec.staff_id ?? null,
        assigneeLabel,
        branchId: rec.branch_id ?? null,
        branchLabel: rec.branch_id ? (branchMap.get(rec.branch_id) ?? "") : "",
        ...(customerName ? { customerName } : {}),
        ...(contactPhone ? { contactPhone } : {}),
        ...(contactEmail ? { contactEmail } : {}),
        ...(metaLocation ? { location: metaLocation } : {}),
        ...(detailNotes ? { detailNotes } : {}),
        moduleLabel,
        manageTab: targetTab,
        workView: targetTab,
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 13. Project Tasks & Milestones
    for (const pi of projItemsRes.data ?? []) {
      if (!pi.due_date) continue;
      const isMine = Boolean(myStaffId && pi.assignee_staff_id === myStaffId);
      if (!seeProjects && !isMine) continue;
      if (!allowBranchScoped(pi.branch_id, isMine, pi.assignee_staff_id)) continue;
      const piBranchId =
        pi.branch_id ?? (pi.assignee_staff_id ? (staffBranchMap.get(pi.assignee_staff_id) ?? null) : null);
      items.push({
        id: `proj:${pi.id}`,
        sourceId: pi.id,
        sourceType: "project",
        categoryKey: "projects",
        categoryLabel: CALENDAR_CATEGORY_META.projects.label,
        date: pi.due_date,
        timeLabel: pi.kind === "milestone" ? "Milestone" : "Due",
        title: pi.title,
        subtitle: pi.kind === "milestone" ? "Project milestone" : "Project deliverable",
        priority: pi.due_date < todayYmd ? "high" : "normal",
        status: pi.status,
        overdue: pi.due_date < todayYmd,
        assignedToMe: isMine,
        assigneeId: pi.assignee_staff_id ?? null,
        assigneeLabel: pi.assignee_staff_id ? (staffNameMap.get(pi.assignee_staff_id) ?? "Team") : "Project team",
        branchId: piBranchId,
        branchLabel: piBranchId ? (branchMap.get(piBranchId) ?? "") : "",
        moduleLabel: "Project Deliverables",
        manageTab: "projects",
        workView: "projects",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 14. Purchase Orders & Stock Expiries
    for (const po of poRes.data ?? []) {
      if (!po.expected_date) continue;
      if (!allowBranchScoped(po.branch_id, false)) continue;
      items.push({
        id: `po:${po.id}`,
        sourceId: po.id,
        sourceType: "purchase_order",
        categoryKey: "inventory",
        categoryLabel: CALENDAR_CATEGORY_META.inventory.label,
        date: po.expected_date,
        timeLabel: "Delivery due",
        title: `Purchase order ${po.number}`,
        subtitle: `Expected delivery (${po.status})`,
        priority: po.expected_date < todayYmd ? "high" : "normal",
        status: po.status,
        overdue: po.expected_date < todayYmd,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Purchasing & Stock",
        branchId: po.branch_id ?? null,
        branchLabel: po.branch_id ? (branchMap.get(po.branch_id) ?? "") : "",
        ...(po.notes ? { detailNotes: po.notes } : {}),
        moduleLabel: "Purchase Orders",
        manageTab: "purchase_orders",
        workView: "purchase_orders",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const sm of stockExpiryRes.data ?? []) {
      if (!sm.expiry_date) continue;
      const prodRef = Array.isArray(sm.products) ? sm.products[0] : sm.products;
      const prodName = prodRef?.name?.trim() || "Stock batch";
      const overdue = sm.expiry_date < todayYmd;
      items.push({
        id: `stock-exp:${sm.id}`,
        sourceId: sm.id,
        sourceType: "stock_expiry",
        categoryKey: "inventory",
        categoryLabel: CALENDAR_CATEGORY_META.inventory.label,
        date: sm.expiry_date,
        timeLabel: overdue ? "Expired" : "Batch expiry",
        title: `Batch expiry: ${prodName}${sm.batch ? ` (${sm.batch})` : ""}`,
        subtitle: `Qty ${sm.qty} · Stock expiry alert`,
        priority: overdue ? "urgent" : "high",
        status: overdue ? "expired" : "expiring",
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Inventory & Store",
        branchId: null,
        branchLabel: "",
        ...(sm.note ? { detailNotes: sm.note } : {}),
        moduleLabel: "Inventory",
        manageTab: "stock",
        workView: "stock",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 15. Content Calendar & Marketing Campaigns
    for (const cc of contentRes.data ?? []) {
      if (!cc.scheduled_for) continue;
      if (myBranchId && cc.branch_id !== undefined && cc.branch_id !== myBranchId) continue;
      const dateYmd = isoDateIn(cc.scheduled_for, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      items.push({
        id: `content:${cc.id}`,
        sourceId: cc.id,
        sourceType: "content",
        categoryKey: "marketing",
        categoryLabel: CALENDAR_CATEGORY_META.marketing.label,
        date: dateYmd,
        timeLabel: isoTimeIn(cc.scheduled_for, timezone),
        title: cc.title,
        subtitle: `Content · ${cc.channel} (${cc.status})`,
        priority: dateYmd < todayYmd ? "high" : "normal",
        status: cc.status,
        overdue: dateYmd < todayYmd,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Marketing",
        branchId: cc.branch_id ?? null,
        branchLabel: cc.branch_id ? (branchMap.get(cc.branch_id) ?? "") : "",
        ...(cc.caption ? { detailNotes: cc.caption } : {}),
        moduleLabel: "Content Calendar",
        manageTab: "content_calendar",
        workView: "content_calendar",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const mc of campaignsRes.data ?? []) {
      if (myBranchId && mc.branch_id !== undefined && mc.branch_id !== myBranchId) continue;
      const campNotes = mc.notes || mc.goal || "";
      if (mc.start_date && mc.start_date >= yesterdayYmd && mc.start_date <= horizonYmd) {
        items.push({
          id: `camp-start:${mc.id}`,
          sourceId: mc.id,
          sourceType: "campaign",
          categoryKey: "marketing",
          categoryLabel: CALENDAR_CATEGORY_META.marketing.label,
          date: mc.start_date,
          timeLabel: "Campaign start",
          title: `Campaign launch: ${mc.name}`,
          subtitle: `${mc.channel || "Multi-channel"} · ${mc.status}`,
          priority: mc.start_date < todayYmd ? "high" : "normal",
          status: mc.status,
          overdue: mc.start_date < todayYmd && mc.status === "planned",
          assignedToMe: false,
          assigneeId: null,
          assigneeLabel: "Marketing",
          branchId: mc.branch_id ?? null,
          branchLabel: mc.branch_id ? (branchMap.get(mc.branch_id) ?? "") : "",
          ...(campNotes ? { detailNotes: campNotes } : {}),
          moduleLabel: "Campaigns",
          manageTab: "campaigns",
          workView: "campaigns",
          canToggleTask: false,
          taskAllowedStatuses: [],
        });
      }
      if (mc.end_date && mc.end_date >= todayYmd && mc.end_date <= horizonYmd && mc.end_date !== mc.start_date) {
        items.push({
          id: `camp-end:${mc.id}`,
          sourceId: mc.id,
          sourceType: "campaign",
          categoryKey: "marketing",
          categoryLabel: CALENDAR_CATEGORY_META.marketing.label,
          date: mc.end_date,
          timeLabel: "Campaign ends",
          title: `Campaign wrap-up: ${mc.name}`,
          subtitle: `${mc.channel || "Multi-channel"} · ${mc.status}`,
          priority: "normal",
          status: mc.status,
          overdue: false,
          assignedToMe: false,
          assigneeId: null,
          assigneeLabel: "Marketing",
          branchId: mc.branch_id ?? null,
          branchLabel: mc.branch_id ? (branchMap.get(mc.branch_id) ?? "") : "",
          ...(campNotes ? { detailNotes: campNotes } : {}),
          moduleLabel: "Campaigns",
          manageTab: "campaigns",
          workView: "campaigns",
          canToggleTask: false,
          taskAllowedStatuses: [],
        });
      }
    }

    // 16. Universal Assets (Allocations, Maintenance, Warranties) & Document Expiries
    for (const alloc of assetAllocRes.data ?? []) {
      const assignedToMe = Boolean(myStaffId && alloc.staff_id === myStaffId);
      if (!canManage && !assignedToMe) continue;
      if (!allowBranchScoped(undefined, assignedToMe, alloc.staff_id)) continue;
      const ts = alloc.status === "checked_out" ? alloc.end_at : alloc.start_at;
      const dateYmd = isoDateIn(ts, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      const catKey: CalendarCategoryKey = alloc.shoot_id ? "shoots" : "service";
      const overdue = alloc.status === "checked_out" && dateYmd < todayYmd;
      const allocBranchId = alloc.staff_id ? (staffBranchMap.get(alloc.staff_id) ?? null) : null;
      items.push({
        id: `alloc:${alloc.id}`,
        sourceId: alloc.id,
        sourceType: "asset_allocation",
        categoryKey: catKey,
        categoryLabel: CALENDAR_CATEGORY_META[catKey].label,
        date: dateYmd,
        timeLabel: alloc.status === "checked_out" ? `Return ${isoTimeIn(ts, timezone)}` : `Pickup ${isoTimeIn(ts, timezone)}`,
        title: alloc.purpose || "Equipment / asset booking",
        subtitle: `Asset ${alloc.status.replace(/_/g, " ")}`,
        priority: overdue ? "high" : "normal",
        status: alloc.status,
        overdue,
        assignedToMe,
        assigneeId: alloc.staff_id ?? null,
        assigneeLabel: alloc.staff_id ? (staffNameMap.get(alloc.staff_id) ?? "Staff") : "Assets",
        branchId: allocBranchId,
        branchLabel: allocBranchId ? (branchMap.get(allocBranchId) ?? "") : "",
        moduleLabel: "Equipment",
        manageTab: "universal_workspace",
        workView: "universal_workspace",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const maint of assetMaintRes.data ?? []) {
      if (!maint.next_due_date) continue;
      const overdue = maint.next_due_date < todayYmd;
      items.push({
        id: `maint:${maint.id}`,
        sourceId: maint.id,
        sourceType: "maintenance",
        categoryKey: "service",
        categoryLabel: CALENDAR_CATEGORY_META.service.label,
        date: maint.next_due_date,
        timeLabel: "Maintenance due",
        title: `Equipment ${maint.log_kind}: ${maint.summary || "Scheduled service"}`,
        subtitle: "Asset maintenance schedule",
        priority: overdue ? "high" : "normal",
        status: overdue ? "overdue" : "scheduled",
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Equipment & Ops",
        branchId: null,
        branchLabel: "",
        ...(maint.summary ? { detailNotes: maint.summary } : {}),
        moduleLabel: "Asset Maintenance",
        manageTab: "universal_workspace",
        workView: "universal_workspace",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const ast of assetWarrantyRes.data ?? []) {
      if (!ast.warranty_until) continue;
      const overdue = ast.warranty_until < todayYmd;
      items.push({
        id: `warranty:${ast.id}`,
        sourceId: ast.id,
        sourceType: "warranty",
        categoryKey: "inventory",
        categoryLabel: CALENDAR_CATEGORY_META.inventory.label,
        date: ast.warranty_until,
        timeLabel: "Warranty",
        title: `Warranty expiry: ${ast.name}${ast.asset_code ? ` (${ast.asset_code})` : ""}`,
        subtitle: `${ast.category || "Asset"} · ${ast.status}`,
        priority: overdue ? "high" : "normal",
        status: ast.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Assets & Vault",
        branchId: null,
        branchLabel: "",
        moduleLabel: "Asset Warranties",
        manageTab: "universal_workspace",
        workView: "universal_workspace",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const doc of bizDocsRes.data ?? []) {
      if (!doc.expires_on) continue;
      const overdue = doc.expires_on < todayYmd;
      items.push({
        id: `doc:${doc.id}`,
        sourceId: doc.id,
        sourceType: "document_expiry",
        categoryKey: "admin",
        categoryLabel: CALENDAR_CATEGORY_META.admin.label,
        date: doc.expires_on,
        timeLabel: "Expiry",
        title: `${doc.doc_kind.replace(/_/g, " ")}: ${doc.title}`,
        subtitle: `Document expiry (${doc.status})`,
        priority: overdue ? "high" : "normal",
        status: doc.status,
        overdue,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Admin & Vault",
        branchId: null,
        branchLabel: "",
        ...(doc.notes ? { detailNotes: doc.notes } : {}),
        moduleLabel: "Documents",
        manageTab: "universal_workspace",
        workView: "universal_workspace",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 17. HR / Staff Documents Expiry
    for (const sdoc of staffDocsRes.data ?? []) {
      if (!sdoc.expires_on) continue;
      const isMine = Boolean(myStaffId && sdoc.staff_id === myStaffId);
      if (!seeHrDocsManager && !isMine) continue;
      if (!allowBranchScoped(undefined, isMine, sdoc.staff_id)) continue;
      const overdue = sdoc.expires_on < todayYmd;
      const staffLabel = staffNameMap.get(sdoc.staff_id) ?? "Staff";
      const sdocBranchId = staffBranchMap.get(sdoc.staff_id) ?? null;
      items.push({
        id: `staff-doc:${sdoc.id}`,
        sourceId: sdoc.id,
        sourceType: "document_expiry",
        categoryKey: "workforce",
        categoryLabel: CALENDAR_CATEGORY_META.workforce.label,
        date: sdoc.expires_on,
        timeLabel: "HR doc expiry",
        title: `HR document expiry: ${sdoc.title}`,
        subtitle: `${staffLabel} · ${sdoc.category}`,
        priority: overdue ? "high" : "normal",
        status: overdue ? "expired" : "expiring",
        overdue,
        assignedToMe: isMine,
        assigneeId: sdoc.staff_id,
        assigneeLabel: staffLabel,
        branchId: sdocBranchId,
        branchLabel: sdocBranchId ? (branchMap.get(sdocBranchId) ?? "") : "",
        moduleLabel: "HR Documents",
        manageTab: "hr_documents",
        workView: seeHrDocsManager ? "hr_documents" : "my_documents",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 18. Workflow Items
    for (const wf of workflowItemsRes.data ?? []) {
      if (!wf.due_at) continue;
      const assignedToMe = Boolean(myStaffId && wf.assignee_staff_id === myStaffId);
      if (!seeWorkflowsAll && !assignedToMe) continue;
      if (!allowBranchScoped(undefined, assignedToMe, wf.assignee_staff_id)) continue;
      const dateYmd = isoDateIn(wf.due_at, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      const overdue = dateYmd < todayYmd;
      const wfBranchId = wf.assignee_staff_id ? (staffBranchMap.get(wf.assignee_staff_id) ?? null) : null;
      items.push({
        id: `wf:${wf.id}`,
        sourceId: wf.id,
        sourceType: "workflow",
        categoryKey: "projects",
        categoryLabel: CALENDAR_CATEGORY_META.projects.label,
        date: dateYmd,
        timeLabel: isoTimeIn(wf.due_at, timezone),
        title: wf.title,
        subtitle: wf.details?.slice(0, 100) || `Workflow (${wf.status})`,
        priority: overdue ? "high" : "normal",
        status: wf.status,
        overdue,
        assignedToMe,
        assigneeId: wf.assignee_staff_id ?? null,
        assigneeLabel: wf.assignee_staff_id ? (staffNameMap.get(wf.assignee_staff_id) ?? "Workflow") : "Workflow team",
        branchId: wfBranchId,
        branchLabel: wfBranchId ? (branchMap.get(wfBranchId) ?? "") : "",
        ...(wf.details ? { detailNotes: wf.details } : {}),
        moduleLabel: "Workflows",
        manageTab: "workflows",
        workView: "workflows",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 19. Leave, Personal Shifts & Team Shift Coverage
    const myApprovedLeaveRanges: { start_date: string; end_date: string }[] = [];
    const allApprovedLeaves: { staff_id: string; start_date: string; end_date: string }[] = [];
    for (const lv of leavesRes.data ?? []) {
      const isMine = Boolean(myStaffId && lv.staff_id === myStaffId);
      if (isMine) myApprovedLeaveRanges.push({ start_date: lv.start_date, end_date: lv.end_date });
      if (allowBranchScoped(lv.branch_id, isMine)) {
        allApprovedLeaves.push({ staff_id: lv.staff_id, start_date: lv.start_date, end_date: lv.end_date });
      }
      if (!seeAllLeaves && !isMine) continue;
      if (!allowBranchScoped(lv.branch_id, isMine)) continue;
      const lvBranchId = lv.branch_id ?? (staffBranchMap.get(lv.staff_id) ?? null);
      items.push({
        id: `leave:${lv.id}`,
        sourceId: lv.id,
        sourceType: "leave",
        categoryKey: "workforce",
        categoryLabel: CALENDAR_CATEGORY_META.workforce.label,
        date: lv.start_date < todayYmd ? todayYmd : lv.start_date,
        timeLabel: "All day",
        title: `Leave (${lv.leave_type}): ${staffNameMap.get(lv.staff_id) ?? "Staff"}`,
        subtitle: `${lv.start_date} → ${lv.end_date}`,
        priority: "low",
        status: lv.status,
        overdue: false,
        assignedToMe: isMine,
        assigneeId: lv.staff_id,
        assigneeLabel: staffNameMap.get(lv.staff_id) ?? "Staff",
        branchId: lvBranchId,
        branchLabel: lvBranchId ? (branchMap.get(lvBranchId) ?? "") : "",
        ...(lv.reason ? { detailNotes: lv.reason } : {}),
        moduleLabel: "Leave",
        manageTab: "leave",
        workView: seeAllLeaves ? "leave" : "me",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    if (staffRow && myShiftRes.data) {
      items.push(
        ...expandUpcomingShiftEntries({
          todayYmd,
          daysAhead: Math.min(31, data.daysAhead),
          shift: myShiftRes.data,
          approvedLeaveRanges: myApprovedLeaveRanges,
          staffId: myStaffId,
          staffName: staffRow.display_name || staffRow.full_name,
          branchId: staffOwnBranch,
          branchLabel: myBranchName,
          assignedToMe: true,
        }),
      );
    }

    if (seeTeamShifts && (allShiftsRes.data?.length ?? 0) > 0) {
      const scopedShifts = (allShiftsRes.data ?? []).filter((sh) =>
        allowBranchScoped(sh.branch_id, false),
      );
      items.push(
        ...expandTeamShiftSummaries({
          todayYmd,
          daysAhead: Math.min(31, data.daysAhead),
          shifts: scopedShifts.map((sh) => ({
            id: sh.id,
            name: sh.name,
            start_time: sh.start_time,
            end_time: sh.end_time,
            weekdays: sh.weekdays,
            branchId: sh.branch_id ?? null,
            branchLabel: sh.branch_id ? (branchMap.get(sh.branch_id) ?? "") : "",
            staffIds: activeShiftStaff.get(sh.id) ?? [],
          })),
          approvedLeaves: allApprovedLeaves,
        }),
      );
    }

    // 20. Client / Customer Visits
    for (const v of customerVisitsRes.data ?? []) {
      const visitStaffId = v.staff_id
        ? staffNameMap.has(v.staff_id)
          ? v.staff_id
          : (staffByUserIdMap.get(v.staff_id) ?? null)
        : null;
      const isMine = Boolean(
        (myStaffId && visitStaffId === myStaffId) || (v.staff_id && v.staff_id === userId),
      );
      if (!seeCustomerVisitsAll && !isMine) continue;
      if (!allowBranchScoped(v.branch_id, isMine, visitStaffId)) continue;
      const dateYmd = isoDateIn(v.visited_at, timezone, todayYmd);
      if (dateYmd < visitsLowerYmd || dateYmd > horizonYmd) continue;
      const linkedCust = v.customer_id ? customerMap.get(v.customer_id) : undefined;
      const visitorName = v.customer_name || linkedCust?.name || "Visitor";
      const amt = Number(v.purchase_amount ?? 0);
      items.push({
        id: `visit:${v.id}`,
        sourceId: v.id,
        sourceType: "customer_visit",
        categoryKey: "customer",
        categoryLabel: CALENDAR_CATEGORY_META.customer.label,
        date: dateYmd,
        timeLabel: isoTimeIn(v.visited_at, timezone),
        title: `Client visit: ${visitorName}`,
        subtitle: `${(v.verification_method || "visit").replace(/_/g, " ")}${amt > 0 ? ` · ${formatMoney(amt)}` : ""}`,
        priority: "normal",
        status: "visited",
        overdue: false,
        assignedToMe: isMine,
        assigneeId: visitStaffId,
        assigneeLabel: visitStaffId ? (staffNameMap.get(visitStaffId) ?? "Staff") : "Front desk",
        branchId: v.branch_id ?? null,
        branchLabel: v.branch_id ? (branchMap.get(v.branch_id) ?? "") : "",
        customerName: visitorName,
        ...(linkedCust?.phone ? { contactPhone: linkedCust.phone } : {}),
        ...(linkedCust?.email ? { contactEmail: linkedCust.email } : {}),
        ...(v.notes ? { detailNotes: v.notes } : {}),
        moduleLabel: "Client Visits",
        manageTab: hasPerm("loyalty.view", "loyalty.manage") ? "loyalty" : "customers",
        workView: "customers",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 21. Parent Projects + Multi-Day Project / Event Sessions
    const canSeeAllProjectTeam = seeProjects || seeShoots;
    const projectMap = new Map(
      (projectsRes.data ?? []).map((p) => [p.id, p]),
    );
    const projectDayMap = new Map(
      (projectDaysRes.data ?? []).map((d) => [d.id, d]),
    );
    for (const p of projectsRes.data ?? []) {
      const projTeamInfo = extractProjectCalendarTeam({
        managerStaffId: p.manager_staff_id,
        custom: p.custom,
        staffNameMap,
        staffLowerNameMap,
        fallbackLabel: "Project team",
      });
      const isMine = Boolean(myStaffId && projTeamInfo.relatedStaffIds.includes(myStaffId));
      if (!canSeeAllProjectTeam && !isMine) continue;
      if (myBranchId && !isMine) {
        const branchOk = projTeamInfo.relatedStaffIds.some(
          (id) => staffBranchMap.get(id) === myBranchId,
        );
        if (!branchOk) continue;
      }
      const projBranchId =
        (p.manager_staff_id ? (staffBranchMap.get(p.manager_staff_id) ?? null) : null) ??
        projTeamInfo.relatedStaffIds
          .map((id) => staffBranchMap.get(id) ?? null)
          .find(Boolean) ??
        null;
      const linkedCust = p.customer_id ? customerMap.get(p.customer_id) : undefined;
      const primaryProjAssigneeId =
        p.manager_staff_id ?? projTeamInfo.relatedStaffIds[0] ?? null;
      const projDetailNotes = [
        projTeamInfo.categorySummary ? `Category teams: ${projTeamInfo.categorySummary}` : "",
        p.description?.trim() ?? "",
      ]
        .filter(Boolean)
        .join("\n");

      const sharedProjFields = {
        sourceId: p.id,
        sourceType: "project" as const,
        categoryKey: "projects" as const,
        categoryLabel: CALENDAR_CATEGORY_META.projects.label,
        subtitle: `${p.status.replace(/_/g, " ")}${linkedCust?.name ? ` · ${linkedCust.name}` : ""}`,
        status: p.status,
        assignedToMe: isMine,
        assigneeId: primaryProjAssigneeId,
        assigneeLabel: projTeamInfo.assigneeLabel,
        ...(projTeamInfo.relatedStaffIds.length > 0
          ? { relatedStaffIds: projTeamInfo.relatedStaffIds }
          : {}),
        ...(projTeamInfo.categoryTeams.length > 0
          ? { categoryTeams: projTeamInfo.categoryTeams }
          : {}),
        ...(projTeamInfo.assignedCategories.length > 0
          ? { assignedCategories: projTeamInfo.assignedCategories }
          : {}),
        branchId: projBranchId,
        branchLabel: projBranchId ? (branchMap.get(projBranchId) ?? "") : "",
        ...(linkedCust?.name ? { customerName: linkedCust.name } : {}),
        ...(linkedCust?.phone ? { contactPhone: linkedCust.phone } : {}),
        ...(linkedCust?.email ? { contactEmail: linkedCust.email } : {}),
        ...(projDetailNotes ? { detailNotes: projDetailNotes } : {}),
        moduleLabel: "Projects",
        manageTab: "projects",
        workView: "projects",
        canToggleTask: false,
        taskAllowedStatuses: [] as const,
      };

      if (p.due_date && p.due_date <= horizonYmd) {
        items.push({
          ...sharedProjFields,
          id: `project-due:${p.id}`,
          date: p.due_date,
          timeLabel: "Project due",
          title: `Project due: ${p.name}${p.number ? ` (${p.number})` : ""}`,
          priority: p.due_date < todayYmd ? "high" : "normal",
          overdue: p.due_date < todayYmd,
        });
      }
      if (
        p.start_date &&
        p.start_date >= yesterdayYmd &&
        p.start_date <= horizonYmd &&
        p.start_date !== p.due_date
      ) {
        items.push({
          ...sharedProjFields,
          id: `project-start:${p.id}`,
          date: p.start_date,
          timeLabel: "Project start",
          title: `Project start: ${p.name}${p.number ? ` (${p.number})` : ""}`,
          priority: "normal",
          overdue: false,
        });
      }
    }

    for (const sess of projectSessionsRes.data ?? []) {
      const parentProj = projectMap.get(sess.project_id);
      const day = sess.day_id ? projectDayMap.get(sess.day_id) : undefined;
      const dateYmd = day?.day_date || parentProj?.start_date || null;
      if (!dateYmd || dateYmd > horizonYmd) continue;

      const parentMgrLabel = parentProj?.manager_staff_id
        ? (staffNameMap.get(parentProj.manager_staff_id) ?? "Project team")
        : "Project team";
      const sessTeamInfo = extractSessionCalendarTeam({
        categories: sess.categories,
        assignedStaff: sess.assigned_staff,
        customValues: sess.custom_values,
        staffNameMap,
        staffLowerNameMap,
        fallbackLabel: parentMgrLabel,
      });
      const relatedStaffIds = sessTeamInfo.relatedStaffIds;
      const primaryAssigneeId = relatedStaffIds[0] ?? parentProj?.manager_staff_id ?? null;
      const isMine = Boolean(
        myStaffId && (relatedStaffIds.includes(myStaffId) || primaryAssigneeId === myStaffId),
      );
      if (!canSeeAllProjectTeam && !isMine) continue;

      if (myBranchId && !isMine) {
        const branchOk =
          relatedStaffIds.some((id) => staffBranchMap.get(id) === myBranchId) ||
          Boolean(
            parentProj?.manager_staff_id &&
              staffBranchMap.get(parentProj.manager_staff_id) === myBranchId,
          );
        if (!branchOk) continue;
      }

      const sessBranchId =
        relatedStaffIds.map((id) => staffBranchMap.get(id) ?? null).find(Boolean) ??
        (parentProj?.manager_staff_id ? (staffBranchMap.get(parentProj.manager_staff_id) ?? null) : null);
      const isShootSession =
        sess.session_type?.toLowerCase().includes("shoot") ||
        (seeShoots && !seeProjects) ||
        hasCapability(businessType, "photo_studio", capOverrides);
      const catKey: CalendarCategoryKey = isShootSession ? "shoots" : "projects";
      const timeLabel = sess.start_time
        ? sess.end_time
          ? `${sess.start_time.slice(0, 5)}–${sess.end_time.slice(0, 5)}`
          : sess.start_time.slice(0, 5)
        : "Session";
      const loc = sess.location || day?.location || "";
      const rawNotes = sess.notes || day?.notes || "";
      const detailNotes = [
        sessTeamInfo.categorySummary ? `Category teams: ${sessTeamInfo.categorySummary}` : "",
        rawNotes.trim(),
      ]
        .filter(Boolean)
        .join("\n");
      const linkedCust = parentProj?.customer_id ? customerMap.get(parentProj.customer_id) : undefined;

      items.push({
        id: `session:${sess.id}`,
        sourceId: sess.id,
        sourceType: "project_session",
        categoryKey: catKey,
        categoryLabel: CALENDAR_CATEGORY_META[catKey].label,
        date: dateYmd,
        timeLabel,
        title: sess.session_name,
        subtitle: `${parentProj?.name ? `${parentProj.name} · ` : ""}${day?.label ? `${day.label} · ` : ""}${sess.session_type || sess.status}`,
        priority: dateYmd < todayYmd ? "high" : "normal",
        status: sess.status,
        overdue: dateYmd < todayYmd,
        assignedToMe: isMine,
        assigneeId: primaryAssigneeId,
        assigneeLabel: sessTeamInfo.assigneeLabel,
        ...(relatedStaffIds.length > 0 ? { relatedStaffIds } : {}),
        ...(sessTeamInfo.categoryTeams.length > 0
          ? { categoryTeams: sessTeamInfo.categoryTeams }
          : {}),
        ...(sessTeamInfo.assignedCategories.length > 0
          ? { assignedCategories: sessTeamInfo.assignedCategories }
          : {}),
        branchId: sessBranchId,
        branchLabel: sessBranchId ? (branchMap.get(sessBranchId) ?? "") : "",
        ...(linkedCust?.name ? { customerName: linkedCust.name } : {}),
        ...(linkedCust?.phone ? { contactPhone: linkedCust.phone } : {}),
        ...(linkedCust?.email ? { contactEmail: linkedCust.email } : {}),
        ...(loc ? { location: loc } : {}),
        ...(detailNotes ? { detailNotes } : {}),
        moduleLabel: "Project Sessions",
        manageTab: "projects",
        workView: "projects",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 22. Booking Blocks & Special / Holiday Days
    for (const blk of bookingBlocksRes.data ?? []) {
      const startYmd = isoDateIn(blk.starts_at, timezone, todayYmd);
      const endYmd = isoDateIn(blk.ends_at, timezone, todayYmd);
      if (endYmd < todayYmd || startYmd > horizonYmd) continue;
      const dateYmd = startYmd < todayYmd ? todayYmd : startYmd;
      items.push({
        id: `booking-block:${blk.id}`,
        sourceId: blk.id,
        sourceType: "booking_block",
        categoryKey: "bookings",
        categoryLabel: CALENDAR_CATEGORY_META.bookings.label,
        date: dateYmd,
        timeLabel: `${isoTimeIn(blk.starts_at, timezone)}–${isoTimeIn(blk.ends_at, timezone)}`,
        title: blk.reason ? `Blocked: ${blk.reason}` : "Blocked booking period",
        subtitle: `Online bookings paused (${startYmd} → ${endYmd})`,
        priority: "high",
        status: "blocked",
        overdue: false,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Bookings desk",
        branchId: null,
        branchLabel: "",
        ...(blk.reason ? { detailNotes: blk.reason } : {}),
        moduleLabel: "Blocked Times",
        manageTab: "booking_rules",
        workView: "appointments",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const sd of specialDaysRes.data ?? []) {
      if (sd.day < todayYmd || sd.day > horizonYmd) continue;
      const timeLabel = sd.closed
        ? "Closed all day"
        : sd.open_time && sd.close_time
          ? `${sd.open_time.slice(0, 5)}–${sd.close_time.slice(0, 5)}`
          : "Special hours";
      items.push({
        id: `special-day:${sd.id}`,
        sourceId: sd.id,
        sourceType: "special_day",
        categoryKey: "bookings",
        categoryLabel: CALENDAR_CATEGORY_META.bookings.label,
        date: sd.day,
        timeLabel,
        title: sd.closed
          ? `Closed: ${sd.note || "Special day"}`
          : `Special hours${sd.note ? `: ${sd.note}` : ""}`,
        subtitle: sd.closed
          ? "Venue closed for bookings"
          : sd.capacity
            ? `Capacity ${sd.capacity} guests`
            : "Custom booking hours",
        priority: sd.closed ? "high" : "normal",
        status: sd.closed ? "closed" : "special_hours",
        overdue: false,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Bookings desk",
        branchId: null,
        branchLabel: "",
        ...(sd.note ? { detailNotes: sd.note } : {}),
        moduleLabel: "Special Days",
        manageTab: "booking_rules",
        workView: "appointments",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 23. Dining Waitlists
    for (const wl of waitlistsRes.data ?? []) {
      if (!allowBranchScoped(wl.branch_id, false)) continue;
      const dateYmd = isoDateIn(wl.joined_at, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      items.push({
        id: `waitlist:${wl.id}`,
        sourceId: wl.id,
        sourceType: "waitlist",
        categoryKey: "dining",
        categoryLabel: CALENDAR_CATEGORY_META.dining.label,
        date: dateYmd,
        timeLabel: isoTimeIn(wl.joined_at, timezone),
        title: `Waitlist #${wl.queue_no}: ${wl.customer_name} (${wl.party_size} guests)`,
        subtitle: `${wl.status === "notified" ? "Notified" : "Waiting"} · Est. ${wl.estimated_wait_min} min`,
        priority: wl.status === "waiting" ? "high" : "normal",
        status: wl.status,
        overdue: dateYmd < todayYmd,
        assignedToMe: false,
        assigneeId: null,
        assigneeLabel: "Floor & Host",
        branchId: wl.branch_id ?? null,
        branchLabel: wl.branch_id ? (branchMap.get(wl.branch_id) ?? "") : "",
        ...(wl.customer_name ? { customerName: wl.customer_name } : {}),
        ...(wl.customer_phone ? { contactPhone: wl.customer_phone } : {}),
        moduleLabel: "Dining Waitlist",
        manageTab: "reservations",
        workView: "reservations",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 24. Live Queue Tokens
    for (const qt of queueTokensRes.data ?? []) {
      const counter = Array.isArray(qt.queue_counters) ? qt.queue_counters[0] : qt.queue_counters;
      const qBranchId = counter?.branch_id ?? null;
      const resolvedServedBy = qt.served_by
        ? staffNameMap.has(qt.served_by)
          ? qt.served_by
          : (staffByUserIdMap.get(qt.served_by) ?? null)
        : null;
      const isMine = Boolean(
        (myStaffId && resolvedServedBy === myStaffId) || (qt.served_by && qt.served_by === userId),
      );
      if (!allowBranchScoped(qBranchId, isMine, resolvedServedBy)) continue;
      items.push({
        id: `queue:${qt.id}`,
        sourceId: qt.id,
        sourceType: "waitlist",
        categoryKey: "bookings",
        categoryLabel: CALENDAR_CATEGORY_META.bookings.label,
        date: qt.token_date,
        timeLabel: isoTimeIn(qt.called_at ?? qt.created_at, timezone),
        title: `Queue ${qt.display}${qt.name ? ` · ${qt.name}` : ""}`,
        subtitle: `${counter?.name ? `${counter.name} · ` : ""}${qt.status === "called" ? "Called now" : "Waiting in queue"}`,
        priority: qt.status === "waiting" ? "high" : "normal",
        status: qt.status,
        overdue: false,
        assignedToMe: isMine,
        assigneeId: resolvedServedBy,
        assigneeLabel: resolvedServedBy
          ? (staffNameMap.get(resolvedServedBy) ?? "Queue desk")
          : counter?.name || "Queue desk",
        branchId: qBranchId,
        branchLabel: qBranchId ? (branchMap.get(qBranchId) ?? "") : "",
        ...(qt.name ? { customerName: qt.name } : {}),
        ...(qt.phone ? { contactPhone: qt.phone } : {}),
        ...(counter?.name ? { location: counter.name } : {}),
        moduleLabel: "Live Queue",
        manageTab: "queue",
        workView: "queue",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 25. Loyalty Visit Packs Expiring
    for (const vp of visitPacksRes.data ?? []) {
      if (!vp.expires_at) continue;
      const linkedCust = vp.customer_id ? customerMap.get(vp.customer_id) : undefined;
      const vpBranchId = linkedCust?.branch_id ?? null;
      if (myBranchId && vpBranchId && vpBranchId !== myBranchId) continue;
      const dateYmd = isoDateIn(vp.expires_at, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      const remaining = Math.max(0, Number(vp.visits_total ?? 0) - Number(vp.visits_used ?? 0));
      const prog = Array.isArray(vp.loyalty_programs) ? vp.loyalty_programs[0] : vp.loyalty_programs;
      const overdue = dateYmd < todayYmd;
      const holderName = vp.name || linkedCust?.name || vp.code;
      const custStaffId = linkedCust?.assigned_staff_id ?? null;
      items.push({
        id: `visit-pack:${vp.id}`,
        sourceId: vp.id,
        sourceType: "visit_pack",
        categoryKey: "customer",
        categoryLabel: CALENDAR_CATEGORY_META.customer.label,
        date: dateYmd,
        timeLabel: overdue ? "Pack expired" : "Pack expiry",
        title: `Visit pack expiry: ${holderName} (${remaining}/${vp.visits_total} left)`,
        subtitle: `${prog?.name ? `${prog.name} · ` : ""}${vp.code}${prog?.reward ? ` · ${prog.reward}` : ""}`,
        priority: overdue ? "high" : "normal",
        status: overdue ? "expired" : vp.status,
        overdue,
        assignedToMe: Boolean(myStaffId && custStaffId === myStaffId),
        assigneeId: custStaffId,
        assigneeLabel: custStaffId ? (staffNameMap.get(custStaffId) ?? "Loyalty desk") : "Loyalty desk",
        branchId: vpBranchId,
        branchLabel: vpBranchId ? (branchMap.get(vpBranchId) ?? "") : "",
        ...(holderName ? { customerName: holderName } : {}),
        ...(vp.phone || linkedCust?.phone ? { contactPhone: vp.phone || linkedCust?.phone } : {}),
        ...(linkedCust?.email ? { contactEmail: linkedCust.email } : {}),
        moduleLabel: "Visit Packs",
        manageTab: "loyalty",
        workView: "loyalty",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    const activeCategorySet = new Set<CalendarCategoryKey>(
      recommendedCategoriesForBusiness(businessType, industryCategory),
    );
    if (seeSupportAll || seeSupportOwn || seeCustomerVisits || seeVisitPacks) {
      activeCategorySet.add("customer");
    }
    if (seeInvoices || seeBillingHub || seePortalDocs) activeCategorySet.add("finance");
    if (seeOrders || seeShopOrders) activeCategorySet.add("orders");
    if (seeLeads || seeCrmAll || seeCrmOwn || seeQuotes) activeCategorySet.add("sales");
    if (seeBookings || seeQueue || seeBookingRules) activeCategorySet.add("bookings");
    if (seeReservations || seeWaitlist) activeCategorySet.add("dining");
    if (seeRooms) activeCategorySet.add("hospitality");
    if (seeShoots) activeCategorySet.add("shoots");
    if (seeServiceJobs || seeUniversalOps) activeCategorySet.add("service");
    if (seeUniversalOps && (canManage || hasPerm("documents.manage"))) activeCategorySet.add("admin");
    if (seeProjects || seeWorkflows) activeCategorySet.add("projects");
    if (seePOs || seeStockExpiry) activeCategorySet.add("inventory");
    if (seeContent || seeCampaigns) activeCategorySet.add("marketing");
    if (seeAllLeaves || seeTeamShifts || Boolean(staffRow?.shift_id) || seeHrDocsManager || seeOwnHrDocs) {
      activeCategorySet.add("workforce");
    }
    for (const it of items) activeCategorySet.add(it.categoryKey);

    const roleLabel = canManage
      ? isAdminRes.data === true
        ? "Admin / Owner"
        : "Owner / Manager"
      : staffRow?.business_roles?.name || "Team member";
    const roleScope = canManage
      ? (isAdminRes.data === true ? "owner" : "manager")
      : staffRow?.business_roles?.scope === "branch"
        ? "branch"
        : "staff";

    return {
      todayYmd,
      timezone,
      businessType,
      customBusinessTypeName,
      industryCategory,
      classification,
      departments,
      activeCategories: [...activeCategorySet],
      roleLabel,
      roleScope,
      branchLabel: myBranchName,
      myStaffId,
      canManage,
      canManageTasks: seeTasksManager,
      canManageLeads: hasPerm("crm.manage"),
      canViewCrmAll: seeCrmAll,
      teamMembers,
      branches: payloadBranches,
      items: sortCalendarItems(items),
      warnings,
    };
  });

async function applyCalendarTaskStatus(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  businessId: string,
  taskId: string,
  status: "todo" | "in_progress" | "done" | "approved",
) {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData?.user) throw new Error("Not authenticated.");
  const userId = String(userData.user.id);

  const [canBizRes, isAdminRes, permRes] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_any_business_permission", {
      _business_id: businessId,
      _permissions: ["tasks.manage"],
    }),
  ]);
  if (canBizRes.error) throw new Error(canBizRes.error.message);
  if (isAdminRes.error) throw new Error(isAdminRes.error.message);
  if (permRes.error) throw new Error(permRes.error.message);

  const isTaskManager =
    canBizRes.data === true || isAdminRes.data === true || permRes.data === true;

  if (isTaskManager) {
    const { error } = await supabase
      .from("staff_tasks")
      .update({ status })
      .eq("id", taskId)
      .eq("business_id", businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  }

  if (status === "approved") {
    throw new Error("Only a manager can approve completed tasks.");
  }
  const taskRes = await supabase
    .from("staff_tasks")
    .select("id, checklist")
    .eq("id", taskId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (taskRes.error) throw new Error(taskRes.error.message);
  if (!taskRes.data) throw new Error("Task not found or not assigned to you.");
  const rpcRes = await supabase.rpc("update_my_task", {
    _id: taskId,
    _status: status,
    _checklist: taskRes.data.checklist,
  });
  if (rpcRes.error) throw new Error(rpcRes.error.message);
  return { ok: true };
}

/** Lets managers or assigned staff update a task's status directly from the Calendar view. */
export const updateCalendarTaskStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizIdSchema,
        taskId: z.string().uuid(),
        status: z.enum(["todo", "in_progress", "done", "approved"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    applyCalendarTaskStatus(context.supabase, data.businessId, data.taskId, data.status),
  );

async function resolveCalendarCallerContext(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  businessId: string,
) {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData?.user) throw new Error("Not authenticated.");
  const userId = String(userData.user.id);

  const [canBizRes, isAdminRes, viewAsRes, callerStaffRes] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("view_as_active_for", { _business_id: businessId }),
    supabase
      .from("staff_members")
      .select("id, branch_id, business_roles(scope, permissions)")
      .eq("business_id", businessId)
      .eq("user_id", userId)
      .eq("status", "active")
      .is("deleted_at", null)
      .is("archived_at", null)
      .maybeSingle(),
  ]);
  if (canBizRes.error) throw new Error(canBizRes.error.message);
  if (isAdminRes.error) throw new Error(isAdminRes.error.message);
  if (viewAsRes.error) throw new Error(viewAsRes.error.message);
  if (callerStaffRes.error) throw new Error(callerStaffRes.error.message);

  const isAdmin = isAdminRes.data === true;
  const canManage = canBizRes.data === true || isAdmin;
  if (viewAsRes.data === true && !isAdmin) {
    throw new Error("Exit View-As before making changes.");
  }

  const staffRow = callerStaffRes.data as {
    id: string;
    branch_id: string | null;
    business_roles?:
      | { scope?: string | null; permissions?: string[] | null }
      | { scope?: string | null; permissions?: string[] | null }[]
      | null;
  } | null;

  if (!canManage && !staffRow) {
    throw new Error("You don't have access to modify this business's calendar.");
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = asUntypedDb(supabaseAdmin);

  const bizRes = await db
    .from<{
      id: string;
      deleted_at: string | null;
      archived_at: string | null;
      account_status: string | null;
    }>("businesses")
    .select("id, deleted_at, archived_at, account_status")
    .eq("id", businessId)
    .maybeSingle();
  if (bizRes.error) throw new Error(bizRes.error.message);
  if (!bizRes.data || bizRes.data.deleted_at) {
    throw new Error("Business not found.");
  }
  if (
    !isAdmin &&
    (bizRes.data.archived_at ||
      bizRes.data.account_status === "suspended" ||
      bizRes.data.account_status === "archived")
  ) {
    throw new Error("This business is currently suspended or archived.");
  }

  const br = Array.isArray(staffRow?.business_roles)
    ? staffRow.business_roles[0]
    : staffRow?.business_roles;
  const rolePerms = new Set<string>(Array.isArray(br?.permissions) ? br.permissions : []);
  const callerBranchId = !canManage && br?.scope === "branch" ? (staffRow?.branch_id ?? null) : null;

  return {
    userId,
    isAdmin,
    canManage,
    myStaffId: staffRow?.id ?? null,
    callerBranchId,
    rolePerms,
    db,
  };
}

async function resolveCalendarWriteAuth(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  businessId: string,
  requiredPerm: "tasks.manage" | "crm.manage",
  deniedMsg: string,
) {
  const ctx = await resolveCalendarCallerContext(supabase, businessId);
  if (!ctx.canManage && !ctx.rolePerms.has(requiredPerm)) {
    throw new Error(deniedMsg);
  }
  return {
    userId: ctx.userId,
    canManage: ctx.canManage,
    callerBranchId: ctx.callerBranchId,
    db: ctx.db,
  };
}

const SERVICE_JOB_STATUSES = ["open", "in_progress", "approved", "completed", "cancelled"] as const;
const APPOINTMENT_STATUSES = [
  "requested",
  "confirmed",
  "checked_in",
  "completed",
  "cancelled",
  "no_show",
] as const;
const LEAD_ENTRY_STATUSES = ["new", "contacted", "qualified", "proposal", "won", "lost"] as const;

/** Updates status/stage directly from the Role Calendar for tasks, service/clinic jobs, appointments, CRM follow-ups, and leads. */
export const updateCalendarEntryStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizIdSchema,
        sourceType: z.enum(["task", "service_job", "appointment", "crm_followup", "lead"]),
        sourceId: z.string().uuid(),
        nextStatus: z.string().min(1).max(40),
        outcome: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (data.sourceType === "task") {
      const taskStatus = z
        .enum(["todo", "in_progress", "done", "approved"])
        .parse(data.nextStatus);
      return applyCalendarTaskStatus(context.supabase, data.businessId, data.sourceId, taskStatus);
    }

    const { canManage, myStaffId, callerBranchId, rolePerms, db } =
      await resolveCalendarCallerContext(context.supabase, data.businessId);
    const hasPerm = (...ps: string[]) => canManage || ps.some((p) => rolePerms.has(p));

    if (data.sourceType === "service_job") {
      const nextStatus = z.enum(SERVICE_JOB_STATUSES).parse(data.nextStatus);
      const existing = await db
        .from<{ id: string; staff_id: string | null; branch_id: string | null }>(
          "industry_module_records",
        )
        .select("id, staff_id, branch_id")
        .eq("id", data.sourceId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (existing.error) throw new Error(existing.error.message);
      if (!existing.data) throw new Error("Service job or procedure record not found.");
      const isMine = Boolean(myStaffId && existing.data.staff_id === myStaffId);
      const allowed =
        hasPerm(
          "housekeeping.manage",
          "service_jobs.manage",
          "bookings.manage",
          "rooms.manage",
          "projects.manage",
        ) || isMine;
      if (!allowed) throw new Error("You don't have permission to update this record.");
      if (!isMine && callerBranchId && existing.data.branch_id !== callerBranchId) {
        throw new Error("You can only update records in your branch.");
      }
      const { error } = await db
        .from("industry_module_records")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", data.sourceId)
        .eq("business_id", data.businessId);
      if (error) throw new Error(error.message);
      return { ok: true, status: nextStatus };
    }

    if (data.sourceType === "appointment") {
      const nextStatus = z.enum(APPOINTMENT_STATUSES).parse(data.nextStatus);
      const existing = await db
        .from<{ id: string; resource_id: string | null; branch_id: string | null }>(
          "appointments",
        )
        .select("id, resource_id, branch_id")
        .eq("id", data.sourceId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (existing.error) throw new Error(existing.error.message);
      if (!existing.data) throw new Error("Appointment not found.");

      const resourceRes = existing.data.resource_id
        ? await db
            .from<{ staff_id: string | null; branch_id: string | null }>("resources")
            .select("staff_id, branch_id")
            .eq("id", existing.data.resource_id)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : { data: null, error: null };
      if (resourceRes.error) throw new Error(resourceRes.error.message);

      const isMine = Boolean(myStaffId && resourceRes.data?.staff_id === myStaffId);
      if (!hasPerm("bookings.manage") && !isMine) {
        throw new Error("You don't have permission to update this appointment.");
      }
      const resolvedBranchId = existing.data.branch_id ?? resourceRes.data?.branch_id ?? null;
      if (!isMine && callerBranchId && resolvedBranchId !== callerBranchId) {
        throw new Error("You can only update appointments in your branch.");
      }
      const { error } = await db
        .from("appointments")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", data.sourceId)
        .eq("business_id", data.businessId);
      if (error) throw new Error(error.message);
      return { ok: true, status: nextStatus };
    }

    if (data.sourceType === "crm_followup") {
      const existing = await db
        .from<{
          id: string;
          assigned_staff_id: string | null;
          lead_id: string | null;
          customer_id: string | null;
        }>("crm_activities")
        .select("id, assigned_staff_id, lead_id, customer_id")
        .eq("id", data.sourceId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (existing.error) throw new Error(existing.error.message);
      if (!existing.data) throw new Error("CRM follow-up not found.");

      const isMine = Boolean(myStaffId && existing.data.assigned_staff_id === myStaffId);
      if (!hasPerm("crm.manage") && !isMine) {
        throw new Error("You don't have permission to update this follow-up.");
      }
      if (!isMine && callerBranchId) {
        let actBranchId: string | null = null;
        if (existing.data.lead_id) {
          const lr = await db
            .from<{ branch_id: string | null }>("leads")
            .select("branch_id")
            .eq("id", existing.data.lead_id)
            .eq("business_id", data.businessId)
            .maybeSingle();
          if (lr.error) throw new Error(lr.error.message);
          actBranchId = lr.data?.branch_id ?? null;
        } else if (existing.data.customer_id) {
          const cr = await db
            .from<{ branch_id: string | null }>("customers")
            .select("branch_id")
            .eq("id", existing.data.customer_id)
            .eq("business_id", data.businessId)
            .maybeSingle();
          if (cr.error) throw new Error(cr.error.message);
          actBranchId = cr.data?.branch_id ?? null;
        } else if (existing.data.assigned_staff_id) {
          const sr = await db
            .from<{ branch_id: string | null }>("staff_members")
            .select("branch_id")
            .eq("id", existing.data.assigned_staff_id)
            .eq("business_id", data.businessId)
            .maybeSingle();
          if (sr.error) throw new Error(sr.error.message);
          actBranchId = sr.data?.branch_id ?? null;
        }
        if (actBranchId !== callerBranchId) {
          throw new Error("You can only update follow-ups in your branch.");
        }
      }

      const nowIso = new Date().toISOString();
      const outcomeText = data.outcome?.trim() || "completed";
      const { error } = await db
        .from("crm_activities")
        .update({ done_at: nowIso, outcome: outcomeText })
        .eq("id", data.sourceId)
        .eq("business_id", data.businessId);
      if (error) throw new Error(error.message);
      return { ok: true, status: "completed" };
    }

    // "lead"
    const nextStatus = z.enum(LEAD_ENTRY_STATUSES).parse(data.nextStatus);
    const existingLead = await db
      .from<{
        id: string;
        status: string;
        assigned_staff_id: string | null;
        branch_id: string | null;
        won_at: string | null;
        custom: unknown;
      }>("leads")
      .select("id, status, assigned_staff_id, branch_id, won_at, custom")
      .eq("id", data.sourceId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (existingLead.error) throw new Error(existingLead.error.message);
    if (!existingLead.data || isDeletedLead(existingLead.data)) {
      throw new Error("Lead not found.");
    }
    const isMine = Boolean(myStaffId && existingLead.data.assigned_staff_id === myStaffId);
    if (!hasPerm("crm.manage") && !isMine) {
      throw new Error("You don't have permission to update this lead.");
    }
    if (!isMine && callerBranchId && existingLead.data.branch_id !== callerBranchId) {
      throw new Error("You can only update leads in your branch.");
    }
    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: nextStatus,
      updated_at: nowIso,
    };
    if (nextStatus !== existingLead.data.status) {
      patch["stage_changed_at"] = nowIso;
      patch["won_at"] = nextStatus === "won" ? (existingLead.data.won_at ?? nowIso) : null;
    }
    if (nextStatus === "lost" && data.outcome?.trim()) {
      patch["lost_reason"] = data.outcome.trim().slice(0, 200);
    } else if (nextStatus !== "lost" && existingLead.data.status === "lost") {
      patch["lost_reason"] = "";
    }
    const { error } = await db
      .from("leads")
      .update(patch)
      .eq("id", data.sourceId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true, status: nextStatus };
  });

/** Lets authorized managers reassign a task or lead to an active team member (or unassign). */
export const reassignCalendarEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizIdSchema,
        entityType: z.enum(["task", "lead"]),
        entityId: z.string().uuid(),
        staffId: z.string().uuid().nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const requiredPerm = data.entityType === "task" ? "tasks.manage" : "crm.manage";
    const deniedMsg =
      data.entityType === "task"
        ? "You don't have permission to reassign tasks."
        : "You don't have permission to reassign leads.";
    const { callerBranchId, db } = await resolveCalendarWriteAuth(
      context.supabase,
      data.businessId,
      requiredPerm,
      deniedMsg,
    );

    if (data.staffId !== null) {
      const targetStaff = await db
        .from<{ id: string; branch_id: string | null }>("staff_members")
        .select("id, branch_id")
        .eq("id", data.staffId)
        .eq("business_id", data.businessId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (targetStaff.error) throw new Error(targetStaff.error.message);
      if (!targetStaff.data) {
        throw new Error("Selected staff member is not active in this business.");
      }
      if (callerBranchId && targetStaff.data.branch_id !== callerBranchId) {
        throw new Error("You can only assign within your branch.");
      }
    }

    if (data.entityType === "task") {
      const existing = await db
        .from<{ id: string; branch_id: string | null }>("staff_tasks")
        .select("id, branch_id")
        .eq("id", data.entityId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (existing.error) throw new Error(existing.error.message);
      if (!existing.data) throw new Error("Task not found.");
      if (callerBranchId && existing.data.branch_id !== callerBranchId) {
        throw new Error("You can only reassign tasks in your branch.");
      }
      const { error } = await db
        .from("staff_tasks")
        .update({ assigned_to: data.staffId })
        .eq("id", data.entityId)
        .eq("business_id", data.businessId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }

    const existingLead = await db
      .from<{ id: string; branch_id: string | null; custom: unknown }>("leads")
      .select("id, branch_id, custom")
      .eq("id", data.entityId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (existingLead.error) throw new Error(existingLead.error.message);
    if (!existingLead.data || isDeletedLead(existingLead.data)) {
      throw new Error("Lead not found.");
    }
    if (callerBranchId && existingLead.data.branch_id !== callerBranchId) {
      throw new Error("You can only reassign leads in your branch.");
    }
    const { error } = await db
      .from("leads")
      .update({ assigned_staff_id: data.staffId })
      .eq("id", data.entityId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Creates a quick task directly from the Calendar view. */
export const createQuickCalendarTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizIdSchema,
        title: z.string().trim().min(1).max(160),
        details: z.string().max(3000).default(""),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        assignedTo: z.string().uuid().nullable().default(null),
        branchId: z.string().uuid().nullable().default(null),
        category: z.string().max(40).default("general"),
        priority: z.enum(["urgent", "high", "normal", "low"]).default("normal"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId, callerBranchId, db } = await resolveCalendarWriteAuth(
      context.supabase,
      data.businessId,
      "tasks.manage",
      "You don't have permission to create tasks.",
    );

    if (data.branchId !== null) {
      const branchRes = await db
        .from<{ id: string }>("branches")
        .select("id")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (branchRes.error) throw new Error(branchRes.error.message);
      if (!branchRes.data) throw new Error("Branch not found for this business.");
      if (callerBranchId && data.branchId !== callerBranchId) {
        throw new Error("You can only create tasks for your branch.");
      }
    }

    if (data.assignedTo !== null) {
      const staffRes = await db
        .from<{ id: string; branch_id: string | null }>("staff_members")
        .select("id, branch_id")
        .eq("id", data.assignedTo)
        .eq("business_id", data.businessId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (staffRes.error) throw new Error(staffRes.error.message);
      if (!staffRes.data) {
        throw new Error("Selected staff member is not active in this business.");
      }
      if (callerBranchId && staffRes.data.branch_id !== callerBranchId) {
        throw new Error("You can only assign tasks within your branch.");
      }
    }

    const safeCategory = TASK_CATEGORIES.some((c) => c.value === data.category)
      ? data.category
      : "general";
    const effectiveBranchId = data.branchId ?? callerBranchId;

    const { data: inserted, error } = await db
      .from<{ id: string }>("staff_tasks")
      .insert({
        business_id: data.businessId,
        title: data.title,
        details: data.details,
        category: safeCategory,
        priority: data.priority,
        status: "todo",
        due_date: data.dueDate,
        assigned_to: data.assignedTo,
        branch_id: effectiveBranchId,
        created_by: userId,
      })
      .select("id")
      .single();
    if (error || !inserted) throw new Error(error?.message ?? "Failed to create task.");
    return { id: inserted.id };
  });
