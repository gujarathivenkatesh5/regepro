// Server-side persistence & resolution for custom AI model-selection policies (platform + per-business).
// Persists in Redis (AOF-backed on VPS) and syncs core fields to ai_platform_settings for zero-migration durability.
import {
  businessCustomPolicyPatchSchema,
  businessPolicyRedisKey,
  customAiPolicySchema,
  fromLegacyModelSelection,
  PLATFORM_POLICY_REDIS_KEY,
  resolveEffectivePolicy,
  toLegacyModelSelection,
  type BusinessCustomPolicyPatch,
  type CustomAiPolicy,
} from "./ai-custom-policy";
import { SPEED_CHECK_REDIS_KEY } from "./ai-health";
import type { UntypedDbClient } from "./untyped-db";

type Db = UntypedDbClient;

async function redisClient() {
  try {
    const { getRedis } = await import("./redis.server");
    const redis = getRedis();
    if (!redis) return null;
    if (redis.status === "wait") await redis.connect();
    return redis;
  } catch {
    return null;
  }
}

export async function loadPlatformCustomPolicy(db: Db): Promise<CustomAiPolicy> {
  const [redis, st] = await Promise.all([
    redisClient(),
    db
      .from("ai_platform_settings")
      .select("model_selection, speed_check_hours, min_success_rate, hybrid_order, platform_fallback_enabled")
      .eq("id", 1)
      .maybeSingle(),
  ]);
  const s = (st.data ?? {}) as {
    model_selection?: string | null;
    speed_check_hours?: number | null;
    min_success_rate?: number | null;
    hybrid_order?: string | null;
    platform_fallback_enabled?: boolean | null;
  };
  const base = fromLegacyModelSelection(s.model_selection, s.speed_check_hours, s.min_success_rate);
  base.fallbackOrder = s.hybrid_order === "managed_first" ? "managed_first" : "own_first";
  base.allowBuiltinFallback = s.platform_fallback_enabled ?? true;
  if (!redis) return base;
  try {
    const [raw, legacyMinutes] = await Promise.all([
      redis.get(PLATFORM_POLICY_REDIS_KEY),
      redis.get(SPEED_CHECK_REDIS_KEY),
    ]);
    if (raw) {
      const parsed = customAiPolicySchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    }
    if (legacyMinutes) {
      const m = Number(legacyMinutes);
      if (Number.isFinite(m) && m >= 1 && m <= 1440) base.checkIntervalMinutes = Math.round(m);
    }
  } catch {
    // Fall back safely to DB-derived defaults.
  }
  return base;
}

export async function savePlatformCustomPolicy(
  db: Db,
  input: CustomAiPolicy,
  actorId: string,
): Promise<CustomAiPolicy> {
  const clean: CustomAiPolicy = {
    ...customAiPolicySchema.parse(input),
    updatedAt: new Date().toISOString(),
    updatedBy: actorId,
  };
  const hours = Math.max(1, Math.min(24, Math.round(clean.checkIntervalMinutes / 60)));
  const legacyMode = toLegacyModelSelection(clean.selectionMode);
  const { error } = await db
    .from("ai_platform_settings")
    .update({
      model_selection: legacyMode,
      speed_check_hours: hours,
      min_success_rate: clean.minSuccessRate,
      hybrid_order: clean.fallbackOrder,
      platform_fallback_enabled: clean.allowBuiltinFallback,
      updated_at: clean.updatedAt,
    })
    .eq("id", 1);
  if (error) throw new Error("Platform AI policy could not be saved.");

  const redis = await redisClient();
  if (redis) {
    await Promise.all([
      redis.set(PLATFORM_POLICY_REDIS_KEY, JSON.stringify(clean)),
      redis.set(SPEED_CHECK_REDIS_KEY, String(clean.checkIntervalMinutes)),
    ]).catch(() => undefined);
  }
  await db
    .from("audit_logs")
    .insert({
      actor_id: actorId,
      action: "ai.custom_policy_saved",
      details: {
        selectionMode: clean.selectionMode,
        strictSingleModel: clean.strictSingleModel,
        checkIntervalMinutes: clean.checkIntervalMinutes,
        speedMetric: clean.speedMetric,
        minSuccessRate: clean.minSuccessRate,
        allowBusinessCustomPolicy: clean.allowBusinessCustomPolicy,
      },
    })
    .then(() => undefined, () => undefined);
  return clean;
}

export async function loadBusinessCustomPolicy(businessId: string): Promise<BusinessCustomPolicyPatch | null> {
  const redis = await redisClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(businessPolicyRedisKey(businessId));
    if (!raw) return null;
    const parsed = businessCustomPolicyPatchSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function saveBusinessCustomPolicy(
  db: Db,
  businessId: string,
  input: BusinessCustomPolicyPatch,
  actorId: string,
): Promise<BusinessCustomPolicyPatch> {
  const clean: BusinessCustomPolicyPatch = {
    ...businessCustomPolicyPatchSchema.parse(input),
    updatedAt: new Date().toISOString(),
    updatedBy: actorId,
  };
  const redis = await redisClient();
  if (!redis) {
    throw new Error("Persistent cache (Redis) is required to store per-business custom AI policies.");
  }
  await redis.set(businessPolicyRedisKey(businessId), JSON.stringify(clean));
  await db
    .from("audit_logs")
    .insert({
      actor_id: actorId,
      business_id: businessId,
      action: "ai.business_custom_policy_saved",
      details: {
        useCustom: clean.useCustom,
        selectionMode: clean.selectionMode ?? null,
        strictSingleModel: clean.strictSingleModel ?? null,
        maxLatencyMs: clean.maxLatencyMs ?? null,
      },
    })
    .then(() => undefined, () => undefined);
  return clean;
}

export async function clearBusinessCustomPolicy(db: Db, businessId: string, actorId: string): Promise<void> {
  const redis = await redisClient();
  if (redis) await redis.del(businessPolicyRedisKey(businessId)).catch(() => undefined);
  await db
    .from("audit_logs")
    .insert({ actor_id: actorId, business_id: businessId, action: "ai.business_custom_policy_reset" })
    .then(() => undefined, () => undefined);
}

/** Keeps cached Redis platform policy aligned when legacy toggles save directly to ai_platform_settings. */
export async function syncPlatformPolicyField(
  patch: Partial<Pick<CustomAiPolicy, "allowBuiltinFallback" | "fallbackOrder">>,
): Promise<void> {
  const redis = await redisClient();
  if (!redis) return;
  try {
    const raw = await redis.get(PLATFORM_POLICY_REDIS_KEY);
    if (!raw) return;
    const parsed = customAiPolicySchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return;
    const next: CustomAiPolicy = {
      ...parsed.data,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await redis.set(PLATFORM_POLICY_REDIS_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal: Postgres already holds the authoritative fallback/hybrid order fields.
  }
}

/** Single entry point used by runtime AI routing for Master Admin, businesses, and all public users. */
export async function resolveEffectiveAiPolicyForCall(db: Db, businessId: string | null, feature: string) {
  const [platform, business] = await Promise.all([
    loadPlatformCustomPolicy(db),
    businessId ? loadBusinessCustomPolicy(businessId) : Promise.resolve(null),
  ]);
  return {
    platform,
    business,
    effective: resolveEffectivePolicy({ platform, business, feature }),
  };
}
