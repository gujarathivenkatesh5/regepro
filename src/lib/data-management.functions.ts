import { BUSINESS_ID_RE } from "@/lib/business-id";
// Master Admin data management: force delete now, legal holds, AI log cleanup and retention.
// Every check is repeated in the database functions; the caller's own session is used for the RPCs.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_AI_LOG_RETENTION_DAYS, MIN_AI_LOG_RETENTION_DAYS } from "./log-rules";
import { deletionVerified } from "./deletion-rules";
import { removeBusinessBucketFiles, type CleanupStorageBucket } from "./storage-cleanup.server";
import type { UntypedDbClient } from "./untyped-db";

type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
type AnyDb = UntypedDbClient & { storage: { from: (bucket: string) => CleanupStorageBucket } };

async function perm(context: { supabase: unknown; userId?: string }, p: string) {
  const rpc = (context.supabase as Rpc).rpc.bind(context.supabase);
  if (context.userId) {
    const master = await rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (master.data === true) return true;
  }
  const { data } = await rpc("has_platform_permission", { _perm: p });
  return data === true;
}
async function mainAdmin(context: { supabase: unknown; userId: string }) {
  const { data } = await (context.supabase as Rpc).rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (data !== true) throw new Error("Only the main admin can do this.");
}
async function serviceDb(): Promise<AnyDb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as AnyDb;
}

const businessId = z.string().regex(BUSINESS_ID_RE);

/** Permanently delete a business now — active or inside its recovery window. Only a legal hold blocks it. */
export const forcePurgeBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, confirm: z.string().max(20), reason: z.string().trim().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    await mainAdmin(context);
    const db = await serviceDb();
    const { data: docs, error: docsError, count: docsCount } = await db.from("staff_documents").select("file_path", { count: "exact" }).eq("business_id", data.businessId);
    if (docsError || docsCount == null || docs == null || docs.length !== docsCount) throw new Error("Could not completely list the business's files. Nothing was removed.");
    const { data: result, error } = await (context.supabase as Rpc).rpc("force_purge_business", { _business_id: data.businessId, _typed_id: data.confirm, _reason: data.reason });
    if (error) throw new Error(error.message.replace(/^loyalty_protected: /, ""));
    const r = (result ?? {}) as { reference?: string; qr_retired?: number; ai_logs_cleared?: number; ai_keys_revoked?: number; credentials_revoked?: number; bypassed_window?: boolean };
    // Files live outside the database: remove them and report anything left behind accurately.
    const paths = ((docs ?? []) as { file_path: string | null }[]).map((d) => d.file_path).filter((p): p is string => !!p);
    let filesLeft = 0;
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { error: rmError } = await db.storage.from("hr-documents").remove(chunk);
      if (rmError) filesLeft += chunk.length;
    }
    const [receipts, designAssets] = await Promise.all([
      removeBusinessBucketFiles(db, "finance-receipts", data.businessId),
      removeBusinessBucketFiles(db, "design-assets", data.businessId),
    ]);
    // Verify nothing came back.
    const verification = await db.from("businesses").select("id", { count: "exact", head: true }).eq("id", data.businessId);
    const totalFilesLeft = filesLeft + receipts.left + designAssets.left;
    return {
      reference: r.reference ?? "",
      verified: deletionVerified(verification),
      hrAndReceiptCleanupVerified: filesLeft === 0 && receipts.verified,
      designAssetsRemoved: designAssets.removed,
      designAssetsLeft: designAssets.left,
      designAssetsCleanupVerified: designAssets.verified,
      qrRetired: r.qr_retired ?? 0,
      aiLogsCleared: r.ai_logs_cleared ?? 0,
      aiKeysRevoked: r.ai_keys_revoked ?? 0,
      credentialsRevoked: r.credentials_revoked ?? 0,
      bypassedWindow: !!r.bypassed_window,
      filesRemoved: paths.length - filesLeft + receipts.removed + designAssets.removed,
      filesLeft: totalFilesLeft,
    };
  });

const holdEntity = z.enum(["business", "agency", "enterprise"]);

