// Admin & business: choose manual vs strict fastest / balanced model selection, frequent speed checks, winners view, and live benchmarks.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster, isMasterAdmin } from "./admin-perms.server";
import { BUSINESS_ID_RE } from "./business-id";
import { aiHubPermissionAllowed, DEFAULT_ACCESS, providerAllowedForBusiness, modelAllowedForBusiness } from "./ai-hub-rules";
import {
  classifyHealth,
  DEFAULT_FASTEST_CHECK_MINUTES,
  eligibleForAuto,
  isPaused,
  median,
  normalizeSpeedCheckMinutes,
  parseModelSelection,
  SPEED_CHECK_REDIS_KEY,
  successRate,
  type HealthRow,
  type HealthStatus,
  type SpeedCheckIntervalMinutes,
} from "./ai-health";
import { resolveHybridOrder } from "./ai-access-modes";
import { platformAiApproved } from "./ai-discovery-rules";
import type { UntypedDbClient } from "./untyped-db";

type Ctx = { supabase: unknown; userId: string };
type Db = UntypedDbClient;

async function aiAdmin(context: Ctx): Promise<Db> {
  if (!(await hasPlatformPermOrMaster(context, "ai.manage"))) throw new Error("Only an admin with AI access can do this.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

async function aiBusinessManager(context: Ctx, businessId: string): Promise<Db> {
  const master = await isMasterAdmin(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as Db;
  if (master) return db;
  const { data } = await (context.supabase as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> }).rpc("can_manage_business", { _business_id: businessId });
  if (!data) throw new Error("You can't manage this business.");
  return db;
}

async function readConfiguredIntervalMinutes(fallbackHours: number, selection: string): Promise<SpeedCheckIntervalMinutes> {
  try {
    const { getRedis } = await import("./redis.server");
    const redis = getRedis();
    if (redis) {
      if (redis.status === "wait") await redis.connect();
      const raw = await redis.get(SPEED_CHECK_REDIS_KEY);
      if (raw) return normalizeSpeedCheckMinutes(Number(raw), fallbackHours);
    }
  } catch {
    // Redis optional: fall back cleanly to DB hours / fastest default.
  }
  if (selection === "fastest" && fallbackHours <= 1) return DEFAULT_FASTEST_CHECK_MINUTES;
  return normalizeSpeedCheckMinutes(fallbackHours * 60, fallbackHours);
}

export type SpeedRankRow = {
  provider: string;
  model: string;
  scope: "platform" | "business";
  businessId: string | null;
  businessName?: string | null;
  avgMs: number | null;
  lastMs: number | null;
  checkedAt: string | null;
  medianMs: number | null;
  medianTtftMs: number | null;
  lastTtftMs: number | null;
  successRate: number | null;
  samples: number;
  health: HealthStatus;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastFailureKind: string | null;
  pausedUntil: string | null;
  autoEligible: boolean;
};

export type ActiveWinnerSummary = {
  audience: string;
  scope: "platform" | "business";
  businessId: string | null;
  mode: string;
  provider: string | null;
  model: string | null;
  latencyMs: number | null;
  lockedOnly: boolean;
  note: string;
};

const INTERVAL_SCHEMA = z.union([
  z.literal(10),
  z.literal(15),
  z.literal(30),
  z.literal(60),
  z.literal(180),
  z.literal(360),
  z.literal(720),
  z.literal(1440),
]);

function rowLatency(r: SpeedRankRow): number | null {
  return r.medianTtftMs ?? r.medianMs ?? r.avgMs ?? r.lastMs;
}

function mapTestRow(
  t: HealthRow & {
    scope: "platform" | "business";
    business_id: string | null;
    avg_latency_ms: number | null;
    last_latency_ms: number | null;
    speed_checked_at: string | null;
    last_ttft_ms: number | null;
    last_success_at: string | null;
    last_failure_at: string | null;
    ai_models: { model_id: string; ai_providers: { name: string } };
  },
  minSuccessRate: number,
  bizName?: string | null,
): SpeedRankRow {
  return {
    provider: t.ai_models.ai_providers.name,
    model: t.ai_models.model_id,
    scope: t.scope,
    businessId: t.business_id,
    businessName: bizName ?? null,
    avgMs: t.avg_latency_ms,
    lastMs: t.last_latency_ms,
    checkedAt: t.speed_checked_at,
    medianMs: median(t.recent_latencies),
    medianTtftMs: median(t.recent_ttfts),
    lastTtftMs: t.last_ttft_ms,
    successRate: successRate(t.recent_outcomes),
    samples: (t.recent_outcomes ?? []).length,
    health: classifyHealth(t, minSuccessRate),
    lastSuccessAt: t.last_success_at,
    lastFailureAt: t.last_failure_at,
    lastFailureKind: t.last_failure_kind ?? null,
    pausedUntil: isPaused(t) ? t.excluded_until ?? null : null,
    autoEligible: eligibleForAuto(t, minSuccessRate),
  };
}

export const getModelSpeed = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await aiAdmin(context);
  const [st, tests, bizAccessRes, bizNamesRes] = await Promise.all([
    db
      .from("ai_platform_settings")
      .select("model_selection, speed_check_hours, last_speed_check_at, min_success_rate, hybrid_order, platform_fallback_enabled")
      .eq("id", 1)
      .maybeSingle(),
    db
      .from("ai_model_key_tests")
      .select("scope, business_id, test_status, avg_latency_ms, last_latency_ms, speed_checked_at, recent_latencies, recent_ttfts, recent_outcomes, last_ttft_ms, consecutive_failures, last_success_at, last_failure_at, last_failure_kind, excluded_until, ai_models!inner(model_id, ai_providers!inner(name))")
      .neq("test_status", "untested")
      .limit(500),
    db
      .from("business_ai_access")
      .select("business_id, ai_enabled, preferred_mode, allow_byok, allow_platform, hybrid_order")
      .limit(200),
    db.from("businesses").select("id, name").is("deleted_at", null).limit(500),
  ]);
  if (st.error || tests.error) throw new Error("Speed settings could not be loaded.");
  const s = (st.data ?? {}) as {
    model_selection?: string;
    speed_check_hours?: number;
    last_speed_check_at?: string | null;
    min_success_rate?: number;
    hybrid_order?: string | null;
    platform_fallback_enabled?: boolean | null;
  };
  const { loadPlatformCustomPolicy } = await import("./ai-custom-policy.server");
  const customPolicy = await loadPlatformCustomPolicy(db);
  const selection = parseModelSelection(s.model_selection);
  const hours = s.speed_check_hours ?? 1;
  const minSuccessRate = customPolicy.minSuccessRate;
  const intervalMinutes = customPolicy.checkIntervalMinutes;
  const bizNameMap = new Map<string, string>(
    ((bizNamesRes.data ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]),
  );

  type T = Parameters<typeof mapTestRow>[0];
  const rows: SpeedRankRow[] = ((tests.data ?? []) as T[])
    .map((t) => mapTestRow(t, minSuccessRate, t.business_id ? bizNameMap.get(t.business_id) ?? t.business_id : null))
    .sort((a, b) => Number(b.autoEligible) - Number(a.autoEligible) || ((rowLatency(a) ?? Infinity) - (rowLatency(b) ?? Infinity)));

  const platformWinner = rows.find((r) => r.scope === "platform" && r.autoEligible) ?? null;
  const ownWinnerByBiz = new Map<string, SpeedRankRow>();
  for (const r of rows) {
    if (r.scope === "business" && r.businessId && r.autoEligible && !ownWinnerByBiz.has(r.businessId)) {
      ownWinnerByBiz.set(r.businessId, r);
    }
  }

  const strictFastest = selection === "fastest";
  const winners: ActiveWinnerSummary[] = [
    {
      audience: "Master Admin & Platform AI",
      scope: "platform",
      businessId: null,
      mode: selection,
      provider: platformWinner?.provider ?? null,
      model: platformWinner?.model ?? null,
      latencyMs: platformWinner ? rowLatency(platformWinner) : null,
      lockedOnly: strictFastest && Boolean(platformWinner),
      note: strictFastest && platformWinner
        ? "All admin & platform requests route ONLY to this fastest healthy model."
        : "Run a speed check or test a model to lock in the fastest winner.",
    },
    {
      audience: "Public Review Pages & All Visitors",
      scope: "platform",
      businessId: null,
      mode: selection,
      provider: platformWinner?.provider ?? null,
      model: platformWinner?.model ?? null,
      latencyMs: platformWinner ? rowLatency(platformWinner) : null,
      lockedOnly: strictFastest && Boolean(platformWinner),
      note: "Uses each business's own fastest winner if BYOK/Hybrid own-first, else this platform winner.",
    },
  ];

  const seenBiz = new Set<string>();
  const accessRows = (bizAccessRes.data ?? []) as {
    business_id: string;
    ai_enabled: boolean | null;
    preferred_mode: string | null;
    allow_byok: boolean | null;
    allow_platform: boolean | null;
    hybrid_order: string | null;
  }[];
  for (const ba of accessRows) {
    seenBiz.add(ba.business_id);
    const bizOwn = ownWinnerByBiz.get(ba.business_id) ?? null;
    const hOrder = resolveHybridOrder(ba.hybrid_order, s.hybrid_order);
    const pref = ba.preferred_mode ?? (ba.allow_byok && ba.allow_platform ? "hybrid" : ba.allow_byok ? "byok" : "platform");
    const chosen =
      !ba.ai_enabled
        ? null
        : pref === "platform" || (pref === "hybrid" && hOrder === "managed_first")
          ? (platformWinner ?? bizOwn)
          : (bizOwn ?? (pref === "hybrid" && (s.platform_fallback_enabled ?? true) ? platformWinner : null));
    winners.push({
      audience: bizNameMap.get(ba.business_id) ?? ba.business_id,
      scope: chosen?.scope ?? (pref === "platform" ? "platform" : "business"),
      businessId: ba.business_id,
      mode: !ba.ai_enabled ? "disabled" : pref,
      provider: chosen?.provider ?? null,
      model: chosen?.model ?? null,
      latencyMs: chosen ? rowLatency(chosen) : null,
      lockedOnly: strictFastest && Boolean(chosen),
      note: !ba.ai_enabled
        ? "AI disabled for this business."
        : chosen
          ? strictFastest
            ? `Locked to ${chosen.scope === "business" ? "business's own" : "platform"} fastest model only.`
            : `Preferred order (${selection}).`
          : "No verified measured model available yet.",
    });
  }
  for (const [bizId, bizOwn] of ownWinnerByBiz.entries()) {
    if (seenBiz.has(bizId)) continue;
    winners.push({
      audience: bizNameMap.get(bizId) ?? bizId,
      scope: "business",
      businessId: bizId,
      mode: "byok",
      provider: bizOwn.provider,
      model: bizOwn.model,
      latencyMs: rowLatency(bizOwn),
      lockedOnly: strictFastest,
      note: strictFastest ? "Locked to business's own fastest model only." : `Preferred order (${selection}).`,
    });
  }

  return {
    selection,
    hours,
    intervalMinutes,
    lastCheck: s.last_speed_check_at ?? null,
    minSuccessRate,
    strictFastestOnly: strictFastest,
    platformWinner,
    winners,
    rows,
    workerCadence: "Every 5 minutes (UTC) via BullMQ scheduler + manual runs",
  };
});

