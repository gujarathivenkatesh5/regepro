// Admin: choose manual vs "fastest" model selection, check frequency, run a speed check now, see the ranking.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { classifyHealth, eligibleForAuto, isPaused, median, parseModelSelection, successRate, type HealthRow, type HealthStatus } from "./ai-health";
import type { UntypedDbClient } from "./untyped-db";

type Ctx = { supabase: unknown };
type Db = UntypedDbClient;
async function aiAdmin(context: Ctx): Promise<Db> {
  const { data } = await (context.supabase as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> }).rpc("has_platform_permission", { _perm: "ai.manage" });
  if (!data) throw new Error("Only an admin with AI access can do this.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

export type SpeedRankRow = {
  provider: string; model: string; scope: "platform" | "business"; businessId: string | null; avgMs: number | null; lastMs: number | null; checkedAt: string | null;
  medianMs: number | null; medianTtftMs: number | null; lastTtftMs: number | null; successRate: number | null; samples: number; health: HealthStatus;
  lastSuccessAt: string | null; lastFailureAt: string | null; lastFailureKind: string | null; pausedUntil: string | null; autoEligible: boolean;
};

export const getModelSpeed = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await aiAdmin(context);
  const [st, tests] = await Promise.all([
    db.from("ai_platform_settings").select("model_selection, speed_check_hours, last_speed_check_at, min_success_rate").eq("id", 1).maybeSingle(),
    db.from("ai_model_key_tests").select("scope, business_id, test_status, avg_latency_ms, last_latency_ms, speed_checked_at, recent_latencies, recent_ttfts, recent_outcomes, last_ttft_ms, consecutive_failures, last_success_at, last_failure_at, last_failure_kind, excluded_until, ai_models!inner(model_id, ai_providers!inner(name))").neq("test_status", "untested").limit(500),
  ]);
  if (st.error || tests.error) throw new Error("Speed settings could not be loaded.");
  const s = (st.data ?? {}) as { model_selection?: string; speed_check_hours?: number; last_speed_check_at?: string | null; min_success_rate?: number };
  const minSuccessRate = s.min_success_rate ?? 80;
  type T = HealthRow & { scope: "platform" | "business"; business_id: string | null; avg_latency_ms: number | null; last_latency_ms: number | null; speed_checked_at: string | null; last_ttft_ms: number | null; last_success_at: string | null; last_failure_at: string | null; ai_models: { model_id: string; ai_providers: { name: string } } };
  const rows: SpeedRankRow[] = ((tests.data ?? []) as T[]).map((t) => ({
    provider: t.ai_models.ai_providers.name, model: t.ai_models.model_id, scope: t.scope, businessId: t.business_id, avgMs: t.avg_latency_ms, lastMs: t.last_latency_ms, checkedAt: t.speed_checked_at,
    medianMs: median(t.recent_latencies), medianTtftMs: median(t.recent_ttfts), lastTtftMs: t.last_ttft_ms, successRate: successRate(t.recent_outcomes), samples: (t.recent_outcomes ?? []).length,
    health: classifyHealth(t, minSuccessRate), lastSuccessAt: t.last_success_at, lastFailureAt: t.last_failure_at, lastFailureKind: t.last_failure_kind ?? null,
    pausedUntil: isPaused(t) ? t.excluded_until ?? null : null, autoEligible: eligibleForAuto(t, minSuccessRate),
  })).sort((a, b) => Number(b.autoEligible) - Number(a.autoEligible) || ((a.medianTtftMs ?? a.medianMs ?? Infinity) - (b.medianTtftMs ?? b.medianMs ?? Infinity)));
  return { selection: parseModelSelection(s.model_selection), hours: s.speed_check_hours ?? 1, lastCheck: s.last_speed_check_at ?? null, minSuccessRate, rows };
});

export const saveModelSelection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ selection: z.enum(["manual", "fastest", "balanced"]), hours: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12), z.literal(24)]), minSuccessRate: z.number().int().min(0).max(100).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    const { error } = await db.from("ai_platform_settings").update({ model_selection: data.selection, speed_check_hours: data.hours, ...(data.minSuccessRate !== undefined ? { min_success_rate: data.minSuccessRate } : {}), updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) throw new Error("Model selection could not be saved.");
    return { ok: true };
  });

export const runSpeedCheckNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await aiAdmin(context);
  const { runSpeedChecks } = await import("./ai-speed.server");
  const r = await runSpeedChecks(db, { limit: 15 });
  await db.from("ai_platform_settings").update({ last_speed_check_at: new Date().toISOString() }).eq("id", 1);
  return r;
});
