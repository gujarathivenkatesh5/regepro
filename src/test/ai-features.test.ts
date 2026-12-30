import { describe, expect, it } from "vitest";
import { AI_FEATURE_IDS, afterError, aiRouteFeatureCandidates, allotWorkingModelsToFeatures, budgetLevel, canReleaseAiRequestClaim, isFreeModel, legacyTaskSettingsFeature, modelApproved, modelLifecycle, modelTestResponseValid, modelTestStatus, resolveAiRequestClaim, sanitizePublicAiError, testMayEnable, orderKeys, planTargets, reasonFromError, routeFailureMessage, sortModelsByStatus, sortPoolFreeFirst, successRate, keyCooldown, retryDelay, type FeatureRoute } from "@/lib/ai-features";

const route = (o: Partial<FeatureRoute> = {}): FeatureRoute => ({ provider_id: "P", model: "m1", backup_provider_id: "B", backup_model: "m2", byok_policy: "optional", fallback_to_builtin: true, ...o });

describe("planTargets", () => {
  it("separates review-reply routing while retaining growth compatibility", () => {
    expect(aiRouteFeatureCandidates("review_reply")).toEqual(["review_reply", "growth"]);
    expect(legacyTaskSettingsFeature("review_reply")).toBe("growth");
    expect(legacyTaskSettingsFeature("seo")).toBe("seo");
  });
  it("tries business own keys before platform keys", () => {
    const p = planTargets({ businessRoute: route({ provider_id: "O", model: "own" }), platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true });
    expect(p.targets[0]).toEqual({ providerId: "O", model: "own", scope: "business" });
    expect(p.targets.at(-1)?.scope).toBe("platform");
  });
  it("Hybrid with admin-managed first tries managed models before own keys", () => {
    const p = planTargets({ businessRoute: route({ provider_id: "O", model: "own" }), platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true, preferredMode: "hybrid", hybridOrder: "managed_first" });
    expect(p.targets[0]?.scope).toBe("platform");
    expect(p.targets.at(-1)?.scope).toBe("business");
  });
  it("managed-first order never adds platform AI to a BYOK-only business", () => {
    const p = planTargets({ businessRoute: route({ provider_id: "O", model: "own" }), platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true, preferredMode: "byok", hybridOrder: "managed_first" });
    expect(p.targets.every((t) => t.scope === "business")).toBe(true);
  });
  it("never uses platform AI when the business may not", () => {
    const p = planTargets({ businessRoute: null, platformRoute: route(), allowByok: true, allowPlatform: false, isBusiness: true, hasBusinessKeys: false });
    expect(p.targets).toEqual([]); expect(p.builtin).toBe(false); expect(p.reason).toBeTruthy();
  });
  it("required own key blocks platform and built-in", () => {
    const p = planTargets({ businessRoute: null, platformRoute: route({ byok_policy: "required" }), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: false });
    expect(p.builtin).toBe(false); expect(p.targets).toEqual([]);
  });
  it("policy off ignores business keys", () => {
    const p = planTargets({ businessRoute: route({ provider_id: "O" }), platformRoute: route({ byok_policy: "off" }), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true });
    expect(p.targets.every((t) => t.scope === "platform")).toBe(true);
  });
  it("includes the backup model after the preferred one", () => {
    const p = planTargets({ businessRoute: null, platformRoute: route(), allowByok: false, allowPlatform: true, isBusiness: false, hasBusinessKeys: false });
    expect(p.targets.map((t) => t.model)).toEqual(["m1", "m2"]);
  });
  it("keeps the three owner modes inside administrator-granted access", () => {
    const routeOwn = route({ provider_id: "own", model: "own-model", backup_provider_id: null, backup_model: "" });
    const hybrid = planTargets({ businessRoute: routeOwn, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true, preferredMode: "hybrid" });
    const platform = planTargets({ businessRoute: routeOwn, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true, preferredMode: "platform" });
    const byok = planTargets({ businessRoute: routeOwn, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true, preferredMode: "byok" });
    expect(hybrid.targets.map((target) => target.scope)).toEqual(["business", "platform", "platform"]);
    expect(platform.targets.map((target) => target.scope)).toEqual(["platform", "platform"]);
    expect(byok.targets.map((target) => target.scope)).toEqual(["business"]);
    const platformWhenBackupIsOff = planTargets({ businessRoute: routeOwn, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true, preferredMode: "platform", platformFallbackEnabled: false });
    expect(platformWhenBackupIsOff.targets.map((target) => target.scope)).toEqual(["platform", "platform"]);
    const deniedHybrid = planTargets({ businessRoute: routeOwn, platformRoute: route(), allowByok: true, allowPlatform: false, isBusiness: true, hasBusinessKeys: true, preferredMode: "hybrid" });
    expect(deniedHybrid.targets.map((target) => target.scope)).toEqual(["business"]);
  });
  it("explains why own-key AI failed instead of showing a generic unavailable error", () => {
    expect(routeFailureMessage({ lastErrorKind: "model", lastModel: "gemini-2.5-flash", ownKeyOnly: true })).toContain("gemini-2.5-flash");
    expect(routeFailureMessage({ lastErrorKind: "auth", lastModel: "gemini-2.5-flash", ownKeyOnly: true })).toMatch(/rejected/i);
    expect(routeFailureMessage({ lastErrorKind: null, lastModel: null, ownKeyOnly: true })).toMatch(/hybrid mode/i);
    expect(routeFailureMessage({ lastErrorKind: null, lastModel: null, ownKeyOnly: false })).toBe("AI is temporarily unavailable. Please try again later.");
  });
  it("sorts working models first and non-working models to the bottom", () => {
    const sorted = sortModelsByStatus([
      { provider_id: "p1", model_id: "z-failed", test_status: "failed" },
      { provider_id: "p1", model_id: "a-unsupported", test_status: "unsupported" },
      { provider_id: "p1", model_id: "b-verified", test_status: "ok" },
      { provider_id: "p1", model_id: "c-pending", test_status: "untested" },
      { provider_id: "p1", model_id: "a-verified", test_status: "ok" },
    ], () => true);
    expect(sorted.map((m) => m.model_id)).toEqual(["a-verified", "b-verified", "c-pending", "z-failed", "a-unsupported"]);
  });
  it("allots all working models across every supported AI task with distinct backups", () => {
    const assigned = allotWorkingModelsToFeatures([
      { provider_id: "p1", model_id: "m1" },
      { provider_id: "p1", model_id: "m2" },
      { provider_id: "p2", model_id: "m3" },
    ]);
    expect(assigned).toHaveLength(AI_FEATURE_IDS.length);
    expect(new Set(assigned.map((a) => a.model))).toEqual(new Set(["m1", "m2", "m3"]));
    expect(assigned.every((a) => a.backup_model && a.backup_model !== a.model)).toBe(true);
    expect(allotWorkingModelsToFeatures([])).toEqual([]);
  });
});

