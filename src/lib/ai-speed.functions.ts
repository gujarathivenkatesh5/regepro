// Admin & business: choose manual vs strict fastest / balanced model selection, frequent speed checks, winners view, and live benchmarks.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster, isMasterAdmin } from "./admin-perms.server";
import { BUSINESS_ID_RE } from "./business-id";
import {
  aiHubPermissionAllowed,
  canManageBusinessAiKeys,
  DEFAULT_ACCESS,
  isTextGenerationModelType,
  modelAllowedForBusiness,
  providerAllowedForBusiness,
} from "./ai-hub-rules";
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
import {
  applyModePolicy,
  effectiveStoredMode,
  enabledModes,
  levelsForBusiness,
  modeBlockMessage,
  resolveHybridOrder,
  type ModePolicyRow,
  type StoredMode,
} from "./ai-access-modes";
import { platformAiApproved } from "./ai-discovery-rules";
import { readAllPages } from "./complete-read";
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
  providerId?: string;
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
  hybridOrder?: "own_first" | "managed_first" | null;
  provider: string | null;
  model: string | null;
  latencyMs: number | null;
  fallbackScope?: "platform" | "business" | null;
  fallbackProvider?: string | null;
  fallbackModel?: string | null;
  fallbackLatencyMs?: number | null;
  lockedOnly: boolean;
  note: string;
};

export type BusinessSpeedWinnerEntry = {
  role: "primary" | "fallback";
  label: string;
  scope: "business" | "platform";
  winner: SpeedRankRow | null;
  note: string;
};

const INTERVAL_SCHEMA = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(5),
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

type TestRowBase = HealthRow & {
  key_id?: string;
  key_version?: string | null;
  scope: "platform" | "business";
  business_id: string | null;
  avg_latency_ms: number | null;
  last_latency_ms: number | null;
  speed_checked_at: string | null;
  last_ttft_ms: number | null;
  last_success_at: string | null;
  last_failure_at: string | null;
  ai_models: {
    provider_id?: string;
    model_id: string;
    status?: string | null;
    model_type?: string | null;
    price_in_per_m?: number | null;
    price_out_per_m?: number | null;
    ai_providers: { name: string };
  };
  ai_provider_keys?: { active: boolean; last_test_ok: boolean | null; rotated_at: string | null } | null;
};

function isUsableWinnerRow(t: TestRowBase): boolean {
  if (!t.ai_provider_keys?.active || t.ai_provider_keys.last_test_ok !== true) return false;
  if ((t.key_version ?? null) !== (t.ai_provider_keys.rotated_at ?? null)) return false;
  if (t.ai_models.status && t.ai_models.status !== "enabled") return false;
  if (t.ai_models.model_type && !isTextGenerationModelType(t.ai_models.model_type)) return false;
  return true;
}

