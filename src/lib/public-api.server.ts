// Verifies a business API key from the Authorization header. Returns the business and key id, or a Response to send back.
import { bearerKey, hashKey } from "./api-keys";
import { allowRateLimit, redisConfigured } from "./redis.server";
import { asUntypedDb } from "./untyped-db";

export const PUBLIC_API_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

const MAX_MEM_BUCKETS = 5_000;
const memBuckets = new Map<string, { count: number; resetAt: number }>();

export function clientIpFromRequest(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    ""
  );
}

function allowInMemory(
  bucket: string,
  maxRequests: number,
  windowSeconds: number,
): { allowed: boolean; resetSeconds: number } {
  const now = Date.now();
  const windowMs = Math.max(1, Math.floor(windowSeconds)) * 1000;
  const existing = memBuckets.get(bucket);
  if (!existing || existing.resetAt <= now) {
    if (memBuckets.size >= MAX_MEM_BUCKETS) {
      for (const [k, v] of memBuckets) {
        if (v.resetAt <= now) memBuckets.delete(k);
        if (memBuckets.size < MAX_MEM_BUCKETS) break;
      }
      if (memBuckets.size >= MAX_MEM_BUCKETS) {
        const firstKey = memBuckets.keys().next().value;
        if (firstKey !== undefined) memBuckets.delete(firstKey);
      }
    }
    memBuckets.set(bucket, { count: 1, resetAt: now + windowMs });
    return { allowed: maxRequests >= 1, resetSeconds: Math.ceil(windowMs / 1000) };
  }
  const resetSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  if (existing.count >= maxRequests) {
    return { allowed: false, resetSeconds };
  }
  existing.count += 1;
  return { allowed: true, resetSeconds };
}

/** Rate-limits public API buckets using Redis when configured, backed by a bounded in-memory window. */
export async function publicApiRateLimit(
  bucket: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; resetSeconds: number }> {
  if (maxRequests <= 0) return { allowed: false, resetSeconds: windowSeconds };
  if (redisConfigured()) {
    const r = await allowRateLimit(bucket, maxRequests, windowSeconds);
    if (!r.allowed) return r;
  }
  return allowInMemory(bucket, maxRequests, windowSeconds);
}

/** Reads a request body as UTF-8 text while strictly capping streamed bytes (ignores spoofed Content-Length). */
export async function readCappedText(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; status: 413 }> {
  const cl = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(cl) && cl > maxBytes) return { ok: false, status: 413 };
  if (!request.body) return { ok: true, text: "" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}

function apiError(error: string, status: number, extraHeaders?: Record<string, string>): Response {
  return Response.json({ error }, { status, headers: { ...PUBLIC_API_CORS_HEADERS, ...extraHeaders } });
}

type RateLimitRuleRow = {
  id: string;
  scope: string;
  provider: string;
  business_id: string | null;
  daily_limit: number | null;
  monthly_limit: number | null;
};

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /relation .*api_rate_limits.* does not exist/i.test(err.message ?? "");
}

export async function authApiKey(
  request: Request,
  scope: string,
): Promise<{ businessId: string; keyId: string } | Response> {
  const key = bearerKey(request.headers.get("authorization"));
  if (!key) return apiError("Missing or malformed API key. Send Authorization: Bearer bgo_...", 401);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error: keyErr } = await supabaseAdmin
    .from("business_api_keys")
    .select("id, business_id, scopes, revoked_at")
    .eq("key_hash", await hashKey(key))
    .maybeSingle();
  if (keyErr) {
    console.error("[public-api] business_api_keys lookup failed:", keyErr.message);
    return apiError("Service temporarily unavailable", 503);
  }
  if (!data || data.revoked_at) return apiError("Invalid or revoked API key", 401);
  if (!data.scopes.includes(scope)) return apiError(`This key lacks the ${scope} permission`, 403);

  const { data: biz, error: bizErr } = await supabaseAdmin
    .from("businesses")
    .select("account_status, deleted_at")
    .eq("id", data.business_id)
    .maybeSingle();
  if (bizErr) {
    console.error("[public-api] businesses lookup failed:", bizErr.message);
    return apiError("Service temporarily unavailable", 503);
  }
  if (!biz || biz.deleted_at != null || ["suspended", "archived", "inactive"].includes(biz.account_status)) {
    return apiError("Business is not active", 403);
  }

  // Enforce configured api_rate_limits row when present (most specific scope wins).
  const db = asUntypedDb(supabaseAdmin);
  const [bizRulesRes, sharedRulesRes] = await Promise.all([
    db
      .from<RateLimitRuleRow>("api_rate_limits")
      .select("id, scope, provider, business_id, daily_limit, monthly_limit")
      .eq("business_id", data.business_id)
      .in("provider", ["public_api", "*"]),
    db
      .from<RateLimitRuleRow>("api_rate_limits")
      .select("id, scope, provider, business_id, daily_limit, monthly_limit")
      .is("business_id", null)
      .in("provider", ["public_api", "*"]),
  ]);
  if (
    (bizRulesRes.error && !isMissingTableError(bizRulesRes.error)) ||
    (sharedRulesRes.error && !isMissingTableError(sharedRulesRes.error))
  ) {
    console.error(
      "[public-api] api_rate_limits lookup failed:",
      bizRulesRes.error?.message ?? sharedRulesRes.error?.message,
    );
    return apiError("Service temporarily unavailable", 503);
  }
  const bizRules = bizRulesRes.data ?? [];
  const sharedRules = sharedRulesRes.data ?? [];
  const rule =
    bizRules.find((r) => r.provider === "public_api") ??
    bizRules.find((r) => r.provider === "*") ??
    sharedRules.find((r) => r.scope === "provider" && r.provider === "public_api") ??
    sharedRules.find((r) => r.scope === "provider" && r.provider === "*") ??
    sharedRules.find((r) => r.scope === "global" && r.provider === "public_api") ??
    sharedRules.find((r) => r.scope === "global" && r.provider === "*");
  if (rule) {
    if (rule.daily_limit !== null && rule.daily_limit !== undefined) {
      const daily = await publicApiRateLimit(`pubapi:day:${data.business_id}`, rule.daily_limit, 86_400);
      if (!daily.allowed) {
        return apiError("Daily API limit reached", 429, { "retry-after": String(daily.resetSeconds) });
      }
    }
    if (rule.monthly_limit !== null && rule.monthly_limit !== undefined) {
      const monthly = await publicApiRateLimit(`pubapi:month:${data.business_id}`, rule.monthly_limit, 30 * 86_400);
      if (!monthly.allowed) {
        return apiError("Monthly API limit reached", 429, { "retry-after": String(monthly.resetSeconds) });
      }
    }
  }

  const { error: usedErr } = await supabaseAdmin
    .from("business_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id);
  if (usedErr) {
    console.error("[public-api] last_used_at update failed:", usedErr.message);
  }
  return { businessId: data.business_id, keyId: data.id };
}