export const saveModelSelection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        selection: z.enum(["manual", "fastest", "balanced"]),
        hours: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12), z.literal(24)]).optional(),
        intervalMinutes: INTERVAL_SCHEMA.optional(),
        minSuccessRate: z.number().int().min(0).max(100).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    const intervalMinutes = data.intervalMinutes ?? normalizeSpeedCheckMinutes((data.hours ?? 1) * 60, data.hours ?? 1);
    const hours = Math.max(1, Math.min(24, Math.round(intervalMinutes / 60)));
    const { loadPlatformCustomPolicy, savePlatformCustomPolicy } = await import("./ai-custom-policy.server");
    const current = await loadPlatformCustomPolicy(db);
    await savePlatformCustomPolicy(
      db,
      {
        ...current,
        selectionMode: data.selection,
        strictSingleModel: data.selection === "fastest",
        checkIntervalMinutes: intervalMinutes,
        ...(data.minSuccessRate !== undefined ? { minSuccessRate: data.minSuccessRate } : {}),
      },
      context.userId,
    );
    return { ok: true, intervalMinutes, hours };
  });

export const runSpeedCheckNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ scope: z.enum(["all", "platform", "business"]).default("all") }).optional().parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    const { runSpeedChecks } = await import("./ai-speed.server");
    const r = await runSpeedChecks(db, {
      limit: 24,
      scope: data?.scope ?? "all",
      concurrency: 4,
      perModelTimeoutMs: 12_000,
      maxDurationMs: 38_000,
    });
    await db.from("ai_platform_settings").update({ last_speed_check_at: r.checkedAt }).eq("id", 1);
    return r;
  });

