import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "@/lib/ai-crypto";
import type { UntypedDbClient } from "@/lib/untyped-db";

const streamMock = vi.fn();
const outcomeMock = vi.fn(async (..._args: unknown[]) => undefined);

vi.mock("@/lib/ai-providers.server", () => ({
  providerStreamFull: (...args: unknown[]) => streamMock(...args),
}));

vi.mock("@/lib/ai-health.server", () => ({
  recordModelOutcome: (...args: unknown[]) => outcomeMock(...args),
}));

import "@/lib/ai-providers.server";
import { runModelTest } from "@/lib/ai-model-test.server";
import { fastestModelPool, runSpeedChecks } from "@/lib/ai-speed.server";

const TEST_SECRET = "unit-test-ai-keys-secret-32-chars!!";

type Fixtures = {
  ai_providers: Record<string, unknown>[];
  ai_provider_keys: Record<string, unknown>[];
  ai_models: Record<string, unknown>[];
  ai_model_key_tests: Record<string, unknown>[];
  ai_call_logs: Record<string, unknown>[];
  business_ai_access: Record<string, unknown>[];
};

function makeRelationalDb(fixtures: Fixtures) {
  function attachRelations(table: keyof Fixtures, row: Record<string, unknown>, selectClause: string) {
    if (table !== "ai_model_key_tests") return { ...row };
    const clone: Record<string, unknown> = { ...row };
    if (selectClause.includes("ai_models!inner")) {
      const m = fixtures.ai_models.find((x) => x["id"] === row["model_id"]);
      if (!m) return null;
      const mClone: Record<string, unknown> = { ...m };
      if (selectClause.includes("ai_providers!inner")) {
        const p = fixtures.ai_providers.find((x) => x["id"] === m["provider_id"]);
        if (!p) return null;
        mClone["ai_providers"] = { ...p };
      }
      clone["ai_models"] = mClone;
    }
    if (selectClause.includes("ai_provider_keys!inner")) {
      const k = fixtures.ai_provider_keys.find((x) => x["id"] === row["key_id"]);
      if (!k) return null;
      clone["ai_provider_keys"] = { ...k };
    }
    return clone;
  }

  const client = {
    from(table: keyof Fixtures) {
      let op: "select" | "insert" | "update" | "upsert" = "select";
      let payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
      let upsertConflict = "";
      let ignoreDuplicates = false;
      let selectStr = "*";
      const filters: ((row: Record<string, unknown>) => boolean)[] = [];
      const orders: { col: string; asc: boolean; nullsFirst?: boolean }[] = [];

      const matching = () => fixtures[table].filter((r) => filters.every((f) => f(r)));
      const applyWrite = () => {
        if (op === "insert" && payload) {
          const items = Array.isArray(payload) ? payload : [payload];
          for (const item of items) fixtures[table].push({ ...item });
          return { data: items, error: null };
        }
        if (op === "update" && payload && !Array.isArray(payload)) {
          const updated: Record<string, unknown>[] = [];
          for (const r of fixtures[table]) {
            if (filters.every((f) => f(r))) {
              Object.assign(r, payload);
              updated.push(r);
            }
          }
          return { data: updated, error: null };
        }
        if (op === "upsert" && payload) {
          const items = Array.isArray(payload) ? payload : [payload];
          const conflictCols = upsertConflict ? upsertConflict.split(",").map((s) => s.trim()) : ["key_id", "model_id"];
          for (const item of items) {
            const existing = fixtures[table].find((r) => conflictCols.every((c) => r[c] === item[c]));
            if (existing) {
              if (!ignoreDuplicates) Object.assign(existing, item);
            } else {
              fixtures[table].push({ ...item });
            }
          }
          return { data: items, error: null };
        }
        let rows = matching()
          .map((r) => attachRelations(table, r, selectStr))
          .filter((r): r is Record<string, unknown> => r !== null);
        if (orders.length) {
          rows = rows.sort((a, b) => {
            for (const o of orders) {
              const av = a[o.col];
              const bv = b[o.col];
              if (av === bv) continue;
              if (av == null) return o.nullsFirst ? -1 : 1;
              if (bv == null) return o.nullsFirst ? 1 : -1;
              const cmp = String(av).localeCompare(String(bv));
              if (cmp !== 0) return o.asc ? cmp : -cmp;
            }
            return 0;
          });
        }
        return { data: rows, error: null };
      };

      const q = {
        select(cols = "*") {
          selectStr = cols;
          return q;
        },
        insert(v: Record<string, unknown> | Record<string, unknown>[]) {
          op = "insert";
          payload = v;
          return q;
        },
        update(v: Record<string, unknown>) {
          op = "update";
          payload = v;
          return q;
        },
        upsert(v: Record<string, unknown> | Record<string, unknown>[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
          op = "upsert";
          payload = v;
          upsertConflict = opts?.onConflict ?? "";
          ignoreDuplicates = Boolean(opts?.ignoreDuplicates);
          return q;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return q;
        },
        neq(col: string, val: unknown) {
          filters.push((r) => r[col] !== val);
          return q;
        },
        is(col: string, val: unknown) {
          filters.push((r) => (r[col] ?? null) === val);
          return q;
        },
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return q;
        },
        order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
          orders.push({ col, asc: opts?.ascending !== false, ...(opts?.nullsFirst !== undefined ? { nullsFirst: opts.nullsFirst } : {}) });
          return q;
        },
        limit(n: number) {
          (q as unknown as { _limit?: number })._limit = n;
          return q;
        },
        range(from: number, to: number) {
          const res = applyWrite();
          return Promise.resolve({
            data: Array.isArray(res.data) ? res.data.slice(from, to + 1) : res.data,
            error: res.error,
          });
        },
        async maybeSingle() {
          const res = applyWrite();
          const arr = Array.isArray(res.data) ? res.data : [];
          return { data: arr[0] ?? null, error: null };
        },
        then<T>(resolve: (v: { data: unknown; error: null }) => T) {
          const res = applyWrite();
          const lim = (q as unknown as { _limit?: number })._limit;
          if (lim != null && Array.isArray(res.data)) {
            return Promise.resolve({ data: res.data.slice(0, lim), error: res.error }).then(resolve);
          }
          return Promise.resolve(res).then(resolve);
        },
      };
      return q;
    },
  };
  return client as unknown as UntypedDbClient;
}

