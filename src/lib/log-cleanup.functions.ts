// Unified Master Admin Log Clear & Auto-Clear Retention server functions.
// Covers every operational, audit, tracking, AI, QR, NFC, loyalty, voucher, email & job log.
// Financial balance ledgers, ID reservations, legal holds & deletion_audit_logs stay protected.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { getPg, pgConfigured } from "./pg.server";
import { asUntypedDb } from "./untyped-db";

export type LogRetentionRow = {
  log_key: string;
  label: string;
  module_group: string;
  description: string;
  retention_days: number;
  auto_clear_enabled: boolean;
  last_auto_cleared_at: string | null;
  last_deleted_count: number;
  updated_at: string;
  row_count: number;
};

export type LogCleanupRunRow = {
  id: string;
  actor_id: string | null;
  log_key: string;
  mode: string;
  older_than_days: number | null;
  deleted_count: number;
  protected_count: number;
  reason: string;
  created_at: string;
};

const ALLOWED_LOG_TABLES: Record<string, string> = {
  audit_logs: "audit_logs",
  login_attempts: "login_attempts",
  ai_call_logs: "ai_call_logs",
  ai_requests: "ai_requests",
  bulk_qr_events: "bulk_qr_events",
  bulk_qr_attempts: "bulk_qr_attempts",
  admin_notifications: "admin_notifications",
  smart_scan_events: "smart_scan_events",
  smart_code_history: "smart_code_history",
  nfc_encoding_logs: "nfc_encoding_logs",
  fraud_events: "fraud_events",
  growth_events: "growth_events",
  brand_events: "brand_events",
  promotion_events: "promotion_events",
  offer_share_events: "offer_share_events",
  coupon_attempts: "coupon_attempts",
  coupon_notice_log: "coupon_notice_log",
  affiliate_link_clicks: "affiliate_link_clicks",
  referral_link_clicks: "referral_link_clicks",
  ad_event_deliveries: "ad_event_deliveries",
  ad_conversion_events: "ad_conversion_events",
  wallet_integration_log: "wallet_integration_log",
  loyalty_notification_log: "loyalty_notification_log",
  loyalty_counter_scans: "loyalty_counter_scans",
  loyalty_share_events: "loyalty_share_events",
  review_response_history: "review_response_history",
  email_logs: "email_logs",
  api_error_logs: "api_error_logs",
  api_health_checks: "api_health_checks",
  webhook_deliveries: "webhook_deliveries",
  background_job_runs: "background_job_runs",
  url_redirect_hits: "url_redirect_hits",
  icon_generation_log: "icon_generation_log",
  auth_otp_challenges: "auth_otp_challenges",
};

const logKeySchema = z.string().refine((k) => k in ALLOWED_LOG_TABLES, "Unknown or protected log key.");

async function requireMaster(context: { supabase: unknown; userId: string }) {
  if (!(await isMasterAdmin(context))) {
    throw new Error("Only Master Admin can manage or clear platform logs.");
  }
}

export const listLogRetentionAndCounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ settings: LogRetentionRow[]; runs: LogCleanupRunRow[] }> => {
    await requireMaster(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    const [settingsRes, runsRes] = await Promise.all([
      db.from<Omit<LogRetentionRow, "row_count">>("log_retention_settings").select("*").order("module_group").order("label"),
      db.from<LogCleanupRunRow>("log_cleanup_runs").select("*").order("created_at", { ascending: false }).limit(50),
    ]);
    if (settingsRes.error) throw new Error(settingsRes.error.message);
    if (runsRes.error) throw new Error(runsRes.error.message);

    const rows = settingsRes.data ?? [];
    const counts = new Map<string, number>();

    if (pgConfigured()) {
      const sql = getPg();
      const queries = rows
        .filter((r) => r.log_key in ALLOWED_LOG_TABLES)
        .map((r) => `SELECT '${r.log_key}' AS k, count(*)::bigint AS n FROM public."${ALLOWED_LOG_TABLES[r.log_key]!}"`);
      if (queries.length > 0) {
        const res = (await sql.unsafe(queries.join(" UNION ALL "))) as unknown as Array<{ k: string; n: string | number }>;
        for (const item of res) counts.set(item.k, Number(item.n ?? 0));
      }
    } else {
      await Promise.all(
        rows.map(async (r) => {
          const table = ALLOWED_LOG_TABLES[r.log_key];
          if (!table) return;
          const cnt = await db.from(table).select("*", { count: "exact", head: true });
          if (!cnt.error && typeof cnt.count === "number") counts.set(r.log_key, cnt.count);
        }),
      );
    }

    return {
      settings: rows.map((r) => ({ ...r, row_count: counts.get(r.log_key) ?? 0 })),
      runs: runsRes.data ?? [],
    };
  });