describe("business key first, admin key only as backup", () => {
  const own = route({ provider_id: "O", model: "own", backup_provider_id: null, backup_model: "" });
  it("uses the business key first and the platform only after it", () => {
    const p = planTargets({ businessRoute: own, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true });
    expect(p.targets.map((t) => t.scope)).toEqual(["business", "platform", "platform"]);
    expect(p.fallbackReason).toBeUndefined();
  });
  it("'preferred' behaves like 'optional' (own key first)", () => {
    const p = planTargets({ businessRoute: own, platformRoute: route({ byok_policy: "preferred" }), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true });
    expect(p.targets[0]?.scope).toBe("business");
  });
  it("platform backup switched off: no platform or built-in for a business without its own key", () => {
    const p = planTargets({ businessRoute: null, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: false, platformFallbackEnabled: false });
    expect(p.targets).toEqual([]); expect(p.builtin).toBe(false); expect(p.reason).toMatch(/own AI key/);
  });
  it("platform backup switched off: business key still runs alone", () => {
    const p = planTargets({ businessRoute: own, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true, platformFallbackEnabled: false });
    expect(p.targets.map((t) => t.scope)).toEqual(["business"]); expect(p.builtin).toBe(false);
  });
  it("records why the backup is used", () => {
    expect(planTargets({ businessRoute: null, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: false }).fallbackReason).toBe("no_key");
    expect(planTargets({ businessRoute: own, platformRoute: route(), allowByok: false, allowPlatform: true, isBusiness: true, hasBusinessKeys: true }).fallbackReason).toBe("byok_not_allowed");
    expect(planTargets({ businessRoute: null, platformRoute: route(), allowByok: true, allowPlatform: true, isBusiness: true, hasBusinessKeys: true }).fallbackReason).toBe("no_route");
    expect(reasonFromError("rate")).toBe("rate_limited"); expect(reasonFromError("quota")).toBe("limit_reached"); expect(reasonFromError("auth")).toBe("key_failed");
  });
  it("model test status and success rate", () => {
    expect(modelTestStatus(true, null)).toBe("ok"); expect(modelTestStatus(false, "model")).toBe("unsupported"); expect(modelTestStatus(false, "auth")).toBe("failed");
    expect(successRate(9, 12)).toBe(75); expect(successRate(0, 0)).toBeNull();
  });
  it("accepts only the requested model-test sentinel", () => {
    expect(modelTestResponseValid("OK")).toBe(true);
    expect(modelTestResponseValid("OK.")).toBe(true);
    expect(modelTestResponseValid("I can help with that")).toBe(false);
    expect(modelTestResponseValid("")).toBe(false);
  });
  it("reuses only a completed result and blocks every uncertain idempotency claim", () => {
    expect(resolveAiRequestClaim({ claimed: true, status: "running" })).toEqual({ kind: "claimed" });
    expect(resolveAiRequestClaim({ claimed: false, status: "done", result: "answer" })).toEqual({ kind: "cached", text: "answer" });
    expect(resolveAiRequestClaim({ claimed: false, status: "running" })).toEqual({ kind: "blocked" });
    expect(resolveAiRequestClaim({ claimed: false, status: "done", result: null })).toEqual({ kind: "blocked" });
  });
  it("releases a request lock only when provider inference never started", () => {
    expect(canReleaseAiRequestClaim(false)).toBe(true);
    expect(canReleaseAiRequestClaim(true)).toBe(false);
  });
});

