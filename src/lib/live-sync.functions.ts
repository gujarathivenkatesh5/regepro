// Lightweight authenticated cross-device Live Sync version pulse.
// Powers instant multi-device & mobile PWA synchronization even when WebSocket Realtime is unavailable.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { asUntypedDb } from "@/lib/untyped-db";
import type { LiveSyncDomain } from "@/lib/live-sync";

const optionalBid = z.string().regex(BUSINESS_ID_RE).nullable().optional();

type StampTableSpec = {
  table: string;
  tsCol:
    | "updated_at"
    | "created_at"
    | "last_stamp_at"
    | "sold_at"
    | "issued_at"
    | "last_synced_at";
  selectCols?: string;
  filterCol?: string;
  filterVal?: string;
  extraEq?: [string, unknown][];
};

async function stampOne(
  db: ReturnType<typeof asUntypedDb>,
  spec: StampTableSpec,
): Promise<string> {
  try {
    let q = db
      .from<Record<string, unknown>>(spec.table)
      .select(spec.selectCols ?? spec.tsCol, { count: "exact", head: false });
    if (spec.filterCol && spec.filterVal) {
      q = q.eq(spec.filterCol, spec.filterVal);
    }
    for (const [col, val] of spec.extraEq ?? []) {
      q = q.eq(col, val);
    }
    const { data, count, error } = await q.order(spec.tsCol, { ascending: false }).limit(1);
    if (error) return "";
    const top = Array.isArray(data) && data.length > 0 ? String(data[0]?.[spec.tsCol] ?? "") : "";
    return `${count ?? 0}:${top}`;
  } catch {
    return "";
  }
}

export type LiveSyncPulseResult = {
  serverTime: number;
  stamps: Partial<Record<Exclude<LiveSyncDomain, "all">, string>>;
};