export const listLegalHolds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await mainAdmin(context);
    const db = await serviceDb();
    const [holds, log] = await Promise.all([
      db.from("legal_holds").select("id, entity_type, entity_id, reason, active, created_at, released_at").order("created_at", { ascending: false }).limit(200),
      db.from("deletion_audit_logs").select("reference_id, entity_type, entity_name, entity_public_id, action, reason, impact_summary, created_at").in("action", ["force_delete", "purge"]).order("created_at", { ascending: false }).limit(50),
    ]);
    if (holds.error || log.error) throw new Error("Data management records could not be loaded.");
    return {
      holds: (holds.data ?? []) as { id: string; entity_type: string; entity_id: string; reason: string; active: boolean; created_at: string; released_at: string | null }[],
      deletions: (log.data ?? []) as { reference_id: string; entity_type: string; entity_name: string; entity_public_id: string | null; action: string; reason: string; impact_summary: Record<string, string | number | boolean | null | string[]>; created_at: string }[],
    };
  });

export const setLegalHold = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ entityType: holdEntity, entityId: z.string().trim().min(1).max(64), reason: z.string().trim().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    await mainAdmin(context);
    const { error } = await (context.supabase as unknown as AnyDb).from("legal_holds").insert({ entity_type: data.entityType, entity_id: data.entityId, reason: data.reason, created_by: context.userId });
    if (error) throw new Error(error.code === "23505" ? "This record already has an active legal hold." : error.message);
    return { ok: true };
  });

export const releaseLegalHold = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await mainAdmin(context);
    const { error } = await (context.supabase as unknown as AnyDb).from("legal_holds").update({ active: false, released_at: new Date().toISOString(), released_by: context.userId }).eq("id", data.id).eq("active", true);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export type RetiredBusinessIdItem = {
  id: string;
  bid: string;
  name: string;
  reason: string;
  retiredAt: string;
  action: string;
};

/** Lists retired/permanently-deleted business IDs so Master Admin can deliberately reallocate the same ID to a returning business. */
export const listRetiredBusinessIds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RetiredBusinessIdItem[]> => {
    await mainAdmin(context);
    const db = await serviceDb();
    const [retiredRes, logsRes] = await Promise.all([
      db.from("retired_business_ids").select("id, retired_at").order("retired_at", { ascending: false }).limit(500),
      db
        .from("deletion_audit_logs")
        .select("entity_id, entity_public_id, entity_name, reason, action, created_at")
        .eq("entity_type", "business")
        .in("action", ["force_delete", "purge"])
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    if (retiredRes.error) throw new Error(retiredRes.error.message);
    const logById = new Map<string, { entity_public_id?: string | null; entity_name?: string; reason?: string; action?: string; created_at?: string }>();
    for (const l of (logsRes.data ?? []) as { entity_id: string; entity_public_id?: string | null; entity_name?: string; reason?: string; action?: string; created_at?: string }[]) {
      const k = l.entity_id.toUpperCase();
      if (!logById.has(k)) logById.set(k, l);
    }
    return ((retiredRes.data ?? []) as { id: string; retired_at: string }[]).map((r) => {
      const meta = logById.get(r.id.toUpperCase());
      return {
        id: r.id,
        bid: meta?.entity_public_id ?? "",
        name: meta?.entity_name ?? "",
        reason: meta?.reason ?? "",
        retiredAt: meta?.created_at ?? r.retired_at,
        action: meta?.action ?? "retired",
      };
    });
  });

/** Master Admin deliberately reallocates a retired Business ID (and original BIZ-... code) when a removed business returns. */
export const reallocateBusinessId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId,
        bid: z.string().trim().max(20).default(""),
        name: z.string().trim().min(2, "Enter the business name").max(120),
        ownerEmail: z.union([z.literal(""), z.string().trim().email().max(255)]).default(""),
        businessType: z.string().trim().max(60).default("custom"),
        startTrial: z.boolean().default(false),
        reason: z.string().trim().min(5, "Give a reason (at least 5 characters)").max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await mainAdmin(context);
    const { data: res, error } = await (context.supabase as Rpc).rpc("admin_reallocate_business_id", {
      _business_id: data.businessId,
      _bid: data.bid,
      _name: data.name,
      _owner_email: data.ownerEmail,
      _business_type: data.businessType,
      _start_trial: data.startTrial,
      _reason: data.reason,
    });
    if (error) throw new Error(error.message);
    return (res ?? {}) as { id: string; bid: string; name: string; owner_email: string | null; subscription_status: string; was_retired: boolean };
  });