export const getSingleLogSetting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ logKey: logKeySchema }).parse(d))
  .handler(async ({ data, context }): Promise<LogRetentionRow | null> => {
    if (!(await isMasterAdmin(context))) return null;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    const table = ALLOWED_LOG_TABLES[data.logKey]!;
    const [rowRes, cntRes] = await Promise.all([
      db.from<Omit<LogRetentionRow, "row_count">>("log_retention_settings").select("*").eq("log_key", data.logKey).maybeSingle(),
      db.from(table).select("*", { count: "exact", head: true }),
    ]);
    if (rowRes.error || !rowRes.data) return null;
    return { ...rowRes.data, row_count: cntRes.count ?? 0 };
  });

async function execMasterClearLogs(
  context: { supabase: unknown; userId: string },
  args: { logKey: string; mode: "all" | "older_than"; olderThanDays: number | null; reason: string },
): Promise<{ ok: boolean; log_key: string; deleted: number; protected: number }> {
  if (pgConfigured()) {
    const sql = getPg();
    const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
    const rows = (await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
      return q`SELECT public.master_clear_logs(
        ${args.logKey}::text,
        ${args.mode}::text,
        ${args.olderThanDays}::integer,
        ${args.reason}::text
      ) AS res`;
    })) as unknown as Array<{ res: unknown }>;
    const raw = rows[0]?.res;
    const parsed = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
    return (parsed ?? { ok: true, log_key: args.logKey, deleted: 0, protected: 0 }) as {
      ok: boolean;
      log_key: string;
      deleted: number;
      protected: number;
    };
  }
  const rpc = (context.supabase as { rpc: (fn: string, params: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc.bind(context.supabase);
  const res = await rpc("master_clear_logs", {
    _log_key: args.logKey,
    _mode: args.mode,
    _older_than_days: args.olderThanDays,
    _reason: args.reason,
  });
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? { ok: true, deleted: 0, protected: 0, log_key: args.logKey }) as {
    ok: boolean;
    log_key: string;
    deleted: number;
    protected: number;
  };
}

export const clearModuleLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        logKey: logKeySchema,
        mode: z.enum(["all", "older_than"]),
        olderThanDays: z.number().int().min(1).max(3650).nullable().optional(),
        reason: z.string().trim().max(300).default("Cleared by Master Admin"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context);
    return execMasterClearLogs(context, {
      logKey: data.logKey,
      mode: data.mode,
      olderThanDays: data.mode === "older_than" ? (data.olderThanDays ?? 30) : null,
      reason: data.reason || "Cleared by Master Admin",
    });
  });

export const saveLogRetention = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        logKey: logKeySchema,
        retentionDays: z.number().int().min(1).max(3650),
        autoClearEnabled: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    const upd = await db
      .from("log_retention_settings")
      .update({
        retention_days: data.retentionDays,
        auto_clear_enabled: data.autoClearEnabled,
        updated_by: context.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("log_key", data.logKey);
    if (upd.error) throw new Error(upd.error.message);
    // Keep legacy AI platform retention setting in sync for ai_call_logs
    if (data.logKey === "ai_call_logs") {
      await db.from("ai_platform_settings").update({ log_retention_days: Math.max(7, Math.min(3650, data.retentionDays)) }).eq("id", 1);
    }
    return { ok: true };
  });

export const runAutoLogCleanupNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireMaster(context);
    if (pgConfigured()) {
      const sql = getPg();
      const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
      const rows = (await sql.begin(async (tx) => {
        const q = tx as unknown as typeof sql;
        await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
        return q`SELECT public.run_auto_log_cleanups() AS res`;
      })) as unknown as Array<{ res: unknown }>;
      const raw = rows[0]?.res;
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
      return (parsed ?? { ok: true, total_deleted: 0, results: [] }) as {
        ok: boolean;
        total_deleted: number;
        results: Array<{ log_key: string; deleted: number; protected: number }>;
      };
    }
    const rpc = (context.supabase as { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc.bind(context.supabase);
    const res = await rpc("run_auto_log_cleanups");
    if (res.error) throw new Error(res.error.message);
    return (res.data ?? { ok: true, total_deleted: 0, results: [] }) as {
      ok: boolean;
      total_deleted: number;
      results: Array<{ log_key: string; deleted: number; protected: number }>;
    };
  });

export const clearAllEligibleLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        mode: z.enum(["all", "older_than"]),
        olderThanDays: z.number().int().min(1).max(3650).nullable().optional(),
        reason: z.string().trim().max(300).default("Bulk clear all eligible logs by Master Admin"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context);
    let totalDeleted = 0;
    const keys = Object.keys(ALLOWED_LOG_TABLES);
    for (const logKey of keys) {
      const res = await execMasterClearLogs(context, {
        logKey,
        mode: data.mode,
        olderThanDays: data.mode === "older_than" ? (data.olderThanDays ?? 30) : null,
        reason: data.reason,
      });
      totalDeleted += Number(res.deleted ?? 0);
    }
    return { ok: true, totalDeleted, modulesCleared: keys.length };
  });
