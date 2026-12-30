// Business-scoped log cleanup and Master Admin business force-delete functions.
// Clear actions verify can_manage_business(businessId) OR Master Admin; force delete is strictly Master Admin.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { businessIdSchema } from "./business-id";
import { validateForceDeleteInput } from "./log-cleanup.functions";
import { getPg, pgConfigured } from "./pg.server";
import { asUntypedDb, type UntypedQueryBuilder } from "./untyped-db";

export const BUSINESS_LOG_CLEAR_TYPES = [
  "automation_runs",
  "webhook_deliveries",
  "url_redirect_hits",
  "attendance_qr_events",
] as const;

export const BUSINESS_LOG_FORCE_TYPES = [
  "automation_runs",
  "webhook_deliveries",
  "url_redirect_hits",
  "attendance_qr_events",
  "audit_logs",
  "growth_events",
  "ai_call_logs",
  "geofence_events",
  "loyalty_notification_log",
] as const;

export type BusinessClearLogType = (typeof BUSINESS_LOG_CLEAR_TYPES)[number];
export type BusinessForceLogType = (typeof BUSINESS_LOG_FORCE_TYPES)[number];

type RpcCaller = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error?: { message: string } | null }>;
};

async function assertBusinessManagerOrAdmin(
  context: { supabase: unknown; userId: string },
  businessId: string,
): Promise<void> {
  const client = context.supabase as RpcCaller;
  const [manageRes, masterRes] = await Promise.all([
    client.rpc("can_manage_business", { _business_id: businessId }),
    client.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
  ]);
  if (manageRes.data === true || masterRes.data === true) return;
  throw new Error("You do not have permission to clear logs for this business.");
}

async function assertMasterAdminOnly(context: { supabase: unknown; userId: string }): Promise<void> {
  if (!(await isMasterAdmin(context))) {
    throw new Error("Only Master Admin can force-delete business logs.");
  }
}

function countFromDeleteRes(res: { count: number | null; data: unknown }): number {
  if (typeof res.count === "number") return res.count;
  if (Array.isArray(res.data)) return res.data.length;
  return 0;
}