/** Clear eligible AI logs now. The database protects this month's billable requests and keeps totals. */
export const clearAiLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    mode: z.enum(["selected", "range", "failed", "test", "expired"]),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).default(""),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).default(""),
    provider: z.string().trim().max(120).default(""),
    businessId: businessId.or(z.literal("")).default(""),
    ids: z.array(z.number().int().positive()).max(5000).default([]),
    reason: z.string().trim().min(3).max(300),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await (context.supabase as Rpc).rpc("clear_ai_logs", {
      _mode: data.mode, _from: data.from || null, _to: data.to || null, _provider: data.provider || null,
      _business_id: data.businessId || null, _ids: data.mode === "selected" ? data.ids : null, _reason: data.reason,
    });
    if (error) throw new Error(error.message);
    return result as { run_id: string; deleted: number; protected: number };
  });

export const aiLogManagementInfo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [canView, canDelete, canManage] = await Promise.all([perm(context, "ai_logs.view"), perm(context, "ai_logs.delete"), perm(context, "ai.manage")]);
    if (!canView && !canDelete && !canManage) throw new Error('You need the "View AI logs" permission.');
    const db = await serviceDb();
    const [runs, settings] = await Promise.all([
      db.from("ai_log_cleanup_runs").select("id, mode, filters, reason, deleted_count, protected_count, status, created_at").order("created_at", { ascending: false }).limit(25),
      db.from<{ log_retention_days: number | null }>("ai_platform_settings").select("log_retention_days").eq("id", 1).maybeSingle(),
    ]);
    if (runs.error || settings.error) throw new Error("Cleanup history or retention settings could not be loaded.");
    return {
      canDelete,
      canManageRetention: canDelete && canManage,
      retentionDays: Number(settings.data?.log_retention_days ?? 90),
      runs: (runs.data ?? []) as { id: string; mode: string; filters: Record<string, string | number | null>; reason: string; deleted_count: number; protected_count: number; status: string; created_at: string }[],
    };
  });

export const setAiLogRetention = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ days: z.number().int().min(MIN_AI_LOG_RETENTION_DAYS).max(MAX_AI_LOG_RETENTION_DAYS) }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await perm(context, "ai_logs.delete")) || !(await perm(context, "ai.manage"))) throw new Error('You need "Delete eligible AI logs" and "Manage AI providers" to change log retention.');
    const db = await serviceDb();
    const { error } = await db.from("ai_platform_settings").update({ log_retention_days: data.days }).eq("id", 1);
    if (error) throw new Error(error.message);
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_logs.retention_changed", details: { days: data.days } });
    return { ok: true };
  });

/** Explicitly close out a deleted business's customer loyalty items: full copies are kept in the closed-out records, then live cards are removed so permanent deletion can pass. */
export const closeOutBusinessLoyalty = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, confirm: z.string().max(20), reason: z.string().trim().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    await mainAdmin(context);
    const { data: result, error } = await (context.supabase as Rpc).rpc("admin_close_out_business_loyalty", { _business_id: data.businessId, _typed_id: data.confirm, _reason: data.reason });
    if (error) throw new Error(error.message);
    const r = (result ?? {}) as Record<string, number | string>;
    return { closeoutId: String(r["closeout_id"] ?? ""), stampCards: Number(r["stamp_cards"] ?? 0), balanceCards: Number(r["balance_cards"] ?? 0), visitPacks: Number(r["visit_packs"] ?? 0), vouchers: Number(r["vouchers"] ?? 0), pointsEntries: Number(r["points_entries"] ?? 0) };
  });
