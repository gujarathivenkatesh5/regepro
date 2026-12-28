// Master Admin ONLY: Audited cleanup utilities for platform logs & notifications.
// Every handler verifies Master Admin (`has_role('admin')`) on the caller's session before acting.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getPg, pgConfigured } from "./pg.server";
import { asUntypedDb } from "./untyped-db";

type AdminCtx = {
  supabase: {
    rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: boolean | null }>;
  };
  userId: string;
};

async function requireMaster(ctx: AdminCtx) {
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (data !== true) throw new Error("Only the Master Admin can clear logs or notifications.");
}

async function writeCleanupAudit(actorId: string, action: string, details: Record<string, unknown>) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin.from("audit_logs").insert({ actor_id: actorId, action, details: details as never });
}

export const clearAdminNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        mode: z.enum(["read", "older_than_30d", "category", "all"]),
        category: z.string().max(40).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let deleted = 0;

    if (pgConfigured()) {
      const sql = getPg();
      if (data.mode === "read") {
        const rows = (await sql`
          DELETE FROM public.admin_notifications n
          WHERE EXISTS (
            SELECT 1 FROM public.admin_notification_reads r
            WHERE r.notification_id = n.id AND r.user_id = ${context.userId}::uuid
          )
          RETURNING n.id
        `) as unknown as Array<{ id: string }>;
        deleted = rows.length;
      } else if (data.mode === "older_than_30d") {
        const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
        const rows = (await sql`
          DELETE FROM public.admin_notifications WHERE created_at < ${cutoff}::timestamptz RETURNING id
        `) as unknown as Array<{ id: string }>;
        deleted = rows.length;
      } else if (data.mode === "category" && data.category) {
        const rows = (await sql`
          DELETE FROM public.admin_notifications WHERE category = ${data.category} RETURNING id
        `) as unknown as Array<{ id: string }>;
        deleted = rows.length;
      } else if (data.mode === "all") {
        const rows = (await sql`DELETE FROM public.admin_notifications RETURNING id`) as unknown as Array<{ id: string }>;
        deleted = rows.length;
      }
      await writeCleanupAudit(context.userId, "admin_notifications.cleared", { mode: data.mode, category: data.category ?? null, deleted });
      return { ok: true, deleted };
    }

    if (data.mode === "read") {
      const reads = await supabaseAdmin.from("admin_notification_reads").select("notification_id").eq("user_id", context.userId);
      const ids = (reads.data ?? []).map((r) => r.notification_id);
      for (let i = 0; i < ids.length; i += 40) {
        const res = await supabaseAdmin.from("admin_notifications").delete({ count: "exact" }).in("id", ids.slice(i, i + 40));
        if (res.error) throw new Error(res.error.message);
        deleted += res.count ?? 0;
      }
    } else if (data.mode === "older_than_30d") {
      const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const res = await supabaseAdmin.from("admin_notifications").delete({ count: "exact" }).lt("created_at", cutoff);
      if (res.error) throw new Error(res.error.message);
      deleted = res.count ?? 0;
    } else if (data.mode === "category") {
      if (!data.category) throw new Error("Choose a notification category to clear.");
      const res = await supabaseAdmin.from("admin_notifications").delete({ count: "exact" }).eq("category", data.category);
      if (res.error) throw new Error(res.error.message);
      deleted = res.count ?? 0;
    } else if (data.mode === "all") {
      const res = await supabaseAdmin.from("admin_notifications").delete({ count: "exact" }).not("id", "is", null);
      if (res.error) throw new Error(res.error.message);
      deleted = res.count ?? 0;
    }
    await writeCleanupAudit(context.userId, "admin_notifications.cleared", { mode: data.mode, category: data.category ?? null, deleted });
    return { ok: true, deleted };
  });

export const clearPlatformActivityLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        mode: z.enum(["older_than_30d", "older_than_90d", "all"]),
        reason: z.string().trim().min(3, "Enter a short reason (at least 3 characters)").max(300),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context as AdminCtx);
    const cutoff =
      data.mode === "older_than_30d"
        ? new Date(Date.now() - 30 * 86_400_000).toISOString()
        : data.mode === "older_than_90d"
          ? new Date(Date.now() - 90 * 86_400_000).toISOString()
          : null;
    let deleted = 0;

    if (pgConfigured()) {
      const sql = getPg();
      const rows = cutoff
        ? ((await sql`DELETE FROM public.audit_logs WHERE created_at < ${cutoff}::timestamptz RETURNING id`) as unknown as Array<{ id: string }>)
        : ((await sql`DELETE FROM public.audit_logs RETURNING id`) as unknown as Array<{ id: string }>);
      deleted = rows.length;
    } else {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const q = cutoff
        ? supabaseAdmin.from("audit_logs").delete({ count: "exact" }).lt("created_at", cutoff)
        : supabaseAdmin.from("audit_logs").delete({ count: "exact" }).not("id", "is", null);
      const res = await q;
      if (res.error) throw new Error(res.error.message);
      deleted = res.count ?? 0;
    }

    // Leave a single tamper-evident summary row showing the cleanup happened.
    await writeCleanupAudit(context.userId, "audit_logs.cleared", {
      mode: data.mode,
      deleted,
      reason: data.reason,
    });
    return { ok: true, deleted };
  });

