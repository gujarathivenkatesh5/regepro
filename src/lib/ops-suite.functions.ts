// Complete Business Operations Suite server functions.
// Reuses existing businesses, branches, dining_tables, catalog_items, customer_orders,
// products, stock_movements, invoices, customers, and staff_members.
// Zero `any` types; strict server-side authorization and idempotent financial/stock writes.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { asUntypedDb, type JsonValue } from "./untyped-db";
import { chunkIds } from "./chunk";
import { readAllPages } from "./complete-read";
import { assertBusinessCapability } from "./industry-capabilities.functions";
import {
  formatQuoteScheduleDigest,
  groupQuoteItemsBySession,
  normalizeCategoryTeams,
  type CategoryTeamAssignment,
} from "./multi-session-quote";
import { countryLocale } from "./world-locale";
import { buildMenuImportRowsFromSetup } from "./operations";
import {
  buildOrderContentKey,
  normalizeOrderItemsSignature,
  normalizeOrderPhone,
  ORDER_POS_IDENTICAL_INTERVAL_SEC,
  ORDER_POS_TABLE_INTERVAL_SEC,
  ORDER_POS_WALKIN_INTERVAL_SEC,
} from "./order-dedup";
import {
  assertCustomerOrderIntervalGap,
  orderAlreadyHasKotTickets,
  withOrderSubmissionLock,
} from "./order-dedup.server";
import {
  calculateGstBill,
  computeDrawerVariance,
  computeRecipeConsumption,
  defaultStationLabel,
  deriveOrderStatusFromTickets,
  displayStationLabel,
  estimateWaitMinutes,
  reconcilePayments,
  splitItemsIntoStationTickets,
  type IndustryKey,
  type TableStatus,
  type TicketStatus,
} from "./ops-suite-rules";
import { hasCapability } from "./industry-capabilities";

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);

async function requireBizManager(supabase: SupabaseClient<Database>, businessId: string) {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
  const userId = userData.user?.id ?? "";
  const [canBiz, isAdmin, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("view_as_active_for", { _business_id: businessId }),
  ]);
  if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
  if (isAdmin.error) throw new Error(`Couldn't verify admin role: ${isAdmin.error.message}`);
  if (viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  if (viewAs.data === true && isAdmin.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (canBiz.data === true || isAdmin.data === true) return userId;
  throw new Error("You don't have permission to manage operations for this business.");
}

async function requireOpsPermission(
  supabase: SupabaseClient<Database>,
  businessId: string,
  perms: string[],
  opts?: { branchId?: string | null; write?: boolean },
) {
  const isWrite = opts?.write !== false;
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
  const userId = userData.user?.id ?? "";
  const [canBiz, isAdmin, permOk, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    perms.length
      ? supabase.rpc("has_any_business_permission", {
          _business_id: businessId,
          _permissions: perms,
          ...(opts?.branchId ? { _branch_id: opts.branchId } : {}),
        })
      : Promise.resolve({ data: false, error: null }),
    isWrite
      ? supabase.rpc("view_as_active_for", { _business_id: businessId })
      : Promise.resolve({ data: false, error: null }),
  ]);
  if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
  if (isAdmin.error) throw new Error(`Couldn't verify admin role: ${isAdmin.error.message}`);
  if (permOk.error) throw new Error(`Couldn't verify permissions: ${permOk.error.message}`);
  if (isWrite && viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  if (isWrite && viewAs.data === true && isAdmin.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (canBiz.data === true || isAdmin.data === true || permOk.data === true) {
    return {
      userId,
      isManager: canBiz.data === true || isAdmin.data === true,
    };
  }
  throw new Error("You don't have permission to access this operations view.");
}

async function assertTenantRef(
  db: ReturnType<typeof asUntypedDb>,
  table: string,
  id: string | null | undefined,
  businessId: string,
  label: string,
  opts?: { activeOnly?: boolean; status?: string },
) {
  if (!id) return;
  let q = db.from<{ id: string }>(table).select("id").eq("id", id).eq("business_id", businessId);
  if (opts?.activeOnly) {
    q = q.is("deleted_at", null).is("archived_at", null);
  }
  if (opts?.status) {
    q = q.eq("status", opts.status);
  }
  const { data, error } = await q.maybeSingle();
  if (error) throw new Error(`Couldn't verify ${label}: ${error.message}`);
  if (!data) throw new Error(`${label} not found for this business.`);
}

async function assertOpsModuleEnabled(
  db: ReturnType<typeof asUntypedDb>,
  businessId: string,
  moduleKey: string,
): Promise<void> {
  const [globalRes, flagRes] = await Promise.all([
    db
      .from<{ enabled_globally: boolean }>("platform_ops_modules")
      .select("enabled_globally")
      .eq("module_key", moduleKey)
      .maybeSingle(),
    db
      .from<{ enabled: boolean }>("business_module_flags")
      .select("enabled")
      .eq("business_id", businessId)
      .eq("module_key", moduleKey)
      .maybeSingle(),
  ]);
  if (globalRes.error) {
    throw new Error(`Couldn't verify module availability: ${globalRes.error.message}`);
  }
  if (flagRes.error) {
    throw new Error(`Couldn't verify business module setting: ${flagRes.error.message}`);
  }
  if (globalRes.data && globalRes.data.enabled_globally === false) {
    throw new Error("This operations module is currently disabled by the platform administrator.");
  }
  if (flagRes.data && flagRes.data.enabled === false) {
    throw new Error("This operations module is currently turned off for this business.");
  }
}

function mapPosMethodToInvoiceMethod(
  method: "cash" | "upi" | "card" | "gateway" | "bank" | "wallet" | "credit" | string,
): "cash" | "upi" | "card" | "bank" | "cheque" | "online" | "other" {
  switch (method) {
    case "cash":
    case "upi":
    case "card":
    case "bank":
    case "cheque":
    case "online":
      return method;
    case "gateway":
      return "online";
    case "wallet":
    case "credit":
    default:
      return "other";
  }
}

function isUniqueViolation(err: { code?: string; message?: string } | null | undefined): boolean {
  return Boolean(err && (err.code === "23505" || /duplicate|unique/i.test(err.message ?? "")));
}

const OPS_WORKSPACE_PERMS = [
  "kitchen.manage",
  "bar.manage",
  "tables.manage",
  "orders.manage",
  "delivery.manage",
  "pos.operate",
  "bookings.view",
  "bookings.manage",
  "queue.manage",
  "finance.view",
  "finance.manage",
  "inventory.view",
  "inventory.manage",
  "housekeeping.manage",
  "service_jobs.manage",
  "rooms.manage",
  "projects.view",
  "projects.manage",
  "shoots.manage",
];

const INDUSTRY_RECORD_WRITE_PERMS = [
  "housekeeping.manage",
  "service_jobs.manage",
  "bookings.manage",
  "rooms.manage",
  "projects.manage",
  "shoots.manage",
  "inventory.manage",
  "orders.manage",
  "pos.operate",
];

export interface WaiterCallRow {
  id: string;
  order_id: string | null;
  table_id: string | null;
  table_label: string;
  kind: "waiter_assistance" | "bill_requested";
  detail: string;
  created_at: string;
}

export interface WaiterCallSourceTable {
  id: string;
  label: string;
  status: string;
  updated_at?: string | null;
}

export interface WaiterCallSourceOrder {
  id: string;
  table_id: string | null;
  table_label?: string | null;
  status: string;
  payment_status?: string | null;
  updated_at?: string | null;
  created_at: string;
}

export interface WaiterCallSourceEvent {
  id: string;
  order_id: string;
  detail?: string | null;
  created_at: string;
}

export interface WaiterAckSourceEvent {
  order_id: string;
  created_at: string;
}

function parseIsoMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Resolves live waiter & bill requests cleanly across `getOpsWorkspace` and `getStaffOpsPulse`.
 * Ignores calls linked to cancelled or settled (completed + paid / pre-completion) orders and
 * suppresses stale `bill_requested` flags once all table orders are settled unless re-requested later.
 */
export function resolveActiveWaiterCalls(input: {
  tables: WaiterCallSourceTable[];
  orders: WaiterCallSourceOrder[];
  callEvents: WaiterCallSourceEvent[];
  ackEvents: WaiterAckSourceEvent[];
}): WaiterCallRow[] {
  const ackedByOrder = new Map<string, number>();
  for (const ack of input.ackEvents) {
    const ts = parseIsoMs(ack.created_at);
    const prev = ackedByOrder.get(ack.order_id) ?? 0;
    if (ts > prev) ackedByOrder.set(ack.order_id, ts);
  }

  const orderById = new Map<string, WaiterCallSourceOrder>();
  const ordersByTable = new Map<string, WaiterCallSourceOrder[]>();
  for (const ord of input.orders) {
    orderById.set(ord.id, ord);
    if (ord.table_id) {
      const list = ordersByTable.get(ord.table_id) ?? [];
      list.push(ord);
      ordersByTable.set(ord.table_id, list);
    }
  }

  const waiterCalls: WaiterCallRow[] = [];
  const seenBillTables = new Set<string>();

  for (const tbl of input.tables) {
    if (tbl.status !== "bill_requested") continue;
    const tblOrders = ordersByTable.get(tbl.id) ?? [];
    const hasOpenOrUnpaid = tblOrders.some(
      (o) =>
        o.status !== "cancelled" &&
        (o.status !== "completed" || o.payment_status !== "paid"),
    );
    if (!hasOpenOrUnpaid && tblOrders.length > 0) {
      const latestOrderTs = Math.max(
        ...tblOrders.map((o) => parseIsoMs(o.updated_at ?? o.created_at)),
      );
      const tblUpdatedTs = parseIsoMs(tbl.updated_at);
      if (tblUpdatedTs <= latestOrderTs) continue;
    }

    seenBillTables.add(tbl.id);
    waiterCalls.push({
      id: `bill:${tbl.id}`,
      order_id: null,
      table_id: tbl.id,
      table_label: tbl.label,
      kind: "bill_requested",
      detail: `Table ${tbl.label} requested the bill`,
      created_at: tbl.updated_at ?? new Date().toISOString(),
    });
  }

  for (const ev of input.callEvents) {
    const evTs = parseIsoMs(ev.created_at);
    if ((ackedByOrder.get(ev.order_id) ?? 0) >= evTs) continue;
    const ord = orderById.get(ev.order_id);
    if (ord) {
      if (ord.status === "cancelled") continue;
      if (ord.status === "completed") {
        const ordSettledTs = parseIsoMs(ord.updated_at ?? ord.created_at);
        if (ord.payment_status === "paid" || evTs <= ordSettledTs) continue;
      }
      if (ord.table_id && seenBillTables.has(ord.table_id)) continue;
    }
    waiterCalls.push({
      id: ev.id,
      order_id: ev.order_id,
      table_id: ord?.table_id ?? null,
      table_label: ord?.table_label ?? "",
      kind: "waiter_assistance",
      detail: ev.detail || "Waiter assistance requested",
      created_at: ev.created_at,
    });
  }

  return waiterCalls;
}

async function acknowledgeWaiterCallsForTarget(
  db: ReturnType<typeof asUntypedDb>,
  opts: {
    businessId: string;
    userId: string;
    orderId?: string | null;
    tableId?: string | null;
    windowHours?: number;
    onlyIfPending?: boolean;
    detail?: string;
  },
): Promise<string[]> {
  const hours = opts.windowHours ?? 24;
  const sinceIso = new Date(Date.now() - hours * 3_600_000).toISOString();
  const ackSinceIso = new Date(Date.now() - Math.max(hours, 24) * 3_600_000).toISOString();

  const candidateIds = new Set<string>();
  if (opts.orderId) candidateIds.add(opts.orderId);

  if (opts.tableId) {
    const tableOrdersRes = await db
      .from<{ id: string }>("customer_orders")
      .select("id")
      .eq("business_id", opts.businessId)
      .eq("table_id", opts.tableId)
      .gte("created_at", sinceIso)
      .limit(200);
    if (tableOrdersRes.error) {
      throw new Error(
        `Couldn't check table orders for call acknowledgement: ${tableOrdersRes.error.message}`,
      );
    }
    for (const row of tableOrdersRes.data ?? []) {
      candidateIds.add(row.id);
    }
  }

  if (candidateIds.size === 0) return [];

  const idsToAck = new Set<string>();
  if (!opts.onlyIfPending && opts.orderId) {
    idsToAck.add(opts.orderId);
  }

  const allCandidateIds = [...candidateIds];
  const callEvents: { order_id: string; created_at: string }[] = [];
  const ackEvents: { order_id: string; created_at: string }[] = [];

  for (const chunk of chunkIds(allCandidateIds, 40)) {
    const [callsRes, acksRes] = await Promise.all([
      db
        .from<{ order_id: string; created_at: string }>("order_status_events")
        .select("order_id, created_at")
        .eq("business_id", opts.businessId)
        .eq("event_type", "waiter_assistance")
        .in("order_id", chunk)
        .gte("created_at", sinceIso),
      db
        .from<{ order_id: string; created_at: string }>("order_status_events")
        .select("order_id, created_at")
        .eq("business_id", opts.businessId)
        .eq("event_type", "waiter_call_ack")
        .in("order_id", chunk)
        .gte("created_at", ackSinceIso),
    ]);
    if (callsRes.error) {
      throw new Error(`Couldn't read waiter call events: ${callsRes.error.message}`);
    }
    if (acksRes.error) {
      throw new Error(`Couldn't read waiter call acknowledgements: ${acksRes.error.message}`);
    }
    callEvents.push(...(callsRes.data ?? []));
    ackEvents.push(...(acksRes.data ?? []));
  }

  const latestCallByOrder = new Map<string, number>();
  for (const ev of callEvents) {
    const ts = parseIsoMs(ev.created_at);
    if (ts > (latestCallByOrder.get(ev.order_id) ?? 0)) {
      latestCallByOrder.set(ev.order_id, ts);
    }
  }
  const latestAckByOrder = new Map<string, number>();
  for (const ack of ackEvents) {
    const ts = parseIsoMs(ack.created_at);
    if (ts > (latestAckByOrder.get(ack.order_id) ?? 0)) {
      latestAckByOrder.set(ack.order_id, ts);
    }
  }

  for (const [oid, callTs] of latestCallByOrder.entries()) {
    if (callTs > (latestAckByOrder.get(oid) ?? 0)) {
      idsToAck.add(oid);
    }
  }

  const ackList = [...idsToAck];
  if (ackList.length === 0) return [];

  const { error: insErr } = await db.from("order_status_events").insert(
    ackList.map((oid) => ({
      business_id: opts.businessId,
      order_id: oid,
      event_type: "waiter_call_ack",
      to_status: "acknowledged",
      detail: opts.detail || "Call acknowledged by staff",
      actor_id: opts.userId,
    })),
  );
  if (insErr) throw new Error(insErr.message);
  return ackList;
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

// ---------- Exported Row Interfaces ----------
export interface FloorRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  name: string;
  section_kind: string;
  sort_order: number;
  active: boolean;
}

export interface DiningTableRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  floor_id: string | null;
  label: string;
  token: string;
  section_name: string;
  shape: "square" | "round" | "rect" | "combined";
  capacity: number;
  pos_x: number;
  pos_y: number;
  status: TableStatus;
  current_guests: number;
  assigned_staff_id: string | null;
  service_charge_pct: number;
  merged_into_id: string | null;
  is_active: boolean;
  updated_at?: string | null;
}

export interface KitchenStationRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  name: string;
  station_kind: "kot" | "bot";
  target_prep_min: number;
  printer_name: string;
  active: boolean;
  sort_order: number;
}

export interface RichCatalogItemRow {
  id: string;
  business_id: string;
  category: string;
  subcategory: string;
  name: string;
  description: string;
  price: number;
  diet: string;
  image_url: string;
  spice_level: string;
  prep_time_min: number;
  menu_window: string;
  kot_station_id: string | null;
  tax_rate: number;
  hsn_sac: string;
  is_combo: boolean;
  sku: string;
  product_id: string | null;
  is_available: boolean;
  position: number;
}

export interface OpsOrderItem {
  id?: string;
  name: string;
  qty: number;
  price: number;
  taxRate?: number;
  customizations?: string;
  specialNote?: string;
  stationId?: string | null;
}

export interface OpsOrderRow {
  id: string;
  business_id: string;
  order_no: number;
  branch_id: string | null;
  table_id: string | null;
  session_id: string | null;
  table_label: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string;
  order_type: string;
  mode: string;
  items: OpsOrderItem[];
  subtotal: number;
  discount: number;
  service_charge: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax_total: number;
  grand_total: number;
  status: string;
  payment_status: "unpaid" | "partial" | "paid" | "refunded" | "voided";
  invoice_id: string | null;
  inventory_deducted_at: string | null;
  loyalty_awarded_at: string | null;
  note: string;
  created_at: string;
  updated_at?: string | null;
}

export interface KotTicketItemRow {
  id: string;
  ticket_id: string;
  item_name: string;
  qty: number;
  customizations: string;
  special_note: string;
  status: "new" | "preparing" | "ready" | "served" | "rejected" | "cancelled";
  reject_reason: string;
  completed_at: string | null;
}

export interface KotTicketRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  order_id: string;
  station_id: string | null;
  station_name: string;
  ticket_kind: "kot" | "bot";
  ticket_no: string;
  table_label: string;
  order_type: string;
  waiter_name: string;
  priority: "normal" | "rush" | "vip";
  is_modification: boolean;
  is_cancellation: boolean;
  status: TicketStatus;
  target_prep_min: number;
  reprint_count: number;
  note: string;
  accepted_at: string | null;
  ready_at: string | null;
  served_at: string | null;
  created_at: string;
  items: KotTicketItemRow[];
}

export interface ReservationRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  table_id: string | null;
  customer_name: string;
  customer_phone: string;
  reservation_date: string;
  reservation_time: string;
  party_size: number;
  special_request: string;
  deposit_amount: number;
  status: string;
}

export interface WaitlistRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  queue_no: number;
  customer_name: string;
  customer_phone: string;
  party_size: number;
  estimated_wait_min: number;
  assigned_table_id: string | null;
  status: string;
  joined_at: string;
}

export interface PosPaymentRow {
  id: string;
  order_id: string;
  method: string;
  amount: number;
  reference_no: string;
  status: string;
  reason: string;
  created_at: string;
}

export interface CashShiftRow {
  id: string;
  terminal_id: string | null;
  opening_cash: number;
  expected_cash: number;
  counted_cash: number | null;
  variance: number | null;
  status: "open" | "closed";
  note: string;
  opened_at: string;
  closed_at: string | null;
}

export interface TaxConfigRow {
  business_id: string;
  legal_name: string;
  gstin: string;
  state_code: string;
  default_tax_rate: number;
  prices_include_tax: boolean;
  interstate_mode: boolean;
  service_charge_enabled: boolean;
  service_charge_pct: number;
  invoice_prefix: string;
  e_invoice_provider: string;
}

export interface HardwarePrinterRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  name: string;
  role: "receipt" | "kitchen" | "bar" | "invoice_a4" | "label";
  paper_width: "58mm" | "80mm" | "A4";
  connection_mode: "browser_print" | "local_bridge" | "network_escpos";
  endpoint: string;
  station_id: string | null;
  active: boolean;
  last_test_at: string | null;
}

export interface RecipeRow {
  id: string;
  catalog_item_id: string;
  yield_qty: number;
  wastage_pct: number;
  estimated_cost: number;
  notes: string;
  ingredients: {
    id: string;
    product_id: string;
    qty_per_serving: number;
    unit: string;
    cost_per_unit: number;
  }[];
}

export interface IndustryRecordRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  industry_key: IndustryKey;
  record_type: string;
  title: string;
  customer_id: string | null;
  staff_id: string | null;
  status: string;
  amount: number;
  due_date: string | null;
  meta: Record<string, JsonValue>;
  created_at: string;
}

