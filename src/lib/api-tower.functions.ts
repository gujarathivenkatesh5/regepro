// Server functions for the unified API Management Control Tower inside /api-center.
// Strict RBAC: Master Admin sees all platform + business scopes; Business Managers see ONLY their own business.
// Zero secret values are ever returned or stored unredacted in logs.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { asUntypedDb } from "@/lib/untyped-db";
import { classifyApiError, redactSecrets } from "@/lib/api-diagnostics";

const bidOpt = z.string().regex(BUSINESS_ID_RE).optional();

type RpcCaller = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

async function checkAccess(supabase: unknown, userId: string, businessId?: string) {
  const client = supabase as RpcCaller;
  const adminRes = await client.rpc("has_role", { _user_id: userId, _role: "admin" });
  const isAdmin = adminRes.data === true;
  if (!isAdmin) {
    if (!businessId) {
      throw new Error("Master Admin permission required for platform-wide API diagnostics.");
    }
    const mgr = await client.rpc("can_manage_business", { _business_id: businessId });
    if (mgr.data !== true) {
      throw new Error("You don't have permission to access this business's API settings.");
    }
  }
  return { isAdmin, db: asUntypedDb(supabase) };
}

export type ApiErrorLogRow = {
  id: string;
  credential_id: string | null;
  business_id: string | null;
  scope: string;
  provider: string;
  integration_name: string;
  error_category: string;
  http_status: number | null;
  error_message: string;
  recommended_action: string;
  last_success_at: string | null;
  retry_count: number;
  resolution_status: "open" | "acknowledged" | "resolved" | "ignored";
  resolved_at: string | null;
  created_at: string;
};

export type ApiRateLimitRow = {
  id: string;
  scope: "global" | "provider" | "business";
  provider: string;
  business_id: string | null;
  daily_limit: number | null;
  monthly_limit: number | null;
  warning_threshold_pct: number;
  timeout_ms: number;
  max_retries: number;
  auto_disable_on_failure: boolean;
  cost_per_1k_usd: number | null;
};

export type ApiHealthCheckRow = {
  id: string;
  credential_id: string | null;
  business_id: string | null;
  provider: string;
  ok: boolean;
  tested: boolean;
  http_status: number | null;
  latency_ms: number | null;
  result_label: string;
  message: string;
  checked_at: string;
};

export type ApiRetryQueueRow = {
  id: string;
  business_id: string | null;
  provider: string;
  operation: string;
  idempotency_key: string;
  is_idempotent: boolean;
  attempt_count: number;
  max_attempts: number;
  status: "pending" | "retrying" | "succeeded" | "dead_letter" | "cancelled";
  last_error: string;
  next_retry_at: string | null;
  created_at: string;
};

export const loadApiControlTower = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bidOpt }).parse(d ?? {}))
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      isAdmin: boolean;
      errors: ApiErrorLogRow[];
      rateLimits: ApiRateLimitRow[];
      healthChecks: ApiHealthCheckRow[];
      retryQueue: ApiRetryQueueRow[];
      webhookStats: { total: number; ok: number; failed: number };
    }> => {
      const { isAdmin, db } = await checkAccess(context.supabase, context.userId, data.businessId);
      const scopeEq = <T extends { eq: (col: string, val: string) => T }>(q: T): T =>
        data.businessId ? q.eq("business_id", data.businessId) : q;

      const [errs, limits, checks, retries, hooksTotal, hooksOk, hooksFailed] = await Promise.all([
        scopeEq(db.from("api_error_logs").select("*"))
          .order("created_at", { ascending: false })
          .limit(100),
        scopeEq(db.from("api_rate_limits").select("*"))
          .order("scope", { ascending: true })
          .limit(100),
        scopeEq(db.from("api_health_checks").select("*"))
          .order("checked_at", { ascending: false })
          .limit(60),
        scopeEq(db.from("api_retry_queue").select("*"))
          .order("created_at", { ascending: false })
          .limit(60),
        scopeEq(db.from("webhook_deliveries").select("id", { count: "exact", head: true })),
        scopeEq(db.from("webhook_deliveries").select("id", { count: "exact", head: true })).eq("ok", true),
        scopeEq(db.from("webhook_deliveries").select("id", { count: "exact", head: true })).eq("ok", false),
      ]);

      if (errs.error) throw new Error(`Could not load API error logs: ${errs.error.message}`);
      if (limits.error) throw new Error(`Could not load API rate limits: ${limits.error.message}`);
      if (checks.error) throw new Error(`Could not load API health checks: ${checks.error.message}`);
      if (retries.error) throw new Error(`Could not load API retry queue: ${retries.error.message}`);
      if (hooksTotal.error) throw new Error(`Could not load webhook deliveries: ${hooksTotal.error.message}`);
      if (hooksOk.error) throw new Error(`Could not load webhook deliveries: ${hooksOk.error.message}`);
      if (hooksFailed.error) throw new Error(`Could not load webhook deliveries: ${hooksFailed.error.message}`);

      return {
        isAdmin,
        errors: (errs.data ?? []) as ApiErrorLogRow[],
        rateLimits: ((limits.data ?? []) as ApiRateLimitRow[]).map((l) => ({
          ...l,
          cost_per_1k_usd: l.cost_per_1k_usd == null ? null : Number(l.cost_per_1k_usd),
        })),
        healthChecks: (checks.data ?? []) as ApiHealthCheckRow[],
        retryQueue: (retries.data ?? []) as ApiRetryQueueRow[],
        webhookStats: {
          total: hooksTotal.count ?? 0,
          ok: hooksOk.count ?? 0,
          failed: hooksFailed.count ?? 0,
        },
      };
    },
  );