export const clearEmailLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ mode: z.enum(["failed", "older_than_30d", "all"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context as AdminCtx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let deleted = 0;
    if (pgConfigured()) {
      const sql = getPg();
      if (data.mode === "failed") {
        const rows = (await sql`DELETE FROM public.email_logs WHERE status = 'failed' RETURNING id`) as unknown as Array<{ id: string }>;
        deleted = rows.length;
      } else if (data.mode === "older_than_30d") {
        const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
        const rows = (await sql`DELETE FROM public.email_logs WHERE created_at < ${cutoff}::timestamptz RETURNING id`) as unknown as Array<{ id: string }>;
        deleted = rows.length;
      } else {
        const rows = (await sql`DELETE FROM public.email_logs RETURNING id`) as unknown as Array<{ id: string }>;
        deleted = rows.length;
      }
    } else {
      const tbl = supabaseAdmin.from("email_logs" as never);
      const res =
        data.mode === "failed"
          ? await tbl.delete({ count: "exact" }).eq("status", "failed")
          : data.mode === "older_than_30d"
            ? await tbl.delete({ count: "exact" }).lt("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
            : await tbl.delete({ count: "exact" }).not("id", "is", null);
      if (res.error) throw new Error(res.error.message);
      deleted = res.count ?? 0;
    }
    await writeCleanupAudit(context.userId, "email_logs.cleared", { mode: data.mode, deleted });
    return { ok: true, deleted };
  });

export const clearAdDeliveryLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ mode: z.enum(["failed", "sent", "all"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context as AdminCtx);
    let deleted = 0;
    if (pgConfigured()) {
      const sql = getPg();
      const rows =
        data.mode === "failed"
          ? ((await sql`DELETE FROM public.ad_event_deliveries WHERE status = 'failed' RETURNING id`) as unknown as Array<{ id: string }>)
          : data.mode === "sent"
            ? ((await sql`DELETE FROM public.ad_event_deliveries WHERE status = 'sent' RETURNING id`) as unknown as Array<{ id: string }>)
            : ((await sql`DELETE FROM public.ad_event_deliveries RETURNING id`) as unknown as Array<{ id: string }>);
      deleted = rows.length;
    } else {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db = asUntypedDb(supabaseAdmin);
      const q =
        data.mode === "failed"
          ? db.from("ad_event_deliveries").delete().eq("status", "failed")
          : data.mode === "sent"
            ? db.from("ad_event_deliveries").delete().eq("status", "sent")
            : db.from("ad_event_deliveries").delete().not("id", "is", null);
      const res = await q.select("id");
      if (res.error) throw new Error(res.error.message);
      deleted = Array.isArray(res.data) ? res.data.length : 0;
    }
    await writeCleanupAudit(context.userId, "ad_delivery_logs.cleared", { mode: data.mode, deleted });
    return { ok: true, deleted };
  });

export const clearApiErrorLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ mode: z.enum(["resolved", "all"]), businessId: z.string().max(40).optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context as AdminCtx);
    let deleted = 0;
    if (pgConfigured()) {
      const sql = getPg();
      const rows =
        data.mode === "resolved"
          ? data.businessId
            ? ((await sql`DELETE FROM public.api_error_logs WHERE resolution_status IN ('resolved','ignored') AND business_id = ${data.businessId} RETURNING id`) as unknown as Array<{ id: string }>)
            : ((await sql`DELETE FROM public.api_error_logs WHERE resolution_status IN ('resolved','ignored') RETURNING id`) as unknown as Array<{ id: string }>)
          : data.businessId
            ? ((await sql`DELETE FROM public.api_error_logs WHERE business_id = ${data.businessId} RETURNING id`) as unknown as Array<{ id: string }>)
            : ((await sql`DELETE FROM public.api_error_logs RETURNING id`) as unknown as Array<{ id: string }>);
      deleted = rows.length;
    } else {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db = asUntypedDb(supabaseAdmin);
      let q = db.from("api_error_logs").delete();
      if (data.mode === "resolved") q = q.in("resolution_status", ["resolved", "ignored"]);
      else q = q.not("id", "is", null);
      if (data.businessId) q = q.eq("business_id", data.businessId);
      const res = await q.select("id");
      if (res.error) throw new Error(res.error.message);
      deleted = Array.isArray(res.data) ? res.data.length : 0;
    }
    await writeCleanupAudit(context.userId, "api_error_logs.cleared", { mode: data.mode, business_id: data.businessId ?? null, deleted });
    return { ok: true, deleted };
  });

export const clearBulkQrEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ mode: z.enum(["older_than_30d", "all"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMaster(context as AdminCtx);
    // Delegate to master_clear_logs RPC so app.master_log_clear bypasses the append-only trigger cleanly.
    // Prefer direct PostgreSQL pool when configured so it never fails on a stale PostgREST schema cache.
    const mode = data.mode === "older_than_30d" ? "older_than" : "all";
    const olderThanDays = data.mode === "older_than_30d" ? 30 : null;
    if (pgConfigured()) {
      const sql = getPg();
      const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
      const rows = (await sql.begin(async (tx) => {
        const q = tx as unknown as typeof sql;
        await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
        return q`SELECT public.master_clear_logs(
          ${"bulk_qr_events"}::text,
          ${mode}::text,
          ${olderThanDays}::integer,
          ${"Cleared from Bulk QR Admin Panel"}::text
        ) AS res`;
      })) as unknown as Array<{ res: unknown }>;
      const raw = rows[0]?.res;
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as { deleted?: number }) : (raw as { deleted?: number } | null);
      return { ok: true, deleted: Number(parsed?.deleted ?? 0) };
    }
    const rpc = (context.supabase as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc.bind(context.supabase);
    const res = await rpc("master_clear_logs", {
      _log_key: "bulk_qr_events",
      _mode: mode,
      _older_than_days: olderThanDays,
      _reason: "Cleared from Bulk QR Admin Panel",
    });
    if (res.error) throw new Error(res.error.message);
    const deleted = Number((res.data as { deleted?: number } | null)?.deleted ?? 0);
    return { ok: true, deleted };
  });
