import { AI_FEATURE_IDS, sortPoolFreeFirst, type ModelAssignment } from "./ai-features";
import { capabilityAllowedForBusiness, featureAllowed, guessModelType, isTextGenerationModelType, modelAllowedForBusiness, providerAllowedForBusiness, type BusinessAiAccess } from "./ai-hub-rules";

export type RunCandidate = { id: string; provider_id: string; model_id: string; status: string; model_type: string; price_in_per_m?: number | null; price_out_per_m?: number | null };
export type RunKey = { id: string; provider_id: string; active: boolean; priority: number; allowed_models: string[] };
export type RunItem = { model_id: string; key_id: string };
export type ModelRunProgress = { id: string; status: string; total: number; processed: number; tested: number; passed: number; failed: number; skipped: number; working: number; assigned: number; error: string | null };

export function isTestableTextModel(model: Pick<RunCandidate, "model_id" | "model_type" | "status">): boolean {
  return ["enabled", "pending", "discovered"].includes(model.status)
    && isTextGenerationModelType(model.model_type) && isTextGenerationModelType(guessModelType(model.model_id));
}

/** Snapshot every eligible model once, without an API row ceiling or dependence on previous test results. */
export function modelRunItems(models: readonly RunCandidate[], keys: readonly RunKey[], access: BusinessAiAccess | null): RunItem[] {
  if (access && !capabilityAllowedForBusiness(access, "text")) return [];
  const ordered = [...keys].filter((k) => k.active).sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  return models.flatMap((m) => {
    if (seen.has(m.id) || !isTestableTextModel(m) || !providerAllowedForBusiness(access, m.provider_id) || !modelAllowedForBusiness(access, m.model_id)) return [];
    const key = ordered.find((k) => k.provider_id === m.provider_id && (!k.allowed_models.length || k.allowed_models.includes(m.model_id)));
    if (!key) return [];
    seen.add(m.id);
    return [{ model_id: m.id, key_id: key.id }];
  });
}

/** Only supported text tasks receive models; every eligible working model is available in the routing pool. */
export function assignTestedModels(working: readonly Pick<RunCandidate, "provider_id" | "model_id" | "price_in_per_m" | "price_out_per_m">[], access: BusinessAiAccess | null): ModelAssignment[] {
  const eligible = working.filter((m) => providerAllowedForBusiness(access, m.provider_id) && modelAllowedForBusiness(access, m.model_id));
  const pool = sortPoolFreeFirst(eligible.map((m) => ({
    provider_id: m.provider_id,
    model_id: m.model_id,
    cost_per_1k: typeof m.price_in_per_m === "number" && typeof m.price_out_per_m === "number"
      ? (m.price_in_per_m + m.price_out_per_m) / 1000
      : null,
  })));
  if (!pool.length || (access && !capabilityAllowedForBusiness(access, "text"))) return [];
  const features = AI_FEATURE_IDS.filter((f) => !access || featureAllowed(access, f));
  return features.map((feature, index) => {
    const primary = pool[index % pool.length];
    const backup = pool.length > 1 ? pool[(index + 1) % pool.length] : null;
    if (!primary) throw new Error("No model available for this task.");
    return { feature, provider_id: primary.provider_id, model: primary.model_id, backup_provider_id: backup?.provider_id ?? null, backup_model: backup?.model_id ?? "", model_pool: pool.map((m) => ({ ...m })) };
  });
}

// Only unexpected internal "unknown" failures halt the test queue; per-model HTTP/rate/timeout/model errors fail that single row so remaining models & task assignments finish.
export function modelRunMustPause(kind: string): boolean {
  return kind === "unknown";
}

/** A stale reservation has an unknown billing outcome; pausing never replays it. */
export function modelRunReservationExpired(status: string, updatedAt: string, now = Date.now()): boolean {
  const updated = Date.parse(updatedAt);
  return status === "running" && Number.isFinite(updated) && now - updated >= 10 * 60_000;
}