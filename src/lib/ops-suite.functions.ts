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
import { countryLocale } from "./world-locale";
import {
  calculateGstBill,
  computeDrawerVariance,
  computeRecipeConsumption,
  deriveOrderStatusFromTickets,
  estimateWaitMinutes,
  reconcilePayments,
  splitItemsIntoStationTickets,
  type IndustryKey,
  type TableStatus,
  type TicketStatus,
} from "./ops-suite-rules";

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);

async function requireBizManager(supabase: SupabaseClient<Database>, businessId: string) {
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const [canBiz, isAdmin, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("view_as_active_for", { _business_id: businessId }),
  ]);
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
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const [canBiz, isAdmin, permOk, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    perms.length
      ? supabase.rpc("has_any_business_permission", {
          _business_id: businessId,
          _permissions: perms,
          ...(opts?.branchId ? { _branch_id: opts.branchId } : {}),
        })
      : Promise.resolve({ data: false }),
    isWrite ? supabase.rpc("view_as_active_for", { _business_id: businessId }) : Promise.resolve({ data: false, error: null }),
  ]);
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
      indRes,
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
        .limit(120),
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
        .order("position"),
      db
        .from<{ id: string; full_name: string }>("staff_members")
        .select("id, full_name")
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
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
      db
        .from<IndustryRecordRow>("industry_module_records")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(150),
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
        .gte("created_at", new Date(Date.now() - 6 * 3_600_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    const ackedByOrder = new Map<string, number>();
    for (const ack of ackEventsRes.data ?? []) {
      const ts = new Date(ack.created_at).getTime();
      const prev = ackedByOrder.get(ack.order_id) ?? 0;
      if (ts > prev) ackedByOrder.set(ack.order_id, ts);
    }
    const orderById = new Map((ordersRes.data ?? []).map((o) => [o.id, o]));
    const waiterCalls: WaiterCallRow[] = [];
    const seenBillTables = new Set<string>();
    for (const tbl of tablesRes.data ?? []) {
      if (tbl.status === "bill_requested") {
        seenBillTables.add(tbl.id);
        waiterCalls.push({
          id: `bill:${tbl.id}`,
          order_id: null,
          table_id: tbl.id,
          table_label: tbl.label,
          kind: "bill_requested",
          detail: `Table ${tbl.label} requested the bill`,
          created_at: (tbl as { updated_at?: string }).updated_at ?? new Date().toISOString(),
        });
      }
    }
    for (const ev of callEventsRes.data ?? []) {
      const evTs = new Date(ev.created_at).getTime();
      if ((ackedByOrder.get(ev.order_id) ?? 0) >= evTs) continue;
      const ord = orderById.get(ev.order_id);
      if (ord?.table_id && seenBillTables.has(ord.table_id)) continue;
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
      staff: staffRes.data ?? [],
      customers: custRes.data ?? [],
      products: (prodRes.data ?? []).map((p) => ({
        ...p,
        cost: Number(p.cost ?? 0),
        stock_qty: Number(p.stock_qty ?? 0),
      })),
      industryRecords: indRes.data ?? [],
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
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        name: z.string().trim().min(1).max(80),
        sectionKind: z
          .enum(["indoor", "outdoor", "rooftop", "family", "private", "bar", "takeaway", "custom"])
          .default("indoor"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(data.businessId, "food_tables");
    const db = await dbAdmin();
    const { data: row, error } = await db
      .from<FloorRow>("restaurant_floors")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        name: data.name,
        section_kind: data.sectionKind,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to create floor.");
    return row;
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
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    await assertBusinessCapability(data.businessId, "food_tables");
    const db = await dbAdmin();
    const payload = {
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
    const res = data.id
      ? await db
          .from<DiningTableRow>("dining_tables")
          .update(payload)
          .eq("id", data.id)
          .eq("business_id", data.businessId)
          .select("*")
          .single()
      : await db.from<DiningTableRow>("dining_tables").insert(payload).select("*").single();
    if (res.error || !res.data) throw new Error(res.error?.message ?? "Failed to save table.");
    return res.data;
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
    await requireOpsPermission(context.supabase, data.businessId, [
      "tables.manage",
      "bookings.manage",
    ]);
    const db = await dbAdmin();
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
    await db
      .from("dining_tables")
      .update({
        status: "occupied",
        current_guests: data.guestCount,
        assigned_staff_id: data.waiterId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.tableId)
      .eq("business_id", data.businessId);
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
    if (!tblRes.data || !ordRes.data) throw new Error("Table or order not found.");
    await db
      .from("customer_orders")
      .update({ table_id: tblRes.data.id, table_label: tblRes.data.label })
      .eq("id", ordRes.data.id)
      .eq("business_id", data.businessId);
    await db
      .from("kot_tickets")
      .update({ table_label: tblRes.data.label })
      .eq("order_id", ordRes.data.id)
      .eq("business_id", data.businessId);
    await db
      .from("dining_tables")
      .update({ status: "order_placed" })
      .eq("id", tblRes.data.id)
      .eq("business_id", data.businessId);
    if (ordRes.data.table_id && ordRes.data.table_id !== tblRes.data.id) {
      await db
        .from("dining_tables")
        .update({ status: "available" })
        .eq("id", ordRes.data.table_id)
        .eq("business_id", data.businessId);
    }
    await db.from("order_status_events").insert({
      business_id: data.businessId,
      order_id: ordRes.data.id,
      event_type: "table_transferred",
      from_status: ordRes.data.table_label,
      to_status: tblRes.data.label,
      detail: `Transferred to table ${tblRes.data.label}`,
      actor_id: userId,
    });
    return { ok: true };
  });

// ---------- Kitchen & Bar Stations + Menu ----------
export const saveKitchenStation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        name: z.string().trim().min(1).max(60),
        stationKind: z.enum(["kot", "bot"]).default("kot"),
        targetPrepMin: z.number().int().min(1).max(180).default(15),
        printerName: z.string().trim().max(80).default(""),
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
    const { data: row, error } = await db
      .from<KitchenStationRow>("kitchen_stations")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        name: data.name,
        station_kind: data.stationKind,
        target_prep_min: data.targetPrepMin,
        printer_name: data.printerName,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to create station.");
    return row;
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
    const { error } = await db
      .from("catalog_items")
      .update({
        kot_station_id: data.kotStationId,
        product_id: data.productId,
        tax_rate: data.taxRate,
        hsn_sac: data.hsnSac,
        spice_level: data.spiceLevel,
        prep_time_min: data.prepTimeMin,
        menu_window: data.menuWindow,
        image_url: data.imageUrl,
        updated_at: new Date().toISOString(),
      })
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

    // Idempotency guard: duplicate POS taps never create duplicate orders or KOTs
    const existingOrder = await db
      .from<{ id: string; order_no: number }>("customer_orders")
      .select("id, order_no")
      .eq("business_id", data.businessId)
      .eq("idempotency_key", data.idempotencyKey)
      .maybeSingle();
    if (existingOrder.data) {
      return {
        orderId: existingOrder.data.id,
        orderNo: existingOrder.data.order_no,
        duplicate: true,
      };
    }

    const [catalogRes, stationsRes, taxRes, tableRes, staffRes, maxOrderRes] = await Promise.all([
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
        : Promise.resolve({ data: null }),
      data.assignedStaffId
        ? db
            .from<{ id: string; full_name: string }>("staff_members")
            .select("id, full_name")
            .eq("id", data.assignedStaffId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      db
        .from<{ order_no: number }>("customer_orders")
        .select("order_no")
        .eq("business_id", data.businessId)
        .order("order_no", { ascending: false })
        .limit(1),
    ]);

    const catalogById = new Map((catalogRes.data ?? []).map((c) => [c.id, c]));
    const stationById = new Map((stationsRes.data ?? []).map((s) => [s.id, s]));
    const resolvedItems: OpsOrderItem[] = [];
    const routable = [];

    for (const reqItem of data.items) {
      const cat = catalogById.get(reqItem.id);
      if (!cat) throw new Error("One of the selected menu items no longer exists.");
      const station = cat.kot_station_id ? stationById.get(cat.kot_station_id) : undefined;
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
        stationName: station?.name ?? "Main Kitchen",
        stationKind: (station?.station_kind ?? "kot") as "kot" | "bot",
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

    const nextOrderNo = ((maxOrderRes.data ?? [])[0]?.order_no ?? 100) + 1;
    const mode = ["dine_in", "takeaway", "pickup", "delivery"].includes(data.orderType)
      ? data.orderType
      : "dine_in";

    const { data: order, error: ordErr } = await db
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
        source: "pos",
        note: data.note,
        idempotency_key: data.idempotencyKey,
      })
      .select("id, order_no")
      .single();

    if (ordErr || !order) throw new Error(ordErr?.message ?? "Failed to create order.");

    // Split order automatically into KOT / BOT station tickets using DB-assigned order_no
    const ticketGroups = splitItemsIntoStationTickets(routable);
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

    if (tableRes.data) {
      const { error: tblErr } = await db
        .from("dining_tables")
        .update({ status: "order_placed", updated_at: new Date().toISOString() })
        .eq("id", tableRes.data.id);
      if (tblErr) throw new Error(tblErr.message);
    }

    await db.from("order_status_events").insert({
      business_id: data.businessId,
      order_id: order.id,
      event_type: "pos_order_created",
      to_status: "accepted",
      detail: `Created order #${order.order_no} with ${ticketGroups.length} KOT/BOT ticket(s)`,
      actor_id: userId,
    });

    return {
      orderId: order.id,
      orderNo: order.order_no,
      ticketsCreated: ticketGroups.length,
      duplicate: false,
    };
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
    const { data: ticket } = await db
      .from<Omit<KotTicketRow, "items">>("kot_tickets")
      .select("*")
      .eq("id", data.ticketId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!ticket) throw new Error("Ticket not found.");
    await assertBusinessCapability(
      data.businessId,
      ticket.ticket_kind === "bot" ? "food_bot" : "food_kot",
    );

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
    await db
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
      .neq("status", "rejected");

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
    const ord = ordRes.data;
    if (ord) {
      const derived = deriveOrderStatusFromTickets(
        (siblingRes.data ?? []).map((s) => (s.id === ticket.id ? { status: data.status } : s)),
      );
      if (derived.orderStatus) {
        await db
          .from("customer_orders")
          .update({ status: derived.orderStatus })
          .eq("id", ord.id)
          .eq("business_id", data.businessId);
      }
      if (ord.table_id && derived.tableStatus) {
        await db
          .from("dining_tables")
          .update({ status: derived.tableStatus, updated_at: nowIso })
          .eq("id", ord.table_id)
          .eq("business_id", data.businessId);
      }
      await db.from("order_status_events").insert({
        business_id: data.businessId,
        order_id: ord.id,
        ticket_id: ticket.id,
        event_type: "ticket_status",
        from_status: ticket.status,
        to_status: data.status,
        detail: data.reason || `${ticket.ticket_no} → ${data.status}`,
        actor_id: userId,
      });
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
    const { data: item } = await db
      .from<{ id: string; ticket_id: string; item_name: string; status: string }>("kot_ticket_items")
      .select("id, ticket_id, item_name, status")
      .eq("id", data.itemId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!item) throw new Error("Ticket item not found.");
    const nowIso = new Date().toISOString();
    await db
      .from("kot_ticket_items")
      .update({
        status: data.status,
        reject_reason: data.reason,
        ...(data.status === "ready" || data.status === "served" ? { completed_at: nowIso } : {}),
      })
      .eq("id", data.itemId)
      .eq("business_id", data.businessId);

    // Log audit event and auto-advance parent ticket if all active items are ready/served
    const [ticketRes, allItemsRes] = await Promise.all([
      db
        .from<{ id: string; order_id: string; ticket_no: string; status: TicketStatus }>("kot_tickets")
        .select("id, order_id, ticket_no, status")
        .eq("id", item.ticket_id)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<{ id: string; status: string }>("kot_ticket_items")
        .select("id, status")
        .eq("ticket_id", item.ticket_id)
        .eq("business_id", data.businessId),
    ]);
    const ticket = ticketRes.data;
    if (ticket) {
      await db.from("order_status_events").insert({
        business_id: data.businessId,
        order_id: ticket.order_id,
        ticket_id: ticket.id,
        event_type: "item_status",
        from_status: item.status,
        to_status: data.status,
        detail: `${item.item_name}: ${data.status}${data.reason ? ` (${data.reason})` : ""}`,
        actor_id: userId,
      });
      const activeItems = (allItemsRes.data ?? []).filter(
        (x) => x.status !== "rejected" && x.status !== "cancelled",
      );
      if (activeItems.length > 0 && ticket.status !== "cancelled") {
        let nextTicketStatus: TicketStatus | null = null;
        if (activeItems.every((x) => x.status === "served")) nextTicketStatus = "served";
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
          await db
            .from("kot_tickets")
            .update(tPatch)
            .eq("id", ticket.id)
            .eq("business_id", data.businessId);
          const siblings = await db
            .from<{ id: string; status: TicketStatus }>("kot_tickets")
            .select("id, status")
            .eq("order_id", ticket.order_id)
            .eq("business_id", data.businessId);
          const derived = deriveOrderStatusFromTickets(siblings.data ?? []);
          if (derived.orderStatus) {
            await db
              .from("customer_orders")
              .update({ status: derived.orderStatus })
              .eq("id", ticket.order_id)
              .eq("business_id", data.businessId);
          }
          if (derived.tableStatus) {
            const ord = await db
              .from<{ table_id: string | null }>("customer_orders")
              .select("table_id")
              .eq("id", ticket.order_id)
              .eq("business_id", data.businessId)
              .maybeSingle();
            if (ord.data?.table_id) {
              await db
                .from("dining_tables")
                .update({ status: derived.tableStatus, updated_at: nowIso })
                .eq("id", ord.data.table_id)
                .eq("business_id", data.businessId);
            }
          }
        }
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
    const { data: t } = await db
      .from<{ reprint_count: number; ticket_kind: "kot" | "bot" }>("kot_tickets")
      .select("reprint_count, ticket_kind")
      .eq("id", data.ticketId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!t) throw new Error("Ticket not found.");
    await assertBusinessCapability(data.businessId, t.ticket_kind === "bot" ? "food_bot" : "food_kot");
    await db
      .from("kot_tickets")
      .update({ reprint_count: Number(t.reprint_count ?? 0) + 1 })
      .eq("id", data.ticketId)
      .eq("business_id", data.businessId);
    return { ok: true, reprintCount: Number(t.reprint_count ?? 0) + 1 };
  });

// ---------- Payments, Settlement, Idempotent Recipe Deduction & Invoice Creation ----------
export const recordPosPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        orderId: uuid,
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
    const { data: ord } = await db
      .from<OpsOrderRow>("customer_orders")
      .select("*")
      .eq("id", data.orderId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!ord) throw new Error("Order not found.");

    const { error } = await db.from("pos_payments").insert({
      business_id: data.businessId,
      order_id: ord.id,
      invoice_id: ord.invoice_id,
      method: data.method,
      amount: data.amount,
      reference_no: data.referenceNo,
      status: data.status,
      reason: data.reason,
      staff_id: userId,
      idempotency_key: data.idempotencyKey,
    });
    if (error) {
      const isDuplicate = error.code === "23505" || /duplicate|unique/i.test(error.message);
      if (isDuplicate) {
        const existingPays = await db
          .from<PosPaymentRow>("pos_payments")
          .select("amount, status")
          .eq("order_id", ord.id)
          .eq("business_id", data.businessId);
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

    const ordPayUpd = await db
      .from("customer_orders")
      .update({
        payment_status: rec.paymentStatus,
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
          updated_at: new Date().toISOString(),
        })
        .eq("id", ord.table_id)
        .eq("business_id", data.businessId);
      if (tblUpd.error) throw new Error(`Could not update table status: ${tblUpd.error.message}`);
    }

    // Idempotent single-shot recipe stock deduction on full payment
    let deductedItems = 0;
    if (rec.paymentStatus === "paid" && !ord.inventory_deducted_at) {
      const recipesRes = await db
        .from<Omit<RecipeRow, "ingredients">>("recipes")
        .select("*")
        .eq("business_id", data.businessId);
      const ingRes = await db
        .from<{
          id: string;
          recipe_id: string;
          product_id: string;
          qty_per_serving: number;
          cost_per_unit: number;
        }>("recipe_ingredients")
        .select("*")
        .eq("business_id", data.businessId);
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
          if (!smErr) deductedItems++;
        }
      }

      const invDed = await db
        .from("customer_orders")
        .update({ inventory_deducted_at: new Date().toISOString() })
        .eq("id", ord.id)
        .eq("business_id", data.businessId);
      if (invDed.error) throw new Error(`Could not record stock deduction state: ${invDed.error.message}`);
    }

    // Create linked tax invoice once on full payment if none exists yet, and mirror payments into invoice_payments
    let invoiceId = ord.invoice_id;
    let createdInvoice = false;
    const taxRes = await db
      .from<TaxConfigRow & { default_tax_rate?: number | null }>("tax_configurations")
      .select("invoice_prefix, interstate_mode, default_tax_rate")
      .eq("business_id", data.businessId)
      .maybeSingle();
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
      const { data: inv, error: invErr } = await db
        .from<{ id: string }>("invoices")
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
          status: "paid",
          amount_paid: rec.paidTotal,
          issue_date: new Date().toISOString().slice(0, 10),
          created_by: userId,
        })
        .select("id")
        .single();
      if (invErr) throw new Error(`Could not create invoice: ${invErr.message}`);
      if (inv) {
        invoiceId = inv.id;
        createdInvoice = true;
        const ordInv = await db
          .from("customer_orders")
          .update({ invoice_id: inv.id })
          .eq("id", ord.id)
          .eq("business_id", data.businessId);
        if (ordInv.error) throw new Error(`Could not link invoice to order: ${ordInv.error.message}`);
      }
    }

    // Mirror POS payment/refund into invoice_payments and keep invoice totals synced
    if (invoiceId) {
      if (createdInvoice) {
        const rowsToMirror = (allPays.data ?? [])
          .filter((p) => p.status === "verified" || p.status === "refunded")
          .map((p) => ({
            business_id: data.businessId,
            invoice_id: invoiceId,
            amount: p.status === "refunded" ? -Math.abs(Number(p.amount)) : Number(p.amount),
            method: p.method,
            reference: p.reference_no || `POS-${ord.order_no}`,
            note:
              p.status === "refunded"
                ? `POS refund for order ${ord.order_no}`
                : `POS payment for order ${ord.order_no}`,
            paid_on: (p.created_at || new Date().toISOString()).slice(0, 10),
            created_by: userId,
          }));
        if (rowsToMirror.length > 0) {
          const m = await db.from("invoice_payments").insert(rowsToMirror);
          if (m.error) throw new Error(`Could not record invoice payment: ${m.error.message}`);
        }
      } else {
        const signedAmount = data.status === "refunded" ? -Math.abs(data.amount) : data.amount;
        const m = await db.from("invoice_payments").insert({
          business_id: data.businessId,
          invoice_id: invoiceId,
          amount: signedAmount,
          method: data.method,
          reference: data.referenceNo || `POS-${ord.order_no}`,
          note:
            data.status === "refunded"
              ? `POS refund for order ${ord.order_no}`
              : `POS payment for order ${ord.order_no}`,
          paid_on: new Date().toISOString().slice(0, 10),
          created_by: userId,
        });
        if (m.error) throw new Error(`Could not record invoice payment: ${m.error.message}`);
      }
      const invUpd = await db
        .from("invoices")
        .update({
          amount_paid: rec.paidTotal,
          status:
            rec.paymentStatus === "refunded"
              ? "void"
              : rec.paymentStatus === "paid"
                ? "paid"
                : rec.paymentStatus === "partial"
                  ? "partially_paid"
                  : "issued",
        })
        .eq("id", invoiceId)
        .eq("business_id", data.businessId);
      if (invUpd.error) throw new Error(`Could not update invoice totals: ${invUpd.error.message}`);
    }

    // Award real loyalty points once (if loyalty is enabled) before stamping loyalty_awarded_at
    if (rec.paymentStatus === "paid" && !ord.loyalty_awarded_at && ord.customer_id) {
      let shouldStamp = true;
      const { data: ls } = await db
        .from<{ enabled?: boolean; points_per_100?: number }>("loyalty_settings")
        .select("enabled, points_per_100")
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (ls?.enabled && Number(ls.points_per_100 ?? 0) > 0) {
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
            shouldStamp = false;
          }
        }
      }
      if (shouldStamp) {
        const stampUpd = await db
          .from("customer_orders")
          .update({ loyalty_awarded_at: new Date().toISOString() })
          .eq("id", ord.id);
        if (stampUpd.error) console.error("Could not stamp loyalty_awarded_at", stampUpd.error.message);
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
    if (data.tableId) {
      const tblCheck = await db
        .from<{ id: string }>("dining_tables")
        .select("id")
        .eq("id", data.tableId)
        .eq("business_id", data.businessId)
        .maybeSingle();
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
      await db
        .from("dining_tables")
        .update({ status: "reserved", updated_at: new Date().toISOString() })
        .eq("id", data.tableId)
        .eq("business_id", data.businessId);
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
    const { error } = await db
      .from("restaurant_reservations")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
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
    const active = await db
      .from<{ queue_no: number; status: string }>("restaurant_waitlists")
      .select("queue_no, status")
      .eq("business_id", data.businessId)
      .order("queue_no", { ascending: false })
      .limit(50);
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
    const patch: Record<string, unknown> = { status: data.status };
    if (data.status === "notified") patch["notified_at"] = new Date().toISOString();
    if (data.status === "seated") patch["seated_at"] = new Date().toISOString();
    await db
      .from("restaurant_waitlists")
      .update(patch)
      .eq("id", data.id)
      .eq("business_id", data.businessId);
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
    z.object({ businessId: bizId, openingCash: z.number().min(0).max(10_000_000) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "pos.operate",
      "finance.manage",
    ]);
    const db = await dbAdmin();
    const { data: row, error } = await db
      .from<CashShiftRow>("cash_drawer_shifts")
      .insert({
        business_id: data.businessId,
        opened_by: userId,
        opening_cash: data.openingCash,
        expected_cash: data.openingCash,
        status: "open",
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to open shift.");
    return row;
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
    let shiftBranchId: string | null = null;
    if (shift.terminal_id) {
      const { data: term, error: termErr } = await db
        .from<{ branch_id: string | null }>("pos_terminals")
        .select("branch_id")
        .eq("id", shift.terminal_id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (termErr) throw new Error(termErr.message);
      shiftBranchId = term?.branch_id ?? null;
    }
    const cashPayRows = await readAllPages<PosPaymentRow>((from, to) => {
      let q = db
        .from<PosPaymentRow>("pos_payments")
        .select(
          shiftBranchId
            ? "id, amount, status, method, customer_orders!inner(branch_id)"
            : "id, amount, status, method",
        )
        .eq("business_id", data.businessId)
        .eq("method", "cash")
        .gte("created_at", shift.opened_at);
      if (shiftBranchId) q = q.eq("customer_orders.branch_id", shiftBranchId);
      else if (shift.terminal_id) q = q.eq("terminal_id", shift.terminal_id);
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
    const closeUpd = await db
      .from("cash_drawer_shifts")
      .update({
        closed_by: userId,
        expected_cash: expectedCash,
        counted_cash: data.countedCash,
        variance,
        status: "closed",
        note: data.note,
        closed_at: new Date().toISOString(),
      })
      .eq("id", shift.id)
      .eq("business_id", data.businessId)
      .eq("status", "open");
    if (closeUpd.error) throw new Error(closeUpd.error.message);
    return { expectedCash, variance };
  });

export const saveHardwarePrinter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        name: z.string().trim().min(1).max(80),
        role: z.enum(["receipt", "kitchen", "bar", "invoice_a4", "label"]).default("receipt"),
        paperWidth: z.enum(["58mm", "80mm", "A4"]).default("80mm"),
        connectionMode: z
          .enum(["browser_print", "local_bridge", "network_escpos"])
          .default("browser_print"),
        endpoint: z.string().trim().max(200).default(""),
        stationId: uuid.nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: row, error } = await db
      .from<HardwarePrinterRow>("hardware_printers")
      .insert({
        business_id: data.businessId,
        name: data.name,
        role: data.role,
        paper_width: data.paperWidth,
        connection_mode: data.connectionMode,
        endpoint: data.endpoint,
        station_id: data.stationId,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to save printer.");
    return row;
  });

export const markPrinterTestPrinted = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, printerId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    await db
      .from("hardware_printers")
      .update({ last_test_at: new Date().toISOString() })
      .eq("id", data.printerId)
      .eq("business_id", data.businessId);
    return { ok: true };
  });

// ---------- Industry Module Records & Toggles ----------
export const saveIndustryRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid.nullable().default(null),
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
        customerId: uuid.nullable().default(null),
        staffId: uuid.nullable().default(null),
        amount: z.number().min(0).max(100_000_000).default(0),
        dueDate: z.string().nullable().default(null),
        notes: z.string().max(400).default(""),
        extraTag: z.string().max(120).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = await requireOpsPermission(context.supabase, data.businessId, [
      "housekeeping.manage",
      "service_jobs.manage",
      "bookings.manage",
      "rooms.manage",
    ]);
    const db = await dbAdmin();
    const { data: row, error } = await db
      .from<IndustryRecordRow>("industry_module_records")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        industry_key: data.industryKey,
        record_type: data.recordType,
        title: data.title,
        customer_id: data.customerId,
        staff_id: data.staffId,
        amount: data.amount,
        due_date: data.dueDate,
        meta: { notes: data.notes, tag: data.extraTag },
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
    await requireOpsPermission(context.supabase, data.businessId, [
      "housekeeping.manage",
      "service_jobs.manage",
      "bookings.manage",
      "rooms.manage",
    ]);
    const db = await dbAdmin();
    await db
      .from("industry_module_records")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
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
    const nowIso = new Date().toISOString();
    if (data.orderId) {
      await db.from("order_status_events").insert({
        business_id: data.businessId,
        order_id: data.orderId,
        event_type: "waiter_call_ack",
        to_status: "acknowledged",
        detail: "Call acknowledged by staff",
        actor_id: userId,
      });
    }
    if (data.kind === "bill_requested" && data.tableId) {
      await db
        .from("dining_tables")
        .update({ status: "payment_pending", updated_at: nowIso })
        .eq("id", data.tableId)
        .eq("business_id", data.businessId);
    }
    return { ok: true };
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
        station_name: r.station_name,
        status: r.status,
        created_at: r.created_at,
        target_prep_min: r.target_prep_min,
      });
      out[r.order_id] = list;
    }
    return out;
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
    const { data: ord } = await db
      .from<{ id: string; status: string }>("customer_orders")
      .select("id, status")
      .eq("id", data.orderId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!ord) throw new Error("Order not found.");
    const { error } = await db
      .from("customer_orders")
      .update({ status: data.status })
      .eq("id", data.orderId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    await db.from("order_status_events").insert({
      business_id: data.businessId,
      order_id: data.orderId,
      event_type: "order_status",
      from_status: ord.status,
      to_status: data.status,
      detail: data.note || `Order status → ${data.status}`,
      actor_id: userId,
    });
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
}

