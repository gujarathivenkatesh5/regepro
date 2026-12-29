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
  industryRecordCategory,
  recommendedCategoriesForBusiness,
  sortCalendarItems,
  taskCategoryKey,
  type CalendarCategoryKey,
  type CalendarPriority,
  type RoleCalendarItem,
} from "./calendar-tasks-rules";
import { readAllPages } from "./complete-read";
import { isDeletedLead } from "./crm-lead-assistant";
import { formatMoney, stageLabel } from "./crm-rules";
import { hasCapability, isModuleAllowedForIndustry } from "./industry-capabilities";
import { classificationLabel } from "./industry-directory";
import { sectionHidden } from "./module-catalog";
import { localDateIn } from "./people-rules";
import { staffStatusOptions, type TaskStatus } from "./task-rules";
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
        daysAhead: z.number().int().min(7).max(60).default(30),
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

    const [bizRes, capRowsRes, modAccessRes, branchesRes, deptsRes, allStaffRes] = await Promise.all([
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
        .from<{ id: string; name: string }>("branches")
        .select("id, name")
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null),
      db
        .from<{ id: string; name: string }>("departments")
        .select("id, name")
        .eq("business_id", data.businessId)
        .eq("is_active", true)
        .order("position"),
      db
        .from<{
          id: string;
          full_name: string;
          display_name?: string | null;
          branch_id: string | null;
          shift_id: string | null;
          status: string;
          archived_at: string | null;
        }>("staff_members")
        .select("id, full_name, display_name, branch_id, shift_id, status, archived_at")
        .eq("business_id", data.businessId)
        .is("deleted_at", null),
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
    const thirtyDaysAgoIso = `${addDaysYmd(todayYmd, -30)}T00:00:00Z`;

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

    const branchMap = new Map((branchesRes.data ?? []).map((b) => [b.id, b.name]));
    const staffNameMap = new Map<string, string>();
    const staffBranchMap = new Map<string, string | null>();
    const activeShiftStaff = new Map<string, string[]>();
    for (const s of allStaffRes.data ?? []) {
      staffNameMap.set(s.id, s.display_name || s.full_name);
      staffBranchMap.set(s.id, s.branch_id ?? null);
      if (s.status === "active" && !s.archived_at && s.shift_id) {
        if (!myBranchId || s.branch_id === myBranchId) {
          const list = activeShiftStaff.get(s.shift_id) ?? [];
          list.push(s.id);
          activeShiftStaff.set(s.shift_id, list);
        }
      }
    }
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

    // Check which optional booking resources this staff member owns directly
    const myResourceRes = myStaffId
      ? await db
          .from<{ id: string }>("resources")
          .select("id")
          .eq("business_id", data.businessId)
          .eq("staff_id", myStaffId)
      : { data: [], error: null };
    const myResourceIds = (myResourceRes.data ?? []).map((r) => r.id);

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
      (modOpen("service_jobs") || modOpen("industry_tools") || modOpen("housekeeping") || modOpen("universal_workspace"));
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
    ] = await Promise.all([
      seeCrmActivities
        ? (() => {
            let q = db
              .from<{
                id: string;
                kind: string;
                summary: string;
                due_at: string | null;
                assigned_staff_id: string | null;
                lead_id: string | null;
                customer_id: string | null;
                branch_id?: string | null;
              }>("crm_activities")
              .select("*")
              .eq("business_id", data.businessId)
              .is("done_at", null)
              .not("due_at", "is", null)
              .order("due_at", { ascending: true })
              .limit(400);
            if (!seeCrmAll && myStaffId) q = q.eq("assigned_staff_id", myStaffId);
            return q;
          })()
        : Promise.resolve({ data: [], error: null }),
      seeLeads
        ? readAllPagesSafe<{
            id: string;
            name: string;
            phone: string;
            email: string;
            status: string;
            interest: string;
            expected_close: string | null;
            assigned_staff_id: string | null;
            branch_id: string | null;
            custom: unknown;
            created_at: string;
            updated_at: string;
          }>((from, to) => {
            let q = db
              .from("leads")
              .select("id, name, phone, email, status, interest, expected_close, assigned_staff_id, branch_id, custom, created_at, updated_at")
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
            }>("quotations")
            .select("id, number, title, status, valid_until, total, currency, assigned_staff_id, branch_id")
            .eq("business_id", data.businessId)
            .in("status", ["draft", "sent"])
            .not("valid_until", "is", null)
            .lte("valid_until", horizonYmd)
            .order("valid_until", { ascending: true })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      seeSupportAll || seeSupportOwn
        ? (() => {
            let q = db
              .from<{
                id: string;
                number: string;
                subject: string;
                name: string;
                priority: string;
                status: string;
                assignee_staff_id: string | null;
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
              customer_name: string;
              balance: number;
              total: number;
              currency: string;
              status: string;
              due_date: string | null;
              branch_id: string | null;
            }>("invoices")
            .select("id, number, kind, customer_name, balance, total, currency, status, due_date, branch_id")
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
            service_name: string;
            starts_at: string;
            status: string;
            resource_id: string | null;
            branch_id: string | null;
          }>((from, to) =>
            db
              .from("appointments")
              .select("id, number, customer_name, service_name, starts_at, status, resource_id, branch_id")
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
              reservation_date: string;
              reservation_time: string;
              party_size: number;
              status: string;
              branch_id: string | null;
            }>("restaurant_reservations")
            .select("id, customer_name, reservation_date, reservation_time, party_size, status, branch_id")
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
              check_in: string;
              check_out: string;
              rooms: number;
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
      seeShoots
        ? db
            .from<{
              id: string;
              title: string;
              client_name: string;
              shoot_date: string | null;
              shoot_time: string | null;
              location: string;
              status: string;
              branch_id?: string | null;
            }>("studio_shoots")
            .select("*")
            .eq("business_id", data.businessId)
            .not("status", "in", '("delivered","cancelled")')
            .not("shoot_date", "is", null)
            .lte("shoot_date", horizonYmd)
            .order("shoot_date", { ascending: true })
            .limit(150)
        : Promise.resolve({ data: [], error: null }),
      seeServiceJobs
        ? db
            .from<{
              id: string;
              title: string;
              industry_key: string;
              record_type: string;
              status: string;
              due_date: string | null;
              staff_id: string | null;
              branch_id: string | null;
            }>("industry_module_records")
            .select("id, title, industry_key, record_type, status, due_date, staff_id, branch_id")
            .eq("business_id", data.businessId)
            .in("status", ["open", "in_progress", "approved"])
            .order("due_date", { ascending: true, nullsFirst: false })
            .limit(200)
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
            }>("purchase_orders")
            .select("id, number, expected_date, status, branch_id")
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
              products?: { name?: string | null } | { name?: string | null }[] | null;
            }>("stock_movements")
            .select("id, product_id, batch, qty, expiry_date, products(name)")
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
            }>("business_documents")
            .select("id, title, doc_kind, status, expires_on")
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
        }>("leave_requests")
        .select("id, staff_id, leave_type, start_date, end_date, status, branch_id")
        .eq("business_id", data.businessId)
        .eq("status", "approved")
        .gte("end_date", todayYmd)
        .lte("start_date", horizonYmd)
        .order("start_date", { ascending: true })
        .limit(150),
    ]);

    const warnings: string[] = [];
    if (modAccessRes.error) {
      warnings.push(`Module access: ${modAccessRes.error.message}`);
    }
    const optionalChecks: [string, { error?: { message: string } | null }][] = [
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
      ["Service jobs", indRes],
      ["Projects", projItemsRes],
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
        assigneeLabel: t.assigned_to
          ? (staffNameMap.get(t.assigned_to) ?? "Staff")
          : t.branch_id
            ? `Branch · ${branchMap.get(t.branch_id) ?? "All"}`
            : "Unassigned",
        branchLabel: t.branch_id ? (branchMap.get(t.branch_id) ?? "") : "",
        manageTab: "tasks",
        workView: seeTasksManager ? "team_tasks" : "my_tasks",
        canToggleTask: seeTasksManager || assignedToMe || branchMatch,
        taskAllowedStatuses: allowedStatuses,
      });
    }

    // 2. CRM Follow-ups (crm_activities)
    const leadsWithPendingDue = new Set<string>();
    for (const a of crmActsRes.data ?? []) {
      if (a.lead_id && a.due_at) leadsWithPendingDue.add(a.lead_id);
      const assignedToMe = Boolean(myStaffId && a.assigned_staff_id === myStaffId);
      if (!seeCrmAll && !assignedToMe) continue;
      if (!allowBranchScoped(a.branch_id, assignedToMe, a.assigned_staff_id)) continue;
      if (!a.due_at) continue;
      const dateYmd = isoDateIn(a.due_at, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      items.push({
        id: `crm:${a.id}`,
        sourceId: a.id,
        sourceType: "crm_followup",
        categoryKey: "sales",
        categoryLabel: CALENDAR_CATEGORY_META.sales.label,
        date: dateYmd,
        timeLabel: isoTimeIn(a.due_at, timezone),
        title: a.summary || `Follow-up (${a.kind.replace(/_/g, " ")})`,
        subtitle: `CRM ${a.kind.replace(/_/g, " ")}`,
        priority: dateYmd < todayYmd ? "high" : "normal",
        status: "scheduled",
        overdue: dateYmd < todayYmd,
        assignedToMe,
        assigneeLabel: a.assigned_staff_id ? (staffNameMap.get(a.assigned_staff_id) ?? "Sales") : "Team",
        branchLabel: a.branch_id ? (branchMap.get(a.branch_id) ?? "") : "",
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
          assigneeLabel: l.assigned_staff_id
            ? (staffNameMap.get(l.assigned_staff_id) ?? "Sales")
            : "Unassigned",
          branchLabel: l.branch_id ? (branchMap.get(l.branch_id) ?? "") : "",
          manageTab: "leads",
          workView: "leads",
          canToggleTask: false,
          taskAllowedStatuses: [],
        });
      } else if (l.assigned_staff_id && !leadsWithPendingDue.has(l.id)) {
        const touchStamp = l.updated_at || l.created_at;
        if (!assignedToMe && touchStamp < thirtyDaysAgoIso) continue;
        const untouchedMs = nowMs - Date.parse(touchStamp || "");
        const priority: CalendarPriority =
          Number.isFinite(untouchedMs) && untouchedMs > 24 * 3_600_000 ? "high" : "normal";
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
          overdue: false,
          assignedToMe,
          assigneeLabel: staffNameMap.get(l.assigned_staff_id) ?? "Sales",
          branchLabel: l.branch_id ? (branchMap.get(l.branch_id) ?? "") : "",
          manageTab: "leads",
          workView: "leads",
          canToggleTask: false,
          taskAllowedStatuses: [],
        });
      }
    }

    // 4. Open Quotations expiring in horizon
    for (const qt of quotesRes.data ?? []) {
      if (!qt.valid_until) continue;
      const assignedToMe = Boolean(myStaffId && qt.assigned_staff_id === myStaffId);
      if (!seeCrmAll && !assignedToMe) continue;
      if (!allowBranchScoped(qt.branch_id, assignedToMe)) continue;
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
        subtitle: `${formatMoney(Number(qt.total ?? 0), qt.currency || "INR")} · ${qt.status}`,
        priority: overdue ? "high" : "normal",
        status: qt.status,
        overdue,
        assignedToMe,
        assigneeLabel: qt.assigned_staff_id ? (staffNameMap.get(qt.assigned_staff_id) ?? "Sales") : "Sales",
        branchLabel: qt.branch_id ? (branchMap.get(qt.branch_id) ?? "") : "",
        manageTab: "quotes",
        workView: "quotes",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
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
        assigneeLabel: tk.assignee_staff_id ? (staffNameMap.get(tk.assignee_staff_id) ?? "Support") : "Support desk",
        branchLabel: tk.branch_id ? (branchMap.get(tk.branch_id) ?? "") : "",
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
      items.push({
        id: `invoice:${inv.id}`,
        sourceId: inv.id,
        sourceType: "invoice",
        categoryKey: "finance",
        categoryLabel: CALENDAR_CATEGORY_META.finance.label,
        date: inv.due_date,
        timeLabel: overdue ? "Overdue due date" : "Payment due",
        title: `Invoice ${inv.number || ""} · ${inv.customer_name || "Customer"}`.trim(),
        subtitle: `Due ${formatMoney(dueAmt, inv.currency || "INR")} · ${inv.status.replace(/_/g, " ")}`,
        priority: overdue ? "high" : "normal",
        status: inv.status,
        overdue,
        assignedToMe: false,
        assigneeLabel: "Finance & Billing",
        branchLabel: inv.branch_id ? (branchMap.get(inv.branch_id) ?? "") : "",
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
        assigneeLabel: "Finance & Billing",
        branchLabel: rb.branch_id ? (branchMap.get(rb.branch_id) ?? "") : "",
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
        assigneeLabel: "Client Portal",
        branchLabel: pd.branch_id ? (branchMap.get(pd.branch_id) ?? "") : "",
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
        assigneeLabel: targetTab === "kds_kot" ? "Kitchen" : targetTab === "kds_bot" ? "Bar" : targetTab === "dispatch_board" ? "Dispatch" : "Orders desk",
        branchLabel: o.branch_id ? (branchMap.get(o.branch_id) ?? "") : "",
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
        assigneeLabel: "Online store",
        branchLabel: so.branch_id ? (branchMap.get(so.branch_id) ?? "") : "",
        manageTab: "shop",
        workView: "shop",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 8. Appointments (timezone-safe + past-due non-completed appointments)
    for (const ap of apptsRes.data ?? []) {
      const isMine = Boolean(ap.resource_id && myResourceIds.includes(ap.resource_id));
      if (!hasPerm("bookings.view", "bookings.manage") && !isMine) continue;
      if (!allowBranchScoped(ap.branch_id, isMine)) continue;
      const dateYmd = isoDateIn(ap.starts_at, timezone, todayYmd);
      if (dateYmd > horizonYmd) continue;
      if (dateYmd < todayYmd && !["requested", "confirmed", "checked_in"].includes(ap.status)) {
        continue;
      }
      const overdue = dateYmd < todayYmd;
      items.push({
        id: `appt:${ap.id}`,
        sourceId: ap.id,
        sourceType: "appointment",
        categoryKey: "bookings",
        categoryLabel: CALENDAR_CATEGORY_META.bookings.label,
        date: dateYmd,
        timeLabel: isoTimeIn(ap.starts_at, timezone),
        title: `${ap.customer_name}${ap.service_name ? ` — ${ap.service_name}` : ""}`,
        subtitle: `Appointment ${ap.number || ""}`.trim(),
        priority: ap.status === "requested" || overdue ? "high" : "normal",
        status: ap.status,
        overdue,
        assignedToMe: isMine,
        assigneeLabel: isMine ? "Assigned calendar" : "Bookings desk",
        branchLabel: ap.branch_id ? (branchMap.get(ap.branch_id) ?? "") : "",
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
        assigneeLabel: "Floor & Host",
        branchLabel: r.branch_id ? (branchMap.get(r.branch_id) ?? "") : "",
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
        assigneeLabel: "Front desk",
        branchLabel: rm.branch_id ? (branchMap.get(rm.branch_id) ?? "") : "",
        manageTab: "rooms",
        workView: "rooms",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 11. Photo Shoots
    for (const sh of shootsRes.data ?? []) {
      if (!sh.shoot_date) continue;
      if (myBranchId && sh.branch_id !== undefined && sh.branch_id !== myBranchId) continue;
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
        assignedToMe: false,
        assigneeLabel: "Studio team",
        branchLabel: sh.branch_id ? (branchMap.get(sh.branch_id) ?? "") : "",
        manageTab: "shoots",
        workView: "shoots",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    // 12. Industry Module Records (job cards, clinic intake, salon, real estate, repairs, housekeeping, etc.)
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
      items.push({
        id: `job:${rec.id}`,
        sourceId: rec.id,
        sourceType: "service_job",
        categoryKey: catKey,
        categoryLabel: CALENDAR_CATEGORY_META[catKey].label,
        date: dateYmd,
        timeLabel: rec.due_date ? "Due" : "Active",
        title: rec.title,
        subtitle: `${rec.industry_key} · ${rec.record_type.replace(/_/g, " ")}`,
        priority: overdue ? "high" : "normal",
        status: rec.status,
        overdue,
        assignedToMe: isMine,
        assigneeLabel: rec.staff_id ? (staffNameMap.get(rec.staff_id) ?? "Assigned") : "Ops",
        branchLabel: rec.branch_id ? (branchMap.get(rec.branch_id) ?? "") : "",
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
        assigneeLabel: pi.assignee_staff_id ? (staffNameMap.get(pi.assignee_staff_id) ?? "Team") : "Project team",
        branchLabel: pi.branch_id ? (branchMap.get(pi.branch_id) ?? "") : "",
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
        assigneeLabel: "Purchasing & Stock",
        branchLabel: po.branch_id ? (branchMap.get(po.branch_id) ?? "") : "",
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
        assigneeLabel: "Inventory & Store",
        branchLabel: "",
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
        assigneeLabel: "Marketing",
        branchLabel: cc.branch_id ? (branchMap.get(cc.branch_id) ?? "") : "",
        manageTab: "content_calendar",
        workView: "content_calendar",
        canToggleTask: false,
        taskAllowedStatuses: [],
      });
    }

    for (const mc of campaignsRes.data ?? []) {
      if (myBranchId && mc.branch_id !== undefined && mc.branch_id !== myBranchId) continue;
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
          assigneeLabel: "Marketing",
          branchLabel: mc.branch_id ? (branchMap.get(mc.branch_id) ?? "") : "",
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
          assigneeLabel: "Marketing",
          branchLabel: mc.branch_id ? (branchMap.get(mc.branch_id) ?? "") : "",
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
        assigneeLabel: alloc.staff_id ? (staffNameMap.get(alloc.staff_id) ?? "Staff") : "Assets",
        branchLabel: "",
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
        assigneeLabel: "Equipment & Ops",
        branchLabel: "",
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
        assigneeLabel: "Assets & Vault",
        branchLabel: "",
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
        assigneeLabel: "Admin & Vault",
        branchLabel: "",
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
        assigneeLabel: staffLabel,
        branchLabel: staffBranchMap.get(sdoc.staff_id) ? (branchMap.get(staffBranchMap.get(sdoc.staff_id)!) ?? "") : "",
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
        assigneeLabel: wf.assignee_staff_id ? (staffNameMap.get(wf.assignee_staff_id) ?? "Workflow") : "Workflow team",
        branchLabel: "",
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
        assigneeLabel: staffNameMap.get(lv.staff_id) ?? "Staff",
        branchLabel: lv.branch_id ? (branchMap.get(lv.branch_id) ?? "") : "",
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
          daysAhead: Math.min(14, data.daysAhead),
          shift: myShiftRes.data,
          approvedLeaveRanges: myApprovedLeaveRanges,
          staffName: staffRow.display_name || staffRow.full_name,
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
          daysAhead: Math.min(7, data.daysAhead),
          shifts: scopedShifts.map((sh) => ({
            id: sh.id,
            name: sh.name,
            start_time: sh.start_time,
            end_time: sh.end_time,
            weekdays: sh.weekdays,
            branchLabel: sh.branch_id ? (branchMap.get(sh.branch_id) ?? "") : "",
            staffIds: activeShiftStaff.get(sh.id) ?? [],
          })),
          approvedLeaves: allApprovedLeaves,
        }),
      );
    }

    const activeCategorySet = new Set<CalendarCategoryKey>(
      recommendedCategoriesForBusiness(businessType, industryCategory),
    );
    if (seeSupportAll || seeSupportOwn) activeCategorySet.add("customer");
    if (seeInvoices || seeBillingHub || seePortalDocs) activeCategorySet.add("finance");
    if (seeOrders || seeShopOrders) activeCategorySet.add("orders");
    if (seeLeads || seeCrmAll || seeCrmOwn || seeQuotes) activeCategorySet.add("sales");
    if (seeBookings) activeCategorySet.add("bookings");
    if (seeReservations) activeCategorySet.add("dining");
    if (seeRooms) activeCategorySet.add("hospitality");
    if (seeShoots) activeCategorySet.add("shoots");
    if (seeProjects || seeWorkflows) activeCategorySet.add("projects");
    if (seePOs || seeStockExpiry) activeCategorySet.add("inventory");
    if (seeContent || seeCampaigns) activeCategorySet.add("marketing");
    if (seeAllLeaves || seeTeamShifts || Boolean(staffRow?.shift_id)) activeCategorySet.add("workforce");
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
      items: sortCalendarItems(items),
      warnings,
    };
  });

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
  .handler(async ({ data, context }) => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr || !userData.user) throw new Error("Not authenticated.");
    const userId = userData.user.id;

    const [canBizRes, isAdminRes, permRes] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      context.supabase.rpc("has_any_business_permission", {
        _business_id: data.businessId,
        _permissions: ["tasks.manage"],
      }),
    ]);
    if (canBizRes.error) throw new Error(canBizRes.error.message);
    if (isAdminRes.error) throw new Error(isAdminRes.error.message);
    if (permRes.error) throw new Error(permRes.error.message);

    const isTaskManager =
      canBizRes.data === true || isAdminRes.data === true || permRes.data === true;

    if (isTaskManager) {
      const { error } = await context.supabase
        .from("staff_tasks")
        .update({ status: data.status })
        .eq("id", data.taskId)
        .eq("business_id", data.businessId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }

    if (data.status === "approved") {
      throw new Error("Only a manager can approve completed tasks.");
    }
    const taskRes = await context.supabase
      .from("staff_tasks")
      .select("id, checklist")
      .eq("id", data.taskId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (taskRes.error) throw new Error(taskRes.error.message);
    if (!taskRes.data) throw new Error("Task not found or not assigned to you.");
    const rpcRes = await context.supabase.rpc("update_my_task", {
      _id: data.taskId,
      _status: data.status,
      _checklist: taskRes.data.checklist,
    });
    if (rpcRes.error) throw new Error(rpcRes.error.message);
    return { ok: true };
  });