describe("rules", () => {
  it("random selection changes key order without promoting backup keys", () => {
    const keys = ["a", "b"].map((id) => ({ id, role: "primary", priority: 0, last_used_at: null, used_today: 0, used_day: "" }));
    let n = 0;
    expect(orderKeys(keys, "random", "", () => [0.1, 0.9][n++] ?? 0.5).map((k) => k.id)).toEqual(["b", "a"]);
  });
  it("weights affect key selection independently of priority", () => {
    const keys = [1, 10].map((weight) => ({ id: String(weight), weight, role: "primary", priority: 0, last_used_at: null, used_today: 0, used_day: "" }));
    expect(orderKeys(keys, "weighted", "", () => 0.5).map((k) => k.id)).toEqual(["10", "1"]);
  });
  it("skips cooling keys and bounds exponential waits", () => {
    const key = { id: "a", role: "primary", priority: 0, last_used_at: null, used_today: 0, used_day: "", cooldown_until: keyCooldown("rate", 0) };
    expect(orderKeys([key], "priority", "", () => 0.5, 59_999)).toEqual([]);
    expect(orderKeys([key], "priority", "", () => 0.5, 60_000)).toHaveLength(1);
    expect(retryDelay(0)).toBe(500); expect(retryDelay(1)).toBe(1000); expect(retryDelay(10)).toBe(8000);
  });
  it("only approved models run", () => { expect(modelApproved("enabled")).toBe(true); expect(modelApproved("pending")).toBe(false); expect(modelApproved("rejected")).toBe(false); });
  it("stops ambiguous outcomes and rate limits instead of replaying charged generation", () => {
    expect(afterError("timeout", 0, 1)).toBe("stop"); expect(afterError("server", 0, 3)).toBe("stop"); expect(afterError("rate", 0, 3)).toBe("stop"); expect(afterError("auth", 0, 3)).toBe("next_key");
  });
  it("warns at 80% of budget and stops at 100%", () => { expect(budgetLevel(79, 100)).toBe("ok"); expect(budgetLevel(80, 100)).toBe("warn"); expect(budgetLevel(100, 100)).toBe("over"); expect(budgetLevel(5, null)).toBe("ok"); });
  it("primary keys come before backup keys; take-turns uses least recently used", () => {
    const k = [{ id: "b", role: "backup", priority: 0, last_used_at: null, used_today: 0, used_day: "" }, { id: "p1", role: "primary", priority: 1, last_used_at: "2026-01-02", used_today: 0, used_day: "" }, { id: "p2", role: "primary", priority: 2, last_used_at: "2026-01-01", used_today: 0, used_day: "" }];
    expect(orderKeys(k, "priority", "x").map((x) => x.id)).toEqual(["p1", "p2", "b"]);
    expect(orderKeys(k, "round_robin", "x").map((x) => x.id)).toEqual(["p2", "p1", "b"]);
  });
});