export const clearBusinessLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: businessIdSchema,
        logType: z.enum(BUSINESS_LOG_CLEAR_TYPES),
        mode: z.enum(["all", "older_than", "failed_only"]),
        olderThanDays: z.number().int().min(1).max(3650).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ deleted: number }> => {
    await assertBusinessManagerOrAdmin(context, data.businessId);
    const days = data.olderThanDays ?? 30;
    const cutoffIso = data.mode === "older_than" ? new Date(Date.now() - days * 86_400_000).toISOString() : null;
    const cutoffDate = cutoffIso ? cutoffIso.slice(0, 10) : null;

    if (pgConfigured()) {
      const sql = getPg();
      const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
      const deleted = await sql.begin(async (tx) => {
        const q = tx as unknown as typeof sql;
        await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
        let rows: Array<{ n: number | string }> = [];

        if (data.logType === "automation_runs") {
          if (data.mode === "all") {
            rows = (await q`WITH d AS (DELETE FROM public.automation_runs WHERE business_id = ${data.businessId} RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          } else if (data.mode === "older_than") {
            rows = (await q`WITH d AS (DELETE FROM public.automation_runs WHERE business_id = ${data.businessId} AND created_at < ${cutoffIso}::timestamptz RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          } else {
            rows = (await q`WITH d AS (DELETE FROM public.automation_runs WHERE business_id = ${data.businessId} AND status IN ('failed', 'error') RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          }
        } else if (data.logType === "webhook_deliveries") {
          if (data.mode === "all") {
            rows = (await q`WITH d AS (DELETE FROM public.webhook_deliveries WHERE business_id = ${data.businessId} RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          } else if (data.mode === "older_than") {
            rows = (await q`WITH d AS (DELETE FROM public.webhook_deliveries WHERE business_id = ${data.businessId} AND created_at < ${cutoffIso}::timestamptz RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          } else {
            rows = (await q`WITH d AS (DELETE FROM public.webhook_deliveries WHERE business_id = ${data.businessId} AND ok = false RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          }
        } else if (data.logType === "url_redirect_hits") {
          if (data.mode === "all") {
            rows = (await q`WITH d AS (DELETE FROM public.url_redirect_hits WHERE business_id = ${data.businessId} RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          } else if (data.mode === "older_than") {
            rows = (await q`WITH d AS (DELETE FROM public.url_redirect_hits WHERE business_id = ${data.businessId} AND day < ${cutoffDate}::date RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          } else {
            rows = (await q`WITH d AS (DELETE FROM public.url_redirect_hits WHERE business_id = ${data.businessId} AND (is_error = true OR status_code >= 400) RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          }
        } else {
          if (data.mode === "all") {
            rows = (await q`WITH d AS (DELETE FROM public.attendance_qr_events WHERE business_id = ${data.businessId} RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          } else if (data.mode === "older_than") {
            rows = (await q`WITH d AS (DELETE FROM public.attendance_qr_events WHERE business_id = ${data.businessId} AND created_at < ${cutoffIso}::timestamptz RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          } else {
            rows = (await q`WITH d AS (DELETE FROM public.attendance_qr_events WHERE business_id = ${data.businessId} AND outcome NOT IN ('accepted', 'ok', 'success') RETURNING 1) SELECT count(*)::int AS n FROM d`) as unknown as Array<{ n: number | string }>;
          }
        }

        const count = Number(rows[0]?.n ?? 0);
        await q`
          INSERT INTO public.audit_logs (actor_id, business_id, action, details)
          VALUES (
            ${context.userId}::uuid,
            ${data.businessId},
            'business_log.cleared',
            ${JSON.stringify({
              log_type: data.logType,
              mode: data.mode,
              older_than_days: data.mode === "older_than" ? days : null,
              deleted: count,
            })}::jsonb
          )
        `;
        return count;
      });
      return { deleted };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const client = supabaseAdmin as unknown as {
      from: (tbl: string) => {
        delete: (opts?: { count?: "exact" }) => UntypedQueryBuilder;
      };
    };

    let query = client.from(data.logType).delete({ count: "exact" }).eq("business_id", data.businessId);
    if (data.mode === "older_than") {
      if (data.logType === "url_redirect_hits") {
        query = query.lt("day", cutoffDate);
      } else {
        query = query.lt("created_at", cutoffIso);
      }
    } else if (data.mode === "failed_only") {
      if (data.logType === "automation_runs") {
        query = query.in("status", ["failed", "error"]);
      } else if (data.logType === "webhook_deliveries") {
        query = query.eq("ok", false);
      } else if (data.logType === "url_redirect_hits") {
        query = query.or("is_error.eq.true,status_code.gte.400");
      } else {
        query = query.not("outcome", "in", "(accepted,ok,success)");
      }
    }

    const delRes = await query;
    if (delRes.error) throw new Error(delRes.error.message);
    const deleted = countFromDeleteRes(delRes);

    const audRes = await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.businessId,
      action: "business_log.cleared",
      details: {
        log_type: data.logType,
        mode: data.mode,
        older_than_days: data.mode === "older_than" ? days : null,
        deleted,
      } as never,
    });
    if (audRes.error) throw new Error(audRes.error.message);

    return { deleted };
  });

export const forceDeleteBusinessLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: businessIdSchema,
        logType: z.enum(BUSINESS_LOG_FORCE_TYPES),
        confirmPhrase: z.string().max(40),
        reason: z.string().max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ deleted: number }> => {
    await assertMasterAdminOnly(context);
    const cleanReason = validateForceDeleteInput(data.confirmPhrase, data.reason);
    const forceReason = `[FORCE DELETE ${data.businessId}] ${cleanReason}`.slice(0, 300);

    if (pgConfigured()) {
      const sql = getPg();
      const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
      const deleted = await sql.begin(async (tx) => {
        const q = tx as unknown as typeof sql;
        await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
        await q`SET LOCAL app.master_log_clear = 'on'`;
        let count = 0;

        if (data.logType === "ai_call_logs") {
          let lastId = 0;
          while (true) {
            const batch = (await q`
              SELECT id
                FROM public.ai_call_logs
               WHERE business_id = ${data.businessId}
                 AND id > ${lastId}
               ORDER BY id ASC
               LIMIT 5000
            `) as unknown as Array<{ id: number | string }>;
            if (batch.length === 0) break;
            const ids = batch.map((r) => Number(r.id));
            const maxId = ids[ids.length - 1] ?? lastId;
            if (maxId <= lastId && batch.length >= 5000) break;
            lastId = maxId;
            const rollup = (await q`
              SELECT public.ai_logs_rollup_and_delete(${ids}::bigint[]) AS deleted
            `) as unknown as Array<{ deleted: number | string }>;
            count += Number(rollup[0]?.deleted ?? 0);
            if (batch.length < 5000) break;
          }
          await q`DELETE FROM public.ai_request_history WHERE business_id = ${data.businessId}`;
        } else {
          const delRes = (await q.unsafe(
            `WITH d AS (DELETE FROM public."${data.logType}" WHERE business_id = $1 RETURNING 1) SELECT count(*)::int AS n FROM d`,
            [data.businessId],
          )) as unknown as Array<{ n: number | string }>;
          count = Number(delRes[0]?.n ?? 0);
        }

        await q`
          INSERT INTO public.log_cleanup_runs (actor_id, log_key, mode, older_than_days, deleted_count, protected_count, reason)
          VALUES (${context.userId}::uuid, ${data.logType}, 'all', NULL, ${count}, 0, ${forceReason})
        `;
        await q`
          INSERT INTO public.audit_logs (actor_id, business_id, action, details)
          VALUES (
            ${context.userId}::uuid,
            ${data.businessId},
            ${data.logType === "audit_logs" ? "audit_logs.force_deleted" : "business_log.force_deleted"},
            ${JSON.stringify({
              log_type: data.logType,
              business_id: data.businessId,
              deleted: count,
              reason: cleanReason,
            })}::jsonb
          )
        `;
        return count;
      });
      return { deleted };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    let count = 0;

    if (data.logType === "ai_call_logs") {
      let lastId = 0;
      while (true) {
        const batch = await db
          .from<{ id: number }>("ai_call_logs")
          .select("id")
          .eq("business_id", data.businessId)
          .gt("id", lastId)
          .order("id", { ascending: true })
          .limit(2000);
        if (batch.error) throw new Error(batch.error.message);
        const rows = batch.data ?? [];
        if (rows.length === 0) break;
        const ids = rows.map((r) => Number(r.id));
        const maxId = ids[ids.length - 1] ?? lastId;
        if (maxId <= lastId && rows.length >= 2000) break;
        lastId = maxId;
        const rollupRes = await supabaseAdmin.rpc("ai_logs_rollup_and_delete", { _ids: ids });
        if (rollupRes.error) throw new Error(rollupRes.error.message);
        count += Number(rollupRes.data ?? 0);
        if (rows.length < 2000) break;
      }
      const histRes = await db.from("ai_request_history").delete().eq("business_id", data.businessId);
      if (histRes.error) throw new Error(histRes.error.message);
    } else {
      const client = supabaseAdmin as unknown as {
        from: (tbl: string) => {
          delete: (opts?: { count?: "exact" }) => UntypedQueryBuilder;
        };
      };
      const delRes = await client
        .from(data.logType)
        .delete({ count: "exact" })
        .eq("business_id", data.businessId);
      if (delRes.error) throw new Error(delRes.error.message);
      count = countFromDeleteRes(delRes);
    }

    const runRes = await db.from("log_cleanup_runs").insert({
      actor_id: context.userId,
      log_key: data.logType,
      mode: "all",
      older_than_days: null,
      deleted_count: count,
      protected_count: 0,
      reason: forceReason,
    });
    if (runRes.error) throw new Error(runRes.error.message);

    const audRes = await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.businessId,
      action: data.logType === "audit_logs" ? "audit_logs.force_deleted" : "business_log.force_deleted",
      details: {
        log_type: data.logType,
        business_id: data.businessId,
        deleted: count,
        reason: cleanReason,
      } as never,
    });
    if (audRes.error) throw new Error(audRes.error.message);

    return { deleted: count };
  });