export const getLiveSyncPulse = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: optionalBid,
        includeAdmin: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<LiveSyncPulseResult> => {
    const { data: userData, error: userErr } = await context.supabase.auth.getUser();
    if (userErr || !userData.user) {
      throw new Error("Sign in to sync live updates.");
    }
    const userId = userData.user.id;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    const businessId = data.businessId?.trim() || null;
    let canBizScope = false;
    let isPlatformAdmin = false;

    const adminPromise = context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });

    if (businessId) {
      const [adminRes, canManageRes, staffRes] = await Promise.all([
        adminPromise,
        context.supabase.rpc("can_manage_business", { _business_id: businessId }),
        db
          .from<{ id: string }>("staff_members")
          .select("id")
          .eq("business_id", businessId)
          .eq("user_id", userId)
          .eq("status", "active")
          .is("deleted_at", null)
          .is("archived_at", null)
          .maybeSingle(),
      ]);
      isPlatformAdmin = adminRes.data === true;
      canBizScope = isPlatformAdmin || canManageRes.data === true || Boolean(staffRes.data);
    } else if (data.includeAdmin) {
      const adminRes = await adminPromise;
      isPlatformAdmin = adminRes.data === true;
    }

    const notifPromise = Promise.all([
      stampOne(db, {
        table: "notifications",
        tsCol: "created_at",
        filterCol: "user_id",
        filterVal: userId,
      }),
      stampOne(db, {
        table: "staff_members",
        tsCol: "updated_at",
        filterCol: "user_id",
        filterVal: userId,
      }),
    ]);

    const bizPromise =
      businessId && canBizScope
        ? Promise.all([
            stampOne(db, { table: "staff_tasks", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "leave_requests", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "leads", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "crm_activities", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "quotations", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "customers", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "invoices", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "customer_orders", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "kot_tickets", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "shop_orders", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "subscription_payments", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "business_plans", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "studio_shoots", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "industry_module_records", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "bookings", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "appointments", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "restaurant_reservations", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "queue_tokens", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "rooms", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "room_bookings", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "room_reservations", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "projects", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "project_items", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "universal_project_days", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "universal_project_sessions", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "workflow_items", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "module_categories", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "business_feature_configs", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "support_tickets", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "inventory_items", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "products", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "stock_movements", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_programs", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_cards", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_card_events", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_accounts", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_account_events", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_visit_packs", tsCol: "sold_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_visit_pack_events", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "customer_vouchers", tsCol: "issued_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "customer_voucher_events", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_spin_cards", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_challenge_cards", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_transactions", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "loyalty_transactions_ext", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, {
              table: "wallet_passes",
              tsCol: "updated_at",
              selectCols: "updated_at, loyalty_cards!inner(business_id)",
              filterCol: "loyalty_cards.business_id",
              filterVal: businessId,
            }),
            stampOne(db, { table: "loyalty_referrals", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "automation_runs", tsCol: "created_at", filterCol: "business_id", filterVal: businessId }),
            stampOne(db, { table: "business_ai_access", tsCol: "updated_at", filterCol: "business_id", filterVal: businessId }),
          ])
        : Promise.resolve(null);

    const adminPulsePromise =
      data.includeAdmin && isPlatformAdmin
        ? Promise.all([
            stampOne(db, { table: "businesses", tsCol: "updated_at" }),
            stampOne(db, { table: "admin_notifications", tsCol: "created_at" }),
            stampOne(db, { table: "log_cleanup_runs", tsCol: "created_at" }),
            stampOne(db, { table: "ai_models", tsCol: "updated_at" }),
            stampOne(db, { table: "wallet_passes", tsCol: "updated_at" }),
            stampOne(db, { table: "loyalty_cards", tsCol: "created_at" }),
            stampOne(db, { table: "loyalty_accounts", tsCol: "updated_at" }),
            stampOne(db, { table: "subscription_payments", tsCol: "updated_at" }),
          ])
        : Promise.resolve(null);

    const [[notifStamp, workplaceStamp], bizStamps, adminStamps] = await Promise.all([
      notifPromise,
      bizPromise,
      adminPulsePromise,
    ]);

    const stamps: Partial<Record<Exclude<LiveSyncDomain, "all">, string>> = {
      notifications: notifStamp,
    };

    if (bizStamps) {
      const [
        tasks,
        leaves,
        leads,
        crmAct,
        quotes,
        customers,
        invoices,
        custOrders,
        kot,
        shopOrders,
        subPayments,
        bizPlans,
        shoots,
        indRec,
        bookings,
        appts,
        restRes,
        queue,
        rooms,
        roomBookings,
        roomRes,
        projects,
        projItems,
        projDays,
        projSess,
        wfItems,
        modCats,
        featCfg,
        tickets,
        invItems,
        products,
        stockMoves,
        loyProgs,
        loyCards,
        loyCardEvents,
        loyAccounts,
        loyAcctEvents,
        loyPacks,
        loyPackEvents,
        custVouchers,
        custVoucherEvents,
        spinCards,
        chalCards,
        loyTx,
        loyTxExt,
        walletPasses,
        loyReferrals,
        autoRuns,
        bizAi,
      ] = bizStamps;

      stamps.tasks = `${tasks}|${leaves}|${projItems}|${wfItems}`;
      stamps.crm = `${leads}|${crmAct}|${quotes}|${customers}|${invoices}`;
      stamps.leads = stamps.crm;
      stamps.orders = `${custOrders}|${kot}|${shopOrders}|${subPayments}|${bizPlans}`;
      stamps.shoots = `${shoots}|${projDays}|${projSess}|${indRec}`;
      stamps.bookings = `${bookings}|${appts}|${restRes}|${queue}`;
      stamps.rooms = `${rooms}|${roomBookings}|${roomRes}`;
      stamps.loyalty = `${loyProgs}|${loyCards}|${loyCardEvents}|${loyAccounts}|${loyAcctEvents}|${loyPacks}|${loyPackEvents}|${custVouchers}|${custVoucherEvents}|${spinCards}|${chalCards}|${loyTx}|${loyTxExt}|${walletPasses}|${loyReferrals}`;
      stamps.ops = `${projects}|${projItems}|${projDays}|${projSess}|${wfItems}|${modCats}|${featCfg}|${tickets}|${indRec}|${invItems}|${products}|${stockMoves}|${subPayments}|${bizPlans}|${invoices}|${workplaceStamp}`;
      stamps.calendar = `${tasks}|${leaves}|${leads}|${crmAct}|${quotes}|${shoots}|${indRec}|${bookings}|${appts}|${restRes}|${rooms}|${roomBookings}|${roomRes}|${projects}|${projItems}|${projDays}|${projSess}|${wfItems}|${invoices}`;
      stamps.logs = autoRuns;
      stamps.ai = bizAi;
    }

    if (adminStamps) {
      const [bizAll, admNotif, logRuns, aiModels, admWalletPasses, admLoyCards, admLoyAccounts, admSubs] = adminStamps;
      stamps.admin = `${bizAll}|${admNotif}|${admWalletPasses}|${admSubs}`;
      stamps.notifications = `${stamps.notifications ?? ""}|${admNotif}`;
      stamps.logs = `${stamps.logs ?? ""}|${logRuns}`;
      stamps.ai = `${stamps.ai ?? ""}|${aiModels}`;
      const admLoyalty = `${admWalletPasses}|${admLoyCards}|${admLoyAccounts}`;
      stamps.loyalty = stamps.loyalty ? `${stamps.loyalty}|${admLoyalty}` : admLoyalty;
      stamps.orders = stamps.orders ? `${stamps.orders}|${admSubs}` : admSubs;
    }

    return {
      serverTime: Date.now(),
      stamps,
    };
  });
