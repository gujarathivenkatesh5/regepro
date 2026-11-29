// "Fastest model" selection: ranks each scope's working models by measured response time, and runs the
// periodic speed check. Business rankings only use that business's own tested keys (no cross-tenant reads).
import { fastestPool, nextLatency, type ModelPoolEntry, type SpeedRow } from "./ai-features";
import { isTextGenerationModelType, modelAllowedForBusiness, providerAllowedForBusiness, type BusinessAiAccess } from "./ai-hub-rules";

type Db = { from: (t: string) => any };
type TestRow = { key_id: string; model_id: string; business_id: string | null; avg_latency_ms: number | null; speed_checked_at: string | null;
  ai_models: { provider_id: string; model_id: string; status: string; model_type: string } | null;
  ai_provider_keys: { active: boolean; last_test_ok: boolean | null } | null };

const SELECT = "key_id, model_id, business_id, avg_latency_ms, speed_checked_at, ai_models!inner(provider_id, model_id, status, model_type), ai_provider_keys!inner(active, last_test_ok)";

function usable(r: TestRow): boolean {
  return !!r.ai_models && !!r.ai_provider_keys?.active && r.ai_provider_keys.last_test_ok === true
    && r.ai_models.status === "enabled" && isTextGenerationModelType(r.ai_models.model_type);
}

export async function fastestModelPool(db: Db, scope: "platform" | "business", businessId: string | null,
  access?: Pick<BusinessAiAccess, "allowed_provider_ids" | "allowed_model_ids"> | null): Promise<ModelPoolEntry[]> {
  let q = db.from("ai_model_key_tests").select(SELECT).eq("scope", scope).eq("test_status", "ok").limit(500);
  q = scope === "business" ? q.eq("business_id", businessId) : q.is("business_id", null);
  const { data, error } = await q;
  if (error) return [];
  const rows: SpeedRow[] = ((data ?? []) as TestRow[]).filter(usable)
    .filter((r) => scope === "platform" || (providerAllowedForBusiness(access ?? null, r.ai_models!.provider_id) && modelAllowedForBusiness(access ?? null, r.ai_models!.model_id)))
    .map((r) => ({ provider_id: r.ai_models!.provider_id, model_id: r.ai_models!.model_id, avg_latency_ms: r.avg_latency_ms }));
  return fastestPool(rows);
}

export type SpeedCheckSummary = { checked: number; ok: number; failed: number };

/** Times a tiny real reply from each working model/key pair (oldest check first, bounded per run). */
export async function runSpeedChecks(db: Db, opts: { limit?: number; businessId?: string | null } = {}): Promise<SpeedCheckSummary> {
  let q = db.from("ai_model_key_tests").select(SELECT).eq("test_status", "ok").order("speed_checked_at", { ascending: true, nullsFirst: true }).limit(200);
  if (opts.businessId) q = q.eq("business_id", opts.businessId);
  const { data, error } = await q;
  if (error) throw new Error("Speed check list could not be loaded.");
  const rows = ((data ?? []) as TestRow[]).filter(usable).slice(0, opts.limit ?? 20);
  const { runModelTest } = await import("./ai-model-test.server");
  const out: SpeedCheckSummary = { checked: 0, ok: 0, failed: 0 };
  for (const r of rows) {
    out.checked++;
    const scope = r.business_id ? "business" as const : "platform" as const;
    try {
      const res = await runModelTest(db, r.model_id, r.key_id, { businessId: r.business_id, scope });
      const now = new Date().toISOString();
      if (res.ok) {
        out.ok++;
        await db.from("ai_model_key_tests").update({ avg_latency_ms: nextLatency(r.avg_latency_ms, res.ms), last_latency_ms: res.ms, speed_checked_at: now }).eq("key_id", r.key_id).eq("model_id", r.model_id);
      } else {
        out.failed++;
        await db.from("ai_model_key_tests").update({ speed_checked_at: now }).eq("key_id", r.key_id).eq("model_id", r.model_id);
      }
    } catch { out.failed++; }
  }
  return out;
}