// ---------- Workspace Loader ----------
export const getOpsWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, OPS_WORKSPACE_PERMS, { write: false });
    const db = await dbAdmin();

    const [
      floorsRes,
      tablesRes,
      stationsRes,
      menuRes,
      ordersRes,
      ticketsRes,
      ticketItemsRes,
      resRes,
      waitRes,
      payRes,
      shiftRes,
      taxRes,
      printerRes,
      recipeRes,
      recipeIngRes,
      branchesRes,
      staffRes,
      custRes,
      prodRes,
      indRows,
      flagRes,
      globalModRes,
      callEventsRes,
      ackEventsRes,
    ] = await Promise.all([
      db
        .from<FloorRow>("restaurant_floors")
        .select("*")
        .eq("business_id", data.businessId)
        .order("sort_order"),
      db
        .from<DiningTableRow>("dining_tables")
        .select("*")
        .eq("business_id", data.businessId)
        .order("label"),
      db
        .from<KitchenStationRow>("kitchen_stations")
        .select("*")
        .eq("business_id", data.businessId)
        .order("sort_order"),
      db
        .from<RichCatalogItemRow>("catalog_items")
        .select("*")
        .eq("business_id", data.businessId)
        .order("position"),
      db
        .from<OpsOrderRow>("customer_orders")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(200),
      db
        .from<Omit<KotTicketRow, "items">>("kot_tickets")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(150),
      db
        .from<KotTicketItemRow>("kot_ticket_items")
        .select("*")
        .eq("business_id", data.businessId)
        .limit(800),
      db
        .from<ReservationRow>("restaurant_reservations")
        .select("*")
        .eq("business_id", data.businessId)
        .order("reservation_date", { ascending: false })
        .limit(100),
      db
        .from<WaitlistRow>("restaurant_waitlists")
        .select("*")
        .eq("business_id", data.businessId)
        .order("joined_at", { ascending: false })
        .limit(80),
      db
        .from<PosPaymentRow>("pos_payments")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(250),
      db
        .from<CashShiftRow>("cash_drawer_shifts")
        .select("*")
        .eq("business_id", data.businessId)
        .order("opened_at", { ascending: false })
        .limit(20),
      db
        .from<TaxConfigRow>("tax_configurations")
        .select("*")
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<HardwarePrinterRow>("hardware_printers")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at"),
      db
        .from<Omit<RecipeRow, "ingredients">>("recipes")
        .select("*")
        .eq("business_id", data.businessId),
      db
        .from<{
          id: string;
          recipe_id: string;
          product_id: string;
          qty_per_serving: number;
          unit: string;
          cost_per_unit: number;
        }>("recipe_ingredients")
        .select("*")
        .eq("business_id", data.businessId),
      db
        .from<{ id: string; name: string }>("branches")
        .select("id, name")
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("position"),
      db
        .from<{
          id: string;
          full_name: string;
          display_name?: string | null;
          branch_id: string | null;
          business_roles?: { name?: string | null } | { name?: string | null }[] | null;
        }>("staff_members")
        .select("id, full_name, display_name, branch_id, business_roles(name)")
        .eq("business_id", data.businessId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("full_name"),
      db
        .from<{ id: string; name: string; phone: string | null }>("customers")
        .select("id, name, phone")
        .eq("business_id", data.businessId)
        .order("name")
        .limit(250),
      db
        .from<{ id: string; name: string; unit: string; cost: number; stock_qty: number }>(
          "products",
        )
        .select("id, name, unit, cost, stock_qty")
        .eq("business_id", data.businessId)
        .order("name")
        .limit(400),
      readAllPages<IndustryRecordRow>((from, to) =>
        db
          .from<IndustryRecordRow>("industry_module_records")
          .select("*")
          .eq("business_id", data.businessId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
      db
        .from<{ module_key: string; enabled: boolean }>("business_module_flags")
        .select("module_key, enabled")
        .eq("business_id", data.businessId),
      db
        .from<{ module_key: string; label: string; enabled_globally: boolean; min_plan: string }>(
          "platform_ops_modules",
        )
        .select("module_key, label, enabled_globally, min_plan"),
      db
        .from<{
          id: string;
          order_id: string;
          event_type: string;
          detail: string;
          created_at: string;
        }>("order_status_events")
        .select("id, order_id, event_type, detail, created_at")
        .eq("business_id", data.businessId)
        .eq("event_type", "waiter_assistance")
        .gte("created_at", new Date(Date.now() - 6 * 3_600_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(50),
      db
        .from<{ order_id: string; created_at: string }>("order_status_events")
        .select("order_id, created_at")
        .eq("business_id", data.businessId)
        .eq("event_type", "waiter_call_ack")
        .gte("created_at", new Date(Date.now() - 24 * 3_600_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(150),
    ]);

    const workspaceResults: [string, { error: { message: string } | null }][] = [
      ["floors", floorsRes],
      ["tables", tablesRes],
      ["stations", stationsRes],
      ["menu", menuRes],
      ["orders", ordersRes],
      ["KOT tickets", ticketsRes],
      ["KOT ticket items", ticketItemsRes],
      ["reservations", resRes],
      ["waitlist", waitRes],
      ["payments", payRes],
      ["cash shifts", shiftRes],
      ["tax configuration", taxRes],
      ["printers", printerRes],
      ["recipes", recipeRes],
      ["recipe ingredients", recipeIngRes],
      ["branches", branchesRes],
      ["staff", staffRes],
      ["customers", custRes],
      ["products", prodRes],
      ["module flags", flagRes],
      ["global modules", globalModRes],
      ["waiter call events", callEventsRes],
      ["waiter call acknowledgements", ackEventsRes],
    ];
    for (const [label, res] of workspaceResults) {
      if (res.error) throw new Error(`Couldn't load ${label}: ${res.error.message}`);
    }

    const waiterCalls = resolveActiveWaiterCalls({
      tables: tablesRes.data ?? [],
      orders: ordersRes.data ?? [],
      callEvents: callEventsRes.data ?? [],
      ackEvents: ackEventsRes.data ?? [],
    });

    const itemsByTicket = new Map<string, KotTicketItemRow[]>();
    for (const item of ticketItemsRes.data ?? []) {
      const list = itemsByTicket.get(item.ticket_id) ?? [];
      list.push(item);
      itemsByTicket.set(item.ticket_id, list);
    }
    const tickets: KotTicketRow[] = (ticketsRes.data ?? []).map((t) => ({
      ...t,
      items: itemsByTicket.get(t.id) ?? [],
    }));

    const ingByRecipe = new Map<string, RecipeRow["ingredients"]>();
    for (const ing of recipeIngRes.data ?? []) {
      const list = ingByRecipe.get(ing.recipe_id) ?? [];
      list.push(ing);
      ingByRecipe.set(ing.recipe_id, list);
    }
    const recipes: RecipeRow[] = (recipeRes.data ?? []).map((r) => ({
      ...r,
      ingredients: ingByRecipe.get(r.id) ?? [],
    }));

    const orders = (ordersRes.data ?? []).map((o) => ({
      ...o,
      subtotal: Number(o.subtotal ?? 0),
      discount: Number(o.discount ?? 0),
      service_charge: Number(o.service_charge ?? 0),
      cgst: Number(o.cgst ?? 0),
      sgst: Number(o.sgst ?? 0),
      igst: Number(o.igst ?? 0),
      tax_total: Number(o.tax_total ?? 0),
      grand_total: Number(o.grand_total || o.subtotal || 0),
    }));

    const completed = orders.filter((o) => o.status !== "cancelled");
    const totalSales = completed.reduce((s, o) => s + o.grand_total, 0);
    const avgOrderValue =
      completed.length > 0 ? Math.round((totalSales / completed.length) * 100) / 100 : 0;
    const readyTimes = tickets
      .filter((t) => t.ready_at)
      .map((t) => (new Date(t.ready_at!).getTime() - new Date(t.created_at).getTime()) / 60_000)
      .filter((m) => m >= 0 && m < 300);
    const avgPrepMin =
      readyTimes.length > 0
        ? Math.round((readyTimes.reduce((a, b) => a + b, 0) / readyTimes.length) * 10) / 10
        : 0;

    const paymentByMethod = new Map<string, number>();
    for (const p of payRes.data ?? []) {
      if (p.status !== "verified") continue;
      paymentByMethod.set(p.method, (paymentByMethod.get(p.method) ?? 0) + Number(p.amount));
    }

    const itemCounts = new Map<string, { qty: number; revenue: number }>();
    for (const o of completed) {
      for (const it of o.items ?? []) {
        const cur = itemCounts.get(it.name) ?? { qty: 0, revenue: 0 };
        itemCounts.set(it.name, {
          qty: cur.qty + Number(it.qty ?? 0),
          revenue: cur.revenue + Number(it.qty ?? 0) * Number(it.price ?? 0),
        });
      }
    }
    const popularItems = [...itemCounts.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 8);

    return {
      floors: floorsRes.data ?? [],
      tables: tablesRes.data ?? [],
      stations: stationsRes.data ?? [],
      menu: (menuRes.data ?? []).map((m) => ({
        ...m,
        price: Number(m.price ?? 0),
        tax_rate: Number(m.tax_rate ?? 5),
      })),
      orders,
      tickets,
      reservations: resRes.data ?? [],
      waitlist: waitRes.data ?? [],
      payments: payRes.data ?? [],
      cashShifts: shiftRes.data ?? [],
      taxConfig: taxRes.data ?? {
        business_id: data.businessId,
        legal_name: "",
        gstin: "",
        state_code: "",
        default_tax_rate: 5,
        prices_include_tax: false,
        interstate_mode: false,
        service_charge_enabled: false,
        service_charge_pct: 0,
        invoice_prefix: "INV",
        e_invoice_provider: "none",
      },
      printers: printerRes.data ?? [],
      recipes,
      branches: branchesRes.data ?? [],
      staff: (staffRes.data ?? []).map((s) => {
        const br = Array.isArray(s.business_roles) ? s.business_roles[0] : s.business_roles;
        const displayName = (s.display_name ?? "").trim();
        return {
          id: s.id,
          full_name: displayName || s.full_name,
          branch_id: s.branch_id ?? null,
          role_name: (br?.name ?? "").trim(),
        };
      }),
      customers: custRes.data ?? [],
      products: (prodRes.data ?? []).map((p) => ({
        ...p,
        cost: Number(p.cost ?? 0),
        stock_qty: Number(p.stock_qty ?? 0),
      })),
      industryRecords: indRows,
      moduleFlags: flagRes.data ?? [],
      globalModules: globalModRes.data ?? [],
      waiterCalls,
      analytics: {
        totalSales: Math.round(totalSales * 100) / 100,
        orderCount: completed.length,
        cancelledCount: orders.filter((o) => o.status === "cancelled").length,
        avgOrderValue,
        occupiedTables: (tablesRes.data ?? []).filter((t) =>
          [
            "occupied",
            "order_placed",
            "preparing",
            "ready_to_serve",
            "bill_requested",
            "payment_pending",
          ].includes(t.status),
        ).length,
        totalTables: (tablesRes.data ?? []).length,
        avgPrepMin,
        activeKotCount: tickets.filter(
          (t) => t.ticket_kind === "kot" && !["served", "cancelled"].includes(t.status),
        ).length,
        activeBotCount: tickets.filter(
          (t) => t.ticket_kind === "bot" && !["served", "cancelled"].includes(t.status),
        ).length,
        paymentBreakdown: [...paymentByMethod.entries()].map(([method, amount]) => ({
          method,
          amount: Math.round(amount * 100) / 100,
        })),
        popularItems,
      },
    };
  });

// ---------- Floors & Tables ----------
export const saveFloor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid.nullable().default(null),
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        name: z.string().trim().min(1).max(80),
        sectionKind: z
          .enum(["indoor", "outdoor", "rooftop", "family", "private", "bar", "takeaway", "custom"])
          .default("indoor"),
        active: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(data.businessId, "food_tables");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");
    await assertTenantRef(db, "branches", data.branchId, data.businessId, "Branch", { activeOnly: true });
    const payload: Record<string, unknown> = {
      business_id: data.businessId,
      branch_id: data.branchId,
      name: data.name,
      section_kind: data.sectionKind,
    };
    if (data.active !== undefined) payload["active"] = data.active;
    const res = data.id
      ? await db
          .from<FloorRow>("restaurant_floors")
          .update(payload)
          .eq("id", data.id)
          .eq("business_id", data.businessId)
          .select("*")
          .single()
      : await db
          .from<FloorRow>("restaurant_floors")
          .insert(payload)
          .select("*")
          .single();
    if (res.error || !res.data) throw new Error(res.error?.message ?? "Failed to save floor.");
    return res.data;
  });

export const deleteFloor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, floorId: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(data.businessId, "food_tables");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");
    const linked = await db
      .from<{ id: string }>("dining_tables")
      .select("id")
      .eq("business_id", data.businessId)
      .eq("floor_id", data.floorId);
    if (linked.error) throw new Error(`Couldn't check tables on this floor: ${linked.error.message}`);
    const unlinkedTables = (linked.data ?? []).length;
    if (unlinkedTables > 0) {
      const { error: unlinkErr } = await db
        .from("dining_tables")
        .update({ floor_id: null, updated_at: new Date().toISOString() })
        .eq("business_id", data.businessId)
        .eq("floor_id", data.floorId);
      if (unlinkErr) throw new Error(`Couldn't unlink tables from floor: ${unlinkErr.message}`);
    }
    const { error } = await db
      .from("restaurant_floors")
      .delete()
      .eq("id", data.floorId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true, unlinkedTables };
  });

export const saveDiningTable = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid.nullable().default(null),
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        floorId: uuid.nullable().default(null),
        label: z.string().trim().min(1).max(40),
        sectionName: z.string().trim().max(40).default("Main"),
        shape: z.enum(["square", "round", "rect", "combined"]).default("square"),
        capacity: z.number().int().min(1).max(40).default(4),
        posX: z.number().int().min(0).max(2000).default(0),
        posY: z.number().int().min(0).max(2000).default(0),
        assignedStaffId: uuid.nullable().default(null),
        serviceChargePct: z.number().min(0).max(25).default(0),
        isActive: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(data.businessId, "food_tables");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");
    await Promise.all([
      assertTenantRef(db, "branches", data.branchId, data.businessId, "Branch", { activeOnly: true }),
      assertTenantRef(db, "restaurant_floors", data.floorId, data.businessId, "Floor"),
      assertTenantRef(db, "staff_members", data.assignedStaffId, data.businessId, "Staff member", { activeOnly: true }),
    ]);
    const payload: Record<string, unknown> = {
      business_id: data.businessId,
      branch_id: data.branchId,
      floor_id: data.floorId,
      label: data.label,
      section_name: data.sectionName,
      shape: data.shape,
      capacity: data.capacity,
      pos_x: data.posX,
      pos_y: data.posY,
      assigned_staff_id: data.assignedStaffId,
      service_charge_pct: data.serviceChargePct,
      updated_at: new Date().toISOString(),
    };
    if (data.isActive !== undefined) payload["is_active"] = data.isActive;
    const res = data.id
      ? await db
          .from<DiningTableRow>("dining_tables")
          .update(payload)
          .eq("id", data.id)
          .eq("business_id", data.businessId)
          .select("*")
          .single()
      : await db.from<DiningTableRow>("dining_tables").insert(payload).select("*").single();
    if (res.error || !res.data) {
      if ((res.error as { code?: string } | null)?.code === "23505" || /duplicate key|unique constraint/i.test(res.error?.message ?? "")) {
        throw new Error(`A table named "${data.label}" already exists. Choose a different label.`);
      }
      throw new Error(res.error?.message ?? "Failed to save table.");
    }
    return res.data;
  });

export const deleteDiningTable = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, tableId: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(data.businessId, "food_tables");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");
    const activeOrders = await db
      .from<{ id: string; order_no: number; status: string }>("customer_orders")
      .select("id, order_no, status")
      .eq("business_id", data.businessId)
      .eq("table_id", data.tableId)
      .not("status", "in", '("completed","cancelled")')
      .limit(5);
    if (activeOrders.error) {
      throw new Error(`Couldn't check active orders for this table: ${activeOrders.error.message}`);
    }
    if ((activeOrders.data ?? []).length > 0) {
      const nos = (activeOrders.data ?? []).map((o) => `#${o.order_no}`).join(", ");
      throw new Error(
        `This table has active order(s) (${nos}). Complete or cancel them first, or mark the table Inactive / Out of Service.`,
      );
    }
    // Unlink references cleanly while preserving completed/cancelled order history
    const [resvUnlink, mergeUnlink] = await Promise.all([
      db
        .from("restaurant_reservations")
        .update({ table_id: null, updated_at: new Date().toISOString() })
        .eq("business_id", data.businessId)
        .eq("table_id", data.tableId),
      db
        .from("dining_tables")
        .update({ merged_into_id: null, updated_at: new Date().toISOString() })
        .eq("business_id", data.businessId)
        .eq("merged_into_id", data.tableId),
    ]);
    if (resvUnlink.error) throw new Error(`Couldn't unlink reservations: ${resvUnlink.error.message}`);
    if (mergeUnlink.error) throw new Error(`Couldn't unlink merged tables: ${mergeUnlink.error.message}`);
    const { error } = await db
      .from("dining_tables")
      .delete()
      .eq("id", data.tableId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateTableStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        tableId: uuid,
        status: z.enum([
          "available",
          "reserved",
          "occupied",
          "order_placed",
          "preparing",
          "ready_to_serve",
          "bill_requested",
          "payment_pending",
          "paid",
          "cleaning",
          "out_of_service",
        ]),
        currentGuests: z.number().int().min(0).max(100).optional(),
        mergedIntoId: uuid.nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
      "pos.operate",
      "orders.manage",
    ]);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");
    const patch: Record<string, unknown> = {
      status: data.status,
      updated_at: new Date().toISOString(),
    };
    if (data.currentGuests !== undefined) patch["current_guests"] = data.currentGuests;
    if (data.status === "available") {
      patch["current_guests"] = 0;
      patch["merged_into_id"] = null;
    }
    if (data.mergedIntoId !== undefined) patch["merged_into_id"] = data.mergedIntoId;
    const { error } = await db
      .from("dining_tables")
      .update(patch)
      .eq("id", data.tableId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    if (["available", "paid", "cleaning"].includes(data.status)) {
      await acknowledgeWaiterCallsForTarget(db, {
        businessId: data.businessId,
        userId,
        orderId: null,
        tableId: data.tableId,
        windowHours: 12,
        onlyIfPending: true,
        detail: `Table marked ${data.status} — call auto-resolved`,
      });
    }
    return { ok: true };
  });

export const openTableSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        tableId: uuid,
        guestCount: z.number().int().min(1).max(100).default(2),
        customerId: uuid.nullable().default(null),
        customerName: z.string().trim().max(100).default(""),
        waiterId: uuid.nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "pos.operate",
      "bookings.manage",
    ]);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");
    await Promise.all([
      assertTenantRef(db, "dining_tables", data.tableId, data.businessId, "Table"),
      assertTenantRef(db, "customers", data.customerId, data.businessId, "Customer"),
      assertTenantRef(db, "staff_members", data.waiterId, data.businessId, "Waiter", { activeOnly: true }),
    ]);
    const { data: session, error } = await db
      .from<{ id: string }>("table_sessions")
      .insert({
        business_id: data.businessId,
        table_id: data.tableId,
        guest_count: data.guestCount,
        customer_id: data.customerId,
        customer_name: data.customerName,
        waiter_id: data.waiterId,
        status: "open",
      })
      .select("id")
      .single();
    if (error || !session) throw new Error(error?.message ?? "Failed to open table session.");
    const { error: tblErr } = await db
      .from("dining_tables")
      .update({
        status: "occupied",
        current_guests: data.guestCount,
        assigned_staff_id: data.waiterId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.tableId)
      .eq("business_id", data.businessId);
    if (tblErr) throw new Error(`Session opened, but updating table failed: ${tblErr.message}`);
    return { sessionId: session.id };
  });

export const transferTableOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, orderId: uuid, toTableId: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
    ]);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");
    const [tblRes, ordRes] = await Promise.all([
      db
        .from<DiningTableRow>("dining_tables")
        .select("id, label")
        .eq("id", data.toTableId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<OpsOrderRow>("customer_orders")
        .select("id, table_id, table_label")
        .eq("id", data.orderId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
    ]);
    if (tblRes.error) throw new Error(`Couldn't load destination table: ${tblRes.error.message}`);
    if (ordRes.error) throw new Error(`Couldn't load order: ${ordRes.error.message}`);
    if (!tblRes.data || !ordRes.data) throw new Error("Table or order not found.");
    const ordUpd = await db
      .from("customer_orders")
      .update({ table_id: tblRes.data.id, table_label: tblRes.data.label })
      .eq("id", ordRes.data.id)
      .eq("business_id", data.businessId);
    if (ordUpd.error) throw new Error(`Couldn't transfer order: ${ordUpd.error.message}`);
    const ktUpd = await db
      .from("kot_tickets")
      .update({ table_label: tblRes.data.label })
      .eq("order_id", ordRes.data.id)
      .eq("business_id", data.businessId);
    if (ktUpd.error) throw new Error(`Couldn't update KOT table labels: ${ktUpd.error.message}`);
    const toTblUpd = await db
      .from("dining_tables")
      .update({ status: "order_placed" })
      .eq("id", tblRes.data.id)
      .eq("business_id", data.businessId);
    if (toTblUpd.error) throw new Error(`Couldn't update destination table: ${toTblUpd.error.message}`);
    if (ordRes.data.table_id && ordRes.data.table_id !== tblRes.data.id) {
      const fromTblUpd = await db
        .from("dining_tables")
        .update({ status: "available" })
        .eq("id", ordRes.data.table_id)
        .eq("business_id", data.businessId);
      if (fromTblUpd.error) throw new Error(`Couldn't release previous table: ${fromTblUpd.error.message}`);
    }
    const evRes = await db.from("order_status_events").insert({
      business_id: data.businessId,
      order_id: ordRes.data.id,
      event_type: "table_transferred",
      from_status: ordRes.data.table_label,
      to_status: tblRes.data.label,
      detail: `Transferred to table ${tblRes.data.label}`,
      actor_id: userId,
    });
    if (evRes.error) console.error("table transfer event log failed", evRes.error.message);
    return { ok: true };
  });

// ---------- Kitchen & Bar Stations + Menu ----------
export const saveKitchenStation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid.nullable().default(null),
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        name: z.string().trim().min(1).max(60),
        stationKind: z.enum(["kot", "bot"]).default("kot"),
        targetPrepMin: z.number().int().min(1).max(180).default(15),
        printerName: z.string().trim().max(80).default(""),
        active: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(
      data.businessId,
      data.stationKind === "bot" ? "food_bot" : "food_kot",
    );
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "kot_bot");
    await assertTenantRef(db, "branches", data.branchId, data.businessId, "Branch", { activeOnly: true });
    const payload: Record<string, unknown> = {
      business_id: data.businessId,
      branch_id: data.branchId,
      name: data.name,
      station_kind: data.stationKind,
      target_prep_min: data.targetPrepMin,
      printer_name: data.printerName,
    };
    if (data.active !== undefined) payload["active"] = data.active;
    const res = data.id
      ? await db
          .from<KitchenStationRow>("kitchen_stations")
          .update(payload)
          .eq("id", data.id)
          .eq("business_id", data.businessId)
          .select("*")
          .single()
      : await db
          .from<KitchenStationRow>("kitchen_stations")
          .insert(payload)
          .select("*")
          .single();
    if (res.error || !res.data) throw new Error(res.error?.message ?? "Failed to save station.");
    return res.data;
  });

export const deleteKitchenStation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, stationId: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "kot_bot");
    const linked = await db
      .from<{ id: string }>("catalog_items")
      .select("id")
      .eq("business_id", data.businessId)
      .eq("kot_station_id", data.stationId);
    if (linked.error) throw new Error(`Couldn't check items on this station: ${linked.error.message}`);
    const unlinkedItems = (linked.data ?? []).length;
    if (unlinkedItems > 0) {
      const { error: unlinkErr } = await db
        .from("catalog_items")
        .update({ kot_station_id: null, updated_at: new Date().toISOString() })
        .eq("business_id", data.businessId)
        .eq("kot_station_id", data.stationId);
      if (unlinkErr) throw new Error(`Couldn't unlink menu items: ${unlinkErr.message}`);
    }
    const { error } = await db
      .from("kitchen_stations")
      .delete()
      .eq("id", data.stationId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true, unlinkedItems };
  });