import { ipIsPrivate } from "@/lib/ai-hub-rules";
describe("ipIsPrivate", () => {
  it("blocks internal addresses a host name might resolve to", () => {
    expect(ipIsPrivate("10.0.0.5")).toBe(true); expect(ipIsPrivate("169.254.169.254")).toBe(true); expect(ipIsPrivate("fd00::1")).toBe(true); expect(ipIsPrivate("8.8.8.8")).toBe(false);
  });
});

describe("model verification lifecycle", () => {
  it("never Verified without a key or a real successful test", () => {
    expect(modelLifecycle({ test_status: "ok", hasKey: false })).toBe("not_configured");
    expect(modelLifecycle({ test_status: "untested", hasKey: true })).toBe("pending");
    expect(modelLifecycle({ test_status: "testing", hasKey: true })).toBe("testing");
    expect(modelLifecycle({ test_status: "ok", hasKey: true })).toBe("verified");
    expect(modelLifecycle({ test_status: "failed", hasKey: true })).toBe("failed");
    expect(modelLifecycle({ test_status: "unsupported", hasKey: true })).toBe("unsupported");
  });
  it("a passing test switches a pending model on only for platform tests or the business's own gateway", () => {
    const base = { modelStatus: "pending", providerBusinessOwned: false, providerBusinessId: null, businessId: null };
    expect(testMayEnable({ ...base, scope: "platform" })).toBe(true);
    expect(testMayEnable({ ...base, scope: "business", businessId: "100001" })).toBe(false);
    expect(testMayEnable({ ...base, scope: "business", businessId: "100001", providerBusinessOwned: true, providerBusinessId: "100001" })).toBe(true);
    expect(testMayEnable({ ...base, scope: "platform", modelStatus: "rejected" })).toBe(false);
  });
});

import { ownDefaultStillUsable, pickOwnKeyRoute, verifiedKeyProviders } from "@/lib/ai-features";