export const getStaffOpsPulse = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }): Promise<StaffOpsPulse> => {
    const userId = (await context.supabase.auth.getUser()).data.user?.id ?? "";
    const [canBiz, isAdmin, permRes] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      context.supabase
        .from("staff_members")
        .select("business_roles(permissions)")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .maybeSingle(),
    ]);
    const isAll = canBiz.data === true || isAdmin.data === true;
    const rolePerms = new Set<string>(
      ((permRes.data as { business_roles?: { permissions?: string[] } | null } | null)?.business_roles
        ?.permissions ?? []) as string[],
    );
    const hasAny = (...ps: string[]) => isAll || ps.some((p) => rolePerms.has(p));

    const showKot = hasAny("kitchen.manage", "tables.manage", "orders.manage", "bookings.view", "bookings.manage", "queue.manage");
    const showBot = hasAny("bar.manage", "tables.manage", "orders.manage", "bookings.view", "bookings.manage", "queue.manage");
    const showWaiter = hasAny("tables.manage", "orders.manage", "bookings.manage", "pos.operate");
    const showDispatch = hasAny("delivery.manage", "orders.manage", "tables.manage", "pos.operate", "shop.manage");
    const showRooms = hasAny("rooms.manage", "bookings.view", "bookings.manage");
    const showHousekeeping = hasAny("housekeeping.manage", "rooms.manage", "bookings.manage");
    const showQueue = hasAny("queue.manage", "bookings.view", "bookings.manage");
    const showJobs = hasAny("service_jobs.manage", "bookings.manage");
    const showTickets = hasAny("support.view", "support.manage");
    const showStock = hasAny("inventory.view", "inventory.manage", "purchasing.manage");

    const db = await dbAdmin();
    const today = new Date().toISOString().slice(0, 10);
    const nowMs = Date.now();
    const [
      ticketsRes,
      ordersRes,
      billTblRes,
      callEvRes,
      ackEvRes,
      roomRes,
      indRes,
      queueRes,
      supportRes,
      prodRes,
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
        : Promise.resolve({ data: null }),
      showDispatch
        ? db
            .from<{ status: string; mode: string }>("customer_orders")
            .select("status, mode")
            .eq("business_id", data.businessId)
            .in("status", ["placed", "accepted", "preparing", "ready"])
            .limit(300)
        : Promise.resolve({ data: null }),
      showWaiter
        ? db
            .from<{ id: string }>("dining_tables")
            .select("id")
            .eq("business_id", data.businessId)
            .eq("status", "bill_requested")
        : Promise.resolve({ data: null }),
      showWaiter
        ? db
            .from<{ order_id: string; created_at: string }>("order_status_events")
            .select("order_id, created_at")
            .eq("business_id", data.businessId)
            .eq("event_type", "waiter_assistance")
            .gte("created_at", new Date(nowMs - 6 * 3_600_000).toISOString())
            .limit(50)
        : Promise.resolve({ data: null }),
      showWaiter
        ? db
            .from<{ order_id: string; created_at: string }>("order_status_events")
            .select("order_id, created_at")
            .eq("business_id", data.businessId)
            .eq("event_type", "waiter_call_ack")
            .gte("created_at", new Date(nowMs - 6 * 3_600_000).toISOString())
            .limit(100)
        : Promise.resolve({ data: null }),
      showRooms
        ? db
            .from<{ check_in: string; check_out: string; status: string }>("room_reservations")
            .select("check_in, check_out, status")
            .eq("business_id", data.businessId)
            .not("status", "in", '("cancelled","checked_out")')
            .limit(300)
        : Promise.resolve({ data: null }),
      showHousekeeping || showJobs
        ? db
            .from<{ industry_key: string; record_type: string; status: string }>(
              "industry_module_records",
            )
            .select("industry_key, record_type, status")
            .eq("business_id", data.businessId)
            .in("status", ["open", "in_progress", "approved"])
            .limit(300)
        : Promise.resolve({ data: null }),
      showQueue
        ? db
            .from<{ id: string }>("queue_tokens")
            .select("id")
            .eq("business_id", data.businessId)
            .eq("status", "waiting")
            .limit(300)
        : Promise.resolve({ data: null }),
      showTickets
        ? db
            .from<{ id: string }>("support_tickets")
            .select("id")
            .eq("business_id", data.businessId)
            .in("status", ["open", "pending"])
            .limit(300)
        : Promise.resolve({ data: null }),
      showStock
        ? db
            .from<{ stock_qty: number; reorder_level?: number | null }>("products")
            .select("stock_qty, reorder_level")
            .eq("business_id", data.businessId)
            .limit(500)
        : Promise.resolve({ data: null }),
    ]);

    const tList = ticketsRes.data ?? [];
    const kotList = tList.filter((t) => t.ticket_kind === "kot");
    const botList = tList.filter((t) => t.ticket_kind === "bot");

    const ackMap = new Map<string, number>();
    for (const a of ackEvRes.data ?? []) {
      const ts = new Date(a.created_at).getTime();
      if (ts > (ackMap.get(a.order_id) ?? 0)) ackMap.set(a.order_id, ts);
    }
    const openCalls = (callEvRes.data ?? []).filter(
      (ev) => (ackMap.get(ev.order_id) ?? 0) < new Date(ev.created_at).getTime(),
    ).length;

    const indList = indRes.data ?? [];
    const hkOpen = indList.filter(
      (r) => r.industry_key === "hotel" && r.record_type === "housekeeping",
    ).length;
    const jobsOpen = indList.filter(
      (r) => !(r.industry_key === "hotel" && r.record_type === "housekeeping"),
    ).length;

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
      waiterCalls: showWaiter ? (billTblRes.data?.length ?? 0) + openCalls : null,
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
      serviceJobsOpen: showJobs ? jobsOpen : null,
      ticketsOpen: showTickets ? (supportRes.data?.length ?? 0) : null,
      lowStockCount: showStock ? lowStock : null,
    };
  });

// ---------- Master Admin Control Tower ----------
export const getAdminOpsControlTower = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const userId = (await context.supabase.auth.getUser()).data.user?.id ?? "";
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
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
    const userId = (await context.supabase.auth.getUser()).data.user?.id ?? "";
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (isAdmin !== true) throw new Error("Only Master Admin can update global modules.");
    const db = await dbAdmin();
    await db
      .from("platform_ops_modules")
      .update({ enabled_globally: data.enabled, updated_at: new Date().toISOString() })
      .eq("module_key", data.moduleKey);
    return { ok: true };
  });

// ---------- Helper for generating unique client idempotency keys ----------
export function makeOpsKey(prefix = "ops"): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}:${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