export const updateMenuItemMeta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        itemId: uuid,
        kotStationId: uuid.nullable().default(null),
        productId: uuid.nullable().default(null),
        price: z.number().min(0).max(10_000_000).optional(),
        taxRate: z.number().min(0).max(40).default(5),
        hsnSac: z.string().trim().max(20).default(""),
        spiceLevel: z.enum(["none", "mild", "medium", "hot", "extra_hot"]).default("none"),
        prepTimeMin: z.number().int().min(1).max(180).default(15),
        menuWindow: z
          .enum(["all_day", "breakfast", "lunch", "dinner", "happy_hour"])
          .default("all_day"),
        imageUrl: z.string().trim().max(500).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    await Promise.all([
      assertTenantRef(db, "kitchen_stations", data.kotStationId, data.businessId, "Kitchen station"),
      assertTenantRef(db, "products", data.productId, data.businessId, "Product"),
    ]);
    const patch: Record<string, unknown> = {
      kot_station_id: data.kotStationId,
      product_id: data.productId,
      tax_rate: data.taxRate,
      hsn_sac: data.hsnSac,
      spice_level: data.spiceLevel,
      prep_time_min: data.prepTimeMin,
      menu_window: data.menuWindow,
      image_url: data.imageUrl,
      updated_at: new Date().toISOString(),
    };
    if (data.price !== undefined) {
      patch["price"] = Math.round(data.price * 100) / 100;
    }
    const { error } = await db
      .from("catalog_items")
      .update(patch)
      .eq("id", data.itemId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- POS Orders, Automatic KOT/BOT Split & Modifications ----------
export const createPosOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        tableId: uuid.nullable().default(null),
        customerId: uuid.nullable().default(null),
        customerName: z.string().trim().max(100).default("Walk-in"),
        customerPhone: z.string().trim().max(20).default(""),
        assignedStaffId: uuid.nullable().default(null),
        orderType: z
          .enum(["dine_in", "takeaway", "pickup", "delivery", "online", "room_service", "counter"])
          .default("dine_in"),
        items: z
          .array(
            z.object({
              id: uuid,
              qty: z.number().int().min(1).max(50),
              customizations: z.string().max(180).default(""),
              specialNote: z.string().max(180).default(""),
            }),
          )
          .min(1)
          .max(40),
        discount: z.number().min(0).max(1_000_000).default(0),
        note: z.string().trim().max(300).default(""),
        priority: z.enum(["normal", "rush", "vip"]).default("normal"),
        idempotencyKey: z.string().trim().min(6).max(120),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "pos.operate",
      "tables.manage",
      "orders.manage",
      "finance.manage",
      "bookings.manage",
    ]);
    await assertBusinessCapability(data.businessId, "pos_billing");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");

    const posItemsSig = normalizeOrderItemsSignature(data.items);
    const posContentHash = crypto
      .createHash("sha256")
      .update(
        `${data.businessId}|${data.tableId ?? "counter"}|${data.customerId ?? data.customerName}|${buildOrderContentKey({ mode: data.orderType, itemsSignature: posItemsSig, note: data.note })}`,
      )
      .digest("hex")
      .slice(0, 32);

    return withOrderSubmissionLock(
      {
        scope: "pos",
        businessId: data.businessId,
        idempotencyKey: data.idempotencyKey,
        payloadLockKey: posContentHash,
      },
      async () => {
        // Idempotency guard: duplicate POS taps never create duplicate orders or KOTs
        const existingOrder = await db
          .from<{ id: string; order_no: number }>("customer_orders")
          .select("id, order_no")
          .eq("business_id", data.businessId)
          .eq("idempotency_key", data.idempotencyKey)
          .maybeSingle();
        if (existingOrder.error) {
          throw new Error(`Couldn't check existing order: ${existingOrder.error.message}`);
        }
        if (existingOrder.data) {
          return {
            orderId: existingOrder.data.id,
            orderNo: existingOrder.data.order_no,
            duplicate: true,
          };
        }

        const isNamedOrTableOrder = Boolean(
          data.tableId ||
            data.customerId ||
            (data.customerName.trim() && data.customerName.trim().toLowerCase() !== "walk-in"),
        );
        const cleanPosPhone = normalizeOrderPhone(data.customerPhone);
        const posActorKeys = [
          data.customerId ? `cust:${data.customerId}` : "",
          cleanPosPhone ? `p:${cleanPosPhone}` : "",
        ].filter(Boolean);

        await assertCustomerOrderIntervalGap({
          scope: "pos",
          businessId: data.businessId,
          items: data.items,
          mode: data.orderType,
          note: data.note,
          tableId: data.tableId,
          phone: cleanPosPhone,
          actorKeys: posActorKeys,
          minActorIntervalSec: data.tableId
            ? ORDER_POS_TABLE_INTERVAL_SEC
            : isNamedOrTableOrder
              ? ORDER_POS_TABLE_INTERVAL_SEC
              : ORDER_POS_WALKIN_INTERVAL_SEC,
          sameOrderIntervalSec: isNamedOrTableOrder
            ? ORDER_POS_IDENTICAL_INTERVAL_SEC
            : ORDER_POS_WALKIN_INTERVAL_SEC * 3,
        });

    await Promise.all([
      assertTenantRef(db, "branches", data.branchId, data.businessId, "Branch", { activeOnly: true }),
      assertTenantRef(db, "customers", data.customerId, data.businessId, "Customer"),
    ]);

    const [bizRes, catalogRes, stationsRes, taxRes, tableRes, staffRes, maxOrderRes] = await Promise.all([
      db
        .from<{ business_type: string | null; industry_category: string | null }>("businesses")
        .select("business_type, industry_category")
        .eq("id", data.businessId)
        .maybeSingle(),
      db.from<RichCatalogItemRow>("catalog_items").select("*").eq("business_id", data.businessId),
      db.from<KitchenStationRow>("kitchen_stations").select("*").eq("business_id", data.businessId),
      db
        .from<TaxConfigRow>("tax_configurations")
        .select("*")
        .eq("business_id", data.businessId)
        .maybeSingle(),
      data.tableId
        ? db
            .from<DiningTableRow>("dining_tables")
            .select("id, label, service_charge_pct")
            .eq("id", data.tableId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      data.assignedStaffId
        ? db
            .from<{ id: string; full_name: string }>("staff_members")
            .select("id, full_name")
            .eq("id", data.assignedStaffId)
            .eq("business_id", data.businessId)
            .is("deleted_at", null)
            .is("archived_at", null)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      db
        .from<{ order_no: number }>("customer_orders")
        .select("order_no")
        .eq("business_id", data.businessId)
        .order("order_no", { ascending: false })
        .limit(1),
    ]);
    if (bizRes.error) throw new Error(`Couldn't load business profile: ${bizRes.error.message}`);
    if (catalogRes.error) throw new Error(`Couldn't load catalogue items: ${catalogRes.error.message}`);
    if (stationsRes.error) throw new Error(`Couldn't load preparation stations: ${stationsRes.error.message}`);
    if (taxRes.error) throw new Error(`Couldn't load tax settings: ${taxRes.error.message}`);
    if (tableRes.error) throw new Error(`Couldn't verify table: ${tableRes.error.message}`);
    if (staffRes.error) throw new Error(`Couldn't verify staff member: ${staffRes.error.message}`);
    if (maxOrderRes.error) throw new Error(`Couldn't assign order number: ${maxOrderRes.error.message}`);
    if (data.tableId && !tableRes.data) throw new Error("Selected table not found for this business.");
    if (data.assignedStaffId && !staffRes.data) throw new Error("Assigned staff member not found for this business.");

    const catalogById = new Map((catalogRes.data ?? []).map((c) => [c.id, c]));
    const stationById = new Map((stationsRes.data ?? []).map((s) => [s.id, s]));
    const resolvedItems: OpsOrderItem[] = [];
    const routable = [];

    const stationCtx = {
      businessType: bizRes.data?.business_type ?? null,
      industryCategory: bizRes.data?.industry_category ?? null,
    };

    for (const reqItem of data.items) {
      const cat = catalogById.get(reqItem.id);
      if (!cat) throw new Error("One of the selected items no longer exists.");
      if (cat.is_available === false) {
        throw new Error(`"${cat.name}" is currently sold out or unavailable.`);
      }
      const station = cat.kot_station_id ? stationById.get(cat.kot_station_id) : undefined;
      const stationKind = (station?.station_kind ?? "kot") as "kot" | "bot";
      resolvedItems.push({
        id: cat.id,
        name: cat.name,
        qty: reqItem.qty,
        price: Number(cat.price),
        taxRate: Number(cat.tax_rate ?? 5),
        customizations: reqItem.customizations,
        specialNote: reqItem.specialNote,
        stationId: cat.kot_station_id,
      });
      routable.push({
        name: cat.name,
        qty: reqItem.qty,
        customizations: reqItem.customizations,
        specialNote: reqItem.specialNote,
        stationId: station?.id ?? null,
        stationName:
          station?.name ?? defaultStationLabel({ ...stationCtx, kind: stationKind }),
        stationKind,
        targetPrepMin: station?.target_prep_min ?? cat.prep_time_min ?? 15,
      });
    }

    const taxCfg = taxRes.data ?? {
      default_tax_rate: 5,
      prices_include_tax: false,
      interstate_mode: false,
      service_charge_enabled: false,
      service_charge_pct: 0,
    };
    const bill = calculateGstBill(
      resolvedItems.map((i) => ({ price: i.price, qty: i.qty, taxRate: i.taxRate ?? null })),
      data.discount,
      {
        defaultTaxRate: Number(taxCfg.default_tax_rate),
        pricesIncludeTax: Boolean(taxCfg.prices_include_tax),
        interstateMode: Boolean(taxCfg.interstate_mode),
        serviceChargeEnabled: Boolean(taxCfg.service_charge_enabled),
        serviceChargePct: Number(taxCfg.service_charge_pct),
      },
      tableRes.data ? Number(tableRes.data.service_charge_pct) : 0,
    );

    const mode = ["dine_in", "takeaway", "pickup", "delivery"].includes(data.orderType)
      ? data.orderType
      : "dine_in";

    let nextOrderNo = ((maxOrderRes.data ?? [])[0]?.order_no ?? 100) + 1;
    let order: { id: string; order_no: number } | null = null;
    let lastOrdErr: { code?: string; message?: string } | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const ins = await db
        .from<{ id: string; order_no: number }>("customer_orders")
        .insert({
          business_id: data.businessId,
          order_no: nextOrderNo,
          branch_id: data.branchId,
          table_id: tableRes.data?.id ?? null,
          table_label: tableRes.data?.label ?? "",
          customer_id: data.customerId,
          customer_name: data.customerName,
          customer_phone: data.customerPhone,
          assigned_staff_id: data.assignedStaffId,
          order_type: data.orderType,
          mode,
          items: resolvedItems,
          subtotal: bill.subtotal,
          discount: bill.discount,
          service_charge: bill.serviceCharge,
          cgst: bill.cgst,
          sgst: bill.sgst,
          igst: bill.igst,
          tax_total: bill.taxTotal,
          grand_total: bill.grandTotal,
          status: "accepted",
          payment_status: "unpaid",
          source: "manual",
          note: data.note,
          idempotency_key: data.idempotencyKey,
        })
        .select("id, order_no")
        .single();
      if (!ins.error && ins.data) {
        order = ins.data;
        break;
      }
      lastOrdErr = ins.error;
      if (!isUniqueViolation(ins.error)) {
        break;
      }
      // Distinguish idempotency conflict from order_no collision before retrying.
      const dupCheck = await db
        .from<{ id: string; order_no: number }>("customer_orders")
        .select("id, order_no")
        .eq("business_id", data.businessId)
        .eq("idempotency_key", data.idempotencyKey)
        .maybeSingle();
      if (dupCheck.error) throw new Error(`Couldn't check existing order: ${dupCheck.error.message}`);
      if (dupCheck.data) {
        return {
          orderId: dupCheck.data.id,
          orderNo: dupCheck.data.order_no,
          duplicate: true,
        };
      }
      const freshMax = await db
        .from<{ order_no: number }>("customer_orders")
        .select("order_no")
        .eq("business_id", data.businessId)
        .order("order_no", { ascending: false })
        .limit(1);
      if (freshMax.error) throw new Error(`Couldn't reassign order number: ${freshMax.error.message}`);
      nextOrderNo = Math.max(nextOrderNo + 1, ((freshMax.data ?? [])[0]?.order_no ?? 100) + 1);
    }

    if (!order) throw new Error(lastOrdErr?.message ?? "Failed to create order.");

    // Split order automatically into KOT / BOT station tickets using DB-assigned order_no (if not already created)
    const ticketGroups = splitItemsIntoStationTickets(routable, stationCtx);
    const hasExistingTickets = await orderAlreadyHasKotTickets(data.businessId, order.id);
    if (!hasExistingTickets) {
      let ticketIdx = 1;
      for (const grp of ticketGroups) {
        const prefix = grp.ticketKind === "bot" ? "BOT" : "KOT";
        const ticketNo = `${prefix}-${order.order_no}-${ticketIdx++}`;
        const { data: ticket, error: ticketErr } = await db
          .from<{ id: string }>("kot_tickets")
          .insert({
            business_id: data.businessId,
            branch_id: data.branchId,
            order_id: order.id,
            station_id: grp.stationId,
            station_name: grp.stationName,
            ticket_kind: grp.ticketKind,
            ticket_no: ticketNo,
            table_label: tableRes.data?.label ?? "",
            order_type: data.orderType,
            waiter_name: staffRes.data?.full_name ?? "",
            priority: data.priority,
            status: "new",
            target_prep_min: grp.targetPrepMin,
            note: data.note,
            created_by: userId,
            updated_by: userId,
          })
          .select("id")
          .single();
        if (ticketErr || !ticket) {
          throw new Error(ticketErr?.message ?? `Failed to create ${prefix} ticket.`);
        }
        const { error: itemsErr } = await db.from("kot_ticket_items").insert(
          grp.items.map((it) => ({
            ticket_id: ticket.id,
            business_id: data.businessId,
            item_name: it.name,
            qty: it.qty,
            customizations: it.customizations ?? "",
            special_note: it.specialNote ?? "",
            status: "new",
          })),
        );
        if (itemsErr) throw new Error(itemsErr.message);
      }
    }

    if (tableRes.data) {
      const { error: tblErr } = await db
        .from("dining_tables")
        .update({ status: "order_placed", updated_at: new Date().toISOString() })
        .eq("id", tableRes.data.id)
        .eq("business_id", data.businessId);
      if (tblErr) throw new Error(tblErr.message);
    }

    const posEvRes = await db.from("order_status_events").insert({
      business_id: data.businessId,
      order_id: order.id,
      event_type: "pos_order_created",
      to_status: "accepted",
      detail: `Created order #${order.order_no} with ${ticketGroups.length} KOT/BOT ticket(s)`,
      actor_id: userId,
    });
    if (posEvRes.error) console.error("pos_order_created event log failed", posEvRes.error.message);

    return {
      orderId: order.id,
      orderNo: order.order_no,
      ticketsCreated: ticketGroups.length,
      duplicate: false,
    };
      },
      (first) => ({ ...first, duplicate: true }),
    );
  });

export const advanceKotTicketStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        ticketId: uuid,
        status: z.enum(["new", "accepted", "preparing", "ready", "served", "cancelled"]),
        reason: z.string().max(240).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "kitchen.manage",
      "bar.manage",
      "tables.manage",
      "orders.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    const db = await dbAdmin();
    const { data: ticket, error: ticketErr } = await db
      .from<Omit<KotTicketRow, "items">>("kot_tickets")
      .select("*")
      .eq("id", data.ticketId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (ticketErr) throw new Error(ticketErr.message);
    if (!ticket) throw new Error("Ticket not found.");
    await assertBusinessCapability(
      data.businessId,
      ticket.ticket_kind === "bot" ? "food_bot" : "food_kot",
    );
    await assertOpsModuleEnabled(db, data.businessId, "kot_bot");

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: data.status,
      updated_by: userId,
      updated_at: nowIso,
    };
    if (data.status === "accepted" && !ticket.accepted_at) patch["accepted_at"] = nowIso;
    if (data.status === "ready" && !ticket.ready_at) patch["ready_at"] = nowIso;
    if (data.status === "served" && !ticket.served_at) patch["served_at"] = nowIso;

    const { error: ktErr } = await db
      .from("kot_tickets")
      .update(patch)
      .eq("id", ticket.id)
      .eq("business_id", data.businessId);
    if (ktErr) throw new Error(ktErr.message);
    const { error: ktItemsErr } = await db
      .from("kot_ticket_items")
      .update({
        status:
          data.status === "cancelled"
            ? "cancelled"
            : data.status === "accepted"
              ? "new"
              : data.status,
        ...(data.status === "ready" || data.status === "served" ? { completed_at: nowIso } : {}),
      })
      .eq("ticket_id", ticket.id)
      .eq("business_id", data.businessId)
      .not("status", "in", "(rejected,cancelled)");
    if (ktItemsErr) throw new Error(`Couldn't update ticket items: ${ktItemsErr.message}`);

    // Sync parent order and table status safely across ALL station tickets for this order
    const [ordRes, siblingRes] = await Promise.all([
      db
        .from<{ id: string; table_id: string | null }>("customer_orders")
        .select("id, table_id")
        .eq("id", ticket.order_id)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<{ id: string; status: TicketStatus }>("kot_tickets")
        .select("id, status")
        .eq("order_id", ticket.order_id)
        .eq("business_id", data.businessId),
    ]);
    if (ordRes.error) throw new Error(`Couldn't load parent order: ${ordRes.error.message}`);
    if (siblingRes.error) throw new Error(`Couldn't load sibling tickets: ${siblingRes.error.message}`);
    const ord = ordRes.data;
    if (ord) {
      const derived = deriveOrderStatusFromTickets(
        (siblingRes.data ?? []).map((s) => (s.id === ticket.id ? { status: data.status } : s)),
      );
      if (derived.orderStatus) {
        const ordUpd = await db
          .from("customer_orders")
          .update({ status: derived.orderStatus })
          .eq("id", ord.id)
          .eq("business_id", data.businessId);
        if (ordUpd.error) throw new Error(`Couldn't update parent order status: ${ordUpd.error.message}`);
      }
      if (ord.table_id && derived.tableStatus) {
        const tblUpd = await db
          .from("dining_tables")
          .update({ status: derived.tableStatus, updated_at: nowIso })
          .eq("id", ord.table_id)
          .eq("business_id", data.businessId);
        if (tblUpd.error) throw new Error(`Couldn't update table status: ${tblUpd.error.message}`);
      }
      const evRes = await db.from("order_status_events").insert({
        business_id: data.businessId,
        order_id: ord.id,
        ticket_id: ticket.id,
        event_type: "ticket_status",
        from_status: ticket.status,
        to_status: data.status,
        detail: data.reason || `${ticket.ticket_no} → ${data.status}`,
        actor_id: userId,
      });
      if (evRes.error) console.error("ticket_status event log failed", evRes.error.message);
    }
    return { ok: true };
  });

export const rejectKotItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        itemId: uuid,
        status: z.enum(["new", "preparing", "ready", "served", "rejected", "cancelled"]),
        reason: z.string().max(240).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "kitchen.manage",
      "bar.manage",
      "tables.manage",
      "orders.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    const db = await dbAdmin();
    const { data: item, error: itemErr } = await db
      .from<{ id: string; ticket_id: string; item_name: string; status: string }>("kot_ticket_items")
      .select("id, ticket_id, item_name, status")
      .eq("id", data.itemId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (itemErr) throw new Error(itemErr.message);
    if (!item) throw new Error("Ticket item not found.");
    const ticketRes = await db
      .from<{
        id: string;
        order_id: string;
        ticket_no: string;
        ticket_kind: "kot" | "bot";
        status: TicketStatus;
      }>("kot_tickets")
      .select("id, order_id, ticket_no, ticket_kind, status")
      .eq("id", item.ticket_id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (ticketRes.error) throw new Error(`Couldn't load ticket: ${ticketRes.error.message}`);
    const ticket = ticketRes.data;
    if (!ticket) throw new Error("Ticket not found.");
    await assertBusinessCapability(
      data.businessId,
      ticket.ticket_kind === "bot" ? "food_bot" : "food_kot",
    );
    await assertOpsModuleEnabled(db, data.businessId, "kot_bot");

    const nowIso = new Date().toISOString();
    const { error: itemUpdErr } = await db
      .from("kot_ticket_items")
      .update({
        status: data.status,
        reject_reason: data.reason,
        ...(data.status === "ready" || data.status === "served" ? { completed_at: nowIso } : {}),
      })
      .eq("id", data.itemId)
      .eq("business_id", data.businessId);
    if (itemUpdErr) throw new Error(`Couldn't update ticket item: ${itemUpdErr.message}`);

    // Log audit event and sync parent ticket, order, and table status when items change
    const allItemsRes = await db
      .from<{ id: string; status: string }>("kot_ticket_items")
      .select("id, status")
      .eq("ticket_id", item.ticket_id)
      .eq("business_id", data.businessId);
    if (allItemsRes.error) throw new Error(`Couldn't load ticket items: ${allItemsRes.error.message}`);
    const evRes = await db.from("order_status_events").insert({
      business_id: data.businessId,
      order_id: ticket.order_id,
      ticket_id: ticket.id,
      event_type: "item_status",
      from_status: item.status,
      to_status: data.status,
      detail: `${item.item_name}: ${data.status}${data.reason ? ` (${data.reason})` : ""}`,
      actor_id: userId,
    });
    if (evRes.error) console.error("item_status event log failed", evRes.error.message);
    const activeItems = (allItemsRes.data ?? []).filter(
      (x) => x.status !== "rejected" && x.status !== "cancelled",
    );
    if (ticket.status !== "cancelled") {
      let nextTicketStatus: TicketStatus | null = null;
      if (activeItems.length === 0) nextTicketStatus = "cancelled";
      else if (activeItems.every((x) => x.status === "served")) nextTicketStatus = "served";
      else if (activeItems.every((x) => x.status === "ready" || x.status === "served"))
        nextTicketStatus = "ready";
      else if (activeItems.some((x) => x.status === "preparing"))
        nextTicketStatus = "preparing";
      if (nextTicketStatus && nextTicketStatus !== ticket.status) {
        const tPatch: Record<string, unknown> = {
          status: nextTicketStatus,
          updated_by: userId,
          updated_at: nowIso,
        };
        if (nextTicketStatus === "ready") tPatch["ready_at"] = nowIso;
        if (nextTicketStatus === "served") tPatch["served_at"] = nowIso;
        const tUpd = await db
          .from("kot_tickets")
          .update(tPatch)
          .eq("id", ticket.id)
          .eq("business_id", data.businessId);
        if (tUpd.error) throw new Error(`Couldn't update ticket status: ${tUpd.error.message}`);
      }
      const effectiveTicketStatus = nextTicketStatus ?? ticket.status;
      const [ordRes, siblings] = await Promise.all([
        db
          .from<{ id: string; table_id: string | null }>("customer_orders")
          .select("id, table_id")
          .eq("id", ticket.order_id)
          .eq("business_id", data.businessId)
          .maybeSingle(),
        db
          .from<{ id: string; status: TicketStatus }>("kot_tickets")
          .select("id, status")
          .eq("order_id", ticket.order_id)
          .eq("business_id", data.businessId),
      ]);
      if (ordRes.error) throw new Error(`Couldn't load parent order: ${ordRes.error.message}`);
      if (siblings.error) throw new Error(`Couldn't load sibling tickets: ${siblings.error.message}`);
      const derived = deriveOrderStatusFromTickets(
        (siblings.data ?? []).map((s) =>
          s.id === ticket.id ? { status: effectiveTicketStatus } : s,
        ),
      );
      if (ordRes.data && derived.orderStatus) {
        const ordUpd = await db
          .from("customer_orders")
          .update({ status: derived.orderStatus })
          .eq("id", ordRes.data.id)
          .eq("business_id", data.businessId);
        if (ordUpd.error) throw new Error(`Couldn't update parent order status: ${ordUpd.error.message}`);
      }
      if (ordRes.data?.table_id && derived.tableStatus) {
        const tblUpd = await db
          .from("dining_tables")
          .update({ status: derived.tableStatus, updated_at: nowIso })
          .eq("id", ordRes.data.table_id)
          .eq("business_id", data.businessId);
        if (tblUpd.error) throw new Error(`Couldn't update table status: ${tblUpd.error.message}`);
      }
    }
    return { ok: true };
  });

export const reprintKotTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, ticketId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "kitchen.manage",
      "bar.manage",
      "tables.manage",
      "orders.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    const db = await dbAdmin();
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: t, error: readErr } = await db
        .from<{ reprint_count: number; ticket_kind: "kot" | "bot" }>("kot_tickets")
        .select("reprint_count, ticket_kind")
        .eq("id", data.ticketId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (readErr) throw new Error(readErr.message);
      if (!t) throw new Error("Ticket not found.");
      await assertBusinessCapability(data.businessId, t.ticket_kind === "bot" ? "food_bot" : "food_kot");
      await assertOpsModuleEnabled(db, data.businessId, "kot_bot");
      const current = Number(t.reprint_count ?? 0);
      const { data: updated, error: updErr } = await db
        .from<{ reprint_count: number }>("kot_tickets")
        .update({ reprint_count: current + 1 })
        .eq("id", data.ticketId)
        .eq("business_id", data.businessId)
        .eq("reprint_count", current)
        .select("reprint_count")
        .maybeSingle();
      if (updErr) throw new Error(updErr.message);
      if (updated) return { ok: true, reprintCount: Number(updated.reprint_count) };
    }
    throw new Error("Ticket reprint count changed concurrently. Please try again.");
  });