describe("own-key model used for every feature", () => {
  const runnable = (m: { status?: string | null; test_status?: string | null }) => m.status === "enabled" && m.test_status === "ok";
  const models = [
    { provider_id: "openai", model_id: "gpt-b", status: "enabled", test_status: "ok" },
    { provider_id: "openai", model_id: "gpt-a", status: "enabled", test_status: "ok" },
    { provider_id: "openai", model_id: "gpt-untested", status: "enabled", test_status: "pending" },
    { provider_id: "groq", model_id: "llama", status: "enabled", test_status: "ok" },
  ];

  it("only counts keys that are active and passed a test", () => {
    expect(verifiedKeyProviders([
      { provider_id: "openai", priority: 1, active: true, last_test_ok: true },
      { provider_id: "groq", priority: 0, active: false, last_test_ok: true },
      { provider_id: "x", priority: 0, active: true, last_test_ok: false },
    ])).toEqual(["openai"]);
  });

  it("picks the provider's default model when it is approved and tested", () => {
    const r = pickOwnKeyRoute({ keys: [{ provider_id: "openai", priority: 0, active: true, last_test_ok: true }], models, providerDefaults: { openai: "gpt-b" }, isRunnable: runnable, isAllowed: () => true });
    expect(r).toEqual({ providerId: "openai", model: "gpt-b", backupProviderId: null, backupModel: "" });
  });

  it("never picks an untested model and uses a second key provider as backup", () => {
    const r = pickOwnKeyRoute({ keys: [{ provider_id: "openai", priority: 0, active: true, last_test_ok: true }, { provider_id: "groq", priority: 1, active: true, last_test_ok: true }], models, providerDefaults: { openai: "gpt-untested" }, isRunnable: runnable, isAllowed: () => true });
    expect(r).toEqual({ providerId: "openai", model: "gpt-a", backupProviderId: "groq", backupModel: "llama" });
  });

  it("respects models the admin did not allow for the business", () => {
    const r = pickOwnKeyRoute({ keys: [{ provider_id: "openai", priority: 0, active: true, last_test_ok: true }], models, providerDefaults: {}, isRunnable: runnable, isAllowed: () => false });
    expect(r).toBeNull();
  });

  it("keeps an owner's choice only while its provider still has a working key", () => {
    const keys = [{ provider_id: "openai", priority: 0, active: true, last_test_ok: true }];
    expect(ownDefaultStillUsable("openai", "gpt-a", keys)).toBe(true);
    expect(ownDefaultStillUsable("groq", "llama", keys)).toBe(false);
    expect(ownDefaultStillUsable(null, "", keys)).toBe(false);
  });
});

describe("free-first model routing", () => {
  it("detects :free and zero-cost models and orders them ahead of paid models", () => {
    expect(isFreeModel("meta-llama/llama-3.3-70b-instruct:free")).toBe(true);
    expect(isFreeModel("gpt-4o", 0)).toBe(true);
    expect(isFreeModel("gpt-4o", 0.005)).toBe(false);

    const ordered = sortPoolFreeFirst([
      { provider_id: "openai", model_id: "gpt-4o", cost_per_1k: 0.005 },
      { provider_id: "openrouter", model_id: "meta-llama/llama-3.3:free" },
      { provider_id: "groq", model_id: "llama-3.1-8b", cost_per_1k: 0 },
    ]);
    expect(ordered.map((m) => m.model_id)).toEqual(["meta-llama/llama-3.3:free", "llama-3.1-8b", "gpt-4o"]);

    const allotted = allotWorkingModelsToFeatures([
      { provider_id: "openai", model_id: "gpt-4o", cost_per_1k: 0.005 },
      { provider_id: "openrouter", model_id: "meta-llama/llama-3.3:free" },
    ]);
    expect(allotted[0]?.model).toBe("meta-llama/llama-3.3:free");
  });

  it("keeps zero-cost models first after request rotation in real route targets", () => {
    const routeWithPool = route({
      provider_id: "paid-model-provider",
      model: "paid-model",
      backup_provider_id: null,
      backup_model: "",
      byok_policy: "required",
      fallback_to_builtin: false,
      model_pool: [
        { provider_id: "paid-model-provider", model_id: "paid-model", cost_per_1k: 0.001 },
        { provider_id: "free-model-provider", model_id: "free-model", cost_per_1k: 0 },
      ],
    });
    const plan = planTargets({ businessRoute: routeWithPool, platformRoute: null, allowByok: true, allowPlatform: false, isBusiness: true, hasBusinessKeys: true, preferredMode: "byok", requestId: "request-17" });
    expect(plan.targets.map((target) => target.model)).toEqual(["free-model", "paid-model"]);
    expect(plan.targets.every((target) => target.scope === "business")).toBe(true);
  });

  it("accepts the AI CONNECTION SUCCESSFUL sentinel (including reasoning tags and polite wrappers) for live model tests", () => {
    expect(modelTestResponseValid("AI CONNECTION SUCCESSFUL")).toBe(true);
    expect(modelTestResponseValid("  AI CONNECTION SUCCESSFUL. ")).toBe(true);
    expect(modelTestResponseValid("<think>checking</think>\nAI CONNECTION SUCCESSFUL")).toBe(true);
    expect(modelTestResponseValid("Sure, here you go: AI CONNECTION SUCCESSFUL.")).toBe(true);
    expect(modelTestResponseValid("OK")).toBe(true);
    expect(modelTestResponseValid("Something unrelated")).toBe(false);
  });
});

