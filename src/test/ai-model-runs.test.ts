import { describe, expect, it } from "vitest";
import { assignTestedModels, modelRunItems, modelRunMustPause, modelRunReservationExpired } from "@/lib/ai-model-runs";
import { DEFAULT_ACCESS } from "@/lib/ai-hub-rules";
import { planTargets, type FeatureRoute } from "@/lib/ai-features";

const key = { id: "key", provider_id: "provider", active: true, priority: 0, allowed_models: [] as string[] };
describe("complete scoped model testing", () => {
  it("pauses only expired running reservations without replaying pending work", () => {
    const updated = "2026-11-27T05:00:00Z";
    expect(modelRunReservationExpired("running", updated, Date.parse("2026-11-27T05:09:59Z"))).toBe(false);
    expect(modelRunReservationExpired("running", updated, Date.parse("2026-11-27T05:10:00Z"))).toBe(true);
    expect(modelRunReservationExpired("pending", updated, Date.parse("2026-11-27T06:00:00Z"))).toBe(false);
  });
  it("includes all 65 models exactly once, including previously enabled models", () => {
    const models = Array.from({ length: 65 }, (_, i) => ({ id: String(i), provider_id: "provider", model_id: `model-${i}`, status: "enabled", model_type: "text" }));
    const first = models[0];
    if (!first) throw new Error("Test fixture must contain models");
    const items = modelRunItems([...models, first], [key], null);
    expect(items).toHaveLength(65);
    expect(items.at(-1)?.model_id).toBe("64");
  });
  it("uses only an active allowed key for an allowed text model", () => {
    const models = [{ id: "m", provider_id: "provider", model_id: "text-m", status: "enabled", model_type: "text" }];
    expect(modelRunItems(models, [{ ...key, allowed_models: ["another"] }], null)).toEqual([]);
    expect(modelRunItems(models, [key], { ...DEFAULT_ACCESS, allowed_provider_ids: ["other"] })).toEqual([]);
    expect(modelRunItems(models, [{ ...key, active: false }], null)).toEqual([]);
  });
  it("does not assign image, audio or agent models to text tasks", () => {
    const models = ["gemini-3.1-flash-image-preview", "nano-banana-pro-preview", "gemini-3.5-transcribe", "lyria-3.5", "deep-research-preview-04-2026", "genie-4", "gemini-3.8-live", "gemini-2.5-flash-native-audio-latest", "antigravity-preview-latest"].map((model_id) => ({ id: model_id, model_id, provider_id: "provider", status: "enabled", model_type: "text" }));
    expect(modelRunItems(models, [key], null)).toEqual([]);
  });
  it("preserves the permitted task scope and uses distinct eligible backups", () => {
    const working = [{ provider_id: "provider", model_id: "a" }, { provider_id: "provider", model_id: "b" }];
    const tasks = assignTestedModels(working, { ...DEFAULT_ACCESS, allowed_features: ["review", "crm"] });
    expect(tasks.map((a) => a.feature)).toEqual(["review", "crm"]);
    expect(tasks[0]?.model).toBe("a");
    expect(tasks[0]?.backup_model).toBe("b");
    expect(assignTestedModels(working, { ...DEFAULT_ACCESS, allowed_capabilities: ["image"] })).toEqual([]);
  });
  it("assigns zero-cost tested models before paid models and retains that cost order in each route pool", () => {
    const assignments = assignTestedModels([
      { provider_id: "provider", model_id: "paid-model", price_in_per_m: 1, price_out_per_m: 2 },
      { provider_id: "provider", model_id: "free-model", price_in_per_m: 0, price_out_per_m: 0 },
    ], null);
    expect(assignments[0]?.model).toBe("free-model");
    expect(assignments[0]?.model_pool?.map((model) => model.model_id)).toEqual(["free-model", "paid-model"]);
    expect(assignments[0]?.model_pool?.[0]?.cost_per_1k).toBe(0);
  });
  it("continues across per-model errors so remaining models finish and only pauses on unknown outcomes", () => {
    for (const kind of ["blocked", "auth", "quota", "rate", "timeout", "server", "other", "model", "not_found"]) expect(modelRunMustPause(kind)).toBe(false);
    expect(modelRunMustPause("unknown")).toBe(true);
  });
  it("makes all 25 working models available across requests without enabling forbidden fallback", () => {
    const pool = Array.from({ length: 25 }, (_, i) => ({ provider_id: "provider", model_id: `m${i}` }));
    const assignment = assignTestedModels(pool, null)[0];
    expect(assignment?.model_pool).toHaveLength(25);
    if (!assignment) throw new Error("Expected a task assignment");
    const route: FeatureRoute = { ...assignment, byok_policy: "required", fallback_to_builtin: false };
    const chosen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const plan = planTargets({ businessRoute: route, platformRoute: route, allowByok: true, allowPlatform: false, isBusiness: true, hasBusinessKeys: true, preferredMode: "byok", requestId: String(i) });
      expect(plan.builtin).toBe(false);
      expect(plan.targets).toHaveLength(25);
      chosen.add(plan.targets[0]?.model ?? "");
    }
    expect(chosen.size).toBe(25);
  });
});