// ---------- Payments, Settlement, Idempotent Recipe Deduction & Invoice Creation ----------
export const recordPosPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        orderId: uuid,
        terminalId: uuid.nullable().default(null),
        method: z.enum(["cash", "upi", "card", "gateway", "bank", "wallet", "credit"]),
        amount: z.number().positive().max(10_000_000),
        referenceNo: z.string().trim().max(120).default(""),
        status: z.enum(["verified", "refunded"]).default("verified"),
        reason: z.string().trim().max(240).default(""),
        idempotencyKey: z.string().trim().min(6).max(120),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "pos.operate",
      "finance.manage",
      "tables.manage",
    ]);
    const db = await dbAdmin();
    await assertTenantRef(db, "pos_terminals", data.terminalId, data.businessId, "POS terminal");
    const { data: ord, error: ordErr } = await db
      .from<OpsOrderRow>("customer_orders")
      .select("*")
      .eq("id", data.orderId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (ordErr) throw new Error(`Couldn't load order: ${ordErr.message}`);
    if (!ord) throw new Error("Order not found.");
    if (ord.status === "cancelled" && data.status !== "refunded") {
      throw new Error("Cannot record a payment on a cancelled order.");
    }

    const { error } = await db.from("pos_payments").insert({
      business_id: data.businessId,
      order_id: ord.id,
      invoice_id: ord.invoice_id,
      terminal_id: data.terminalId,
      method: data.method,
      amount: data.amount,
      reference_no: data.referenceNo,
      status: data.status,
      reason: data.reason,
      staff_id: userId,
      idempotency_key: data.idempotencyKey,
    });
    if (error) {
      if (isUniqueViolation(error)) {
        const existingPays = await db
          .from<PosPaymentRow>("pos_payments")
          .select("amount, status")
          .eq("order_id", ord.id)
          .eq("business_id", data.businessId);
        if (existingPays.error) {
          throw new Error(`Couldn't load existing payments: ${existingPays.error.message}`);
        }
        const existingRec = reconcilePayments(
          Number(ord.grand_total || ord.subtotal),
          existingPays.data ?? [],
        );
        return { ...existingRec, deductedItems: 0, invoiceId: ord.invoice_id, duplicate: true };
      }
      throw new Error(error.message);
    }

    const allPays = await db
      .from<PosPaymentRow>("pos_payments")
      .select("id, method, amount, reference_no, status, reason, created_at")
      .eq("order_id", ord.id)
      .eq("business_id", data.businessId);
    if (allPays.error) throw new Error(`Couldn't reconcile payments: ${allPays.error.message}`);
    const rec = reconcilePayments(Number(ord.grand_total || ord.subtotal), allPays.data ?? []);

    const nowIso = new Date().toISOString();
    const ordPayUpd = await db
      .from("customer_orders")
      .update({
        payment_status: rec.paymentStatus,
        updated_at: nowIso,
        ...(rec.paymentStatus === "paid" ? { status: "completed" } : {}),
      })
      .eq("id", ord.id)
      .eq("business_id", data.businessId);
    if (ordPayUpd.error) throw new Error(`Could not update order payment status: ${ordPayUpd.error.message}`);

    if (ord.table_id) {
      const tblUpd = await db
        .from("dining_tables")
        .update({
          status: rec.paymentStatus === "paid" ? "cleaning" : "payment_pending",
          updated_at: nowIso,
        })
        .eq("id", ord.table_id)
        .eq("business_id", data.businessId);
      if (tblUpd.error) throw new Error(`Could not update table status: ${tblUpd.error.message}`);
    }

    if (rec.paymentStatus === "paid") {
      try {
        let ackTableId: string | null = null;
        if (ord.table_id) {
          const otherActiveRes = await db
            .from<{ id: string }>("customer_orders")
            .select("id")
            .eq("business_id", data.businessId)
            .eq("table_id", ord.table_id)
            .neq("id", ord.id)
            .not("status", "in", '("completed","cancelled")')
            .limit(1);
          if (!otherActiveRes.error && (otherActiveRes.data ?? []).length === 0) {
            ackTableId = ord.table_id;
          }
        }
        await acknowledgeWaiterCallsForTarget(db, {
          businessId: data.businessId,
          userId,
          orderId: ord.id,
          tableId: ackTableId,
          windowHours: 24,
          onlyIfPending: true,
          detail: "Order paid — call auto-resolved",
        });
      } catch (ackErr) {
        console.error("recordPosPayment call auto-ack failed:", ackErr);
      }
    }

    // Idempotent single-shot recipe stock deduction on full payment
    let deductedItems = 0;
    if (rec.paymentStatus === "paid" && !ord.inventory_deducted_at) {
      const [recipesRes, ingRes] = await Promise.all([
        db
          .from<Omit<RecipeRow, "ingredients">>("recipes")
          .select("*")
          .eq("business_id", data.businessId),
        db
          .from<{
            id: string;
            recipe_id: string;
            product_id: string;
            qty_per_serving: number;
            cost_per_unit: number;
          }>("recipe_ingredients")
          .select("*")
          .eq("business_id", data.businessId),
      ]);
      if (recipesRes.error) throw new Error(`Couldn't load recipes for stock deduction: ${recipesRes.error.message}`);
      if (ingRes.error) throw new Error(`Couldn't load recipe ingredients for stock deduction: ${ingRes.error.message}`);
      const recipeByCatalog = new Map((recipesRes.data ?? []).map((r) => [r.catalog_item_id, r]));
      const ingByRecipe = new Map<
        string,
        { productId: string; qtyPerServing: number; costPerUnit: number }[]
      >();
      for (const ig of ingRes.data ?? []) {
        const list = ingByRecipe.get(ig.recipe_id) ?? [];
        list.push({
          productId: ig.product_id,
          qtyPerServing: Number(ig.qty_per_serving),
          costPerUnit: Number(ig.cost_per_unit),
        });
        ingByRecipe.set(ig.recipe_id, list);
      }

      const stockErrors: string[] = [];
      for (const line of ord.items ?? []) {
        if (!line.id) continue;
        const recipe = recipeByCatalog.get(line.id);
        if (!recipe) continue;
        const calc = computeRecipeConsumption(
          ingByRecipe.get(recipe.id) ?? [],
          Number(line.qty),
          Number(recipe.wastage_pct),
          Number(recipe.yield_qty),
        );
        for (const ded of calc.deductions) {
          const idem = `pos-ded:${ord.id}:${line.id}:${ded.productId}`;
          const { error: smErr } = await db.from("stock_movements").insert({
            business_id: data.businessId,
            product_id: ded.productId,
            qty: -ded.qtyToDeduct,
            kind: "sale",
            reference: `POS-${ord.order_no}`,
            note: `Auto recipe deduction for ${line.qty}x ${line.name}`,
            idempotency_key: idem,
            created_by: userId,
          });
          if (!smErr) {
            deductedItems++;
          } else if (!isUniqueViolation(smErr)) {
            stockErrors.push(smErr.message);
          }
        }
      }

      if (stockErrors.length > 0) {
        throw new Error(`Payment recorded, but stock deduction failed: ${stockErrors[0]}`);
      }

      const invDed = await db
        .from("customer_orders")
        .update({ inventory_deducted_at: new Date().toISOString() })
        .eq("id", ord.id)
        .eq("business_id", data.businessId)
        .is("inventory_deducted_at", null);
      if (invDed.error) throw new Error(`Could not record stock deduction state: ${invDed.error.message}`);
    }

    // Create linked tax invoice once on full payment if none exists yet, and mirror positive payments into invoice_payments
    let invoiceId = ord.invoice_id;
    let invoiceNumber: string | null = null;
    let createdInvoice = false;
    const taxRes = await db
      .from<TaxConfigRow & { default_tax_rate?: number | null }>("tax_configurations")
      .select("invoice_prefix, interstate_mode, default_tax_rate")
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (taxRes.error) throw new Error(`Couldn't load tax configuration: ${taxRes.error.message}`);
    const defaultTaxRate = Number(taxRes.data?.default_tax_rate ?? 5);
    const serviceChargeAmt = Number(
      (ord as { service_charge?: number | null }).service_charge ?? 0,
    );

    if (rec.paymentStatus === "paid" && !invoiceId) {
      const [crmSetRes, bizRes] = await Promise.all([
        db
          .from<{ currency?: string | null }>("crm_settings")
          .select("currency")
          .eq("business_id", data.businessId)
          .maybeSingle(),
        db
          .from<{ country?: string | null }>("businesses")
          .select("country")
          .eq("id", data.businessId)
          .maybeSingle(),
      ]);
      if (crmSetRes.error) throw new Error(`Couldn't load currency settings: ${crmSetRes.error.message}`);
      if (bizRes.error) throw new Error(`Couldn't load business profile: ${bizRes.error.message}`);
      const invoiceCurrency =
        (typeof crmSetRes.data?.currency === "string" && crmSetRes.data.currency.trim()
          ? crmSetRes.data.currency.trim()
          : countryLocale(bizRes.data?.country).currency
        ).toUpperCase();
      const prefix = taxRes.data?.invoice_prefix || "INV";
      const invNumber = `${prefix}-${ord.order_no}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const invoiceItems = (ord.items ?? []).map((i) => ({
        name: i.name,
        qty: i.qty,
        price: i.price,
        tax: i.taxRate ?? defaultTaxRate,
      }));
      if (serviceChargeAmt > 0) {
        invoiceItems.push({
          name: "Service charge",
          qty: 1,
          price: serviceChargeAmt,
          tax: 0,
        });
      }
      // invoices CHECK constraint allows ('draft','issued','partially_paid','paid','void').
      // Insert issued with amount_paid=0 so invoice_payments_check accepts mirrored payments and
      // invoice_payments_sync transitions amount_paid/status/balance atomically.
      const { data: inv, error: invErr } = await db
        .from<{ id: string; number: string; balance: number }>("invoices")
        .insert({
          business_id: data.businessId,
          number: invNumber,
          kind: "invoice",
          currency: invoiceCurrency,
          customer_id: ord.customer_id,
          customer_name: ord.customer_name || "Walk-in Customer",
          branch_id: ord.branch_id,
          items: invoiceItems,
          interstate: Boolean(taxRes.data?.interstate_mode),
          discount: ord.discount,
          status: "issued",
          amount_paid: 0,
          issue_date: new Date().toISOString().slice(0, 10),
          created_by: userId,
        })
        .select("id, number, balance")
        .single();
      if (invErr) throw new Error(`Could not create invoice: ${invErr.message}`);
      if (inv) {
        const ordInv = await db
          .from<{ id: string }>("customer_orders")
          .update({ invoice_id: inv.id })
          .eq("id", ord.id)
          .eq("business_id", data.businessId)
          .is("invoice_id", null)
          .select("id")
          .maybeSingle();
        if (ordInv.error) throw new Error(`Could not link invoice to order: ${ordInv.error.message}`);
        if (ordInv.data) {
          invoiceId = inv.id;
          invoiceNumber = inv.number;
          createdInvoice = true;
        } else {
          // Concurrent request linked an invoice first; void our unpaid orphan invoice.
          const voidRes = await db
            .from("invoices")
            .update({ status: "void" })
            .eq("id", inv.id)
            .eq("business_id", data.businessId);
          if (voidRes.error) console.error("Failed to void orphan POS invoice", voidRes.error.message);
          const linked = await db
            .from<{ invoice_id: string | null }>("customer_orders")
            .select("invoice_id")
            .eq("id", ord.id)
            .eq("business_id", data.businessId)
            .maybeSingle();
          if (linked.error) throw new Error(`Couldn't resolve linked invoice: ${linked.error.message}`);
          invoiceId = linked.data?.invoice_id ?? null;
        }
      }
    }

    // Mirror verified (positive) POS payments into invoice_payments.
    // Refunds are never inserted as negative rows (CHECK amount > 0) and paid invoices are never voided directly.
    if (invoiceId) {
      if (createdInvoice) {
        const invState = await db
          .from<{ balance: number; status: string; number: string }>("invoices")
          .select("balance, status, number")
          .eq("id", invoiceId)
          .eq("business_id", data.businessId)
          .maybeSingle();
        if (invState.error) throw new Error(`Couldn't load invoice balance: ${invState.error.message}`);
        invoiceNumber = invState.data?.number ?? invoiceNumber;
        let remaining = Math.min(rec.paidTotal, Math.max(0, Number(invState.data?.balance ?? rec.paidTotal)));
        const rowsToMirror: Record<string, unknown>[] = [];
        for (const p of allPays.data ?? []) {
          if (p.status !== "verified" || remaining <= 0.005) continue;
          const applyAmt = Math.round(Math.min(Number(p.amount), remaining) * 100) / 100;
          if (applyAmt <= 0) continue;
          remaining = Math.round((remaining - applyAmt) * 100) / 100;
          rowsToMirror.push({
            business_id: data.businessId,
            invoice_id: invoiceId,
            amount: applyAmt,
            method: mapPosMethodToInvoiceMethod(p.method),
            reference: p.reference_no || `POS-${ord.order_no}`,
            note: `POS payment for order ${ord.order_no}`,
            paid_on: (p.created_at || new Date().toISOString()).slice(0, 10),
            created_by: userId,
          });
        }
        if (rowsToMirror.length > 0 && invState.data && !["draft", "void"].includes(invState.data.status)) {
          const m = await db.from("invoice_payments").insert(rowsToMirror);
          if (m.error) throw new Error(`Could not record invoice payment: ${m.error.message}`);
        }
      } else if (data.status === "verified") {
        const invState = await db
          .from<{ balance: number; status: string; number: string }>("invoices")
          .select("balance, status, number")
          .eq("id", invoiceId)
          .eq("business_id", data.businessId)
          .maybeSingle();
        if (invState.error) throw new Error(`Couldn't load invoice balance: ${invState.error.message}`);
        invoiceNumber = invState.data?.number ?? invoiceNumber;
        const availableBal = Math.max(0, Number(invState.data?.balance ?? 0));
        if (invState.data && !["draft", "void"].includes(invState.data.status) && availableBal > 0.005) {
          const applyAmt = Math.round(Math.min(data.amount, availableBal) * 100) / 100;
          if (applyAmt > 0) {
            const m = await db.from("invoice_payments").insert({
              business_id: data.businessId,
              invoice_id: invoiceId,
              amount: applyAmt,
              method: mapPosMethodToInvoiceMethod(data.method),
              reference: data.referenceNo || `POS-${ord.order_no}`,
              note: `POS payment for order ${ord.order_no}`,
              paid_on: new Date().toISOString().slice(0, 10),
              created_by: userId,
            });
            if (m.error) throw new Error(`Could not record invoice payment: ${m.error.message}`);
          }
        }
      }
      // Note: invoice_payments_sync trigger keeps invoices.amount_paid, status, and balance in sync.
    }

    // Award real loyalty points once (if loyalty is enabled) using CAS on loyalty_awarded_at.
    // Skip if invoices_loyalty trigger already awarded points for the linked invoice number.
    if (rec.paymentStatus === "paid" && !ord.loyalty_awarded_at && ord.customer_id) {
      const { data: claimed, error: claimErr } = await db
        .from<{ id: string }>("customer_orders")
        .update({ loyalty_awarded_at: new Date().toISOString() })
        .eq("id", ord.id)
        .eq("business_id", data.businessId)
        .is("loyalty_awarded_at", null)
        .select("id")
        .maybeSingle();
      if (claimErr) {
        console.error("Could not claim loyalty_awarded_at", claimErr.message);
      } else if (claimed) {
        let shouldRelease = false;
        const { data: ls, error: lsErr } = await db
          .from<{ enabled?: boolean; points_per_100?: number }>("loyalty_settings")
          .select("enabled, points_per_100")
          .eq("business_id", data.businessId)
          .maybeSingle();
        if (lsErr) {
          console.error("POS loyalty settings read failed", lsErr.message);
          shouldRelease = true;
        } else if (ls?.enabled && Number(ls.points_per_100 ?? 0) > 0) {
          let alreadyAwardedByInvoice = false;
          if (invoiceNumber) {
            const { data: existingEarn, error: earnErr } = await db
              .from<{ id: string }>("loyalty_ledger")
              .select("id")
              .eq("business_id", data.businessId)
              .eq("customer_id", ord.customer_id)
              .eq("reason", "earn")
              .eq("reference", invoiceNumber)
              .maybeSingle();
            if (earnErr) {
              console.error("POS loyalty dedupe check failed", earnErr.message);
              shouldRelease = true;
            } else if (existingEarn) {
              alreadyAwardedByInvoice = true;
            }
          }
          if (!shouldRelease && !alreadyAwardedByInvoice) {
            const pts = Math.floor((rec.paidTotal / 100) * Number(ls.points_per_100));
            if (pts > 0) {
              const led = await db.from("loyalty_ledger").insert({
                business_id: data.businessId,
                customer_id: ord.customer_id,
                points: pts,
                reason: "earn",
                reference: `POS-${ord.order_no}`,
                note: `Auto points for POS order ${ord.order_no}`,
                created_by: userId,
              });
              if (led.error) {
                console.error("POS loyalty award failed", led.error.message);
                shouldRelease = true;
              }
            }
          }
        }
        if (shouldRelease) {
          const resetUpd = await db
            .from("customer_orders")
            .update({ loyalty_awarded_at: null })
            .eq("id", ord.id)
            .eq("business_id", data.businessId);
          if (resetUpd.error) console.error("Could not reset loyalty_awarded_at", resetUpd.error.message);
        }
      }
    }

    const ev = await db.from("order_status_events").insert({
      business_id: data.businessId,
      order_id: ord.id,
      event_type: data.status === "refunded" ? "payment_refunded" : "payment_recorded",
      to_status: rec.paymentStatus,
      detail: `${data.method.toUpperCase()} ${data.amount} (${data.status})`,
      actor_id: userId,
    });
    if (ev.error) console.error("order_status_events insert failed", ev.error.message);

    return { ...rec, deductedItems, invoiceId };
  });

// ---------- Reservations & Waitlist ----------
export const saveReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        tableId: uuid.nullable().default(null),
        customerName: z.string().trim().min(1).max(100),
        customerPhone: z.string().trim().max(20).default(""),
        reservationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        reservationTime: z.string().trim().min(1).max(20),
        partySize: z.number().int().min(1).max(100).default(2),
        specialRequest: z.string().max(400).default(""),
        depositAmount: z.number().min(0).max(500_000).default(0),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    await assertBusinessCapability(data.businessId, "food_reservations");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "reservations");
    await assertTenantRef(db, "branches", data.branchId, data.businessId, "Branch", { activeOnly: true });
    if (data.tableId) {
      const tblCheck = await db
        .from<{ id: string }>("dining_tables")
        .select("id")
        .eq("id", data.tableId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (tblCheck.error) throw new Error(`Couldn't verify table: ${tblCheck.error.message}`);
      if (!tblCheck.data) throw new Error("Selected table not found for this business.");
    }
    const { data: row, error } = await db
      .from<ReservationRow>("restaurant_reservations")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        table_id: data.tableId,
        customer_name: data.customerName,
        customer_phone: data.customerPhone,
        reservation_date: data.reservationDate,
        reservation_time: data.reservationTime,
        party_size: data.partySize,
        special_request: data.specialRequest,
        deposit_amount: data.depositAmount,
        status: "confirmed",
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to save reservation.");
    if (data.tableId) {
      const tblUpd = await db
        .from("dining_tables")
        .update({ status: "reserved", updated_at: new Date().toISOString() })
        .eq("id", data.tableId)
        .eq("business_id", data.businessId);
      if (tblUpd.error) throw new Error(`Reservation saved, but updating table failed: ${tblUpd.error.message}`);
    }
    return row;
  });

export const updateReservationStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid,
        status: z.enum(["pending", "confirmed", "seated", "completed", "cancelled", "no_show"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "reservations");
    const existing = await db
      .from<{ id: string; table_id: string | null }>("restaurant_reservations")
      .select("id, table_id")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    if (!existing.data) throw new Error("Reservation not found.");
    const { error } = await db
      .from("restaurant_reservations")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    if (
      existing.data.table_id &&
      ["completed", "cancelled", "no_show"].includes(data.status)
    ) {
      await db
        .from("dining_tables")
        .update({ status: "available", updated_at: new Date().toISOString() })
        .eq("id", existing.data.table_id)
        .eq("business_id", data.businessId)
        .eq("status", "reserved");
    }
    return { ok: true };
  });

export const deleteReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, id: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "reservations");
    const existing = await db
      .from<{ id: string; table_id: string | null }>("restaurant_reservations")
      .select("id, table_id")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    const { error } = await db
      .from("restaurant_reservations")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    if (existing.data?.table_id) {
      const other = await db
        .from<{ id: string }>("restaurant_reservations")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("table_id", existing.data.table_id)
        .in("status", ["pending", "confirmed"])
        .limit(1);
      if (!other.error && (other.data ?? []).length === 0) {
        await db
          .from("dining_tables")
          .update({ status: "available", updated_at: new Date().toISOString() })
          .eq("id", existing.data.table_id)
          .eq("business_id", data.businessId)
          .eq("status", "reserved");
      }
    }
    return { ok: true };
  });

export const addWaitlistEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        customerName: z.string().trim().min(1).max(100),
        customerPhone: z.string().trim().max(20).default(""),
        partySize: z.number().int().min(1).max(100).default(2),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    await assertBusinessCapability(data.businessId, "food_reservations");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "reservations");
    await assertTenantRef(db, "branches", data.branchId, data.businessId, "Branch", { activeOnly: true });
    const active = await db
      .from<{ queue_no: number; status: string }>("restaurant_waitlists")
      .select("queue_no, status")
      .eq("business_id", data.businessId)
      .order("queue_no", { ascending: false })
      .limit(50);
    if (active.error) throw new Error(`Couldn't load waitlist: ${active.error.message}`);
    const waitingCount = (active.data ?? []).filter((r) => r.status === "waiting").length;
    const nextNo = ((active.data ?? [])[0]?.queue_no ?? 0) + 1;
    const est = estimateWaitMinutes(waitingCount, data.partySize);
    const { data: row, error } = await db
      .from<WaitlistRow>("restaurant_waitlists")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        queue_no: nextNo,
        customer_name: data.customerName,
        customer_phone: data.customerPhone,
        party_size: data.partySize,
        estimated_wait_min: est,
        status: "waiting",
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to add to waitlist.");
    return row;
  });

export const updateWaitlistStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid,
        status: z.enum(["waiting", "notified", "seated", "abandoned"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "reservations");
    const patch: Record<string, unknown> = { status: data.status };
    if (data.status === "notified") patch["notified_at"] = new Date().toISOString();
    if (data.status === "seated") patch["seated_at"] = new Date().toISOString();
    const { error } = await db
      .from("restaurant_waitlists")
      .update(patch)
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteWaitlistEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, id: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
      "queue.manage",
    ]);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "reservations");
    const { error } = await db
      .from("restaurant_waitlists")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Recipes, Tax Config, Cash Drawer & Printers ----------
export const saveRecipe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        catalogItemId: uuid,
        yieldQty: z.number().positive().max(1000).default(1),
        wastagePct: z.number().min(0).max(50).default(0),
        notes: z.string().max(300).default(""),
        ingredients: z
          .array(
            z.object({
              productId: uuid,
              qtyPerServing: z.number().positive().max(1000),
              unit: z.string().trim().min(1).max(20).default("unit"),
              costPerUnit: z.number().min(0).max(1_000_000).default(0),
            }),
          )
          .min(1)
          .max(40),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(data.businessId, "food_recipes");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "recipes");
    const productIds = [...new Set(data.ingredients.map((i) => i.productId))];
    const [catRes, prodRes] = await Promise.all([
      db
        .from<{ id: string }>("catalog_items")
        .select("id")
        .eq("id", data.catalogItemId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<{ id: string }>("products")
        .select("id")
        .eq("business_id", data.businessId)
        .in("id", productIds),
    ]);
    if (!catRes.data) throw new Error("Menu item not found for this business.");
    const validProducts = new Set((prodRes.data ?? []).map((p) => p.id));
    if (productIds.some((id) => !validProducts.has(id))) {
      throw new Error("One or more ingredients do not belong to this business.");
    }
    const calc = computeRecipeConsumption(data.ingredients, 1, data.wastagePct, data.yieldQty);
    const { data: recipe, error } = await db
      .from<{ id: string }>("recipes")
      .upsert(
        {
          business_id: data.businessId,
          catalog_item_id: data.catalogItemId,
          yield_qty: data.yieldQty,
          wastage_pct: data.wastagePct,
          estimated_cost: calc.estimatedCostPerServing,
          notes: data.notes,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id,catalog_item_id" },
      )
      .select("id")
      .single();
    if (error || !recipe) throw new Error(error?.message ?? "Failed to save recipe.");
    const { data: prevIngredients, error: prevErr } = await db
      .from<Record<string, unknown>>("recipe_ingredients")
      .select("recipe_id, business_id, product_id, qty_per_serving, unit, cost_per_unit")
      .eq("recipe_id", recipe.id)
      .eq("business_id", data.businessId);
    if (prevErr) throw new Error(prevErr.message);
    const { error: delIngErr } = await db
      .from("recipe_ingredients")
      .delete()
      .eq("recipe_id", recipe.id)
      .eq("business_id", data.businessId);
    if (delIngErr) throw new Error(delIngErr.message);
    if (data.ingredients.length > 0) {
      const { error: insIngErr } = await db.from("recipe_ingredients").insert(
        data.ingredients.map((i) => ({
          recipe_id: recipe.id,
          business_id: data.businessId,
          product_id: i.productId,
          qty_per_serving: i.qtyPerServing,
          unit: i.unit,
          cost_per_unit: i.costPerUnit,
        })),
      );
      if (insIngErr) {
        if (prevIngredients && prevIngredients.length > 0) {
          await db.from("recipe_ingredients").insert(prevIngredients);
        }
        throw new Error(insIngErr.message);
      }
    }
    return { recipeId: recipe.id, estimatedCostPerServing: calc.estimatedCostPerServing };
  });

export const deleteRecipe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, recipeId: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(data.businessId, "food_recipes");
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "recipes");
    const { error } = await db
      .from("recipes")
      .delete()
      .eq("id", data.recipeId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveTaxConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        legalName: z.string().trim().max(120).default(""),
        gstin: z.string().trim().max(20).default(""),
        stateCode: z.string().trim().max(5).default(""),
        defaultTaxRate: z.number().min(0).max(40).default(5),
        pricesIncludeTax: z.boolean().default(false),
        interstateMode: z.boolean().default(false),
        serviceChargeEnabled: z.boolean().default(false),
        serviceChargePct: z.number().min(0).max(25).default(0),
        invoicePrefix: z.string().trim().min(1).max(12).default("INV"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "gst_billing");
    const { error } = await db.from("tax_configurations").upsert(
      {
        business_id: data.businessId,
        legal_name: data.legalName,
        gstin: data.gstin.toUpperCase(),
        state_code: data.stateCode,
        default_tax_rate: data.defaultTaxRate,
        prices_include_tax: data.pricesIncludeTax,
        interstate_mode: data.interstateMode,
        service_charge_enabled: data.serviceChargeEnabled,
        service_charge_pct: data.serviceChargePct,
        invoice_prefix: data.invoicePrefix.toUpperCase(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const openCashShift = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        openingCash: z.number().min(0).max(10_000_000),
        terminalId: uuid.nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "pos.operate",
      "finance.manage",
    ]);
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, "restaurant_pos");
    await assertTenantRef(db, "pos_terminals", data.terminalId, data.businessId, "POS terminal");
    const openRes = await db
      .from<{ id: string; terminal_id: string | null }>("cash_drawer_shifts")
      .select("id, terminal_id")
      .eq("business_id", data.businessId)
      .eq("status", "open");
    if (openRes.error) throw new Error(`Couldn't check open shifts: ${openRes.error.message}`);
    const openShifts = openRes.data ?? [];
    if (data.terminalId && openShifts.some((s) => s.terminal_id === data.terminalId)) {
      throw new Error("A cash drawer shift is already open on this terminal. Close it before opening a new one.");
    }
    const warning =
      openShifts.length > 0
        ? `${openShifts.length} other cash shift(s) are already open for this business. Cash totals are isolated by terminal.`
        : null;
    const { data: row, error } = await db
      .from<CashShiftRow>("cash_drawer_shifts")
      .insert({
        business_id: data.businessId,
        terminal_id: data.terminalId,
        opened_by: userId,
        opening_cash: data.openingCash,
        expected_cash: data.openingCash,
        status: "open",
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to open shift.");
    return { ...row, warning };
  });

export const closeCashShift = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        shiftId: uuid,
        countedCash: z.number().min(0).max(10_000_000),
        note: z.string().max(240).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "pos.operate",
      "finance.manage",
    ]);
    const db = await dbAdmin();
    const { data: shift, error: shiftErr } = await db
      .from<CashShiftRow>("cash_drawer_shifts")
      .select("*")
      .eq("id", data.shiftId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (shiftErr) throw new Error(shiftErr.message);
    if (!shift) throw new Error("Shift not found.");
    if (shift.status === "closed") throw new Error("This cash shift is already closed.");
    const closedAtIso = new Date().toISOString();
    const overlapRes = await db
      .from<{ id: string; terminal_id: string | null; opened_at: string; closed_at: string | null }>(
        "cash_drawer_shifts",
      )
      .select("id, terminal_id, opened_at, closed_at")
      .eq("business_id", data.businessId)
      .neq("id", shift.id)
      .lte("opened_at", closedAtIso)
      .or(`closed_at.is.null,closed_at.gte.${shift.opened_at}`);
    if (overlapRes.error) {
      throw new Error(`Couldn't check overlapping shifts: ${overlapRes.error.message}`);
    }
    const overlappingShifts = (overlapRes.data ?? []).filter(
      (other) => (other.terminal_id ?? null) === (shift.terminal_id ?? null),
    ).length;
    const warning =
      overlappingShifts > 0
        ? `Warning: ${overlappingShifts} other shift(s) overlapped this shift window (${shift.terminal_id ? "same terminal" : "unassigned terminal"}); verify counted cash manually.`
        : null;
    const cashPayRows = await readAllPages<PosPaymentRow>((from, to) => {
      let q = db
        .from<PosPaymentRow>("pos_payments")
        .select("id, amount, status, method")
        .eq("business_id", data.businessId)
        .eq("method", "cash")
        .gte("created_at", shift.opened_at)
        .lte("created_at", closedAtIso);
      q = shift.terminal_id
        ? q.eq("terminal_id", shift.terminal_id)
        : q.is("terminal_id", null);
      return q.order("id").range(from, to);
    });
    const cashSales = cashPayRows
      .filter((p) => p.status === "verified")
      .reduce((s, p) => s + Number(p.amount), 0);
    const cashRefunds = cashPayRows
      .filter((p) => p.status === "refunded")
      .reduce((s, p) => s + Number(p.amount), 0);
    const { expectedCash, variance } = computeDrawerVariance(
      Number(shift.opening_cash),
      cashSales,
      cashRefunds,
      data.countedCash,
    );
    const { data: closedRow, error: closeErr } = await db
      .from<{ id: string }>("cash_drawer_shifts")
      .update({
        closed_by: userId,
        expected_cash: expectedCash,
        counted_cash: data.countedCash,
        variance,
        status: "closed",
        note: data.note,
        closed_at: closedAtIso,
      })
      .eq("id", shift.id)
      .eq("business_id", data.businessId)
      .eq("status", "open")
      .select("id")
      .maybeSingle();
    if (closeErr) throw new Error(closeErr.message);
    if (!closedRow) throw new Error("This cash shift was already closed.");
    return { expectedCash, variance, overlappingShifts, warning };
  });