import { fastestPool, nextLatency, speedCheckDue, planTargets as planTargetsSpeed } from "@/lib/ai-features";
describe("fastest model selection", () => {
  it("ranks measured models by average speed, unmeasured last", () => {
    const pool = fastestPool([
      { provider_id: "a", model_id: "slow", avg_latency_ms: 3000 },
      { provider_id: "b", model_id: "new", avg_latency_ms: null },
      { provider_id: "c", model_id: "quick", avg_latency_ms: 400 },
    ]);
    expect(pool.map((p) => p.model_id)).toEqual(["quick", "slow", "new"]);
  });
  it("keeps the ranked order when routing", () => {
    const r = planTargetsSpeed({ businessRoute: null, platformRoute: { provider_id: null, model: "", backup_provider_id: null, backup_model: "", byok_policy: "optional", fallback_to_builtin: false, ordered: true, model_pool: [{ provider_id: "c", model_id: "quick" }, { provider_id: "a", model_id: "slow:free" }] }, allowByok: false, allowPlatform: true, isBusiness: false, hasBusinessKeys: false, requestId: "xyz" });
    expect(r.targets.map((t) => t.model)).toEqual(["quick", "slow:free"]);
  });
  it("smooths latency and schedules checks", () => {
    expect(nextLatency(null, 800)).toBe(800);
    expect(nextLatency(1000, 2000)).toBe(1300);
    expect(speedCheckDue(null, 1)).toBe(true);
    expect(speedCheckDue(new Date(Date.now() - 30 * 60_000).toISOString(), 1)).toBe(false);
    expect(speedCheckDue(new Date(Date.now() - 61 * 60_000).toISOString(), 1)).toBe(true);
  });
  it("strictly locks to the single fastest winner when fastestOnly is true", () => {
    const plat = planTargetsSpeed({
      businessRoute: null,
      platformRoute: {
        provider_id: "p-slow",
        model: "m-slow",
        backup_provider_id: "p-backup",
        backup_model: "m-backup",
        byok_policy: "optional",
        fallback_to_builtin: true,
        ordered: true,
        model_pool: [{ provider_id: "p-fast", model_id: "m-fastest" }, { provider_id: "p-2", model_id: "m-second" }],
      },
      platformFallback: { providerId: "pf", model: "m-global-backup" },
      allowByok: false,
      allowPlatform: true,
      isBusiness: false,
      hasBusinessKeys: false,
      fastestOnly: true,
    });
    expect(plat.targets).toEqual([{ providerId: "p-fast", model: "m-fastest", scope: "platform" }]);
    expect(plat.builtin).toBe(false);

    const bizOwn = planTargetsSpeed({
      businessRoute: {
        provider_id: "b-slow",
        model: "b-manual",
        backup_provider_id: null,
        backup_model: "",
        byok_policy: "optional",
        fallback_to_builtin: true,
        ordered: true,
        model_pool: [{ provider_id: "b-fast", model_id: "b-fastest" }],
      },
      platformRoute: {
        provider_id: "p-slow",
        model: "m-slow",
        backup_provider_id: null,
        backup_model: "",
        byok_policy: "optional",
        fallback_to_builtin: true,
        ordered: true,
        model_pool: [{ provider_id: "p-fast", model_id: "m-fastest" }],
      },
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "hybrid",
      hybridOrder: "own_first",
      fastestOnly: true,
    });
    expect(bizOwn.targets).toEqual([{ providerId: "b-fast", model: "b-fastest", scope: "business" }]);
    expect(bizOwn.builtin).toBe(false);

    const bizManaged = planTargetsSpeed({
      businessRoute: {
        provider_id: "b-fast",
        model: "b-fastest",
        backup_provider_id: null,
        backup_model: "",
        byok_policy: "optional",
        fallback_to_builtin: true,
        ordered: true,
        model_pool: [{ provider_id: "b-fast", model_id: "b-fastest" }],
      },
      platformRoute: {
        provider_id: "p-slow",
        model: "m-slow",
        backup_provider_id: null,
        backup_model: "",
        byok_policy: "optional",
        fallback_to_builtin: true,
        ordered: true,
        model_pool: [{ provider_id: "p-fast", model_id: "m-fastest" }],
      },
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "hybrid",
      hybridOrder: "managed_first",
      fastestOnly: true,
    });
    expect(bizManaged.targets).toEqual([{ providerId: "p-fast", model: "m-fastest", scope: "platform" }]);
    expect(bizManaged.builtin).toBe(false);
  });
  it("appends Master Admin global fallback even when a feature route or model pool exists, deduplicated", () => {
    const r = planTargetsSpeed({
      businessRoute: null,
      platformRoute: {
        provider_id: "p1",
        model: "m-route",
        backup_provider_id: "p2",
        backup_model: "m-backup",
        byok_policy: "optional",
        fallback_to_builtin: true,
        ordered: true,
        model_pool: [{ provider_id: "c", model_id: "quick" }, { provider_id: "p1", model_id: "m-route" }],
      },
      platformFallback: { providerId: "pf", model: "m-global-backup" },
      allowByok: false,
      allowPlatform: true,
      isBusiness: false,
      hasBusinessKeys: false,
      requestId: "xyz",
    });
    expect(r.targets.map((t) => t.model)).toEqual(["quick", "m-route", "m-backup", "m-global-backup"]);

    const byokOnly = planTargetsSpeed({
      businessRoute: route({ provider_id: "own", model: "m-own", backup_provider_id: null, backup_model: "" }),
      platformRoute: route(),
      platformFallback: { providerId: "pf", model: "m-global-backup" },
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "byok",
    });
    expect(byokOnly.targets.map((t) => t.scope)).toEqual(["business"]);

    const requiredByok = planTargetsSpeed({
      businessRoute: route({ provider_id: "own", model: "m-own", backup_provider_id: null, backup_model: "" }),
      platformRoute: route({ byok_policy: "required" }),
      platformFallback: { providerId: "pf", model: "m-global-backup" },
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
    });
    expect(requiredByok.targets.map((t) => t.scope)).toEqual(["business"]);
  });

  it("falls back ownTop and platTop to configured route when model_pool is empty under fastestOnly", () => {
    const ownConfigured = planTargetsSpeed({
      businessRoute: route({ provider_id: "b-own", model: "m-own-manual", backup_provider_id: null, backup_model: "" }),
      platformRoute: route({ model_pool: [{ provider_id: "p-fast", model_id: "m-plat-fast" }], ordered: true }),
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "hybrid",
      hybridOrder: "own_first",
      fastestOnly: true,
    });
    expect(ownConfigured.targets).toEqual([{ providerId: "b-own", model: "m-own-manual", scope: "business" }]);

    const platConfigured = planTargetsSpeed({
      businessRoute: route({ provider_id: "b-own", model: "m-own-manual" }),
      platformRoute: route({ provider_id: "p-manual", model: "m-plat-manual", backup_provider_id: null, backup_model: "" }),
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "platform",
      fastestOnly: true,
    });
    expect(platConfigured.targets).toEqual([{ providerId: "p-manual", model: "m-plat-manual", scope: "platform" }]);
  });

  it("orders hybrid failover pools cleanly and isolates byok and platform modes", () => {
    const ownRoute = route({
      provider_id: "b-p1",
      model: "b-m1",
      backup_provider_id: "b-p2",
      backup_model: "b-m2",
      ordered: true,
      model_pool: [{ provider_id: "b-p1", model_id: "b-fast" }],
    });
    const platRoute = route({
      provider_id: "p-p1",
      model: "p-m1",
      backup_provider_id: null,
      backup_model: "",
      ordered: true,
      model_pool: [{ provider_id: "p-p1", model_id: "p-fast" }],
    });

    const ownFirst = planTargetsSpeed({
      businessRoute: ownRoute,
      platformRoute: platRoute,
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "hybrid",
      hybridOrder: "own_first",
      fastestOnly: false,
      builtinFallbackEnabled: false,
    });
    expect(ownFirst.targets.map((t) => `${t.scope}:${t.model}`)).toEqual([
      "business:b-fast",
      "business:b-m1",
      "business:b-m2",
      "platform:p-fast",
      "platform:p-m1",
    ]);
    expect(ownFirst.builtin).toBe(false);

    const managedFirst = planTargetsSpeed({
      businessRoute: ownRoute,
      platformRoute: platRoute,
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "hybrid",
      hybridOrder: "managed_first",
      fastestOnly: false,
      builtinFallbackEnabled: true,
    });
    expect(managedFirst.targets.map((t) => `${t.scope}:${t.model}`)).toEqual([
      "platform:p-fast",
      "platform:p-m1",
      "business:b-fast",
      "business:b-m1",
      "business:b-m2",
    ]);
    expect(managedFirst.builtin).toBe(true);

    const byokOnly = planTargetsSpeed({
      businessRoute: ownRoute,
      platformRoute: platRoute,
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "byok",
      hybridOrder: "managed_first",
      fastestOnly: false,
    });
    expect(byokOnly.targets.every((t) => t.scope === "business")).toBe(true);
    expect(byokOnly.builtin).toBe(false);

    const platformOnly = planTargetsSpeed({
      businessRoute: ownRoute,
      platformRoute: platRoute,
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: true,
      preferredMode: "platform",
      fastestOnly: false,
    });
    expect(platformOnly.targets.every((t) => t.scope === "platform")).toBe(true);

    const platformRequiredPolicy = planTargetsSpeed({
      businessRoute: null,
      platformRoute: route({ byok_policy: "required", provider_id: "p1", model: "plat-m1", backup_provider_id: null, backup_model: "" }),
      allowByok: true,
      allowPlatform: true,
      isBusiness: true,
      hasBusinessKeys: false,
      preferredMode: "platform",
    });
    expect(platformRequiredPolicy.targets).toEqual([{ providerId: "p1", model: "plat-m1", scope: "platform" }]);
  });

  it("sanitizes public AI errors so internal owner/admin setup details never leak to visitors", () => {
    expect(sanitizePublicAiError(new Error("Open AI Hub and add your key."))).toBe("AI writing help is temporarily unavailable. Please try again shortly.");
    expect(sanitizePublicAiError(new Error("You've used the AI several times in a few minutes. Please wait a little."))).toContain("wait a little");
  });
});