async function adminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

export const resolveApiErrorLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        businessId: bidOpt,
        status: z.enum(["open", "acknowledged", "resolved", "ignored"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { isAdmin } = await checkAccess(context.supabase, context.userId, data.businessId);
    const admin = await adminDb();
    let q = admin
      .from("api_error_logs")
      .update({
        resolution_status: data.status,
        resolved_at: data.status === "resolved" ? new Date().toISOString() : null,
      })
      .eq("id", data.id);
    if (!isAdmin && data.businessId) q = q.eq("business_id", data.businessId);
    const { error } = await q;
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveApiRateLimit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        scope: z.enum(["global", "provider", "business"]),
        provider: z.string().trim().min(1).max(60).default("*"),
        businessId: bidOpt,
        daily_limit: z.number().int().min(0).max(100_000_000).nullable().default(null),
        monthly_limit: z.number().int().min(0).max(1_000_000_000).nullable().default(null),
        warning_threshold_pct: z.number().int().min(1).max(100).default(80),
        timeout_ms: z.number().int().min(1000).max(120000).default(15000),
        max_retries: z.number().int().min(0).max(10).default(2),
        auto_disable_on_failure: z.boolean().default(false),
        cost_per_1k_usd: z.number().min(0).max(1000).nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { isAdmin } = await checkAccess(context.supabase, context.userId, data.businessId);
    if (!isAdmin) {
      throw new Error("Only Master Admin can configure global, provider, or business API quotas.");
    }
    if (data.scope === "business" && !data.businessId) {
      throw new Error("Select a business before saving a business-scoped rate limit.");
    }
    const admin = await adminDb();
    const targetBizId = data.scope === "business" ? (data.businessId ?? null) : null;
    const payload = {
      scope: data.scope,
      provider: data.provider,
      business_id: targetBizId,
      daily_limit: data.daily_limit,
      monthly_limit: data.monthly_limit,
      warning_threshold_pct: data.warning_threshold_pct,
      timeout_ms: data.timeout_ms,
      max_retries: data.max_retries,
      auto_disable_on_failure: data.auto_disable_on_failure,
      cost_per_1k_usd: data.cost_per_1k_usd,
      updated_at: new Date().toISOString(),
    };
    if (data.id) {
      const { error } = await admin.from("api_rate_limits").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
      return { ok: true, id: data.id };
    }
    let findQ = admin
      .from<{ id: string }>("api_rate_limits")
      .select("id")
      .eq("scope", data.scope)
      .eq("provider", data.provider);
    findQ = targetBizId ? findQ.eq("business_id", targetBizId) : findQ.is("business_id", null);
    const { data: existing, error: findErr } = await findQ.maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (existing?.id) {
      const { error } = await admin.from("api_rate_limits").update(payload).eq("id", existing.id);
      if (error) throw new Error(error.message);
      return { ok: true, id: existing.id };
    }
    const { data: inserted, error } = await admin
      .from<{ id: string }>("api_rate_limits")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, id: inserted?.id };
  });