/** Business-scoped fastest model status: mirrors the effective custom policy while strictly isolating tenants. */
export const getBusinessModelSpeed = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiBusinessManager(context, data.businessId);
    const { resolveEffectiveAiPolicyForCall } = await import("./ai-custom-policy.server");
    const { rankModelsCustom } = await import("./ai-custom-policy");
    const [st, baRes, ownTestsRes, platTestsRes, policyPack] = await Promise.all([
      db
        .from("ai_platform_settings")
        .select("model_selection, speed_check_hours, last_speed_check_at, min_success_rate, hybrid_order, platform_fallback_enabled")
        .eq("id", 1)
        .maybeSingle(),
      db.from("business_ai_access").select("*").eq("business_id", data.businessId).maybeSingle(),
      db
        .from("ai_model_key_tests")
        .select("scope, business_id, test_status, avg_latency_ms, last_latency_ms, speed_checked_at, recent_latencies, recent_ttfts, recent_outcomes, last_ttft_ms, consecutive_failures, last_success_at, last_failure_at, last_failure_kind, excluded_until, ai_models!inner(provider_id, model_id, price_in_per_m, price_out_per_m, ai_providers!inner(name))")
        .eq("scope", "business")
        .eq("business_id", data.businessId)
        .neq("test_status", "untested")
        .limit(200),
      db
        .from("ai_model_key_tests")
        .select("scope, business_id, test_status, avg_latency_ms, last_latency_ms, speed_checked_at, recent_latencies, recent_ttfts, recent_outcomes, last_ttft_ms, consecutive_failures, last_success_at, last_failure_at, last_failure_kind, excluded_until, ai_models!inner(provider_id, model_id, price_in_per_m, price_out_per_m, ai_providers!inner(name))")
        .eq("scope", "platform")
        .is("business_id", null)
        .eq("test_status", "ok")
        .limit(100),
      resolveEffectiveAiPolicyForCall(db, data.businessId, "review"),
    ]);
    if (st.error || ownTestsRes.error) throw new Error("Speed status could not be loaded.");
    const s = (st.data ?? {}) as {
      model_selection?: string;
      speed_check_hours?: number;
      last_speed_check_at?: string | null;
      min_success_rate?: number;
      hybrid_order?: string | null;
      platform_fallback_enabled?: boolean | null;
    };
    const eff = policyPack.effective;
    const rawAccess = { ...DEFAULT_ACCESS, ...(baRes.data ?? {}) };
    const allowPlatform = platformAiApproved(rawAccess);
    const minSuccessRate = eff.minSuccessRate;
    const selection = eff.selectionMode === "manual" ? "manual" : eff.selectionMode === "fastest" ? "fastest" : "balanced";
    const intervalMinutes = policyPack.platform.checkIntervalMinutes ?? (await readConfiguredIntervalMinutes(s.speed_check_hours ?? 1, selection));
    const mode = rawAccess.preferred_mode ?? (rawAccess.allow_byok && allowPlatform ? "hybrid" : rawAccess.allow_byok ? "byok" : "platform");
    const hOrder = resolveHybridOrder((rawAccess as { hybrid_order?: string | null }).hybrid_order, eff.fallbackOrder);

    type FullT = Parameters<typeof mapTestRow>[0] & {
      ai_models: { provider_id: string; model_id: string; price_in_per_m?: number | null; price_out_per_m?: number | null; ai_providers: { name: string } };
    };
    const pickWinner = (rawRows: FullT[]): SpeedRankRow | null => {
      const mapped = rawRows.map((t) => mapTestRow(t, minSuccessRate));
      if (!mapped.length) return null;
      if (eff.selectionMode === "manual") {
        return mapped.find((r) => r.autoEligible) ?? null;
      }
      const rankInput = rawRows.map((t) => ({
        ...t,
        provider_id: t.ai_models.provider_id,
        model_id: t.ai_models.model_id,
        cost_per_1k:
          t.ai_models.price_in_per_m != null || t.ai_models.price_out_per_m != null
            ? ((t.ai_models.price_in_per_m ?? 0) + (t.ai_models.price_out_per_m ?? 0)) / 1000
            : null,
      }));
      const top = rankModelsCustom(rankInput, {
        mode: eff.selectionMode,
        minSuccessRate,
        speedMetric: eff.speedMetric,
        maxLatencyMs: eff.maxLatencyMs,
        weights: eff.weights,
        limit: 1,
      })[0];
      if (!top) return mapped.find((r) => r.autoEligible) ?? null;
      return mapped.find((r) => r.model === top.model_id && r.autoEligible) ?? mapped.find((r) => r.autoEligible) ?? null;
    };

    const allowedOwnRaw = ((ownTestsRes.data ?? []) as FullT[]).filter(
      (t) => providerAllowedForBusiness(rawAccess, t.ai_models.provider_id) && modelAllowedForBusiness(rawAccess, t.ai_models.model_id),
    );
    const ownRows: SpeedRankRow[] = allowedOwnRaw
      .map((t) => mapTestRow(t, minSuccessRate))
      .sort((a, b) => Number(b.autoEligible) - Number(a.autoEligible) || ((rowLatency(a) ?? Infinity) - (rowLatency(b) ?? Infinity)));

    const ownWinner = pickWinner(allowedOwnRaw);
    const platRaw = (platTestsRes.data ?? []) as FullT[];
    const platWinner =
      allowPlatform && (mode === "platform" || (mode === "hybrid" && (s.platform_fallback_enabled ?? true)))
        ? pickWinner(platRaw)
        : null;
    const activeWinner =
      !rawAccess.ai_enabled
        ? null
        : mode === "platform" || (mode === "hybrid" && hOrder === "managed_first")
          ? (platWinner ?? ownWinner)
          : (ownWinner ?? platWinner);

    return {
      selection,
      selectionMode: eff.selectionMode,
      policySource: eff.source,
      strictFastestOnly: eff.strictSingleModel && eff.selectionMode !== "manual",
      intervalMinutes,
      lastCheck: s.last_speed_check_at ?? null,
      minSuccessRate,
      mode: rawAccess.ai_enabled ? mode : "disabled",
      hybridOrder: hOrder,
      allowByok: Boolean(rawAccess.allow_byok),
      allowPlatform,
      canTestOwnModels: aiHubPermissionAllowed(rawAccess.hub_permissions, "models") && aiHubPermissionAllowed(rawAccess.hub_permissions, "keys"),
      activeWinner,
      ownWinner,
      rows: ownRows,
    };
  });

export const runBusinessSpeedCheckNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiBusinessManager(context, data.businessId);
    const master = await isMasterAdmin(context);
    if (!master) {
      const baRes = await db.from("business_ai_access").select("hub_permissions, allow_byok").eq("business_id", data.businessId).maybeSingle();
      const raw = { ...DEFAULT_ACCESS, ...(baRes.data ?? {}) };
      if (!raw.allow_byok || !aiHubPermissionAllowed(raw.hub_permissions, "keys") || !aiHubPermissionAllowed(raw.hub_permissions, "models")) {
        throw new Error("You don't have permission to test this business's own AI models.");
      }
    }
    const { runSpeedChecks } = await import("./ai-speed.server");
    return runSpeedChecks(db, {
      businessId: data.businessId,
      limit: 12,
      concurrency: 4,
      perModelTimeoutMs: 12_000,
      maxDurationMs: 38_000,
    });
  });