export const saveHardwarePrinter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid.nullable().default(null),
        businessId: bizId,
        name: z.string().trim().min(1).max(80),
        role: z.enum(["receipt", "kitchen", "bar", "invoice_a4", "label"]).default("receipt"),
        paperWidth: z.enum(["58mm", "80mm", "A4"]).default("80mm"),
        connectionMode: z
          .enum(["browser_print", "local_bridge", "network_escpos"])
          .default("browser_print"),
        endpoint: z.string().trim().max(200).default(""),
        stationId: uuid.nullable().default(null),
        active: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    await assertTenantRef(db, "kitchen_stations", data.stationId, data.businessId, "Kitchen station");
    const payload: Record<string, unknown> = {
      business_id: data.businessId,
      name: data.name,
      role: data.role,
      paper_width: data.paperWidth,
      connection_mode: data.connectionMode,
      endpoint: data.endpoint,
      station_id: data.stationId,
    };
    if (data.active !== undefined) payload["active"] = data.active;
    const res = data.id
      ? await db
          .from<HardwarePrinterRow>("hardware_printers")
          .update(payload)
          .eq("id", data.id)
          .eq("business_id", data.businessId)
          .select("*")
          .single()
      : await db
          .from<HardwarePrinterRow>("hardware_printers")
          .insert(payload)
          .select("*")
          .single();
    if (res.error || !res.data) throw new Error(res.error?.message ?? "Failed to save printer.");
    return res.data;
  });

export const deleteHardwarePrinter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, printerId: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { error } = await db
      .from("hardware_printers")
      .delete()
      .eq("id", data.printerId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const markPrinterTestPrinted = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, printerId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { error } = await db
      .from("hardware_printers")
      .update({ last_test_at: new Date().toISOString() })
      .eq("id", data.printerId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Industry Module Records & Toggles ----------
export const saveIndustryRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid.nullable().default(null),
        businessId: bizId,
        branchId: uuid.nullable().optional(),
        industryKey: z.enum([
          "retail",
          "supermarket",
          "salon",
          "clinic",
          "gym",
          "hotel",
          "education",
          "jewellery",
          "automobile",
          "services",
        ]),
        recordType: z.string().trim().min(1).max(60),
        title: z.string().trim().min(1).max(120),
        customerId: uuid.nullable().optional(),
        staffId: uuid.nullable().optional(),
        amount: z.number().min(0).max(100_000_000).default(0),
        dueDate: z.string().nullable().default(null),
        notes: z.string().max(400).optional(),
        extraTag: z.string().max(120).optional(),
        scheduledTime: z.string().max(20).optional(),
        location: z.string().max(120).optional(),
        priority: z.enum(["urgent", "high", "normal", "low"]).optional(),
        customerName: z.string().max(120).optional(),
        customerPhone: z.string().max(30).optional(),
        customFields: z.record(z.string().trim().min(1).max(40), z.string().max(160)).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(
      context.supabase,
      data.businessId,
      INDUSTRY_RECORD_WRITE_PERMS,
    );
    const db = await dbAdmin();
    await assertOpsModuleEnabled(db, data.businessId, data.industryKey);
    await Promise.all([
      assertTenantRef(db, "branches", data.branchId, data.businessId, "Branch", { activeOnly: true }),
      assertTenantRef(db, "customers", data.customerId, data.businessId, "Customer"),
      assertTenantRef(db, "staff_members", data.staffId, data.businessId, "Staff member", { activeOnly: true }),
    ]);
    const cleanDueDate = data.dueDate && data.dueDate.trim() ? data.dueDate.trim() : null;
    if (data.id) {
      const { data: existing, error: readErr } = await db
        .from<{ id: string; industry_key: string; meta: Record<string, JsonValue> | null }>(
          "industry_module_records",
        )
        .select("id, industry_key, meta")
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (readErr) throw new Error(readErr.message);
      if (!existing) throw new Error("Record not found.");
      if (existing.industry_key !== data.industryKey) {
        await assertOpsModuleEnabled(db, data.businessId, existing.industry_key);
      }
      const baseMeta =
        existing.meta && typeof existing.meta === "object" && !Array.isArray(existing.meta)
          ? existing.meta
          : {};
      const cleanCustomFields = data.customFields
        ? Object.fromEntries(
            Object.entries(data.customFields)
              .map(([k, v]) => [k.trim(), v.trim()] as const)
              .filter(([k, v]) => Boolean(k && v)),
          )
        : undefined;
      const nextMeta: Record<string, JsonValue> = {
        ...baseMeta,
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.extraTag !== undefined ? { tag: data.extraTag } : {}),
        ...(data.scheduledTime !== undefined
          ? { scheduled_time: data.scheduledTime.trim() }
          : {}),
        ...(data.location !== undefined ? { location: data.location.trim() } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.customerName !== undefined
          ? { customer_name: data.customerName.trim() }
          : {}),
        ...(data.customerPhone !== undefined
          ? { customer_phone: data.customerPhone.trim() }
          : {}),
        ...(cleanCustomFields !== undefined ? { custom_fields: cleanCustomFields } : {}),
      };
      const updatePayload: Record<string, unknown> = {
        industry_key: data.industryKey,
        record_type: data.recordType,
        title: data.title,
        amount: data.amount,
        due_date: cleanDueDate,
        meta: nextMeta,
        updated_at: new Date().toISOString(),
      };
      if (data.branchId !== undefined) updatePayload["branch_id"] = data.branchId;
      if (data.customerId !== undefined) updatePayload["customer_id"] = data.customerId;
      if (data.staffId !== undefined) updatePayload["staff_id"] = data.staffId;
      const { data: row, error } = await db
        .from<IndustryRecordRow>("industry_module_records")
        .update(updatePayload)
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .select("*")
        .single();
      if (error || !row) throw new Error(error?.message ?? "Failed to update record.");
      return row;
    }
    const cleanInsertCustomFields = data.customFields
      ? Object.fromEntries(
          Object.entries(data.customFields)
            .map(([k, v]) => [k.trim(), v.trim()] as const)
            .filter(([k, v]) => Boolean(k && v)),
        )
      : undefined;
    const insertMeta: Record<string, JsonValue> = {
      notes: data.notes ?? "",
      tag: data.extraTag ?? "",
      ...(data.scheduledTime !== undefined
        ? { scheduled_time: data.scheduledTime.trim() }
        : {}),
      ...(data.location !== undefined ? { location: data.location.trim() } : {}),
      ...(data.priority !== undefined ? { priority: data.priority } : {}),
      ...(data.customerName !== undefined
        ? { customer_name: data.customerName.trim() }
        : {}),
      ...(data.customerPhone !== undefined
        ? { customer_phone: data.customerPhone.trim() }
        : {}),
      ...(cleanInsertCustomFields && Object.keys(cleanInsertCustomFields).length > 0
        ? { custom_fields: cleanInsertCustomFields }
        : {}),
    };
    const { data: row, error } = await db
      .from<IndustryRecordRow>("industry_module_records")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId ?? null,
        industry_key: data.industryKey,
        record_type: data.recordType,
        title: data.title,
        customer_id: data.customerId ?? null,
        staff_id: data.staffId ?? null,
        amount: data.amount,
        due_date: cleanDueDate,
        meta: insertMeta,
        created_by: userId,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to save record.");
    return row;
  });

export const updateIndustryRecordStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid,
        status: z.enum(["open", "in_progress", "approved", "completed", "cancelled"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await dbAdmin();
    const { data: existing, error: readErr } = await db
      .from<{ industry_key: string; staff_id: string | null }>("industry_module_records")
      .select("industry_key, staff_id")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!existing) throw new Error("Record not found.");

    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    let isAssignee = false;
    if (existing.staff_id && userId) {
      const { data: staffRow, error: staffErr } = await db
        .from<{ id: string }>("staff_members")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (staffErr) throw new Error(staffErr.message);
      isAssignee = Boolean(staffRow && staffRow.id === existing.staff_id);
    }
    if (!isAssignee) {
      await requireOpsPermission(
        context.supabase,
        data.businessId,
        INDUSTRY_RECORD_WRITE_PERMS,
      );
    }
    await assertOpsModuleEnabled(db, data.businessId, existing.industry_key);
    const { error } = await db
      .from("industry_module_records")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteIndustryRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, id: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(
      context.supabase,
      data.businessId,
      INDUSTRY_RECORD_WRITE_PERMS,
    );
    const db = await dbAdmin();
    const { error } = await db
      .from("industry_module_records")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const toggleBusinessOpsModule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ businessId: bizId, moduleKey: z.string().min(1).max(40), enabled: z.boolean() })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    if (data.enabled) {
      const { data: globalMod, error: gErr } = await db
        .from<{ enabled_globally: boolean }>("platform_ops_modules")
        .select("enabled_globally")
        .eq("module_key", data.moduleKey)
        .maybeSingle();
      if (gErr) throw new Error(gErr.message);
      if (globalMod && globalMod.enabled_globally === false) {
        throw new Error("This module is currently disabled globally by the platform administrator.");
      }
    }
    const { error: flagErr } = await db.from("business_module_flags").upsert(
      {
        business_id: data.businessId,
        module_key: data.moduleKey,
        enabled: data.enabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,module_key" },
    );
    if (flagErr) throw new Error(flagErr.message);
    return { ok: true };
  });

// ---------- Waiter Call Ack, Order KOT Status Badges & Role Pulse ----------
export const acknowledgeTableCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        orderId: uuid.nullable().default(null),
        tableId: uuid.nullable().default(null),
        kind: z.enum(["waiter_assistance", "bill_requested"]).default("waiter_assistance"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "kitchen.manage",
      "bar.manage",
      "orders.manage",
      "bookings.manage",
      "pos.operate",
    ]);
    const db = await dbAdmin();
    await Promise.all([
      assertTenantRef(db, "customer_orders", data.orderId, data.businessId, "Order"),
      assertTenantRef(db, "dining_tables", data.tableId, data.businessId, "Table"),
    ]);
    const nowIso = new Date().toISOString();
    let resolvedTableId = data.tableId;
    if (!resolvedTableId && data.orderId) {
      const ordRes = await db
        .from<{ table_id: string | null }>("customer_orders")
        .select("table_id")
        .eq("id", data.orderId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (ordRes.error) throw new Error(`Couldn't load order: ${ordRes.error.message}`);
      resolvedTableId = ordRes.data?.table_id ?? null;
    }

    await acknowledgeWaiterCallsForTarget(db, {
      businessId: data.businessId,
      userId,
      orderId: data.orderId,
      tableId: resolvedTableId,
      windowHours: 24,
      onlyIfPending: false,
      detail: "Call acknowledged by staff",
    });

    if (data.kind === "bill_requested" && resolvedTableId) {
      const { error: tblErr } = await db
        .from("dining_tables")
        .update({ status: "payment_pending", updated_at: nowIso })
        .eq("id", resolvedTableId)
        .eq("business_id", data.businessId);
      if (tblErr) throw new Error(tblErr.message);
    }
    return { ok: true };
  });

export const dismissTableCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        orderId: uuid.nullable().default(null),
        tableId: uuid.nullable().default(null),
        kind: z
          .enum(["waiter_assistance", "bill_requested", "payment_pending", "any"])
          .default("any"),
        clearTableStatus: z.boolean().default(false),
        nextTableStatus: z.enum(["available", "cleaning"]).default("available"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "kitchen.manage",
      "bar.manage",
      "orders.manage",
      "bookings.manage",
      "pos.operate",
    ]);
    const db = await dbAdmin();
    await Promise.all([
      assertTenantRef(db, "customer_orders", data.orderId, data.businessId, "Order"),
      assertTenantRef(db, "dining_tables", data.tableId, data.businessId, "Table"),
    ]);

    let resolvedTableId = data.tableId;
    if (!resolvedTableId && data.orderId) {
      const ordRes = await db
        .from<{ table_id: string | null }>("customer_orders")
        .select("table_id")
        .eq("id", data.orderId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (ordRes.error) throw new Error(`Couldn't load order: ${ordRes.error.message}`);
      resolvedTableId = ordRes.data?.table_id ?? null;
    }

    const ackedOrders = await acknowledgeWaiterCallsForTarget(db, {
      businessId: data.businessId,
      userId,
      orderId: data.orderId,
      tableId: resolvedTableId,
      windowHours: 24,
      onlyIfPending: false,
      detail:
        data.kind === "bill_requested" || data.kind === "payment_pending"
          ? "Bill / payment alert cleared by staff"
          : "Call dismissed by staff",
    });

    let tableCleared = false;
    if (resolvedTableId) {
      const tblRes = await db
        .from<{ id: string; status: TableStatus }>("dining_tables")
        .select("id, status")
        .eq("id", resolvedTableId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (tblRes.error) throw new Error(`Couldn't load table: ${tblRes.error.message}`);

      const curStatus = tblRes.data?.status;
      const clearableStatuses = new Set<string>([
        "bill_requested",
        "payment_pending",
        "paid",
        "cleaning",
        "ready_to_serve",
        "order_placed",
        "preparing",
        "occupied",
      ]);
      const wantsTableReset =
        data.clearTableStatus ||
        data.kind === "bill_requested" ||
        data.kind === "payment_pending" ||
        (data.kind === "any" &&
          (curStatus === "bill_requested" || curStatus === "payment_pending"));

      if (curStatus && wantsTableReset && clearableStatuses.has(curStatus)) {
        const nowIso = new Date().toISOString();
        const patch: Record<string, unknown> = {
          status: data.nextTableStatus,
          updated_at: nowIso,
        };
        if (data.nextTableStatus === "available") {
          patch["current_guests"] = 0;
          patch["merged_into_id"] = null;
        }
        const { error: tblErr } = await db
          .from("dining_tables")
          .update(patch)
          .eq("id", resolvedTableId)
          .eq("business_id", data.businessId);
        if (tblErr) throw new Error(tblErr.message);
        tableCleared = true;
      }
    }

    return { ok: true, acknowledgedOrders: ackedOrders.length, tableCleared };
  });

export const getKotStatusesForOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, orderIds: z.array(uuid).max(120) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, [
      "kitchen.manage",
      "bar.manage",
      "tables.manage",
      "orders.manage",
      "delivery.manage",
      "pos.operate",
      "bookings.view",
      "bookings.manage",
      "shop.manage",
    ]);
    if (data.orderIds.length === 0) return {};
    const db = await dbAdmin();
    const { data: bizMeta } = await db
      .from<{ business_type: string | null; industry_category: string | null }>("businesses")
      .select("business_type, industry_category")
      .eq("id", data.businessId)
      .maybeSingle();
    const rows: {
      order_id: string;
      ticket_no: string;
      ticket_kind: "kot" | "bot";
      station_name: string;
      status: TicketStatus;
      created_at: string;
      target_prep_min: number;
    }[] = [];
    for (const chunk of chunkIds(data.orderIds, 40)) {
      const { data: part, error: partErr } = await db
        .from<{
          order_id: string;
          ticket_no: string;
          ticket_kind: "kot" | "bot";
          station_name: string;
          status: TicketStatus;
          created_at: string;
          target_prep_min: number;
        }>("kot_tickets")
        .select("order_id, ticket_no, ticket_kind, station_name, status, created_at, target_prep_min")
        .eq("business_id", data.businessId)
        .in("order_id", chunk)
        .order("created_at", { ascending: true });
      if (partErr) throw new Error(partErr.message);
      rows.push(...(part ?? []));
    }
    rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const out: Record<
      string,
      {
        ticket_no: string;
        ticket_kind: "kot" | "bot";
        station_name: string;
        status: TicketStatus;
        created_at: string;
        target_prep_min: number;
      }[]
    > = {};
    for (const r of rows ?? []) {
      const list = out[r.order_id] ?? [];
      list.push({
        ticket_no: r.ticket_no,
        ticket_kind: r.ticket_kind,
        station_name: displayStationLabel(r.station_name, {
          businessType: bizMeta?.business_type ?? null,
          industryCategory: bizMeta?.industry_category ?? null,
          kind: r.ticket_kind,
        }),
        status: r.status,
        created_at: r.created_at,
        target_prep_min: r.target_prep_min,
      });
      out[r.order_id] = list;
    }
    return out;
  });

export const listOrdersForBoard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        view: z.enum(["live", "today", "all"]).default("live"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<OpsOrderRow[]> => {
    await requireOpsPermission(
      context.supabase,
      data.businessId,
      [
        "orders.manage",
        "delivery.manage",
        "tables.manage",
        "kitchen.manage",
        "bar.manage",
        "pos.operate",
        "bookings.manage",
        "shop.manage",
      ],
      { write: false },
    );
    const db = await dbAdmin();
    let q = db
      .from<OpsOrderRow>("customer_orders")
      .select("*")
      .eq("business_id", data.businessId)
      .order("created_at", { ascending: data.view === "live" })
      .limit(300);
    if (data.view === "live") {
      q = q.in("status", ["placed", "accepted", "preparing", "ready", "served"]);
    } else if (data.view === "today") {
      const bizRes = await db
        .from<{ timezone?: string | null }>("businesses")
        .select("timezone")
        .eq("id", data.businessId)
        .maybeSingle();
      const tz = bizRes.data?.timezone || "UTC";
      const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
      q = q.gte("created_at", `${localDay}T00:00:00`);
    }
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const updateOrderDispatchStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        orderId: uuid,
        status: z.enum(["placed", "accepted", "preparing", "ready", "served", "completed", "cancelled"]),
        note: z.string().max(240).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "orders.manage",
      "delivery.manage",
      "tables.manage",
      "kitchen.manage",
      "bar.manage",
      "pos.operate",
      "bookings.manage",
      "shop.manage",
    ]);
    const db = await dbAdmin();
    const { data: ord, error: ordErr } = await db
      .from<{
        id: string;
        status: string;
        table_id: string | null;
        payment_status?: string | null;
      }>("customer_orders")
      .select("id, status, table_id, payment_status")
      .eq("id", data.orderId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (ordErr) throw new Error(ordErr.message);
    if (!ord) throw new Error("Order not found.");
    const nowIso = new Date().toISOString();
    const { error } = await db
      .from("customer_orders")
      .update({ status: data.status, updated_at: nowIso })
      .eq("id", data.orderId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);

    // Keep linked KOT/BOT tickets and dining table states synchronized with order transitions.
    const ticketSyncMap: Partial<Record<typeof data.status, { ticket: TicketStatus; item: string; from: TicketStatus[] }>> = {
      accepted: { ticket: "accepted", item: "new", from: ["new"] },
      preparing: { ticket: "preparing", item: "preparing", from: ["new", "accepted"] },
      ready: { ticket: "ready", item: "ready", from: ["new", "accepted", "preparing"] },
      served: { ticket: "served", item: "served", from: ["new", "accepted", "preparing", "ready"] },
      completed: { ticket: "served", item: "served", from: ["new", "accepted", "preparing", "ready"] },
      cancelled: { ticket: "cancelled", item: "cancelled", from: ["new", "accepted", "preparing", "ready"] },
    };
    const syncTarget = ticketSyncMap[data.status];
    if (syncTarget) {
      const ticketsRes = await db
        .from<{ id: string; status: TicketStatus }>("kot_tickets")
        .select("id, status")
        .eq("order_id", ord.id)
        .eq("business_id", data.businessId)
        .in("status", syncTarget.from);
      if (!ticketsRes.error && (ticketsRes.data ?? []).length > 0) {
        const tIds = (ticketsRes.data ?? []).map((t) => t.id);
        await db
          .from("kot_tickets")
          .update({
            status: syncTarget.ticket,
            updated_by: userId,
            updated_at: nowIso,
            ...(syncTarget.ticket === "accepted" ? { accepted_at: nowIso } : {}),
            ...(syncTarget.ticket === "ready" ? { ready_at: nowIso } : {}),
            ...(syncTarget.ticket === "served" ? { served_at: nowIso } : {}),
          })
          .in("id", tIds)
          .eq("business_id", data.businessId);
        await db
          .from("kot_ticket_items")
          .update({
            status: syncTarget.item,
            ...(syncTarget.ticket === "ready" || syncTarget.ticket === "served"
              ? { completed_at: nowIso }
              : {}),
          })
          .in("ticket_id", tIds)
          .eq("business_id", data.businessId)
          .not("status", "in", '("rejected","cancelled","served")');
      }
    }

    let noActiveOrdersRemain = !ord.table_id;
    if (ord.table_id && (data.status === "completed" || data.status === "cancelled")) {
      const remainingRes = await db
        .from<{ id: string }>("customer_orders")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("table_id", ord.table_id)
        .not("status", "in", '("completed","cancelled")')
        .limit(1);
      if (!remainingRes.error) {
        noActiveOrdersRemain = (remainingRes.data ?? []).length === 0;
      }
    }

    if (data.status === "completed" || data.status === "cancelled") {
      try {
        await acknowledgeWaiterCallsForTarget(db, {
          businessId: data.businessId,
          userId,
          orderId: ord.id,
          tableId: noActiveOrdersRemain ? ord.table_id : null,
          windowHours: 24,
          onlyIfPending: true,
          detail:
            data.status === "cancelled"
              ? "Order cancelled — call auto-resolved"
              : "Order completed — call auto-resolved",
        });
      } catch (ackErr) {
        console.error("order completion call auto-ack failed:", ackErr);
      }
    }

    if (ord.table_id) {
      let nextTableStatus: TableStatus | null = null;
      let clearTableMeta = false;
      if (data.status === "placed" || data.status === "accepted") nextTableStatus = "order_placed";
      else if (data.status === "preparing") nextTableStatus = "preparing";
      else if (data.status === "ready") nextTableStatus = "ready_to_serve";
      else if (data.status === "served") nextTableStatus = "occupied";
      else if (data.status === "cancelled") {
        if (noActiveOrdersRemain) {
          nextTableStatus = "available";
          clearTableMeta = true;
        }
      } else if (data.status === "completed") {
        if (noActiveOrdersRemain) {
          const since12h = new Date(Date.now() - 12 * 3_600_000).toISOString();
          const [tblRes, recentOrdersRes] = await Promise.all([
            db
              .from<{ id: string; status: TableStatus }>("dining_tables")
              .select("id, status")
              .eq("id", ord.table_id)
              .eq("business_id", data.businessId)
              .maybeSingle(),
            db
              .from<{ id: string; status: string; payment_status?: string | null }>("customer_orders")
              .select("id, status, payment_status")
              .eq("business_id", data.businessId)
              .eq("table_id", ord.table_id)
              .gte("created_at", since12h)
              .neq("status", "cancelled")
              .limit(100),
          ]);
          const curStatus = tblRes.data?.status;
          const sessionOrders = recentOrdersRes.data ?? [];
          const hasUnpaid =
            ord.payment_status !== "paid" ||
            sessionOrders.some((o) => o.id !== ord.id && o.payment_status !== "paid");
          if (!hasUnpaid) {
            if (curStatus === "bill_requested" || curStatus === "payment_pending") {
              nextTableStatus = "available";
              clearTableMeta = true;
            } else {
              nextTableStatus = "cleaning";
            }
          } else if (curStatus === "bill_requested") {
            nextTableStatus = "payment_pending";
          } else if (curStatus !== "payment_pending") {
            nextTableStatus = "cleaning";
          }
        }
      }
      if (nextTableStatus) {
        const tblPatch: Record<string, unknown> = {
          status: nextTableStatus,
          updated_at: nowIso,
        };
        if (clearTableMeta) {
          tblPatch["current_guests"] = 0;
          tblPatch["merged_into_id"] = null;
        }
        const tblUpd = await db
          .from("dining_tables")
          .update(tblPatch)
          .eq("id", ord.table_id)
          .eq("business_id", data.businessId);
        if (tblUpd.error) console.error("order status table sync failed:", tblUpd.error.message);
      }
    }

    const { error: evErr } = await db.from("order_status_events").insert({
      business_id: data.businessId,
      order_id: data.orderId,
      event_type: "order_status",
      from_status: ord.status,
      to_status: data.status,
      detail: data.note || `Order status → ${data.status}`,
      actor_id: userId,
    });
    if (evErr) console.error("order_status event log failed", evErr.message);
    return { ok: true };
  });