export const updateRetryQueueItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        businessId: bidOpt,
        action: z.enum(["replay", "cancel"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { isAdmin, db } = await checkAccess(context.supabase, context.userId, data.businessId);
    const { data: row, error: fetchErr } = await db
      .from("api_retry_queue")
      .select("id, business_id, is_idempotent, attempt_count, max_attempts, status")
      .eq("id", data.id)
      .maybeSingle();
    if (fetchErr) throw new Error(fetchErr.message);
    if (!row) throw new Error("Retry item not found.");
    const item = row as {
      id: string;
      business_id: string | null;
      is_idempotent: boolean;
      attempt_count: number;
      max_attempts: number;
      status: ApiRetryQueueRow["status"];
    };
    if (!isAdmin && item.business_id !== data.businessId) {
      throw new Error("You cannot modify another business's retry queue.");
    }
    const admin = await adminDb();
    const nowIso = new Date().toISOString();
    if (data.action === "cancel") {
      const { error } = await admin
        .from("api_retry_queue")
        .update({ status: "cancelled", next_retry_at: null, updated_at: nowIso })
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { ok: true, status: "cancelled" as const, automatedExecution: false };
    }
    if (!item.is_idempotent) {
      throw new Error("Non-idempotent requests cannot be automatically replayed.");
    }
    if (item.status === "succeeded" || item.status === "cancelled") {
      throw new Error(`Cannot replay a ${item.status} item.`);
    }
    if (item.status === "dead_letter" || item.attempt_count >= item.max_attempts) {
      if (item.status !== "dead_letter") {
        const { error: deadErr } = await admin
          .from("api_retry_queue")
          .update({
            status: "dead_letter",
            last_error: "Maximum retry attempts reached.",
            next_retry_at: null,
            updated_at: nowIso,
          })
          .eq("id", data.id);
        if (deadErr) throw new Error(deadErr.message);
      }
      throw new Error("Maximum retry attempts reached; item moved to dead_letter.");
    }
    const { error } = await admin
      .from("api_retry_queue")
      .update({
        status: "pending",
        attempt_count: item.attempt_count + 1,
        next_retry_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return {
      ok: true,
      status: "pending" as const,
      automatedExecution: false,
      message: "Re-queued as pending; no automated replay runner executes this queue yet.",
    };
  });

/**
 * Records a real credential test result into api_health_checks (and logs classified,
 * secret-redacted failures into api_error_logs). Never fabricates a passing check.
 */
export const recordHealthProbeResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        credentialId: z.string().uuid(),
        businessId: bidOpt,
        scope: z.enum(["platform", "agency", "business"]),
        provider: z.string().max(80),
        integrationName: z.string().max(120).default(""),
        ok: z.boolean(),
        tested: z.boolean(),
        latencyMs: z.number().int().min(0).max(120000).nullable().default(null),
        message: z.string().max(2000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { isAdmin, db } = await checkAccess(context.supabase, context.userId, data.businessId);
    if (!isAdmin) {
      const { data: cred } = await db
        .from("integration_credentials")
        .select("id, business_id")
        .eq("id", data.credentialId)
        .maybeSingle();
      if (!cred || (cred as { business_id: string | null }).business_id !== data.businessId) {
        throw new Error("You cannot log health checks for another business's credential.");
      }
    }
    const admin = await adminDb();
    const safeMsg = redactSecrets(data.message);
    const resultLabel = data.ok
      ? "Connected successfully"
      : data.tested
        ? classifyApiError(null, safeMsg).category.replace(/_/g, " ")
        : "Configuration incomplete";
    const { error: hcErr } = await admin.from("api_health_checks").insert({
      credential_id: data.credentialId,
      business_id: data.businessId ?? null,
      provider: data.provider,
      ok: data.ok,
      tested: data.tested,
      latency_ms: data.latencyMs,
      result_label: resultLabel,
      message: safeMsg,
    });
    if (hcErr) throw new Error(hcErr.message);
    if (!data.ok && data.tested) {
      const classified = classifyApiError(null, safeMsg);
      const { error: logErr } = await admin.from("api_error_logs").insert({
        credential_id: data.credentialId,
        business_id: data.businessId ?? null,
        scope: data.scope,
        provider: data.provider,
        integration_name: data.integrationName || data.provider,
        error_category: classified.category,
        error_message: classified.message,
        recommended_action: classified.action,
        resolution_status: "open",
      });
      if (logErr) throw new Error(logErr.message);
    }
    return { ok: true };
  });