function mapTestRow(t: TestRowBase, minSuccessRate: number, bizName?: string | null): SpeedRankRow {
  return {
    ...(t.ai_models.provider_id ? { providerId: t.ai_models.provider_id } : {}),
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
  type BizAccessRow = {
    business_id: string;
    ai_enabled: boolean | null;
    preferred_mode: string | null;
    allow_byok: boolean | null;
    allow_platform: boolean | null;
    hybrid_order: string | null;
    allowed_provider_ids: string[] | null;
    allowed_model_ids: string[] | null;
    platform_approved_by: string | null;
    platform_approved_at: string | null;
    platform_approval_expires_at: string | null;
  };
  const [st, testsData, bizAccessRows, bizNameRows, policyRowsRes, groupLinksRes, groupsRes] = await Promise.all([
    db
      .from("ai_platform_settings")
      .select("model_selection, speed_check_hours, last_speed_check_at, min_success_rate, hybrid_order, platform_fallback_enabled")
      .eq("id", 1)
      .maybeSingle(),
    readAllPages<TestRowBase>((from, to) =>
      db
        .from<TestRowBase>("ai_model_key_tests")
        .select(
          "key_id, model_id, key_version, scope, business_id, test_status, avg_latency_ms, last_latency_ms, speed_checked_at, recent_latencies, recent_ttfts, recent_outcomes, last_ttft_ms, consecutive_failures, last_success_at, last_failure_at, last_failure_kind, excluded_until, ai_models!inner(provider_id, model_id, status, model_type, price_in_per_m, price_out_per_m, ai_providers!inner(name)), ai_provider_keys!inner(active, last_test_ok, rotated_at)",
        )
        .neq("test_status", "untested")
        .order("key_id")
        .order("model_id")
        .range(from, to),
    ),
    readAllPages<BizAccessRow>((from, to) =>
      db
        .from<BizAccessRow>("business_ai_access")
        .select(
          "business_id, ai_enabled, preferred_mode, allow_byok, allow_platform, hybrid_order, allowed_provider_ids, allowed_model_ids, platform_approved_by, platform_approved_at, platform_approval_expires_at",
        )
        .order("business_id")
        .range(from, to),
    ),
    readAllPages<{ id: string; name: string }>((from, to) =>
      db.from<{ id: string; name: string }>("businesses").select("id, name").is("deleted_at", null).order("id").range(from, to),
    ),
    db.from("ai_access_mode_policy").select("account_level, mode, enabled"),
    db.from("business_group_members").select("business_id, group_id").eq("status", "active"),
    db.from("business_groups").select("id, kind").eq("status", "active").is("deleted_at", null),
  ]);
  if (st.error || policyRowsRes.error || groupLinksRes.error || groupsRes.error) {
    throw new Error("Speed settings could not be loaded.");
  }
  const s = (st.data ?? {}) as {
    model_selection?: string;
    speed_check_hours?: number;
    last_speed_check_at?: string | null;
    min_success_rate?: number;
    hybrid_order?: string | null;
    platform_fallback_enabled?: boolean | null;
  };
  const [{ loadPlatformCustomPolicy }, { rankModelsCustom }] = await Promise.all([
    import("./ai-custom-policy.server"),
    import("./ai-custom-policy"),
  ]);
  const customPolicy = await loadPlatformCustomPolicy(db);
  const selection = customPolicy.selectionMode === "manual" ? "manual" : customPolicy.selectionMode === "fastest" ? "fastest" : "balanced";
  const hours = s.speed_check_hours ?? 1;
  const minSuccessRate = customPolicy.minSuccessRate;
  const intervalMinutes = customPolicy.checkIntervalMinutes;
  const bizNameMap = new Map<string, string>(bizNameRows.map((b) => [b.id, b.name]));
  const policyRows = (policyRowsRes.data ?? []) as ModePolicyRow[];
  const groupLinks = (groupLinksRes.data ?? []) as { business_id: string; group_id: string }[];
  const kindOfGroup = new Map<string, string>(((groupsRes.data ?? []) as { id: string; kind: string }[]).map((g) => [g.id, g.kind]));
  const adminPolicy = enabledModes(policyRows, ["admin"]);

  const usableRaw = testsData.filter(isUsableWinnerRow);
  const usableMapped = usableRaw
    .map((t) => mapTestRow(t, minSuccessRate, t.business_id ? bizNameMap.get(t.business_id) ?? t.business_id : null))
    .filter((r) => r.autoEligible)
    .sort((a, b) => (rowLatency(a) ?? Infinity) - (rowLatency(b) ?? Infinity));

  const rows: SpeedRankRow[] = testsData
    .map((t) => mapTestRow(t, minSuccessRate, t.business_id ? bizNameMap.get(t.business_id) ?? t.business_id : null))
    .sort((a, b) => Number(b.autoEligible) - Number(a.autoEligible) || ((rowLatency(a) ?? Infinity) - (rowLatency(b) ?? Infinity)));

  const pickPolicyWinner = (candidates: TestRowBase[], bizId: string | null): SpeedRankRow | null => {
    const mappedCandidates = candidates
      .map((t) => mapTestRow(t, minSuccessRate, bizId ? bizNameMap.get(bizId) ?? bizId : null))
      .filter((r) => r.autoEligible);
    if (!mappedCandidates.length) return null;
    if (customPolicy.selectionMode === "manual") {
      return mappedCandidates.sort((a, b) => (rowLatency(a) ?? Infinity) - (rowLatency(b) ?? Infinity))[0] ?? null;
    }
    const ranked = rankModelsCustom(
      candidates.map((t) => ({
        ...t,
        provider_id: t.ai_models.provider_id ?? "",
        model_id: t.ai_models.model_id,
        cost_per_1k:
          t.ai_models.price_in_per_m != null || t.ai_models.price_out_per_m != null
            ? ((t.ai_models.price_in_per_m ?? 0) + (t.ai_models.price_out_per_m ?? 0)) / 1000
            : null,
      })),
      {
        mode: customPolicy.selectionMode,
        minSuccessRate,
        speedMetric: customPolicy.speedMetric,
        maxLatencyMs: customPolicy.maxLatencyMs,
        weights: customPolicy.weights,
        limit: 1,
      },
    )[0];
    if (!ranked) return mappedCandidates[0] ?? null;
    return mappedCandidates.find((r) => r.providerId === ranked.provider_id && r.model === ranked.model_id) ?? mappedCandidates[0] ?? null;
  };

  const platformWinner = pickPolicyWinner(usableRaw.filter((t) => t.scope === "platform"), null);
  const ownWinnerByBiz = new Map<string, SpeedRankRow>();
  const rawBizGroups = new Map<string, TestRowBase[]>();
  for (const r of usableRaw) {
    if (r.scope === "business" && r.business_id) {
      const list = rawBizGroups.get(r.business_id) ?? [];
      list.push(r);
      rawBizGroups.set(r.business_id, list);
    }
  }
  for (const [bId, list] of rawBizGroups.entries()) {
    const w = pickPolicyWinner(list, bId);
    if (w) ownWinnerByBiz.set(bId, w);
  }

  const strictFastest = selection === "fastest";
  const adminPlatformWinner = adminPolicy.managed ? platformWinner : null;
  const winners: ActiveWinnerSummary[] = [
    {
      audience: "Master Admin & Platform AI",
      scope: "platform",
      businessId: null,
      mode: !adminPolicy.managed ? "disabled" : selection,
      provider: adminPlatformWinner?.provider ?? null,
      model: adminPlatformWinner?.model ?? null,
      latencyMs: adminPlatformWinner ? rowLatency(adminPlatformWinner) : null,
      lockedOnly: strictFastest && Boolean(adminPlatformWinner),
      note: !adminPolicy.managed
        ? "Admin-Managed AI is switched off for admin accounts."
        : strictFastest && adminPlatformWinner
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
  const parentsFor = (businessId: string) =>
    groupLinks
      .filter((l) => l.business_id === businessId)
      .map((l) => kindOfGroup.get(l.group_id))
      .filter((k): k is string => Boolean(k));

  for (const ba of bizAccessRows) {
    seenBiz.add(ba.business_id);
    const enabled = enabledModes(policyRows, levelsForBusiness(parentsFor(ba.business_id)));
    const platformAllowed = platformAiApproved({
      allow_platform: Boolean(ba.allow_platform),
      platform_approved_by: ba.platform_approved_by,
      platform_approved_at: ba.platform_approved_at,
      platform_approval_expires_at: ba.platform_approval_expires_at,
    });
    const pref: StoredMode | null =
      ba.preferred_mode === "platform" || ba.preferred_mode === "byok" || ba.preferred_mode === "hybrid"
        ? ba.preferred_mode
        : null;
    const approved = {
      preferred_mode: pref,
      allow_byok: Boolean(ba.allow_byok),
      allow_platform: platformAllowed,
    };
    const mode = effectiveStoredMode(approved);
    const aiOn = ba.ai_enabled ?? true;
    const blockedMsg = aiOn ? modeBlockMessage(mode, enabled) : "AI disabled for this business.";
    const effective = applyModePolicy(approved, enabled);
    const hOrder = resolveHybridOrder(ba.hybrid_order, s.hybrid_order);
    const accessFilter = {
      allowed_provider_ids: ba.allowed_provider_ids ?? [],
      allowed_model_ids: ba.allowed_model_ids ?? [],
    };
    const bizOwn =
      usableMapped.find(
        (r) =>
          r.scope === "business" &&
          r.businessId === ba.business_id &&
          (!r.providerId || providerAllowedForBusiness(accessFilter, r.providerId)) &&
          modelAllowedForBusiness(accessFilter, r.model),
      ) ?? null;
    const bizPlat =
      platformWinner &&
      (!platformWinner.providerId || providerAllowedForBusiness(accessFilter, platformWinner.providerId)) &&
      modelAllowedForBusiness(accessFilter, platformWinner.model)
        ? platformWinner
        : null;

    let chosen: SpeedRankRow | null = null;
    let fallback: SpeedRankRow | null = null;
    if (aiOn && !blockedMsg) {
      const ownOpt = effective.allow_byok ? bizOwn : null;
      const platOpt =
        effective.allow_platform && (mode === "platform" || (s.platform_fallback_enabled ?? true)) ? bizPlat : null;
      if (mode === "platform") {
        chosen = effective.allow_platform ? platOpt : ownOpt;
      } else if (mode === "byok") {
        chosen = ownOpt;
      } else if (hOrder === "managed_first") {
        chosen = platOpt ?? ownOpt;
        fallback = platOpt && ownOpt ? ownOpt : null;
      } else {
        chosen = ownOpt ?? platOpt;
        fallback = ownOpt && platOpt ? platOpt : null;
      }
    }

    const note = !aiOn || blockedMsg
      ? (blockedMsg ?? "AI disabled for this business.")
      : mode === "hybrid"
        ? chosen && fallback
          ? strictFastest
            ? `Hybrid (${hOrder === "managed_first" ? "platform first" : "own key first"}): primary ${chosen.scope === "business" ? "own" : "platform"} winner active, backup ready.`
            : `Hybrid (${hOrder === "managed_first" ? "platform first" : "own key first"}) with verified backup ready.`
          : chosen
            ? `Hybrid (${hOrder === "managed_first" ? "platform first" : "own key first"}): ${chosen.scope === "business" ? "own" : "platform"} active; secondary tier has no verified model yet.`
            : "No verified measured model available in either Hybrid tier yet."
        : chosen
          ? strictFastest
            ? `Locked to ${chosen.scope === "business" ? "business's own" : "platform"} fastest model only.`
            : `Preferred order (${selection}).`
          : "No verified measured model available yet.";

    winners.push({
      audience: bizNameMap.get(ba.business_id) ?? ba.business_id,
      scope: chosen?.scope ?? (mode === "platform" || (mode === "hybrid" && hOrder === "managed_first") ? "platform" : "business"),
      businessId: ba.business_id,
      mode: !aiOn ? "disabled" : mode,
      hybridOrder: mode === "hybrid" ? hOrder : null,
      provider: chosen?.provider ?? null,
      model: chosen?.model ?? null,
      latencyMs: chosen ? rowLatency(chosen) : null,
      fallbackScope: fallback?.scope ?? null,
      fallbackProvider: fallback?.provider ?? null,
      fallbackModel: fallback?.model ?? null,
      fallbackLatencyMs: fallback ? rowLatency(fallback) : null,
      lockedOnly: strictFastest && Boolean(chosen),
      note,
    });
  }

  for (const [bizId, bizOwn] of ownWinnerByBiz.entries()) {
    if (seenBiz.has(bizId)) continue;
    const enabled = enabledModes(policyRows, levelsForBusiness(parentsFor(bizId)));
    const mode = effectiveStoredMode({
      preferred_mode: DEFAULT_ACCESS.preferred_mode ?? null,
      allow_byok: DEFAULT_ACCESS.allow_byok,
      allow_platform: false,
    });
    const blockedMsg = modeBlockMessage(mode, enabled);
    const effective = applyModePolicy({ allow_byok: DEFAULT_ACCESS.allow_byok, allow_platform: false }, enabled);
    const chosen = !blockedMsg && effective.allow_byok ? bizOwn : null;
    winners.push({
      audience: bizNameMap.get(bizId) ?? bizId,
      scope: "business",
      businessId: bizId,
      mode,
      provider: chosen?.provider ?? null,
      model: chosen?.model ?? null,
      latencyMs: chosen ? rowLatency(chosen) : null,
      lockedOnly: strictFastest && Boolean(chosen),
      note: blockedMsg
        ? blockedMsg
        : strictFastest
          ? "Locked to business's own fastest model only."
          : `Preferred order (${selection}).`,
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
    workerCadence: customPolicy.checkEnabled
      ? `Every ${intervalMinutes} min via BullMQ scheduler + manual runs`
      : "Background auto-checks paused (manual runs enabled)",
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
      limit: 500,
      scope: data?.scope ?? "all",
      concurrency: 12,
      perModelTimeoutMs: 12_000,
      maxDurationMs: 110_000,
    });
    await db.from("ai_platform_settings").update({ last_speed_check_at: r.checkedAt }).eq("id", 1);
    return r;
  });

/** Business-scoped fastest model status: mirrors the effective custom policy while strictly isolating tenants. */
export const getBusinessModelSpeed = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiBusinessManager(context, data.businessId);
    const [{ resolveEffectiveAiPolicyForCall }, { rankModelsCustom }, { loadModePolicy }] = await Promise.all([
      import("./ai-custom-policy.server"),
      import("./ai-custom-policy"),
      import("./ai-access-policy.server"),
    ]);
    const [st, baRes, ownTestsData, platTestsData, policyPack, modePolicy] = await Promise.all([
      db
        .from("ai_platform_settings")
        .select("model_selection, speed_check_hours, last_speed_check_at, min_success_rate, hybrid_order, platform_fallback_enabled")
        .eq("id", 1)
        .maybeSingle(),
      db.from("business_ai_access").select("*").eq("business_id", data.businessId).maybeSingle(),
      readAllPages<TestRowBase>((from, to) =>
        db
          .from<TestRowBase>("ai_model_key_tests")
          .select(
            "key_id, model_id, key_version, scope, business_id, test_status, avg_latency_ms, last_latency_ms, speed_checked_at, recent_latencies, recent_ttfts, recent_outcomes, last_ttft_ms, consecutive_failures, last_success_at, last_failure_at, last_failure_kind, excluded_until, ai_models!inner(provider_id, model_id, status, model_type, price_in_per_m, price_out_per_m, ai_providers!inner(name)), ai_provider_keys!inner(active, last_test_ok, rotated_at)",
          )
          .eq("scope", "business")
          .eq("business_id", data.businessId)
          .neq("test_status", "untested")
          .order("key_id")
          .order("model_id")
          .range(from, to),
      ),
      readAllPages<TestRowBase>((from, to) =>
        db
          .from<TestRowBase>("ai_model_key_tests")
          .select(
            "key_id, model_id, key_version, scope, business_id, test_status, avg_latency_ms, last_latency_ms, speed_checked_at, recent_latencies, recent_ttfts, recent_outcomes, last_ttft_ms, consecutive_failures, last_success_at, last_failure_at, last_failure_kind, excluded_until, ai_models!inner(provider_id, model_id, status, model_type, price_in_per_m, price_out_per_m, ai_providers!inner(name)), ai_provider_keys!inner(active, last_test_ok, rotated_at)",
          )
          .eq("scope", "platform")
          .is("business_id", null)
          .eq("test_status", "ok")
          .order("key_id")
          .order("model_id")
          .range(from, to),
      ),
      resolveEffectiveAiPolicyForCall(db, data.businessId, "review"),
      loadModePolicy(db, data.businessId),
    ]);
    if (st.error || baRes.error) throw new Error("Speed status could not be loaded.");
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
    const approvedAccess = { ...rawAccess, allow_platform: platformAiApproved(rawAccess) };
    const configuredMode = effectiveStoredMode({
      preferred_mode: (approvedAccess.preferred_mode as StoredMode | null | undefined) ?? null,
      allow_byok: Boolean(approvedAccess.allow_byok),
      allow_platform: Boolean(approvedAccess.allow_platform),
    });
    const modeBlockedReason = approvedAccess.ai_enabled
      ? modeBlockMessage(configuredMode, modePolicy.enabled)
      : "AI is switched off for this business.";
    const effectiveAccess = applyModePolicy(approvedAccess, modePolicy.enabled);
    const minSuccessRate = eff.minSuccessRate;
    const selection = eff.selectionMode === "manual" ? "manual" : eff.selectionMode === "fastest" ? "fastest" : "balanced";
    const intervalMinutes = policyPack.platform.checkIntervalMinutes ?? (await readConfiguredIntervalMinutes(s.speed_check_hours ?? 1, selection));
    const hOrder = resolveHybridOrder((effectiveAccess as { hybrid_order?: string | null }).hybrid_order, eff.fallbackOrder);

    type FullT = TestRowBase & {
      ai_models: {
        provider_id: string;
        model_id: string;
        price_in_per_m?: number | null;
        price_out_per_m?: number | null;
        ai_providers: { name: string };
      };
    };
    const pickWinner = (rawRows: FullT[]): SpeedRankRow | null => {
      const usableRows = rawRows.filter(isUsableWinnerRow);
      const mapped = usableRows.map((t) => mapTestRow(t, minSuccessRate));
      if (!mapped.length) return null;
      if (eff.selectionMode === "manual") {
        return mapped.find((r) => r.autoEligible) ?? null;
      }
      const rankInput = usableRows.map((t) => ({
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
      return mapped.find((r) => r.providerId === top.provider_id && r.model === top.model_id && r.autoEligible) ?? mapped.find((r) => r.autoEligible) ?? null;
    };

    const allowedOwnRaw = (ownTestsData as FullT[]).filter(
      (t) => providerAllowedForBusiness(effectiveAccess, t.ai_models.provider_id) && modelAllowedForBusiness(effectiveAccess, t.ai_models.model_id),
    );
    const ownRows: SpeedRankRow[] = allowedOwnRaw
      .map((t) => mapTestRow(t, minSuccessRate))
      .sort((a, b) => Number(b.autoEligible) - Number(a.autoEligible) || ((rowLatency(a) ?? Infinity) - (rowLatency(b) ?? Infinity)));

    const allowedPlatRaw = (platTestsData as FullT[]).filter(
      (t) => providerAllowedForBusiness(effectiveAccess, t.ai_models.provider_id) && modelAllowedForBusiness(effectiveAccess, t.ai_models.model_id),
    );
    const ownWinner = effectiveAccess.allow_byok ? pickWinner(allowedOwnRaw) : null;
    const platWinner =
      effectiveAccess.allow_platform && (configuredMode === "platform" || (configuredMode === "hybrid" && (s.platform_fallback_enabled ?? true)))
        ? pickWinner(allowedPlatRaw)
        : null;

    let primaryWinner: SpeedRankRow | null = null;
    let fallbackWinner: SpeedRankRow | null = null;
    let winners: BusinessSpeedWinnerEntry[] = [];

    if (effectiveAccess.ai_enabled && !modeBlockedReason) {
      if (configuredMode === "platform") {
        primaryWinner = effectiveAccess.allow_platform ? platWinner : ownWinner;
        const primaryScope = effectiveAccess.allow_platform ? "platform" : "business";
        winners = [
          {
            role: "primary",
            label: primaryScope === "platform" ? "Primary (Platform-managed)" : "Primary (Own BYOK key)",
            scope: primaryScope,
            winner: primaryWinner,
            note: primaryWinner
              ? "Admin-Managed mode routes through platform-managed models."
              : "No verified platform-managed model is available yet.",
          },
        ];
      } else if (configuredMode === "byok") {
        primaryWinner = ownWinner;
        winners = [
          {
            role: "primary",
            label: "Primary (Own BYOK key)",
            scope: "business",
            winner: ownWinner,
            note: ownWinner
              ? "BYOK mode: requests use only this business's own tested models."
              : "No verified own model benchmarked yet.",
          },
        ];
      } else {
        const managedFirst = hOrder === "managed_first";
        primaryWinner = managedFirst ? (platWinner ?? ownWinner) : (ownWinner ?? platWinner);
        fallbackWinner = managedFirst ? (platWinner && ownWinner ? ownWinner : null) : (ownWinner && platWinner ? platWinner : null);
        winners = managedFirst
          ? [
              {
                role: "primary",
                label: "Primary (Platform-managed)",
                scope: "platform",
                winner: platWinner,
                note: platWinner
                  ? "Hybrid (platform first): platform-managed winner is tried first."
                  : "No verified platform model available; falling back to own key.",
              },
              {
                role: "fallback",
                label: "Backup / Fallback (Own BYOK key)",
                scope: "business",
                winner: ownWinner,
                note: effectiveAccess.allow_byok
                  ? ownWinner
                    ? "Hybrid backup: used if platform tier cannot serve."
                    : "No verified own model benchmarked yet."
                  : "Own keys are disabled by policy.",
              },
            ]
          : [
              {
                role: "primary",
                label: "Primary (Own BYOK key)",
                scope: "business",
                winner: ownWinner,
                note: ownWinner
                  ? "Hybrid (own key first): your own tested model is tried first."
                  : "No verified own model benchmarked yet; falling back to platform if allowed.",
              },
              {
                role: "fallback",
                label: "Backup / Fallback (Platform-managed)",
                scope: "platform",
                winner: platWinner,
                note:
                  effectiveAccess.allow_platform && (s.platform_fallback_enabled ?? true)
                    ? platWinner
                      ? "Hybrid backup: used when own key cannot serve."
                      : "No verified platform model available yet."
                    : "Platform-managed backup is not active for this business.",
              },
            ];
      }
    }

    return {
      selection,
      selectionMode: eff.selectionMode,
      policySource: eff.source,
      strictFastestOnly: eff.strictSingleModel && eff.selectionMode !== "manual" && configuredMode !== "hybrid",
      intervalMinutes,
      lastCheck: s.last_speed_check_at ?? null,
      minSuccessRate,
      mode: effectiveAccess.ai_enabled ? configuredMode : "disabled",
      modeBlockedReason,
      hybridOrder: hOrder,
      allowByok: Boolean(effectiveAccess.allow_byok),
      allowPlatform: Boolean(effectiveAccess.allow_platform),
      canTestOwnModels:
        effectiveAccess.ai_enabled &&
        !modeBlockedReason &&
        canManageBusinessAiKeys(effectiveAccess) &&
        aiHubPermissionAllowed(effectiveAccess.hub_permissions, "models"),
      activeWinner: primaryWinner,
      primaryWinner,
      fallbackWinner,
      winners,
      ownWinner,
      platformWinner: platWinner,
      rows: ownRows,
    };
  });

export const runBusinessSpeedCheckNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiBusinessManager(context, data.businessId);
    const master = await isMasterAdmin(context);
    if (!master) {
      const { loadModePolicy } = await import("./ai-access-policy.server");
      const [baRes, policy] = await Promise.all([
        db.from("business_ai_access").select("*").eq("business_id", data.businessId).maybeSingle(),
        loadModePolicy(db, data.businessId),
      ]);
      const raw = { ...DEFAULT_ACCESS, ...(baRes.data ?? {}) };
      const effectiveAccess = applyModePolicy({ ...raw, allow_platform: platformAiApproved(raw) }, policy.enabled);
      if (
        !effectiveAccess.ai_enabled ||
        !canManageBusinessAiKeys(effectiveAccess) ||
        !aiHubPermissionAllowed(effectiveAccess.hub_permissions, "models")
      ) {
        throw new Error("You don't have permission to test this business's own AI models.");
      }
    }
    const { runSpeedChecks } = await import("./ai-speed.server");
    return runSpeedChecks(db, {
      businessId: data.businessId,
      limit: 500,
      concurrency: 12,
      perModelTimeoutMs: 12_000,
      maxDurationMs: 110_000,
    });
  });
