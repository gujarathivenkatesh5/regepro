import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "@/lib/ai-crypto";

const providerGenMock = vi.fn();
const builtinConfigMock = vi.fn(() => false);
const builtinGenMock = vi.fn();
const fastestPoolMock = vi.fn();
const policyMock = vi.fn();

type TableData = Record<string, Record<string, unknown>[]>;
const state: {
  tables: TableData;
  rpcHandlers: Record<string, (args: Record<string, unknown>) => unknown>;
} = {
  tables: {},
  rpcHandlers: {},
};

function makeAdminMock() {
  return {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (state.rpcHandlers[fn]) return { data: state.rpcHandlers[fn](args), error: null };
      if (fn === "has_feature") return { data: true, error: null };
      if (fn === "ai_take_business_slot") return { data: "ok", error: null };
      if (fn === "ai_key_reserve") return { data: "reserved", error: null };
      if (fn === "record_ai_model_outcome") return { data: null, error: null };
      return { data: null, error: null };
    },
    from: (table: string) => {
      let op: "select" | "insert" | "update" = "select";
      let payload: Record<string, unknown> | null = null;
      const filters: ((r: Record<string, unknown>) => boolean)[] = [];
      const matching = () => (state.tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      const q = {
        select() { return q; },
        insert(v: Record<string, unknown>) { op = "insert"; payload = v; return q; },
        update(v: Record<string, unknown>) { op = "update"; payload = v; return q; },
        eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return q; },
        in(col: string, vals: unknown[]) { filters.push((r) => vals.includes(r[col])); return q; },
        is(col: string, val: unknown) { filters.push((r) => (r[col] ?? null) === val); return q; },
        order() { return q; },
        limit() { return q; },
        range(from: number, to: number) { return Promise.resolve({ data: matching().slice(from, to + 1), error: null }); },
        async maybeSingle() {
          if (op === "update" && payload) {
            const first = matching()[0] ?? null;
            if (first) Object.assign(first, payload);
            return { data: first, error: null };
          }
          return { data: matching()[0] ?? null, error: null };
        },
        then<T>(resolve: (v: { data: unknown; error: null }) => T) {
          if (op === "insert" && payload) {
            (state.tables[table] ??= []).push({ ...payload });
          } else if (op === "update" && payload) {
            for (const r of matching()) Object.assign(r, payload);
          }
          return Promise.resolve({ data: op === "select" ? matching() : null, error: null }).then(resolve);
        },
      };
      return q;
    },
  };
}

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: makeAdminMock(),
}));

vi.mock("@/lib/ai-providers.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai-providers.server")>();
  return {
    ...actual,
    providerGenerateFull: (...args: unknown[]) => providerGenMock(...args),
  };
});

vi.mock("@/lib/ai-builtin.server", () => ({
  builtinAiConfigured: () => builtinConfigMock(),
  generateResponse: (...args: unknown[]) => builtinGenMock(...args),
  resolveBuiltinAiConfig: () => null,
  streamResponse: vi.fn(),
  GatewayError: class extends Error { code = ""; httpStatus = 500; },
}));

vi.mock("@/lib/ai-health.server", () => ({
  recordModelOutcome: vi.fn(async () => undefined),
}));

vi.mock("@/lib/ai-speed.server", () => ({
  fastestModelPool: (...args: unknown[]) => fastestPoolMock(...args),
}));

vi.mock("@/lib/ai-custom-policy.server", () => ({
  resolveEffectiveAiPolicyForCall: (...args: unknown[]) => policyMock(...args),
}));

vi.mock("@/lib/ai-access-policy.server", () => ({
  loadModePolicy: async () => ({ enabled: { managed: true, byok: true, hybrid: true } }),
}));

import { generateText } from "@/lib/ai.server";

const TEST_SECRET = "runtime-routing-test-secret-32chars!";