export interface StaffOpsPulse {
  kot: { newCount: number; accepted: number; preparing: number; ready: number; delayed: number } | null;
  bot: { active: number; ready: number } | null;
  waiterCalls: number | null;
  dispatch: { ready: number; active: number } | null;
  rooms: { arrivalsToday: number; departuresToday: number; enquiries: number } | null;
  housekeepingOpen: number | null;
  queueWaiting: number | null;
  serviceJobsOpen: number | null;
  ticketsOpen: number | null;
  lowStockCount: number | null;
  projectsActive: number | null;
  sessionsActive: number | null;
  shootsActive: number | null;
  workflowsOpen: number | null;
  assetsOut: number | null;
}

export const getStaffOpsPulse = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }): Promise<StaffOpsPulse> => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    const [canBiz, isAdmin, permRes] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      context.supabase
        .from("staff_members")
        .select("id, full_name, display_name, business_roles(permissions)")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
    ]);
    if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
    if (isAdmin.error) throw new Error(`Couldn't verify admin role: ${isAdmin.error.message}`);
    if (permRes.error) throw new Error(`Couldn't load staff permissions: ${permRes.error.message}`);
    const staffRec = permRes.data as {
      id?: string;
      full_name?: string;
      display_name?: string | null;
      business_roles?: { permissions?: string[] } | null;
    } | null;
    const myStaffId = staffRec?.id ?? null;
    const isAll = canBiz.data === true || isAdmin.data === true;
    const rolePerms = new Set<string>(
      (staffRec?.business_roles?.permissions ?? []) as string[],
    );
    const hasAny = (...ps: string[]) => isAll || ps.some((p) => rolePerms.has(p));

    const db = await dbAdmin();
    const [bizCapMetaRes, bizCapOvRes] = await Promise.all([
      db
        .from<{ business_type: string | null }>("businesses")
        .select("business_type")
        .eq("id", data.businessId)
        .maybeSingle(),
      db
        .from<{ capability_key: string; enabled: boolean }>("business_capabilities")
        .select("capability_key, enabled")
        .eq("business_id", data.businessId),
    ]);
    const bt = bizCapMetaRes.data?.business_type ?? "";
    const defCapsRes = await db
      .from<{ capability_key: string; enabled_by_default: boolean }>(
        "industry_capability_defaults",
      )
      .select("capability_key, enabled_by_default")
      .eq("business_type", bt);
    const capDefs: Record<string, boolean> = {};
    for (const row of defCapsRes.data ?? []) {
      capDefs[row.capability_key] = Boolean(row.enabled_by_default);
    }
    const capOvs: Record<string, boolean> = {};
    for (const row of bizCapOvRes.data ?? []) {
      capOvs[row.capability_key] = Boolean(row.enabled);
    }
    const canFoodKot = !bt || hasCapability(bt, "food_kot", capOvs, capDefs);
    const canFoodBot = !bt || hasCapability(bt, "food_bot", capOvs, capDefs);
    const canFoodTables = !bt || hasCapability(bt, "food_tables", capOvs, capDefs);

    const showKot =
      canFoodKot &&
      hasAny("kitchen.manage", "tables.manage", "orders.manage", "bookings.view", "bookings.manage", "queue.manage");
    const showBot =
      canFoodBot &&
      hasAny("bar.manage", "tables.manage", "orders.manage", "bookings.view", "bookings.manage", "queue.manage");
    const showWaiter =
      canFoodTables &&
      hasAny("tables.manage", "orders.manage", "bookings.manage", "pos.operate");
    const showDispatch = hasAny("delivery.manage", "orders.manage", "tables.manage", "pos.operate", "shop.manage");
    const showRooms = hasAny("rooms.manage", "bookings.view", "bookings.manage");
    const showHousekeeping = hasAny("housekeeping.manage", "rooms.manage", "bookings.manage");
    const showQueue = hasAny("queue.manage", "bookings.view", "bookings.manage");
    const showJobsAll = hasAny("service_jobs.manage", "bookings.manage", "projects.manage");
    const showJobs = showJobsAll || Boolean(myStaffId);
    const showTickets = hasAny("support.view", "support.manage");
    const showStock = hasAny("inventory.view", "inventory.manage", "purchasing.manage");
    const showProjectsAll = hasAny("projects.view", "projects.manage");
    const showShootsAll = hasAny("shoots.manage", "projects.view", "projects.manage");
    const showWorkflowsAll = hasAny("workflows.manage");

    const today = new Date().toISOString().slice(0, 10);
    const nowMs = Date.now();
    const [
      ticketsRes,
      ordersRes,
      billTblRes,
      waiterOrdersRes,
      callEvRes,
      ackEvRes,
      roomRes,
      indRes,
      queueRes,
      supportRes,
      prodRes,
      projectsRes,
      projSessRes,
      shootsRes,
      wfRes,
      allocRes,
    ] = await Promise.all([
      showKot || showBot
        ? db
            .from<{
              ticket_kind: "kot" | "bot";
              status: TicketStatus;
              created_at: string;
              target_prep_min: number;
            }>("kot_tickets")
            .select("ticket_kind, status, created_at, target_prep_min")
            .eq("business_id", data.businessId)
            .not("status", "in", '("served","cancelled")')
            .limit(300)
        : Promise.resolve({ data: null, error: null }),
      showDispatch
        ? db
            .from<{ status: string; mode: string }>("customer_orders")
            .select("status, mode")
            .eq("business_id", data.businessId)
            .in("status", ["placed", "accepted", "preparing", "ready"])
            .limit(300)
        : Promise.resolve({ data: null, error: null }),
      showWaiter
        ? db
            .from<WaiterCallSourceTable>("dining_tables")
            .select("id, label, status, updated_at")
            .eq("business_id", data.businessId)
            .eq("status", "bill_requested")
        : Promise.resolve({ data: null, error: null }),
      showWaiter
        ? db
            .from<WaiterCallSourceOrder>("customer_orders")
            .select("id, table_id, table_label, status, payment_status, updated_at, created_at")
            .eq("business_id", data.businessId)
            .gte("created_at", new Date(nowMs - 24 * 3_600_000).toISOString())
            .limit(300)
        : Promise.resolve({ data: null, error: null }),
      showWaiter
        ? db
            .from<WaiterCallSourceEvent>("order_status_events")
            .select("id, order_id, detail, created_at")
            .eq("business_id", data.businessId)
            .eq("event_type", "waiter_assistance")
            .gte("created_at", new Date(nowMs - 6 * 3_600_000).toISOString())
            .limit(50)
        : Promise.resolve({ data: null, error: null }),
      showWaiter
        ? db
            .from<WaiterAckSourceEvent>("order_status_events")
            .select("order_id, created_at")
            .eq("business_id", data.businessId)
            .eq("event_type", "waiter_call_ack")
            .gte("created_at", new Date(nowMs - 24 * 3_600_000).toISOString())
            .limit(150)
        : Promise.resolve({ data: null, error: null }),
      showRooms
        ? db
            .from<{ check_in: string; check_out: string; status: string }>("room_reservations")
            .select("check_in, check_out, status")
            .eq("business_id", data.businessId)
            .not("status", "in", '("cancelled","checked_out")')
            .limit(300)
        : Promise.resolve({ data: null, error: null }),
      showHousekeeping || showJobs
        ? db
            .from<{ industry_key: string; record_type: string; status: string; staff_id: string | null; meta: unknown }>(
              "industry_module_records",
            )
            .select("industry_key, record_type, status, staff_id, meta")
            .eq("business_id", data.businessId)
            .in("status", ["open", "in_progress", "approved"])
            .limit(300)
        : Promise.resolve({ data: null, error: null }),
      showQueue
        ? db
            .from<{ id: string }>("queue_tokens")
            .select("id")
            .eq("business_id", data.businessId)
            .eq("status", "waiting")
            .limit(300)
        : Promise.resolve({ data: null, error: null }),
      showTickets
        ? db
            .from<{ id: string }>("support_tickets")
            .select("id")
            .eq("business_id", data.businessId)
            .in("status", ["open", "pending"])
            .limit(300)
        : Promise.resolve({ data: null, error: null }),
      showStock
        ? db
            .from<{ stock_qty: number; reorder_level?: number | null }>("products")
            .select("stock_qty, reorder_level")
            .eq("business_id", data.businessId)
            .limit(500)
        : Promise.resolve({ data: null, error: null }),
      showProjectsAll || myStaffId
        ? db
            .from<{ id: string; manager_staff_id: string | null; status: string; custom: unknown }>("projects")
            .select("id, manager_staff_id, status, custom")
            .eq("business_id", data.businessId)
            .not("status", "in", '("completed","cancelled")')
            .limit(200)
        : Promise.resolve({ data: null, error: null }),
      showProjectsAll || myStaffId
        ? db
            .from<{ id: string; project_id: string; assigned_staff: unknown; custom_values: unknown }>("universal_project_sessions")
            .select("id, project_id, assigned_staff, custom_values")
            .eq("business_id", data.businessId)
            .not("status", "in", '("completed","delivered","cancelled")')
            .limit(400)
        : Promise.resolve({ data: null, error: null }),
      showShootsAll || myStaffId
        ? db
            .from<{ id: string }>("studio_shoots")
            .select("id")
            .eq("business_id", data.businessId)
            .not("status", "in", '("delivered","cancelled")')
            .limit(200)
        : Promise.resolve({ data: null, error: null }),
      showWorkflowsAll || myStaffId
        ? db
            .from<{ id: string; assignee_staff_id: string | null }>("workflow_items")
            .select("id, assignee_staff_id")
            .eq("business_id", data.businessId)
            .not("status", "in", '("completed","done","cancelled","rejected","closed")')
            .limit(200)
        : Promise.resolve({ data: null, error: null }),
      isAll || myStaffId
        ? db
            .from<{ id: string; staff_id: string | null; status: string }>("asset_allocations")
            .select("id, staff_id, status")
            .eq("business_id", data.businessId)
            .in("status", ["reserved", "checked_out"])
            .limit(200)
        : Promise.resolve({ data: null, error: null }),
    ]);

    const pulseResults: [string, { error: { message: string } | null }][] = [
      ["tickets", ticketsRes],
      ["orders", ordersRes],
      ["tables", billTblRes],
      ["waiter orders", waiterOrdersRes],
      ["waiter calls", callEvRes],
      ["waiter call acknowledgements", ackEvRes],
      ["room stays", roomRes],
      ["housekeeping & service jobs", indRes],
      ["queue", queueRes],
      ["support tickets", supportRes],
      ["stock", prodRes],
    ];
    for (const [label, res] of pulseResults) {
      if (res.error) throw new Error(`Couldn't load ${label}: ${res.error.message}`);
    }

    const tList = ticketsRes.data ?? [];
    const kotList = tList.filter((t) => t.ticket_kind === "kot");
    const botList = tList.filter((t) => t.ticket_kind === "bot");

    const activeWaiterCallsCount = showWaiter
      ? resolveActiveWaiterCalls({
          tables: billTblRes.data ?? [],
          orders: waiterOrdersRes.data ?? [],
          callEvents: callEvRes.data ?? [],
          ackEvents: ackEvRes.data ?? [],
        }).length
      : null;

    const indList = indRes.data ?? [];
    const hkOpen = indList.filter(
      (r) => r.industry_key === "hotel" && r.record_type === "housekeeping",
    ).length;
    const jobsAllOpen = indList.filter(
      (r) => r.record_type !== "shoot_crew" && !(r.industry_key === "hotel" && r.record_type === "housekeeping"),
    );
    const jobsOpen = showJobsAll
      ? jobsAllOpen.length
      : myStaffId
        ? jobsAllOpen.filter((r) => r.staff_id === myStaffId).length
        : 0;

    const staffNameTokens = new Set(
      [staffRec?.full_name ?? "", staffRec?.display_name ?? "", myStaffId ?? ""]
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    );
    const sessionForStaff = (s: { assigned_staff?: unknown; custom_values?: unknown }) => {
      if (!myStaffId) return false;
      if (Array.isArray(s.assigned_staff)) {
        for (const v of s.assigned_staff) {
          const clean = String(v ?? "").trim().toLowerCase();
          if (clean && staffNameTokens.has(clean)) return true;
        }
      }
      const cv =
        s.custom_values && typeof s.custom_values === "object" && !Array.isArray(s.custom_values)
          ? (s.custom_values as Record<string, unknown>)
          : null;
      for (const ct of normalizeCategoryTeams(cv?.["category_teams"])) {
        if (ct.staffIds.includes(myStaffId) || ct.staffNames.some((n) => staffNameTokens.has(n.trim().toLowerCase()))) {
          return true;
        }
      }
      return false;
    };

    const allSessions = projSessRes.data ?? [];
    const mySessionProjIds = new Set(allSessions.filter(sessionForStaff).map((s) => s.project_id));
    const allProjects = projectsRes.data ?? [];
    const projectsCount = showProjectsAll
      ? allProjects.length
      : myStaffId
        ? allProjects.filter((p) => {
            if (p.manager_staff_id === myStaffId || mySessionProjIds.has(p.id)) return true;
            const custom = p.custom && typeof p.custom === "object" && !Array.isArray(p.custom) ? (p.custom as Record<string, unknown>) : {};
            if (Array.isArray(custom["team_ids"]) && custom["team_ids"].some((id) => String(id) === myStaffId)) return true;
            return normalizeCategoryTeams(custom["category_teams"]).some((ct) => ct.staffIds.includes(myStaffId));
          }).length
        : 0;
    const sessionsCount = showProjectsAll
      ? allSessions.length
      : myStaffId
        ? allSessions.filter(sessionForStaff).length
        : 0;

    const myCrewShootIds = new Set<string>();
    if (myStaffId) {
      for (const rec of indList) {
        if (rec.record_type !== "shoot_crew" || rec.staff_id !== myStaffId) continue;
        const meta = rec.meta && typeof rec.meta === "object" && !Array.isArray(rec.meta) ? (rec.meta as Record<string, unknown>) : {};
        const sid = typeof meta["shoot_id"] === "string" ? meta["shoot_id"] : "";
        if (sid) myCrewShootIds.add(sid);
      }
    }
    const allShoots = shootsRes.data ?? [];
    const shootsCount = showShootsAll
      ? allShoots.length
      : myCrewShootIds.size > 0
        ? allShoots.filter((s) => myCrewShootIds.has(s.id)).length
        : 0;

    const allWfs = wfRes.data ?? [];
    const workflowsCount = showWorkflowsAll
      ? allWfs.length
      : myStaffId
        ? allWfs.filter((w) => w.assignee_staff_id === myStaffId).length
        : 0;

    const allAllocs = allocRes.data ?? [];
    const assetsCount = isAll
      ? allAllocs.length
      : myStaffId
        ? allAllocs.filter((a) => a.staff_id === myStaffId).length
        : 0;

    const dOrders = (ordersRes.data ?? []).filter((o) =>
      ["takeaway", "pickup", "delivery", "online"].includes(o.mode),
    );
    const roomsList = roomRes.data ?? [];
    const lowStock = (prodRes.data ?? []).filter(
      (p) => Number(p.stock_qty ?? 0) <= Number(p.reorder_level ?? 5),
    ).length;

    return {
      kot: showKot
        ? {
            newCount: kotList.filter((t) => t.status === "new").length,
            accepted: kotList.filter((t) => t.status === "accepted").length,
            preparing: kotList.filter((t) => t.status === "preparing").length,
            ready: kotList.filter((t) => t.status === "ready").length,
            delayed: kotList.filter(
              (t) =>
                t.status !== "ready" &&
                (nowMs - new Date(t.created_at).getTime()) / 60_000 > t.target_prep_min,
            ).length,
          }
        : null,
      bot: showBot
        ? {
            active: botList.length,
            ready: botList.filter((t) => t.status === "ready").length,
          }
        : null,
      waiterCalls: activeWaiterCallsCount,
      dispatch: showDispatch
        ? {
            ready: dOrders.filter((o) => o.status === "ready").length,
            active: dOrders.length,
          }
        : null,
      rooms: showRooms
        ? {
            arrivalsToday: roomsList.filter((r) => r.check_in === today && r.status !== "checked_in")
              .length,
            departuresToday: roomsList.filter(
              (r) => r.check_out === today && r.status === "checked_in",
            ).length,
            enquiries: roomsList.filter((r) => r.status === "enquiry").length,
          }
        : null,
      housekeepingOpen: showHousekeeping ? hkOpen : null,
      queueWaiting: showQueue ? (queueRes.data?.length ?? 0) : null,
      serviceJobsOpen: showJobs && (showJobsAll || jobsOpen > 0) ? jobsOpen : null,
      ticketsOpen: showTickets ? (supportRes.data?.length ?? 0) : null,
      lowStockCount: showStock ? lowStock : null,
      projectsActive: showProjectsAll || projectsCount > 0 ? projectsCount : null,
      sessionsActive: showProjectsAll || sessionsCount > 0 ? sessionsCount : null,
      shootsActive: showShootsAll || shootsCount > 0 ? shootsCount : null,
      workflowsOpen: showWorkflowsAll || workflowsCount > 0 ? workflowsCount : null,
      assetsOut: isAll || assetsCount > 0 ? assetsCount : null,
    };
  });

// ---------- Master Admin Control Tower ----------
export const getAdminOpsControlTower = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    const { data: isAdmin, error: adminErr } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (adminErr) throw new Error(adminErr.message);
    if (isAdmin !== true)
      throw new Error("Only Master Admin can view the Operations Control Tower.");
    const db = await dbAdmin();
    const [
      modulesRes,
      totalOrdersRes,
      paidOrders,
      kotCountRes,
      botCountRes,
      printersCountRes,
      eventsRes,
    ] = await Promise.all([
      db
        .from<{ module_key: string; label: string; enabled_globally: boolean; min_plan: string }>(
          "platform_ops_modules",
        )
        .select("*")
        .order("label"),
      db
        .from("customer_orders")
        .select("id", { count: "exact", head: true }),
      readAllPages<{ id: string; grand_total: number }>((from, to) =>
        db
          .from<{ id: string; grand_total: number }>("customer_orders")
          .select("id, grand_total")
          .eq("payment_status", "paid")
          .order("id")
          .range(from, to),
      ),
      db
        .from("kot_tickets")
        .select("id", { count: "exact", head: true })
        .eq("ticket_kind", "kot"),
      db
        .from("kot_tickets")
        .select("id", { count: "exact", head: true })
        .eq("ticket_kind", "bot"),
      db
        .from("hardware_printers")
        .select("id", { count: "exact", head: true }),
      db
        .from<{
          id: string;
          business_id: string;
          event_type: string;
          detail: string;
          created_at: string;
        }>("order_status_events")
        .select("id, business_id, event_type, detail, created_at")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    if (modulesRes.error) throw new Error(modulesRes.error.message);
    if (totalOrdersRes.error) throw new Error(totalOrdersRes.error.message);
    if (kotCountRes.error) throw new Error(kotCountRes.error.message);
    if (botCountRes.error) throw new Error(botCountRes.error.message);
    if (printersCountRes.error) throw new Error(printersCountRes.error.message);
    if (eventsRes.error) throw new Error(eventsRes.error.message);
    return {
      modules: modulesRes.data ?? [],
      metrics: {
        totalOrders: totalOrdersRes.count ?? 0,
        paidVolume:
          Math.round(
            paidOrders.reduce((s, o) => s + Number(o.grand_total ?? 0), 0) * 100,
          ) / 100,
        kotCount: kotCountRes.count ?? 0,
        botCount: botCountRes.count ?? 0,
        printersConfigured: printersCountRes.count ?? 0,
      },
      recentEvents: eventsRes.data ?? [],
    };
  });

export const adminToggleGlobalOpsModule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ moduleKey: z.string().min(1).max(40), enabled: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    const { data: isAdmin, error: adminErr } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (adminErr) throw new Error(adminErr.message);
    if (isAdmin !== true) throw new Error("Only Master Admin can update global modules.");
    const db = await dbAdmin();
    const { error } = await db
      .from("platform_ops_modules")
      .update({ enabled_globally: data.enabled, updated_at: new Date().toISOString() })
      .eq("module_key", data.moduleKey);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Rooms & Housekeeping Staff Server Functions ----------
const ROOM_READ_PERMS = ["rooms.manage", "housekeeping.manage", "bookings.view", "bookings.manage"];
const ROOM_WRITE_PERMS = ["rooms.manage", "housekeeping.manage", "bookings.manage"];

export interface StaffRoomTypeRow {
  id: string;
  business_id: string;
  name: string;
  capacity: number;
  rooms_count: number;
  base_rate: number;
  is_active: boolean;
  description: string;
  position: number;
  image_url?: string;
}

export interface StaffRoomReservationRow {
  id: string;
  business_id: string;
  room_type_id: string;
  check_in: string;
  check_out: string;
  rooms: number;
  guests: number;
  guest_name: string;
  guest_phone: string;
  guest_email: string;
  note: string;
  rate: number;
  total: number | null;
  status: string;
  source: string;
}

const stayStatusEnum = z.enum([
  "enquiry",
  "confirmed",
  "checked_in",
  "checked_out",
  "cancelled",
]);

export const listRoomWorkspaceForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        sinceDays: z.number().int().min(0).max(3650).default(60),
        openOnly: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, ROOM_READ_PERMS, {
      write: false,
    });
    const db = await dbAdmin();
    let resQ = db
      .from<StaffRoomReservationRow>("room_reservations")
      .select("*")
      .eq("business_id", data.businessId)
      .order("check_in")
      .limit(500);
    if (data.openOnly) {
      resQ = resQ.not("status", "in", '("cancelled","checked_out")');
    } else if (data.sinceDays > 0) {
      const cutoff = new Date(Date.now() - data.sinceDays * 86_400_000).toISOString().slice(0, 10);
      resQ = resQ.gte("check_out", cutoff);
    }
    const [typesRes, resRes] = await Promise.all([
      db
        .from<StaffRoomTypeRow>("room_types")
        .select("*")
        .eq("business_id", data.businessId)
        .order("position")
        .order("name"),
      resQ,
    ]);
    if (typesRes.error) throw new Error(typesRes.error.message);
    if (resRes.error) throw new Error(resRes.error.message);
    return {
      types: typesRes.data ?? [],
      res: resRes.data ?? [],
    };
  });