describe("ai-model-test & ai-speed recovery", () => {
  beforeEach(() => {
    process.env["AI_KEYS_SECRET"] = TEST_SECRET;
    streamMock.mockReset();
    outcomeMock.mockClear();
  });

  it("never demotes shared enabled models on single-key failure, auto-activates custom gateways, and resets failure windows on recovery", async () => {
    const enc = await encryptSecret("sk-test-1234567890abcdef", TEST_SECRET);
    const fixtures: Fixtures = {
      ai_providers: [
        { id: "prov-1", name: "SharedProv", protocol: "openai", base_url: "https://api.example.com/v1", active: true, catalogue_only: false, deleted_at: null, circuit_open_until: null, business_owned: false, business_id: null, auth_header: "bearer", extra_headers: {} },
        { id: "gw-1", name: "CustomGW", protocol: "openai", base_url: "https://gw.example.com/v1", active: false, catalogue_only: false, deleted_at: null, circuit_open_until: null, business_owned: true, business_id: "BIZ1", auth_header: "bearer", extra_headers: {} },
      ],
      ai_provider_keys: [
        { id: "key-1", provider_id: "prov-1", scope: "platform", business_id: null, active: true, last_test_ok: true, rotated_at: "v1", allowed_models: [], ...enc },
        { id: "key-2", provider_id: "prov-1", scope: "platform", business_id: null, active: true, last_test_ok: true, rotated_at: "v1", allowed_models: [], ...enc },
        { id: "key-gw", provider_id: "gw-1", scope: "business", business_id: "BIZ1", active: false, last_test_ok: null, rotated_at: "v1", allowed_models: [], ...enc },
      ],
      ai_models: [
        { id: "mod-1", provider_id: "prov-1", model_id: "fast-model", status: "enabled", test_status: "ok", model_type: "text" },
        { id: "mod-gw", provider_id: "gw-1", model_id: "gw-fast", status: "pending", test_status: "untested", model_type: "text" },
      ],
      ai_model_key_tests: [
        { key_id: "key-2", model_id: "mod-1", scope: "platform", business_id: null, key_version: "v1", test_status: "ok", avg_latency_ms: 400, recent_outcomes: [true], recent_latencies: [400], recent_ttfts: [150] },
      ],
      ai_call_logs: [],
      business_ai_access: [],
    };
    const db = makeRelationalDb(fixtures);

    // 1. Key-1 hits an invalid/rejected error on an already shared enabled model where key-2 is still OK
    streamMock.mockRejectedValueOnce(new Error("Provider error 400: bad payload"));
    const failRes = await runModelTest(db, "mod-1", "key-1", { businessId: null, scope: "platform" });
    expect(failRes.ok).toBe(false);
    expect(fixtures.ai_models[0]!["status"]).toBe("enabled");
    expect(fixtures.ai_models[0]!["test_status"]).toBe("ok");
    expect(fixtures.ai_models[0]!["tested_key_id"]).toBe("key-2");

    // 2. Simulate mod-1 key-1 previously failed with stale failure windows & exclusion, then passes again
    const k1Test = fixtures.ai_model_key_tests.find((t) => t["key_id"] === "key-1" && t["model_id"] === "mod-1")!;
    k1Test["test_status"] = "failed";
    k1Test["recent_outcomes"] = [false, false, false, false];
    k1Test["consecutive_failures"] = 4;
    k1Test["excluded_until"] = new Date(Date.now() + 300_000).toISOString();
    k1Test["last_failure_kind"] = "server";

    streamMock.mockResolvedValueOnce({ text: "AI CONNECTION SUCCESSFUL", inputTokens: 5, outputTokens: 3, streamed: true, httpStatus: 200, actualModel: "fast-model" });
    const recRes = await runModelTest(db, "mod-1", "key-1", { businessId: null, scope: "platform" });
    expect(recRes.ok).toBe(true);
    expect(k1Test["recent_outcomes"]).toEqual([true]);
    expect(k1Test["consecutive_failures"]).toBe(0);
    expect(k1Test["excluded_until"]).toBeNull();
    expect(k1Test["last_failure_kind"]).toBeNull();

    // 3. Inactive /models-unsupported custom business gateway passes a live test -> activates key, model, and gateway!
    streamMock.mockResolvedValueOnce({ text: "AI CONNECTION SUCCESSFUL", inputTokens: 5, outputTokens: 3, streamed: true, httpStatus: 200, actualModel: "gw-fast" });
    const gwRes = await runModelTest(db, "mod-gw", "key-gw", { businessId: "BIZ1", scope: "business" });
    expect(gwRes.ok).toBe(true);
    expect(gwRes.enabled).toBe(true);
    expect(fixtures.ai_provider_keys.find((k) => k["id"] === "key-gw")!["active"]).toBe(true);
    expect(fixtures.ai_providers.find((p) => p["id"] === "gw-1")!["active"]).toBe(true);
  });

  it("filters inactive/circuit-open providers and scopes fastestModelPool by branch/keyGroup, while runSpeedChecks seeds and recovers failed models", async () => {
    const enc = await encryptSecret("sk-speed-test-1234567890", TEST_SECRET);
    const futureIso = new Date(Date.now() + 600_000).toISOString();
    const fixtures: Fixtures = {
      ai_providers: [
        { id: "p-ok", name: "HealthyProv", protocol: "openai", base_url: "https://ok.example.com/v1", active: true, catalogue_only: false, deleted_at: null, circuit_open_until: null, business_owned: false, business_id: null, extra_headers: {} },
        { id: "p-trip", name: "CircuitTripped", protocol: "openai", base_url: "https://trip.example.com/v1", active: true, catalogue_only: false, deleted_at: null, circuit_open_until: futureIso, business_owned: false, business_id: null, extra_headers: {} },
      ],
      ai_provider_keys: [
        { id: "k-branch", provider_id: "p-ok", scope: "business", business_id: "BIZ1", active: true, last_test_ok: true, rotated_at: "v1", branch_ids: ["BR1"], key_group: "vip", cooldown_until: null, allowed_models: [], ...enc },
        { id: "k-trip", provider_id: "p-trip", scope: "business", business_id: "BIZ1", active: true, last_test_ok: true, rotated_at: "v1", branch_ids: [], key_group: "", cooldown_until: null, allowed_models: [], ...enc },
      ],
      ai_models: [
        { id: "m-recovered", provider_id: "p-ok", model_id: "recovered-flash", status: "enabled", test_status: "failed", model_type: "text", price_in_per_m: 0, price_out_per_m: 0 },
        { id: "m-new", provider_id: "p-ok", model_id: "new-untested-mini", status: "enabled", test_status: "untested", model_type: "text", price_in_per_m: 0, price_out_per_m: 0 },
        { id: "m-tripped", provider_id: "p-trip", model_id: "tripped-model", status: "enabled", test_status: "ok", model_type: "text", price_in_per_m: 0, price_out_per_m: 0 },
      ],
      ai_model_key_tests: [
        // Previously failed non-transiently -> recovery check should still probe and recover it!
        { key_id: "k-branch", model_id: "m-recovered", scope: "business", business_id: "BIZ1", key_version: "v1", test_status: "failed", last_failure_kind: "other", consecutive_failures: 3, excluded_until: futureIso, recent_outcomes: [false, false], recent_latencies: [], recent_ttfts: [], speed_checked_at: "2026-12-01T00:00:00.000Z" },
        // Belongs to tripped circuit provider -> must NOT enter fastestModelPool
        { key_id: "k-trip", model_id: "m-tripped", scope: "business", business_id: "BIZ1", key_version: "v1", test_status: "ok", avg_latency_ms: 100, recent_outcomes: [true], recent_latencies: [100], recent_ttfts: [50], speed_checked_at: "2026-12-01T00:00:00.000Z" },
      ],
      ai_call_logs: [],
      business_ai_access: [{ business_id: "BIZ1", allowed_provider_ids: [], allowed_model_ids: [] }],
    };
    const db = makeRelationalDb(fixtures);

    // Before speed sweep: circuit-open provider is filtered out and other branch yields empty pool
    expect(await fastestModelPool(db, "business", "BIZ1", null, { selection: "fastest", minSuccessRate: 80, branchId: "BR1", keyGroup: "vip" })).toEqual([]);

    // Speed check sweep seeds m-new (k-branch:m-new) AND re-checks m-recovered -> both answer OK!
    streamMock.mockResolvedValue({ text: "AI CONNECTION SUCCESSFUL", inputTokens: 4, outputTokens: 2, streamed: true, httpStatus: 200, actualModel: "fast" });
    const summary = await runSpeedChecks(db, { businessId: "BIZ1", limit: 20, concurrency: 2, includeRecovered: true, includeUntested: true });
    expect(summary.checked).toBe(2);
    expect(summary.ok).toBe(2);

    // Branch BR1 + keyGroup vip sees recovered & newly seeded models immediately, while BR2 does not see BR1-restricted key!
    const br1Pool = await fastestModelPool(db, "business", "BIZ1", null, { selection: "fastest", minSuccessRate: 80, branchId: "BR1", keyGroup: "vip" });
    expect(br1Pool.map((p) => p.model_id).sort()).toEqual(["new-untested-mini", "recovered-flash"]);
    const br2Pool = await fastestModelPool(db, "business", "BIZ1", null, { selection: "fastest", minSuccessRate: 80, branchId: "BR2", keyGroup: "vip" });
    expect(br2Pool).toEqual([]);
  });
});
