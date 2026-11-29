// Admin: choose manual vs "fastest" model selection, check frequency, run a speed check now, see the ranking.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Ctx = { supabase: unknown };
type Db = { from: (t: string) => any };
async function aiAdmin(context: Ctx): Promise<Db> {
  const { data } = await (context.supabase as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> }).rpc("has_platform_permission", { _perm: "ai.manage" });
  if (!data) throw new Error("Only an admin with AI access can do this.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

export type SpeedRankRow = { provider: string; model: string; scope: "platform" | "business"; businessId: string | null; avgMs: number | null; lastMs: number | null; checkedAt: string | null };

export const getModelSpeed = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await aiAdmin(context);
  const [st, tests] = await Promise.all([
    db.from("ai_platform_settings").select("model_selection, speed_check_hours, last_speed_check_at").eq("id", 1).maybeSingle(),
    db.from("ai_model_key_tests").select("scope, business_id, avg_latency_ms, last_latency_ms, speed_checked_at, ai_models!inner(model_id, ai_providers!inner(name))").eq("test_status", "ok").limit(300),
  ]);
  if (st.error || tests.error) throw new Error("Speed settings could not be loaded.");
  type T = { scope: "platform" | "business"; business_id: string | null; avg_latency_ms: number | null; last_latency_ms: number | null; speed_checked_at: string | null; ai_models: { model_id: string; ai_providers: { name: string } } };
  const rows: SpeedRankRow[] = ((tests.data ?? []) as T[]).map((t) => ({ provider: t.ai_models.ai_providers.name, model: t.ai_models.model_id, scope: t.scope, businessId: t.business_id, avgMs: t.avg_latency_ms, lastMs: t.last_latency_ms, checkedAt: t.speed_checked_at }))
    .sort((a, b) => (a.avgMs ?? Infinity) - (b.avgMs ?? Infinity));
  const s = (st.data ?? {}) as { model_selection?: string; speed_check_hours?: number; last_speed_check_at?: string | null };
  return { selection: (s.model_selection ?? "manual") as "manual" | "fastest", hours: s.speed_check_hours ?? 1, lastCheck: s.last_speed_check_at ?? null, rows };
});

export const saveModelSelection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ selection: z.enum(["manual", "fastest"]), hours: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12), z.literal(24)]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    const { error } = await db.from("ai_platform_settings").update({ model_selection: data.selection, speed_check_hours: data.hours, updated_at: new Date().toISOString() }).eq("id", 1);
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