export const saveRoomTypeForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid.optional(),
        name: z.string().trim().min(1).max(120).optional(),
        capacity: z.number().int().min(1).max(20).optional(),
        rooms_count: z.number().int().min(0).max(1000).optional(),
        base_rate: z.number().min(0).max(100_000_000).optional(),
        is_active: z.boolean().optional(),
        description: z.string().max(1000).optional(),
        image_url: z.string().max(1000).optional(),
        position: z.number().int().min(0).max(10000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, ROOM_WRITE_PERMS);
    const db = await dbAdmin();
    if (data.id) {
      const patch: Record<string, unknown> = {};
      if (data.name !== undefined) patch["name"] = data.name;
      if (data.capacity !== undefined) patch["capacity"] = data.capacity;
      if (data.rooms_count !== undefined) patch["rooms_count"] = data.rooms_count;
      if (data.base_rate !== undefined) patch["base_rate"] = data.base_rate;
      if (data.is_active !== undefined) patch["is_active"] = data.is_active;
      if (data.description !== undefined) patch["description"] = data.description;
      if (data.image_url !== undefined) patch["image_url"] = data.image_url;
      if (data.position !== undefined) patch["position"] = data.position;
      const { data: row, error } = await db
        .from<StaffRoomTypeRow>("room_types")
        .update(patch)
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .select("*")
        .single();
      if (error || !row) throw new Error(error?.message ?? "Room type not found.");
      return row;
    }
    if (!data.name) throw new Error("Room type name is required.");
    const insertRow: Record<string, unknown> = {
      business_id: data.businessId,
      name: data.name,
      capacity: data.capacity ?? 2,
      rooms_count: data.rooms_count ?? 1,
      base_rate: data.base_rate ?? 0,
      is_active: data.is_active ?? true,
      description: data.description ?? "",
      position: data.position ?? 0,
    };
    if (data.image_url !== undefined) insertRow["image_url"] = data.image_url;
    const { data: row, error } = await db
      .from<StaffRoomTypeRow>("room_types")
      .insert(insertRow)
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to create room type.");
    return row;
  });

export const deleteRoomTypeForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, ROOM_WRITE_PERMS);
    const db = await dbAdmin();
    const { error } = await db
      .from("room_types")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) {
      throw new Error(
        error.code === "23503"
          ? "This room type has reservations — switch it off instead"
          : error.message,
      );
    }
    return { ok: true };
  });

export const updateRoomReservationStatusForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, id: uuid, status: stayStatusEnum }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, ROOM_WRITE_PERMS);
    const db = await dbAdmin();
    const { error } = await db
      .from("room_reservations")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveRoomReservationForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        room_type_id: uuid,
        check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        rooms: z.number().int().min(1).max(100).default(1),
        guests: z.number().int().min(1).max(500).default(2),
        guest_name: z.string().trim().min(1).max(120),
        guest_phone: z.string().max(30).default(""),
        guest_email: z.string().max(120).default(""),
        note: z.string().max(600).default(""),
        rate: z.number().min(0).max(100_000_000).optional(),
        status: stayStatusEnum.default("confirmed"),
        source: z.string().max(40).default("manual"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, ROOM_WRITE_PERMS);
    const db = await dbAdmin();
    const { data: roomType, error: rtErr } = await db
      .from<{ id: string; base_rate: number }>("room_types")
      .select("id, base_rate")
      .eq("id", data.room_type_id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (rtErr) throw new Error(rtErr.message);
    if (!roomType) throw new Error("Room type not found for this business.");
    const { data: row, error } = await db
      .from<StaffRoomReservationRow>("room_reservations")
      .insert({
        business_id: data.businessId,
        room_type_id: data.room_type_id,
        check_in: data.check_in,
        check_out: data.check_out,
        rooms: data.rooms,
        guests: data.guests,
        guest_name: data.guest_name,
        guest_phone: data.guest_phone,
        guest_email: data.guest_email,
        note: data.note,
        rate: data.rate ?? Number(roomType.base_rate ?? 0),
        status: data.status,
        source: data.source,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to save reservation.");
    return row;
  });

// ---------- Photo Shoots Staff Server Functions ----------
const SHOOT_READ_PERMS = ["shoots.manage", "projects.view", "projects.manage"];
const SHOOT_WRITE_PERMS = ["shoots.manage", "projects.manage"];

export interface StaffShootRow {
  id: string;
  business_id: string;
  title: string;
  client_name: string;
  client_phone: string;
  client_email: string;
  package_id: string | null;
  shoot_date: string | null;
  shoot_time: string;
  location: string;
  status: string;
  amount_total: number;
  gallery_url: string;
  gallery_shared: boolean;
  gallery_token: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface StaffShootPackageRow {
  id: string;
  business_id: string;
  name: string;
  price: number;
  hours: number;
  deliverables: string;
  description: string;
  is_active: boolean;
  position: number;
  created_at: string;
}

export interface StaffShootPaymentRow {
  id: string;
  business_id: string;
  shoot_id: string;
  amount: number;
  method: string;
  note: string;
  paid_on: string;
  created_at: string;
}

const shootStatusEnum = z.enum([
  "enquiry",
  "booked",
  "shot",
  "editing",
  "delivered",
  "cancelled",
]);

export const listShootsWorkspaceForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    const [canBiz, isAdmin, permOk, staffSelfRes] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      context.supabase.rpc("has_any_business_permission", {
        _business_id: data.businessId,
        _permissions: SHOOT_READ_PERMS,
      }),
      context.supabase
        .from("staff_members")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
    ]);
    if (canBiz.error) throw new Error(canBiz.error.message);
    if (isAdmin.error) throw new Error(isAdmin.error.message);
    if (permOk.error) throw new Error(permOk.error.message);

    const canViewAll = canBiz.data === true || isAdmin.data === true || permOk.data === true;
    const canWriteRes =
      canBiz.data === true || isAdmin.data === true
        ? { data: true }
        : await context.supabase.rpc("has_any_business_permission", {
            _business_id: data.businessId,
            _permissions: SHOOT_WRITE_PERMS,
          });
    const canWrite = canWriteRes.data === true;
    const myStaffId = (staffSelfRes.data as { id?: string } | null)?.id ?? null;

    if (!canViewAll && !myStaffId) {
      throw new Error("You don't have permission to access this operations view.");
    }

    const db = await dbAdmin();
    const [shoots, pkgRes, payments, staffRes, crewRows] = await Promise.all([
      readAllPages<StaffShootRow>((from, to) =>
        db
          .from<StaffShootRow>("studio_shoots")
          .select("*")
          .eq("business_id", data.businessId)
          .order("shoot_date", { ascending: true, nullsFirst: false })
          .order("id")
          .range(from, to),
      ),
      db
        .from<StaffShootPackageRow>("studio_packages")
        .select("*")
        .eq("business_id", data.businessId)
        .order("position")
        .order("name"),
      canViewAll
        ? readAllPages<StaffShootPaymentRow>((from, to) =>
            db
              .from<StaffShootPaymentRow>("studio_payments")
              .select("*")
              .eq("business_id", data.businessId)
              .order("id")
              .range(from, to),
          )
        : Promise.resolve([] as StaffShootPaymentRow[]),
      db
        .from<{
          id: string;
          full_name: string;
          display_name?: string | null;
          branch_id: string | null;
          business_roles?: { name?: string | null } | { name?: string | null }[] | null;
        }>("staff_members")
        .select("id, full_name, display_name, branch_id, business_roles(name)")
        .eq("business_id", data.businessId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("full_name"),
      readAllPages<{
        id: string;
        staff_id: string | null;
        meta: Record<string, JsonValue> | null;
        status: string;
        due_date: string | null;
      }>((from, to) =>
        db
          .from<{
            id: string;
            staff_id: string | null;
            meta: Record<string, JsonValue> | null;
            status: string;
            due_date: string | null;
          }>("industry_module_records")
          .select("id, staff_id, meta, status, due_date")
          .eq("business_id", data.businessId)
          .eq("record_type", "shoot_crew")
          .order("id")
          .range(from, to),
      ),
    ]);
    if (pkgRes.error) throw new Error(pkgRes.error.message);
    if (staffRes.error) throw new Error(staffRes.error.message);

    const staff = (staffRes.data ?? []).map((s) => {
      const br = Array.isArray(s.business_roles) ? s.business_roles[0] : s.business_roles;
      const displayName = (s.display_name ?? "").trim();
      return {
        id: s.id,
        full_name: displayName || s.full_name,
        role_name: (br?.name ?? "").trim(),
        branch_id: s.branch_id ?? null,
      };
    });

    const staffNameMap = new Map(staff.map((s) => [s.id, s.full_name]));
    const missingStaffIds = [
      ...new Set(
        crewRows
          .map((c) => c.staff_id)
          .filter((id): id is string => Boolean(id && !staffNameMap.has(id))),
      ),
    ];
    if (missingStaffIds.length > 0) {
      for (const chunk of chunkIds(missingStaffIds, 100)) {
        const extraStaff = await db
          .from<{ id: string; full_name: string; display_name?: string | null }>("staff_members")
          .select("id, full_name, display_name")
          .eq("business_id", data.businessId)
          .in("id", chunk);
        if (extraStaff.error) throw new Error(extraStaff.error.message);
        for (const s of extraStaff.data ?? []) {
          const displayName = (s.display_name ?? "").trim();
          staffNameMap.set(s.id, displayName || s.full_name);
        }
      }
    }

    const crewByShoot: Record<
      string,
      {
        id: string;
        staff_id: string;
        staff_name: string;
        role_category: string;
        shoot_category: string;
      }[]
    > = {};
    const shootCategories: Record<string, string> = {};
    const myShootIds = new Set<string>();

    for (const row of crewRows) {
      const meta =
        row.meta && typeof row.meta === "object" && !Array.isArray(row.meta) ? row.meta : {};
      const shootId = typeof meta["shoot_id"] === "string" ? meta["shoot_id"].trim() : "";
      if (!shootId) continue;
      if (myStaffId && row.staff_id === myStaffId) myShootIds.add(shootId);
      const shootCategory =
        typeof meta["shoot_category"] === "string" ? meta["shoot_category"].trim() : "";
      if (shootCategory && !shootCategories[shootId]) {
        shootCategories[shootId] = shootCategory;
      }
      if (!row.staff_id) continue;
      const roleCategory =
        typeof meta["role_category"] === "string" && meta["role_category"].trim()
          ? meta["role_category"].trim()
          : "Crew";
      const list = crewByShoot[shootId] ?? [];
      list.push({
        id: row.id,
        staff_id: row.staff_id,
        staff_name: staffNameMap.get(row.staff_id) ?? "Team member",
        role_category: roleCategory,
        shoot_category: shootCategory,
      });
      crewByShoot[shootId] = list;
    }

    const filteredShoots = canViewAll ? shoots : shoots.filter((s) => myShootIds.has(s.id));

    return {
      shoots: filteredShoots,
      packages: pkgRes.data ?? [],
      payments,
      staff,
      crewByShoot,
      shootCategories,
      canWrite,
    };
  });

export const saveStudioShootForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid.optional(),
        title: z.string().trim().min(1).max(120),
        client_name: z.string().trim().min(1).max(80),
        client_phone: z.string().max(30).default(""),
        client_email: z.string().max(120).default(""),
        package_id: uuid.nullable().default(null),
        shoot_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
        shoot_time: z.string().max(40).default(""),
        location: z.string().max(200).default(""),
        status: shootStatusEnum.default("enquiry"),
        amount_total: z.number().min(0).max(100_000_000).default(0),
        gallery_url: z.string().max(1000).default(""),
        gallery_shared: z.boolean().default(false),
        notes: z.string().max(1000).default(""),
        shootCategory: z.string().max(80).optional(),
        crewAssignments: z
          .array(
            z.object({
              staffId: uuid,
              roleCategory: z.string().trim().min(1).max(60),
            }),
          )
          .max(30)
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(
      context.supabase,
      data.businessId,
      SHOOT_WRITE_PERMS,
    );
    const db = await dbAdmin();
    if (data.gallery_url && !/^https:\/\/\S+$/.test(data.gallery_url.trim())) {
      throw new Error("Gallery link must be a full https:// URL.");
    }
    const uniqueCrewStaffIds = [...new Set((data.crewAssignments ?? []).map((c) => c.staffId))];
    await Promise.all([
      assertTenantRef(db, "studio_packages", data.package_id, data.businessId, "Package"),
      ...uniqueCrewStaffIds.map((staffId) =>
        assertTenantRef(db, "staff_members", staffId, data.businessId, "Staff member", {
          activeOnly: true,
          status: "active",
        }),
      ),
    ]);
    const row = {
      business_id: data.businessId,
      title: data.title,
      client_name: data.client_name,
      client_phone: data.client_phone,
      client_email: data.client_email,
      package_id: data.package_id,
      shoot_date: data.shoot_date,
      shoot_time: data.shoot_time,
      location: data.location,
      status: data.status,
      amount_total: data.amount_total,
      gallery_url: data.gallery_url.trim(),
      gallery_shared: data.gallery_shared && data.gallery_url.trim() !== "",
      notes: data.notes,
      updated_at: new Date().toISOString(),
    };
    const res = data.id
      ? await db
          .from<StaffShootRow>("studio_shoots")
          .update(row)
          .eq("id", data.id)
          .eq("business_id", data.businessId)
          .select("*")
          .single()
      : await db.from<StaffShootRow>("studio_shoots").insert(row).select("*").single();
    if (res.error || !res.data) throw new Error(res.error?.message ?? "Failed to save shoot.");

    const crewStatus =
      res.data.status === "delivered"
        ? "completed"
        : res.data.status === "cancelled"
          ? "cancelled"
          : "open";
    const shootCategory = (data.shootCategory ?? "").trim();

    if (data.crewAssignments !== undefined) {
      const { error: delErr } = await db
        .from("industry_module_records")
        .delete()
        .eq("business_id", data.businessId)
        .eq("record_type", "shoot_crew")
        .eq("meta->>shoot_id", res.data.id);
      if (delErr) throw new Error(`Couldn't clear previous shoot crew: ${delErr.message}`);

      const seenPairs = new Set<string>();
      const dedupedCrew = data.crewAssignments.filter((c) => {
        const key = `${c.staffId}:${c.roleCategory.trim().toLowerCase()}`;
        if (seenPairs.has(key)) return false;
        seenPairs.add(key);
        return true;
      });
      if (dedupedCrew.length > 0) {
        const crewInsert = dedupedCrew.map((c) => ({
          business_id: data.businessId,
          industry_key: "services",
          record_type: "shoot_crew",
          staff_id: c.staffId,
          title: res.data!.title,
          due_date: res.data!.shoot_date,
          amount: 0,
          status: crewStatus,
          created_by: userId,
          meta: {
            shoot_id: res.data!.id,
            shoot_category: shootCategory,
            role_category: c.roleCategory.trim(),
            client_name: res.data!.client_name,
            client_phone: res.data!.client_phone,
            location: res.data!.location,
            scheduled_time: res.data!.shoot_time,
          },
        }));
        const { error: insErr } = await db
          .from("industry_module_records")
          .insert(crewInsert);
        if (insErr) throw new Error(`Couldn't save shoot crew: ${insErr.message}`);
      }
    } else if (data.id) {
      const { data: existingCrew, error: existingErr } = await db
        .from<{ id: string; meta: Record<string, JsonValue> | null }>("industry_module_records")
        .select("id, meta")
        .eq("business_id", data.businessId)
        .eq("record_type", "shoot_crew")
        .eq("meta->>shoot_id", res.data.id);
      if (existingErr) throw new Error(`Couldn't load shoot crew: ${existingErr.message}`);
      const nowIso = new Date().toISOString();
      await Promise.all(
        (existingCrew ?? []).map(async (cr) => {
          const baseMeta =
            cr.meta && typeof cr.meta === "object" && !Array.isArray(cr.meta) ? cr.meta : {};
          const nextMeta: Record<string, JsonValue> = {
            ...baseMeta,
            client_name: res.data!.client_name,
            client_phone: res.data!.client_phone,
            location: res.data!.location,
            scheduled_time: res.data!.shoot_time,
            ...(data.shootCategory !== undefined ? { shoot_category: shootCategory } : {}),
          };
          const { error: updErr } = await db
            .from("industry_module_records")
            .update({
              title: res.data!.title,
              due_date: res.data!.shoot_date,
              status: crewStatus,
              meta: nextMeta,
              updated_at: nowIso,
            })
            .eq("id", cr.id)
            .eq("business_id", data.businessId);
          if (updErr) throw new Error(`Couldn't sync shoot crew: ${updErr.message}`);
        }),
      );
    }

    return res.data;
  });

export const saveStudioPackageForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid.optional(),
        name: z.string().trim().min(1).max(120).optional(),
        price: z.number().min(0).max(100_000_000).optional(),
        hours: z.number().min(0).max(1000).optional(),
        deliverables: z.string().max(600).optional(),
        is_active: z.boolean().optional(),
        position: z.number().int().min(0).max(10000).optional(),
        copyFromServices: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, SHOOT_WRITE_PERMS);
    const db = await dbAdmin();
    if (data.copyFromServices) {
      const [svcRes, pkgRes] = await Promise.all([
        db
          .from<{
            name: string;
            description: string | null;
            service_category?: string | null;
            sub_services?: string[] | null;
          }>("business_services")
          .select("name, description, service_category, sub_services")
          .eq("business_id", data.businessId)
          .order("position"),
        db
          .from<{ name: string }>("studio_packages")
          .select("name")
          .eq("business_id", data.businessId),
      ]);
      if (svcRes.error) throw new Error(svcRes.error.message);
      if (pkgRes.error) throw new Error(pkgRes.error.message);
      const existing = pkgRes.data ?? [];
      const expanded = buildMenuImportRowsFromSetup({
        businessId: data.businessId,
        setupServices: svcRes.data ?? [],
        existingNames: existing.map((p) => p.name),
        startPosition: existing.length,
      });
      const rows = expanded.map((item) => ({
        business_id: data.businessId,
        name: item.name,
        deliverables: (item.category
          ? item.description
            ? `${item.category} — ${item.description}`
            : item.category
          : item.description
        ).slice(0, 600),
        price: 0,
        position: item.position,
      }));
      if (rows.length > 0) {
        const ins = await db.from("studio_packages").insert(rows);
        if (ins.error) throw new Error(ins.error.message);
      }
      return { copied: rows.length };
    }
    if (data.id) {
      const patch: Record<string, unknown> = {};
      if (data.name !== undefined) patch["name"] = data.name;
      if (data.price !== undefined) patch["price"] = data.price;
      if (data.hours !== undefined) patch["hours"] = data.hours;
      if (data.deliverables !== undefined) patch["deliverables"] = data.deliverables;
      if (data.is_active !== undefined) patch["is_active"] = data.is_active;
      if (data.position !== undefined) patch["position"] = data.position;
      const { data: row, error } = await db
        .from<StaffShootPackageRow>("studio_packages")
        .update(patch)
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .select("*")
        .single();
      if (error || !row) throw new Error(error?.message ?? "Package not found.");
      return { row };
    }
    if (!data.name) throw new Error("Package name is required.");
    const { data: row, error } = await db
      .from<StaffShootPackageRow>("studio_packages")
      .insert({
        business_id: data.businessId,
        name: data.name,
        price: data.price ?? 0,
        hours: data.hours ?? 0,
        deliverables: data.deliverables ?? "",
        is_active: data.is_active ?? true,
        position: data.position ?? 0,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to save package.");
    return { row };
  });

export const addStudioPaymentForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        shoot_id: uuid,
        amount: z.number().positive().max(100_000_000),
        method: z.string().min(1).max(30).default("upi"),
        note: z.string().max(200).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, SHOOT_WRITE_PERMS);
    const db = await dbAdmin();
    await assertTenantRef(db, "studio_shoots", data.shoot_id, data.businessId, "Shoot");
    const { data: row, error } = await db
      .from<StaffShootPaymentRow>("studio_payments")
      .insert({
        business_id: data.businessId,
        shoot_id: data.shoot_id,
        amount: data.amount,
        method: data.method,
        note: data.note,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to record payment.");
    return row;
  });

export const deleteStudioRowForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        table: z.enum(["studio_shoots", "studio_packages", "studio_payments"]),
        id: uuid,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(context.supabase, data.businessId, SHOOT_WRITE_PERMS);
    const db = await dbAdmin();
    const { error } = await db
      .from(data.table)
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    if (data.table === "studio_shoots") {
      const { error: crewErr } = await db
        .from("industry_module_records")
        .delete()
        .eq("business_id", data.businessId)
        .eq("record_type", "shoot_crew")
        .eq("meta->>shoot_id", data.id);
      if (crewErr) throw new Error(crewErr.message);
    }
    return { ok: true };
  });

// ---------- Projects & Timesheets Staff Server Functions ----------
export type StaffProjectJsonRow = { id: string } & Record<string, JsonValue>;

export const listProjectsForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }): Promise<{
    projects: StaffProjectJsonRow[];
    myStaffId: string | null;
    canViewAll: boolean;
  }> => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    const [canBiz, isAdmin, permOk, staffRes] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      context.supabase.rpc("has_any_business_permission", {
        _business_id: data.businessId,
        _permissions: ["projects.view", "projects.manage"],
      }),
      context.supabase
        .from("staff_members")
        .select("id, full_name, display_name")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
    ]);
    if (canBiz.error) throw new Error(canBiz.error.message);
    if (isAdmin.error) throw new Error(isAdmin.error.message);
    if (permOk.error) throw new Error(permOk.error.message);
    if (staffRes.error) throw new Error(staffRes.error.message);

    const db = await dbAdmin();
    const staffRec = staffRes.data as { id?: string; full_name?: string; display_name?: string | null } | null;
    const staffId = staffRec?.id ?? null;
    const staffTokens = new Set(
      [staffId ?? "", staffRec?.full_name ?? "", staffRec?.display_name ?? ""]
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    );
    const canViewAll = canBiz.data === true || isAdmin.data === true || permOk.data === true;

    if (canViewAll) {
      const { data: rows, error } = await db
        .from<StaffProjectJsonRow>("projects")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return { projects: rows ?? [], myStaffId: staffId, canViewAll: true };
    }

    if (!staffId) {
      throw new Error("You don't have permission to view projects for this business.");
    }

    const [assignedItemsRes, allBizProjRes, sessRes] = await Promise.all([
      db
        .from<{ project_id: string }>("project_items")
        .select("project_id")
        .eq("business_id", data.businessId)
        .eq("assignee_staff_id", staffId),
      db
        .from<StaffProjectJsonRow>("projects")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false }),
      db
        .from<{ project_id: string; assigned_staff: unknown; custom_values: unknown }>("universal_project_sessions")
        .select("project_id, assigned_staff, custom_values")
        .eq("business_id", data.businessId)
        .limit(500),
    ]);
    if (assignedItemsRes.error) throw new Error(assignedItemsRes.error.message);
    if (allBizProjRes.error) throw new Error(allBizProjRes.error.message);

    const projectIds = new Set((assignedItemsRes.data ?? []).map((x) => x.project_id));
    for (const s of sessRes.data ?? []) {
      const inStaffArr =
        Array.isArray(s.assigned_staff) &&
        s.assigned_staff.some((v) => staffTokens.has(String(v ?? "").trim().toLowerCase()));
      const cv =
        s.custom_values && typeof s.custom_values === "object" && !Array.isArray(s.custom_values)
          ? (s.custom_values as Record<string, unknown>)
          : null;
      const inCatTeams = normalizeCategoryTeams(cv?.["category_teams"]).some(
        (ct) => ct.staffIds.includes(staffId) || ct.staffNames.some((n) => staffTokens.has(n.trim().toLowerCase())),
      );
      if (inStaffArr || inCatTeams) projectIds.add(s.project_id);
    }
    const matchedRows = (allBizProjRes.data ?? []).filter((p) => {
      if (p["manager_staff_id"] === staffId || projectIds.has(p.id)) return true;
      const custom =
        p["custom"] && typeof p["custom"] === "object" && !Array.isArray(p["custom"])
          ? (p["custom"] as Record<string, unknown>)
          : {};
      if (Array.isArray(custom["team_ids"]) && custom["team_ids"].some((id) => String(id) === staffId)) {
        return true;
      }
      return normalizeCategoryTeams(custom["category_teams"]).some((ct) => ct.staffIds.includes(staffId));
    });
    return { projects: matchedRows, myStaffId: staffId, canViewAll: false };
  });