describe("ai.server runtime routing & failover", () => {
  beforeEach(() => {
    process.env["AI_KEYS_SECRET"] = TEST_SECRET;
    providerGenMock.mockReset();
    builtinConfigMock.mockReset().mockReturnValue(false);
    builtinGenMock.mockReset();
    fastestPoolMock.mockReset().mockResolvedValue([]);
    policyMock.mockReset().mockResolvedValue({
      platform: { allowBuiltinFallback: false },
      business: null,
      effective: {
        selectionMode: "manual",
        strictSingleModel: false,
        maxPoolSize: 5,
        minSuccessRate: 80,
        maxLatencyMs: null,
        requestTimeoutMs: null,
        speedMetric: "ttft",
        weights: { speed: 60, reliability: 30, cost: 10 },
        fallbackOrder: "own_first",
        allowBuiltinFallback: false,
        source: "platform",
      },
    });
    state.rpcHandlers = {};
    state.tables = {};
  });

  async function seedBase(opts?: { preferredMode?: "platform" | "byok" | "hybrid"; hybridOrder?: "own_first" | "managed_first"; platformApproved?: boolean; byokPolicy?: string; adminBuiltinRoute?: boolean }) {
    const enc = await encryptSecret("sk-runtime-key-12345678", TEST_SECRET);
    const nowIso = new Date().toISOString();
    state.tables = {
      business_ai_access: [{
        business_id: "BIZ1",
        ai_enabled: true,
        allow_byok: true,
        allow_platform: opts?.preferredMode === "byok" ? false : true,
        preferred_mode: opts?.preferredMode ?? "hybrid",
        hybrid_order: opts?.hybridOrder ?? null,
        default_provider: "p-own",
        default_model: "own-fast",
        fallback_provider: null,
        fallback_model: "",
        allowed_features: [],
        allowed_provider_ids: [],
        allowed_model_ids: [],
        allowed_capabilities: [],
        platform_approved_by: opts?.platformApproved === false ? null : "admin-1",
        platform_approved_at: opts?.platformApproved === false ? null : nowIso,
        platform_approval_expires_at: opts?.platformApproved === false ? "2020-01-01T00:00:00Z" : null,
      }],
      business_ai_task_settings: [],
      ai_feature_routes: [
        { business_id: null, feature: "crm", provider_id: opts?.adminBuiltinRoute ? null : "p-plat", model: opts?.adminBuiltinRoute ? "" : "plat-fast", backup_provider_id: null, backup_model: "", byok_policy: opts?.byokPolicy ?? "optional", fallback_to_builtin: true },
      ],
      ai_routes: [],
      ai_platform_settings: [{ id: 1, strategy: "priority", platform_fallback_enabled: true, fallback_provider_id: null, fallback_model: null, hybrid_order: opts?.hybridOrder ?? "own_first", model_selection: "manual", min_success_rate: 80 }],
      ai_providers: [
        { id: "p-own", name: "OwnProv", protocol: "openai", base_url: "https://own.example.com/v1", active: true, catalogue_only: false, deleted_at: null, circuit_open_until: null, max_retries: 0, extra_headers: {} },
        { id: "p-plat", name: "PlatProv", protocol: "openai", base_url: "https://plat.example.com/v1", active: true, catalogue_only: false, deleted_at: null, circuit_open_until: null, max_retries: 0, extra_headers: {} },
      ],
      ai_models: [
        { id: "m-own", provider_id: "p-own", model_id: "own-fast", status: "enabled", test_status: "ok", model_type: "text", price_in_per_m: 0, price_out_per_m: 0 },
        { id: "m-plat", provider_id: "p-plat", model_id: "plat-fast", status: "enabled", test_status: "ok", model_type: "text", price_in_per_m: 0, price_out_per_m: 0 },
      ],
      ai_provider_keys: [
        { id: "k-own", provider_id: "p-own", scope: "business", business_id: "BIZ1", active: true, last_test_ok: true, rotated_at: "v1", priority: 0, role: "primary", weight: 1, key_group: "vip", branch_ids: [], allowed_models: [], cooldown_until: null, used_day: "2026-12-30", used_today: 0, used_month: "2026-12", used_count: 0, ...enc },
        { id: "k-plat", provider_id: "p-plat", scope: "platform", business_id: null, active: true, last_test_ok: true, rotated_at: "v1", priority: 0, role: "primary", weight: 1, key_group: "", branch_ids: [], allowed_models: [], cooldown_until: null, used_day: "2026-12-30", used_today: 0, used_month: "2026-12", used_count: 0, ...enc },
      ],
      ai_model_key_tests: [
        { key_id: "k-own", model_id: "m-own", scope: "business", business_id: "BIZ1", key_version: "v1", test_status: "ok", excluded_until: null },
        { key_id: "k-plat", model_id: "m-plat", scope: "platform", business_id: null, key_version: "v1", test_status: "ok", excluded_until: null },
      ],
      ai_call_logs: [],
      branches: [{ id: "BR1", business_id: "BIZ1" }],
      business_ai_branch_settings: [],
    };
  }

  it("blocks expired Admin-Managed approval explicitly instead of falling back to BYOK", async () => {
    await seedBase({ preferredMode: "platform", platformApproved: false });
    await expect(generateText("hi", "low", "default", { businessId: "BIZ1", feature: "crm" })).rejects.toThrow(/approval has expired/i);
    expect(providerGenMock).not.toHaveBeenCalled();
  });

  it("enforces platform byok_policy='off' even when the business mode is byok", async () => {
    await seedBase({ preferredMode: "byok", byokPolicy: "off" });
    await expect(generateText("hi", "low", "default", { businessId: "BIZ1", feature: "crm" })).rejects.toThrow(/switched off for this AI feature/i);
    expect(providerGenMock).not.toHaveBeenCalled();
  });

  it("fails over cleanly on 429 rate/quota rejection in Hybrid own_first and managed_first, but NEVER retries timeout/unknown outcomes", async () => {
    await seedBase({ preferredMode: "hybrid", hybridOrder: "own_first" });
    providerGenMock
      .mockRejectedValueOnce(new Error("Provider error 429: rate limit"))
      .mockResolvedValueOnce({ text: "Plat rescued response", inputTokens: 4, outputTokens: 3, httpStatus: 200 });
    const res1 = await generateText("hi", "low", "default", { businessId: "BIZ1", feature: "crm" });
    expect(res1).toBe("Plat rescued response");
    expect(providerGenMock).toHaveBeenCalledTimes(2);
    expect(providerGenMock.mock.calls[0]![2]).toBe("own-fast");
    expect(providerGenMock.mock.calls[1]![2]).toBe("plat-fast");

    // managed_first flips order cleanly
    providerGenMock.mockReset();
    await seedBase({ preferredMode: "hybrid", hybridOrder: "managed_first" });
    providerGenMock
      .mockRejectedValueOnce(new Error("Provider error 403: access denied"))
      .mockResolvedValueOnce({ text: "Own rescued response", inputTokens: 4, outputTokens: 3, httpStatus: 200 });
    const res2 = await generateText("hi", "low", "default", { businessId: "BIZ1", feature: "crm" });
    expect(res2).toBe("Own rescued response");
    expect(providerGenMock.mock.calls[0]![2]).toBe("plat-fast");
    expect(providerGenMock.mock.calls[1]![2]).toBe("own-fast");

    // Unknown outcome (timeout) stops immediately without failover or retry
    providerGenMock.mockReset();
    await seedBase({ preferredMode: "hybrid", hybridOrder: "own_first" });
    providerGenMock.mockRejectedValueOnce(new Error("Provider timed out after 15s"));
    await expect(generateText("hi", "low", "default", { businessId: "BIZ1", feature: "crm" })).rejects.toThrow(/did not confirm/i);
    expect(providerGenMock).toHaveBeenCalledTimes(1);
  });

  it("reveals real upstream failure reason when built-in AI is unconfigured on VPS, and respects explicit Admin Built-in AI route even in auto pool mode", async () => {
    await seedBase({ preferredMode: "byok" });
    builtinConfigMock.mockReturnValue(false);
    providerGenMock.mockRejectedValueOnce(new Error("Provider error 401: bad key"));
    await expect(generateText("hi", "low", "default", { businessId: "BIZ1", feature: "crm" })).rejects.toThrow(/key was rejected/i);

    // Explicit Admin Built-in route + selectionMode=fastest -> platPool is NOT queried and built-in runs directly!
    await seedBase({ preferredMode: "platform", adminBuiltinRoute: true });
    builtinConfigMock.mockReturnValue(true);
    policyMock.mockResolvedValueOnce({
      platform: { allowBuiltinFallback: true },
      business: null,
      effective: { selectionMode: "fastest", strictSingleModel: false, maxPoolSize: 5, minSuccessRate: 80, maxLatencyMs: null, requestTimeoutMs: null, speedMetric: "ttft", weights: { speed: 60, reliability: 30, cost: 10 }, fallbackOrder: "own_first", allowBuiltinFallback: true, source: "platform" },
    });
    builtinGenMock.mockResolvedValueOnce({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "Built-in direct answer" }] }], usage: null });
    const builtInOut = await generateText("hi", "low", "default", { businessId: "BIZ1", feature: "crm" });
    expect(builtInOut).toBe("Built-in direct answer");
    expect(fastestPoolMock).not.toHaveBeenCalled();
  });

  it("preserves parent business route when a branch sets only key_group without overriding provider_id", async () => {
    await seedBase({ preferredMode: "byok" });
    state.tables["business_ai_branch_settings"] = [{
      business_id: "BIZ1",
      branch_id: "BR1",
      key_strategy: null,
      routes: {
        crm: { provider_id: null, model: "", backup_provider_id: null, backup_model: "", key_group: "vip" },
      },
    }];
    providerGenMock.mockResolvedValueOnce({ text: "Branch VIP key ok", inputTokens: 3, outputTokens: 2, httpStatus: 200 });
    const branchOut = await generateText("hi", "low", "default", { businessId: "BIZ1", branchId: "BR1", feature: "crm" });
    expect(branchOut).toBe("Branch VIP key ok");
    expect(providerGenMock.mock.calls[0]![2]).toBe("own-fast");
  });

  it("fails over singleAttempt review requests on pre-connect refusals while never retrying timeouts", async () => {
    await seedBase({ preferredMode: "hybrid", hybridOrder: "own_first" });
    state.tables["ai_feature_routes"]!.push({ business_id: null, feature: "review", provider_id: "p-plat", model: "plat-fast", backup_provider_id: null, backup_model: "", byok_policy: "optional", fallback_to_builtin: true });
    providerGenMock
      .mockRejectedValueOnce(new Error("Provider connection failed: fetch failed"))
      .mockResolvedValueOnce({ text: "Backup review ok", inputTokens: 4, outputTokens: 3, httpStatus: 200 });
    const rescued = await generateText("review", "low", "review", { businessId: "BIZ1", feature: "review", singleAttempt: true });
    expect(rescued).toBe("Backup review ok");
    expect(providerGenMock).toHaveBeenCalledTimes(2);

    providerGenMock.mockReset();
    await seedBase({ preferredMode: "hybrid", hybridOrder: "own_first" });
    state.tables["ai_feature_routes"]!.push({ business_id: null, feature: "review", provider_id: "p-plat", model: "plat-fast", backup_provider_id: null, backup_model: "", byok_policy: "optional", fallback_to_builtin: true });
    providerGenMock.mockRejectedValueOnce(new Error("Provider request timed out"));
    await expect(generateText("review", "low", "review", { businessId: "BIZ1", feature: "review", singleAttempt: true })).rejects.toThrow(/without a saved answer/i);
    expect(providerGenMock).toHaveBeenCalledTimes(1);
  });
});