export const listProjectDetailForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, projectId: uuid }).parse(d))
  .handler(async ({ data, context }): Promise<{
    items: StaffProjectJsonRow[];
    time: StaffProjectJsonRow[];
    myStaffId: string | null;
    isAssigned: boolean;
  }> => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    const [canBiz, isAdmin, permOk, staffRes] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      context.supabase.rpc("has_any_business_permission", {
        _business_id: data.businessId,
        _permissions: ["projects.view", "projects.manage"],
      }),
      context.supabase
        .from("staff_members")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
    ]);
    if (canBiz.error) throw new Error(canBiz.error.message);
    if (isAdmin.error) throw new Error(isAdmin.error.message);
    if (permOk.error) throw new Error(permOk.error.message);
    if (staffRes.error) throw new Error(staffRes.error.message);

    const db = await dbAdmin();
    const staffId = (staffRes.data as { id?: string } | null)?.id ?? null;
    const canViewAll = canBiz.data === true || isAdmin.data === true || permOk.data === true;

    const [projRes, itemsRes, timeRes, sessRes] = await Promise.all([
      db
        .from<{ id: string; manager_staff_id: string | null; custom?: unknown }>("projects")
        .select("id, manager_staff_id, custom")
        .eq("id", data.projectId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<StaffProjectJsonRow & { assignee_staff_id?: string | null }>("project_items")
        .select("*")
        .eq("project_id", data.projectId)
        .eq("business_id", data.businessId)
        .order("position"),
      db
        .from<StaffProjectJsonRow>("time_entries")
        .select("*")
        .eq("project_id", data.projectId)
        .eq("business_id", data.businessId)
        .order("work_date", { ascending: false }),
      db
        .from<{ assigned_staff: unknown; custom_values: unknown }>("universal_project_sessions")
        .select("assigned_staff, custom_values")
        .eq("project_id", data.projectId)
        .eq("business_id", data.businessId)
        .limit(300),
    ]);
    if (projRes.error) throw new Error(projRes.error.message);
    if (!projRes.data) throw new Error("Project not found.");
    if (itemsRes.error) throw new Error(itemsRes.error.message);
    if (timeRes.error) throw new Error(timeRes.error.message);

    const items = itemsRes.data ?? [];
    const projCustom =
      projRes.data.custom && typeof projRes.data.custom === "object" && !Array.isArray(projRes.data.custom)
        ? (projRes.data.custom as Record<string, unknown>)
        : {};
    const onProjectTeam = Boolean(
      staffId &&
        ((Array.isArray(projCustom["team_ids"]) &&
          projCustom["team_ids"].some((id) => String(id) === staffId)) ||
          normalizeCategoryTeams(projCustom["category_teams"]).some((ct) =>
            ct.staffIds.includes(staffId),
          ) ||
          (sessRes.data ?? []).some((s) => {
            const inArr =
              Array.isArray(s.assigned_staff) &&
              s.assigned_staff.some((v) => String(v ?? "").trim() === staffId);
            const cv =
              s.custom_values && typeof s.custom_values === "object" && !Array.isArray(s.custom_values)
                ? (s.custom_values as Record<string, unknown>)
                : null;
            return (
              inArr ||
              normalizeCategoryTeams(cv?.["category_teams"]).some((ct) =>
                ct.staffIds.includes(staffId),
              )
            );
          })),
    );
    const isAssigned = Boolean(
      staffId &&
        (projRes.data.manager_staff_id === staffId ||
          onProjectTeam ||
          items.some((i) => i.assignee_staff_id === staffId)),
    );
    if (!canViewAll && !isAssigned) {
      throw new Error("You don't have permission to view this project.");
    }
    return {
      items,
      time: timeRes.data ?? [],
      myStaffId: staffId,
      isAssigned,
    };
  });

export const getOrderReviewLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        orderId: uuid,
        source: z
          .enum([
            "customer_orders",
            "shop_orders",
            "invoices",
            "quotations",
            "projects",
            "studio_shoots",
          ])
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireOpsPermission(
      context.supabase,
      data.businessId,
      [...OPS_WORKSPACE_PERMS, "shoots.manage", "crm.view", "crm.manage", "crm.own"],
      { write: false },
    );
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const table = data.source ?? "customer_orders";
    const q =
      table === "shop_orders"
        ? supabaseAdmin
            .from("shop_orders")
            .select("id")
            .eq("id", data.orderId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : table === "invoices"
          ? supabaseAdmin
              .from("invoices")
              .select("id")
              .eq("id", data.orderId)
              .eq("business_id", data.businessId)
              .neq("kind", "credit_note")
              .neq("status", "draft")
              .neq("status", "voided")
              .maybeSingle()
          : table === "quotations"
            ? supabaseAdmin
                .from("quotations")
                .select("id")
                .eq("id", data.orderId)
                .eq("business_id", data.businessId)
                .not("status", "in", '("rejected","expired")')
                .maybeSingle()
            : table === "projects"
              ? supabaseAdmin
                  .from("projects")
                  .select("id")
                  .eq("id", data.orderId)
                  .eq("business_id", data.businessId)
                  .neq("status", "cancelled")
                  .maybeSingle()
              : table === "studio_shoots"
                ? supabaseAdmin
                    .from("studio_shoots")
                    .select("id")
                    .eq("id", data.orderId)
                    .eq("business_id", data.businessId)
                    .neq("status", "cancelled")
                    .maybeSingle()
                : supabaseAdmin
                    .from("customer_orders")
                    .select("id")
                    .eq("id", data.orderId)
                    .eq("business_id", data.businessId)
                    .maybeSingle();
    const { data: row, error } = await q;
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Record not found for this business.");
    const { orderToken } = await import("./order-token.server");
    const token = await orderToken(row.id);
    return {
      path: `/r/${data.businessId}?order=${encodeURIComponent(row.id)}&t=${encodeURIComponent(token)}`,
      orderId: row.id,
      token,
    };
  });

// ---------- Helper for generating unique client idempotency keys ----------
export function makeOpsKey(prefix = "ops"): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}:${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// ---------- Cross-Module Assigned Projects, Category Teams & Custom Work ----------
export interface AssignedWorkProjectSession {
  id: string;
  project_id: string;
  day_date: string | null;
  day_label: string;
  session_name: string;
  session_type: string;
  start_time: string | null;
  end_time: string | null;
  location: string;
  status: string;
  budget: number;
  deliverables: string[];
  resources: string[];
  categoryTeams: CategoryTeamAssignment[];
  assignedToMe: boolean;
}

export interface AssignedWorkProject {
  id: string;
  name: string;
  number: string;
  status: string;
  start_date: string | null;
  due_date: string | null;
  budget: number;
  manager_staff_id: string | null;
  manager_name: string;
  categoryTeams: CategoryTeamAssignment[];
  sessions: AssignedWorkProjectSession[];
  assignedToMe: boolean;
}

export interface AssignedWorkShoot {
  id: string;
  title: string;
  client_name: string;
  shoot_date: string | null;
  shoot_time: string;
  location: string;
  status: string;
  shootCategory: string;
  crew: { staff_id: string; staff_name: string; role_category: string }[];
  myRoles: string[];
  assignedToMe: boolean;
}

export interface AssignedCustomWorkItem {
  id: string;
  title: string;
  industry_key: string;
  record_type: string;
  status: string;
  due_date: string | null;
  scheduled_time: string;
  location: string;
  priority: string;
  tag: string;
  staff_id: string | null;
  staff_name: string;
  assignedToMe: boolean;
}

export interface AssignedWorkflowWorkItem {
  id: string;
  title: string;
  workflow_name: string;
  status: string;
  stage_index: number;
  due_at: string | null;
  assignee_staff_id: string | null;
  assignee_name: string;
  assignedToMe: boolean;
}

export interface AssignedWorkAssetItem {
  id: string;
  purpose: string;
  asset_name: string;
  start_at: string;
  end_at: string;
  status: string;
  staff_id: string | null;
  staff_name: string;
  assignedToMe: boolean;
}

export interface AssignedWorkQuoteItem {
  id: string;
  number: string;
  title: string;
  status: string;
  next_date: string | null;
  digest: string;
  staffNames: string[];
  assignedToMe: boolean;
}

export interface StaffAssignedWorkSnapshot {
  myStaffId: string | null;
  canManageAll: boolean;
  activePackages: string[];
  enabledWidgets: string[];
  staffNames: Record<string, string>;
  projects: AssignedWorkProject[];
  shoots: AssignedWorkShoot[];
  customWork: AssignedCustomWorkItem[];
  workflows: AssignedWorkflowWorkItem[];
  assets: AssignedWorkAssetItem[];
  quotes: AssignedWorkQuoteItem[];
  summary: {
    projectsCount: number;
    sessionsCount: number;
    shootsCount: number;
    customWorkCount: number;
    workflowsCount: number;
    assetsCount: number;
    quotesCount: number;
    assignedToMeCount: number;
  };
}

export const getStaffAssignedWork = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }): Promise<StaffAssignedWorkSnapshot> => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
    const userId = userData.user?.id ?? "";
    const [canBiz, isAdmin, staffRes] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      context.supabase
        .from("staff_members")
        .select("id, full_name, display_name, business_roles(permissions)")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
    ]);
    if (canBiz.error) throw new Error(canBiz.error.message);
    if (isAdmin.error) throw new Error(isAdmin.error.message);

    const staffRec = staffRes.data as {
      id?: string;
      full_name?: string;
      display_name?: string | null;
      business_roles?: { permissions?: string[] } | null;
    } | null;
    const myStaffId = staffRec?.id ?? null;
    const isAll = canBiz.data === true || isAdmin.data === true;
    const perms = new Set<string>((staffRec?.business_roles?.permissions ?? []) as string[]);
    const hasAny = (...ps: string[]) => isAll || ps.some((p) => perms.has(p));

    if (!isAll && !myStaffId) {
      throw new Error("You don't have access to this workspace.");
    }

    const db = await dbAdmin();
    const [
      allStaffRes,
      cfgRes,
      projRes,
      daysRes,
      sessRes,
      projItemsRes,
      shootsRes,
      indRes,
      wfRes,
      wfItemsRes,
      allocRes,
      assetsRes,
      quotesRes,
    ] = await Promise.all([
      db
        .from<{ id: string; full_name: string; display_name?: string | null }>("staff_members")
        .select("id, full_name, display_name")
        .eq("business_id", data.businessId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null),
      db
        .from<{ active_package_keys?: string[]; enabled_widgets?: string[] }>("business_feature_configs")
        .select("active_package_keys, enabled_widgets")
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<{
          id: string;
          name: string;
          number: string;
          status: string;
          start_date: string | null;
          due_date: string | null;
          budget: number;
          manager_staff_id: string | null;
          custom: unknown;
        }>("projects")
        .select("id, name, number, status, start_date, due_date, budget, manager_staff_id, custom")
        .eq("business_id", data.businessId)
        .not("status", "in", '("completed","cancelled")')
        .order("start_date", { ascending: true, nullsFirst: false })
        .limit(120),
      db
        .from<{ id: string; project_id: string; day_number: number; day_date: string | null; label: string; location: string }>(
          "universal_project_days",
        )
        .select("id, project_id, day_number, day_date, label, location")
        .eq("business_id", data.businessId)
        .order("day_number", { ascending: true })
        .limit(400),
      db
        .from<{
          id: string;
          project_id: string;
          day_id: string | null;
          session_number: number;
          session_name: string;
          session_type: string;
          start_time: string | null;
          end_time: string | null;
          location: string;
          status: string;
          budget: number;
          categories: string[];
          assigned_staff: string[];
          assigned_resources: string[];
          deliverables: string[];
          custom_values: unknown;
        }>("universal_project_sessions")
        .select("id, project_id, day_id, session_number, session_name, session_type, start_time, end_time, location, status, budget, categories, assigned_staff, assigned_resources, deliverables, custom_values")
        .eq("business_id", data.businessId)
        .not("status", "in", '("cancelled","archived")')
        .order("session_number", { ascending: true })
        .limit(400),
      db
        .from<{ id: string; project_id: string; assignee_staff_id: string | null }>("project_items")
        .select("id, project_id, assignee_staff_id")
        .eq("business_id", data.businessId)
        .neq("status", "done")
        .limit(300),
      db
        .from<{
          id: string;
          title: string;
          client_name: string;
          shoot_date: string | null;
          shoot_time: string;
          location: string;
          status: string;
        }>("studio_shoots")
        .select("id, title, client_name, shoot_date, shoot_time, location, status")
        .eq("business_id", data.businessId)
        .not("status", "in", '("delivered","cancelled")')
        .order("shoot_date", { ascending: true, nullsFirst: false })
        .limit(120),
      db
        .from<{
          id: string;
          title: string;
          industry_key: string;
          record_type: string;
          status: string;
          due_date: string | null;
          staff_id: string | null;
          meta: unknown;
        }>("industry_module_records")
        .select("id, title, industry_key, record_type, status, due_date, staff_id, meta")
        .eq("business_id", data.businessId)
        .not("status", "in", '("completed","cancelled")')
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(300),
      db
        .from<{ id: string; name: string }>("workflows")
        .select("id, name")
        .eq("business_id", data.businessId),
      db
        .from<{
          id: string;
          workflow_id: string;
          title: string;
          status: string;
          stage_index: number;
          due_at: string | null;
          assignee_staff_id: string | null;
        }>("workflow_items")
        .select("id, workflow_id, title, status, stage_index, due_at, assignee_staff_id")
        .eq("business_id", data.businessId)
        .not("status", "in", '("completed","done","cancelled","rejected","closed")')
        .order("due_at", { ascending: true, nullsFirst: false })
        .limit(150),
      db
        .from<{
          id: string;
          asset_id: string;
          staff_id: string | null;
          purpose: string;
          start_at: string;
          end_at: string;
          status: string;
        }>("asset_allocations")
        .select("id, asset_id, staff_id, purpose, start_at, end_at, status")
        .eq("business_id", data.businessId)
        .in("status", ["reserved", "checked_out"])
        .order("start_at", { ascending: true })
        .limit(150),
      db
        .from<{ id: string; name: string; asset_code: string }>("business_assets")
        .select("id, name, asset_code")
        .eq("business_id", data.businessId),
      db
        .from<{
          id: string;
          number: string;
          title: string;
          status: string;
          valid_until: string | null;
          assigned_staff_id: string | null;
          items: unknown;
        }>("quotations")
        .select("id, number, title, status, valid_until, assigned_staff_id, items")
        .eq("business_id", data.businessId)
        .in("status", ["draft", "sent", "accepted"])
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    const staffNameMap = new Map<string, string>();
    const staffNames: Record<string, string> = {};
    for (const s of allStaffRes.data ?? []) {
      const label = (s.display_name ?? "").trim() || s.full_name;
      staffNameMap.set(s.id, label);
      staffNames[s.id] = label;
    }

    const myTokens = new Set(
      [myStaffId ?? "", staffRec?.full_name ?? "", staffRec?.display_name ?? ""]
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    );
    const matchesMeToken = (val: string) => {
      const clean = val.trim().toLowerCase();
      return Boolean(clean && myTokens.has(clean));
    };

    const seeProjectsAll = hasAny("projects.view", "projects.manage");
    const seeShootsAll = hasAny("shoots.manage", "projects.view", "projects.manage");
    const seeCustomAll = hasAny("service_jobs.manage", "bookings.manage", "housekeeping.manage", "projects.manage");
    const seeWorkflowsAll = hasAny("workflows.manage");
    const seeQuotesAll = hasAny("crm.view", "crm.manage");

    const dayMap = new Map((daysRes.data ?? []).map((d) => [d.id, d]));
    const assignedItemProjIds = new Set(
      (projItemsRes.data ?? [])
        .filter((pi) => myStaffId && pi.assignee_staff_id === myStaffId)
        .map((pi) => pi.project_id),
    );

    const sessionsByProj = new Map<string, AssignedWorkProjectSession[]>();
    for (const s of sessRes.data ?? []) {
      const day = s.day_id ? dayMap.get(s.day_id) : undefined;
      const cv =
        s.custom_values && typeof s.custom_values === "object" && !Array.isArray(s.custom_values)
          ? (s.custom_values as Record<string, unknown>)
          : null;
      const catTeams = normalizeCategoryTeams(cv?.["category_teams"]);
      const sesMine = Boolean(
        myStaffId &&
          (s.assigned_staff.some((tok) => matchesMeToken(tok)) ||
            catTeams.some(
              (ct) => ct.staffIds.includes(myStaffId) || ct.staffNames.some((n) => matchesMeToken(n)),
            )),
      );
      const list = sessionsByProj.get(s.project_id) ?? [];
      list.push({
        id: s.id,
        project_id: s.project_id,
        day_date: day?.day_date ?? null,
        day_label: day ? `Day ${day.day_number}: ${day.label}` : "",
        session_name: s.session_name,
        session_type: s.session_type,
        start_time: s.start_time,
        end_time: s.end_time,
        location: s.location || day?.location || "",
        status: s.status,
        budget: Number(s.budget ?? 0),
        deliverables: s.deliverables ?? [],
        resources: s.assigned_resources ?? [],
        categoryTeams: catTeams,
        assignedToMe: sesMine,
      });
      sessionsByProj.set(s.project_id, list);
    }

    const projects: AssignedWorkProject[] = [];
    for (const p of projRes.data ?? []) {
      const custom =
        p.custom && typeof p.custom === "object" && !Array.isArray(p.custom)
          ? (p.custom as Record<string, unknown>)
          : {};
      const catTeams = normalizeCategoryTeams(custom["category_teams"]);
      const teamIds = Array.isArray(custom["team_ids"]) ? custom["team_ids"].map(String) : [];
      const projSessions = sessionsByProj.get(p.id) ?? [];
      const assignedToMe = Boolean(
        myStaffId &&
          (p.manager_staff_id === myStaffId ||
            assignedItemProjIds.has(p.id) ||
            teamIds.includes(myStaffId) ||
            catTeams.some((ct) => ct.staffIds.includes(myStaffId)) ||
            projSessions.some((s) => s.assignedToMe)),
      );
      if (!seeProjectsAll && !assignedToMe) continue;
      projects.push({
        id: p.id,
        name: p.name,
        number: p.number ?? "",
        status: p.status,
        start_date: p.start_date,
        due_date: p.due_date,
        budget: Number(p.budget ?? 0),
        manager_staff_id: p.manager_staff_id,
        manager_name: p.manager_staff_id ? (staffNameMap.get(p.manager_staff_id) ?? "Lead") : "",
        categoryTeams: catTeams,
        sessions: seeProjectsAll ? projSessions : projSessions.filter((s) => s.assignedToMe || assignedToMe),
        assignedToMe,
      });
    }

    const crewByShoot = new Map<string, { crew: { staff_id: string; staff_name: string; role_category: string }[]; shootCat: string }>();
    const customWork: AssignedCustomWorkItem[] = [];
    for (const rec of indRes.data ?? []) {
      const meta =
        rec.meta && typeof rec.meta === "object" && !Array.isArray(rec.meta)
          ? (rec.meta as Record<string, unknown>)
          : {};
      if (rec.record_type === "shoot_crew") {
        const shootId = typeof meta["shoot_id"] === "string" ? meta["shoot_id"].trim() : "";
        if (!shootId || !rec.staff_id) continue;
        const shootCat = typeof meta["shoot_category"] === "string" ? meta["shoot_category"].trim() : "";
        const roleCat = typeof meta["role_category"] === "string" && meta["role_category"].trim() ? meta["role_category"].trim() : "Crew";
        const cur = crewByShoot.get(shootId) ?? { crew: [], shootCat: "" };
        if (shootCat && !cur.shootCat) cur.shootCat = shootCat;
        cur.crew.push({
          staff_id: rec.staff_id,
          staff_name: staffNameMap.get(rec.staff_id) ?? "Team member",
          role_category: roleCat,
        });
        crewByShoot.set(shootId, cur);
        continue;
      }
      const isMine = Boolean(myStaffId && rec.staff_id === myStaffId);
      if (!seeCustomAll && !isMine) continue;
      customWork.push({
        id: rec.id,
        title: rec.title,
        industry_key: rec.industry_key,
        record_type: rec.record_type,
        status: rec.status,
        due_date: rec.due_date,
        scheduled_time: typeof meta["scheduled_time"] === "string" ? meta["scheduled_time"] : "",
        location: typeof meta["location"] === "string" ? meta["location"] : "",
        priority: typeof meta["priority"] === "string" ? meta["priority"] : "normal",
        tag: typeof meta["tag"] === "string" ? meta["tag"] : "",
        staff_id: rec.staff_id,
        staff_name: rec.staff_id ? (staffNameMap.get(rec.staff_id) ?? "Assigned") : "Unassigned",
        assignedToMe: isMine,
      });
    }

    const shoots: AssignedWorkShoot[] = [];
    for (const sh of shootsRes.data ?? []) {
      const info = crewByShoot.get(sh.id);
      const crew = info?.crew ?? [];
      const myRoles = myStaffId
        ? crew.filter((c) => c.staff_id === myStaffId).map((c) => c.role_category)
        : [];
      const assignedToMe = myRoles.length > 0;
      if (!seeShootsAll && !assignedToMe) continue;
      shoots.push({
        id: sh.id,
        title: sh.title,
        client_name: sh.client_name,
        shoot_date: sh.shoot_date,
        shoot_time: sh.shoot_time,
        location: sh.location,
        status: sh.status,
        shootCategory: info?.shootCat ?? "",
        crew,
        myRoles,
        assignedToMe,
      });
    }

    const wfNameMap = new Map((wfRes.data ?? []).map((w) => [w.id, w.name]));
    const workflows: AssignedWorkflowWorkItem[] = [];
    for (const wi of wfItemsRes.data ?? []) {
      const isMine = Boolean(myStaffId && wi.assignee_staff_id === myStaffId);
      if (!seeWorkflowsAll && !isMine) continue;
      workflows.push({
        id: wi.id,
        title: wi.title,
        workflow_name: wfNameMap.get(wi.workflow_id) ?? "Workflow",
        status: wi.status,
        stage_index: wi.stage_index,
        due_at: wi.due_at,
        assignee_staff_id: wi.assignee_staff_id,
        assignee_name: wi.assignee_staff_id ? (staffNameMap.get(wi.assignee_staff_id) ?? "Team") : "Unassigned",
        assignedToMe: isMine,
      });
    }

    const assetNameMap = new Map(
      (assetsRes.data ?? []).map((a) => [a.id, `${a.asset_code ? `${a.asset_code} · ` : ""}${a.name}`]),
    );
    const assets: AssignedWorkAssetItem[] = [];
    for (const al of allocRes.data ?? []) {
      const isMine = Boolean(myStaffId && al.staff_id === myStaffId);
      if (!isAll && !isMine) continue;
      assets.push({
        id: al.id,
        purpose: al.purpose || "Asset allocation",
        asset_name: assetNameMap.get(al.asset_id) ?? "Equipment / Asset",
        start_at: al.start_at,
        end_at: al.end_at,
        status: al.status,
        staff_id: al.staff_id,
        staff_name: al.staff_id ? (staffNameMap.get(al.staff_id) ?? "Team") : "Unassigned",
        assignedToMe: isMine,
      });
    }

    const quotes: AssignedWorkQuoteItem[] = [];
    for (const qt of quotesRes.data ?? []) {
      const analysis = groupQuoteItemsBySession(qt.items);
      if (!analysis.isMultiSession) continue;
      const isCoord = Boolean(myStaffId && qt.assigned_staff_id === myStaffId);
      const isOnTeam = Boolean(
        myStaffId &&
          (analysis.allStaffIds.includes(myStaffId) ||
            analysis.allStaffNames.some((n) => matchesMeToken(n))),
      );
      const assignedToMe = isCoord || isOnTeam;
      if (!seeQuotesAll && !assignedToMe) continue;
      const nextDate =
        analysis.days
          .map((d) => d.dayDate)
          .filter(Boolean)
          .sort()[0] ?? qt.valid_until;
      quotes.push({
        id: qt.id,
        number: qt.number,
        title: qt.title || `Quote ${qt.number}`,
        status: qt.status,
        next_date: nextDate,
        digest: formatQuoteScheduleDigest(qt.items),
        staffNames: analysis.allStaffNames,
        assignedToMe,
      });
    }

    const sessionsCount = projects.reduce((acc, p) => acc + p.sessions.length, 0);
    const assignedToMeCount =
      projects.filter((p) => p.assignedToMe).length +
      shoots.filter((s) => s.assignedToMe).length +
      customWork.filter((c) => c.assignedToMe).length +
      workflows.filter((w) => w.assignedToMe).length +
      assets.filter((a) => a.assignedToMe).length +
      quotes.filter((q) => q.assignedToMe).length;

    return {
      myStaffId,
      canManageAll: isAll,
      activePackages: cfgRes.data?.active_package_keys ?? [],
      enabledWidgets: cfgRes.data?.enabled_widgets ?? [],
      staffNames,
      projects,
      shoots,
      customWork,
      workflows,
      assets,
      quotes,
      summary: {
        projectsCount: projects.length,
        sessionsCount,
        shootsCount: shoots.length,
        customWorkCount: customWork.length,
        workflowsCount: workflows.length,
        assetsCount: assets.length,
        quotesCount: quotes.length,
        assignedToMeCount,
      },
    };
  });
