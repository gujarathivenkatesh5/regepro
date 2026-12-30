import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  adminFrom: vi.fn(),
  adminRpc: vi.fn(),
  pgConfigured: vi.fn(() => false),
  getPg: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validator: ((d: unknown) => unknown) | null = null;
    const chain = {
      middleware: () => chain,
      inputValidator: (fn: (d: unknown) => unknown) => {
        validator = fn;
        return chain;
      },
      handler: (fn: (args: { data: unknown; context: unknown }) => unknown) =>
        async (args: { data?: unknown; context?: unknown }) => {
          const parsed = validator ? validator(args.data) : args.data;
          return fn({ data: parsed, context: args.context });
        },
    };
    return chain;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: state.adminFrom,
    rpc: state.adminRpc,
  },
}));
vi.mock("@/lib/pg.server", () => ({
  pgConfigured: state.pgConfigured,
  getPg: state.getPg,
}));

import { cleanupRequestError, isProtectedAiLog, retentionDaysValid } from "@/lib/log-rules";
import { forceDeleteBlockReason } from "@/lib/deletion-rules";
import {
  ALLOWED_LOG_KEYS,
  ALLOWED_LOG_TABLES,
  LOG_RETENTION_CATALOG,
  buildFallbackLogSetting,
  clearModuleLog,
  forceDeleteAllLogs,
  forceDeleteModuleLogs,
  getSingleLogSetting,
  listLogRetentionAndCounts,
  type LogRetentionCatalogEntry,
} from "@/lib/log-cleanup.functions";
import { clearBusinessLogs, forceDeleteBusinessLogs } from "@/lib/business-logs.functions";
import { queryKeysForLiveSync } from "@/lib/live-sync";

const now = new Date("2026-11-25T15:00:00Z");

type QueryResult = { data?: unknown; error?: { message: string } | null; count?: number | null };

function q(result: QueryResult) {
  const payload = {
    data: result.data ?? null,
    error: result.error ?? null,
    count: result.count ?? null,
  };
  const chain: Record<string, unknown> = {};
  for (const m of [
    "select",
    "insert",
    "update",
    "upsert",
    "delete",
    "eq",
    "neq",
    "in",
    "is",
    "not",
    "or",
    "lt",
    "gt",
    "gte",
    "lte",
    "order",
    "limit",
    "range",
    "maybeSingle",
    "single",
  ]) {
    chain[m] = () => chain;
  }
  chain["then"] = (res: (v: unknown) => unknown) => Promise.resolve(payload).then(res);
  return chain;
}

function makeCaller(opts: {
  isMaster?: boolean;
  canManageBusiness?: boolean;
  rpcImpl?: (fn: string, args: Record<string, unknown>) => unknown;
} = {}) {
  return {
    userId: "00000000-0000-0000-0000-000000000001",
    supabase: {
      rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        if (opts.rpcImpl) {
          const custom = opts.rpcImpl(fn, args);
          if (custom !== undefined) return custom;
        }
        if (fn === "has_role" && args["_role"] === "admin") {
          return { data: Boolean(opts.isMaster), error: null };
        }
        if (fn === "can_manage_business") {
          return { data: Boolean(opts.canManageBusiness), error: null };
        }
        return { data: null, error: null };
      }),
    },
  };
}

describe("AI log cleanup", () => {
  it("protects successful requests from the current month", () => {
    expect(isProtectedAiLog({ ok: true, is_test: false, created_at: "2026-11-03T10:00:00Z" }, now)).toBe(true);
  });
  it("allows clearing successful requests from a closed month", () => {
    expect(isProtectedAiLog({ ok: true, is_test: false, created_at: "2026-10-31T23:59:00Z" }, now)).toBe(false);
  });
  it("allows clearing failed requests from this month", () => {
    expect(isProtectedAiLog({ ok: false, created_at: "2026-11-20T10:00:00Z" }, now)).toBe(false);
  });
  it("allows clearing test requests from this month", () => {
    expect(isProtectedAiLog({ ok: true, is_test: true, created_at: "2026-11-20T10:00:00Z" }, now)).toBe(false);
  });
  it("needs a reason", () => {
    expect(cleanupRequestError({ mode: "expired", reason: " " })).toBe("Give a short reason for the cleanup.");
  });
  it("needs rows for a selected cleanup", () => {
    expect(cleanupRequestError({ mode: "selected", ids: [], reason: "old tests" })).toBe("Select at least one log row.");
  });
  it("needs a valid date range for range cleanups", () => {
    expect(cleanupRequestError({ mode: "failed", from: "2026-11-10", to: "2026-11-01", reason: "noise" })).toBe("Choose a valid date range.");
    expect(cleanupRequestError({ mode: "failed", from: "2026-11-01", to: "2026-11-10", reason: "noise" })).toBeNull();
  });
  it("keeps retention between 7 and 3650 days", () => {
    expect(retentionDaysValid(6)).toBe(false);
    expect(retentionDaysValid(7)).toBe(true);
    expect(retentionDaysValid(3650)).toBe(true);
    expect(retentionDaysValid(3651)).toBe(false);
  });
});

describe("Force delete", () => {
  it("is not blocked by the recovery window", () => {
    expect(forceDeleteBlockReason({ legalHold: false, reason: "Owner asked", typed: "123456", expected: "123456" })).toBeNull();
  });
  it("is blocked by a legal hold", () => {
    expect(forceDeleteBlockReason({ legalHold: true, reason: "Owner asked", typed: "123456", expected: "123456" })).toMatch(/legal hold/);
  });
  it("needs the typed ID", () => {
    expect(forceDeleteBlockReason({ legalHold: false, reason: "Owner asked", typed: "12345", expected: "123456" })).toBe("Type 123456 to confirm.");
  });
});

describe("Log retention catalog & SQL key coverage", () => {
  it("includes every SQL log key in 38-advanced-log-retention-keys.sql plus all operational/AI live tables", () => {
    const sqlPath = path.resolve(process.cwd(), "infra/vps/postgres/38-advanced-log-retention-keys.sql");
    const sqlText = readFileSync(sqlPath, "utf8");
    const sqlKeys = [
      ...new Set(
        [...sqlText.matchAll(/(?:IF|ELSIF)\s+_log_key\s*=\s*'([a-z0-9_]+)'/g)].map((m) => m[1]!),
      ),
    ];

    expect(sqlKeys.length).toBe(36);
    expect(sqlKeys).toContain("geofence_events");
    expect(sqlKeys).toContain("loyalty_automation_executions");

    for (const key of sqlKeys) {
      expect(key in ALLOWED_LOG_TABLES, `missing ${key} in ALLOWED_LOG_TABLES`).toBe(true);
      expect(key in LOG_RETENTION_CATALOG, `missing ${key} in LOG_RETENTION_CATALOG`).toBe(true);
      expect(ALLOWED_LOG_KEYS).toContain(key);
    }

    const extraOperationalKeys = [
      "automation_runs",
      "ai_model_sync_runs",
      "ai_model_test_runs",
      "log_cleanup_runs",
      "ai_log_cleanup_runs",
      "attendance_qr_events",
    ] as const;

    for (const key of extraOperationalKeys) {
      expect(key in ALLOWED_LOG_TABLES).toBe(true);
      const entry = (LOG_RETENTION_CATALOG as Record<string, LogRetentionCatalogEntry>)[key];
      expect(entry).toBeDefined();
      expect(entry?.label.length).toBeGreaterThan(0);
      expect(entry?.module_group.length).toBeGreaterThan(0);
      expect(entry?.description.length).toBeGreaterThan(0);
      expect(entry?.retention_days).toBeGreaterThanOrEqual(1);
      expect(typeof entry?.auto_clear_enabled).toBe("boolean");
      expect(entry?.supportsForceDelete).toBe(true);
    }

    expect(ALLOWED_LOG_KEYS.length).toBe(42);
  });

  it("synthesizes fallback metadata cleanly when a DB row is absent", async () => {
    const built = buildFallbackLogSetting("geofence_events", 19);
    expect(built).toMatchObject({
      log_key: "geofence_events",
      label: "Geofence Evaluation Log",
      module_group: "Loyalty & Wallets",
      retention_days: 60,
      auto_clear_enabled: true,
      row_count: 19,
    });
    expect(buildFallbackLogSetting("nonexistent_table")).toBeNull();

    state.pgConfigured.mockReturnValue(false);
    state.adminFrom.mockImplementation((table: string) => {
      if (table === "log_retention_settings") return q({ data: null, error: null });
      if (table === "automation_runs") return q({ count: 14, error: null });
      if (table === "log_cleanup_runs") return q({ data: [], error: null });
      return q({ count: 3, error: null });
    });

    const single = await (
      getSingleLogSetting as unknown as (a: { data: unknown; context: unknown }) => Promise<ReturnType<typeof buildFallbackLogSetting>>
    )({
      data: { logKey: "automation_runs" },
      context: makeCaller({ isMaster: true }),
    });
    expect(single).not.toBeNull();
    expect(single?.log_key).toBe("automation_runs");
    expect(single?.row_count).toBe(14);
    expect(single?.label).toBe("Workflow Automation Runs");

    const hiddenForNonMaster = await (
      getSingleLogSetting as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>
    )({
      data: { logKey: "automation_runs" },
      context: makeCaller({ isMaster: false }),
    });
    expect(hiddenForNonMaster).toBeNull();

    const listRes = await (
      listLogRetentionAndCounts as unknown as (a: { context: unknown }) => Promise<{
        settings: Array<{ log_key: string; row_count: number }>;
      }>
    )({
      context: makeCaller({ isMaster: true }),
    });
    expect(listRes.settings.length).toBe(ALLOWED_LOG_KEYS.length);
    const geofenceRow = listRes.settings.find((r) => r.log_key === "geofence_events");
    expect(geofenceRow?.row_count).toBe(3);
  });

  it("clears newly added operational/AI log tables directly inside clearModuleLog with audit & cleanup run entries", async () => {
    state.pgConfigured.mockReturnValue(false);
    const inserts: Array<{ table: string; payload: unknown }> = [];
    state.adminFrom.mockImplementation((table: string) => ({
      ...q({ count: 7, data: null }),
      insert: (payload: unknown) => {
        inserts.push({ table, payload });
        return q({ data: null });
      },
    }));

    const res = await (
      clearModuleLog as unknown as (a: { data: unknown; context: unknown }) => Promise<{
        ok: boolean;
        log_key: string;
        deleted: number;
      }>
    )({
      data: { logKey: "ai_model_sync_runs", mode: "older_than", olderThanDays: 14, reason: "Trim old syncs" },
      context: makeCaller({ isMaster: true }),
    });

    expect(res).toEqual({ ok: true, log_key: "ai_model_sync_runs", deleted: 7, protected: 0 });
    expect(inserts.some((i) => i.table === "log_cleanup_runs")).toBe(true);
    expect(inserts.some((i) => i.table === "audit_logs")).toBe(true);
  });
});

describe("Master Admin force delete & business-scoped log cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.pgConfigured.mockReturnValue(false);
  });

  it("enforces Master Admin role, confirmPhrase, and reason in forceDeleteModuleLogs", async () => {
    await expect(
      (forceDeleteModuleLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { logKey: "email_logs", confirmPhrase: "FORCE DELETE", reason: "Emergency wipe" },
        context: makeCaller({ isMaster: false, canManageBusiness: true }),
      }),
    ).rejects.toThrow(/Only Master Admin/i);

    await expect(
      (forceDeleteModuleLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { logKey: "email_logs", confirmPhrase: "delete", reason: "Emergency wipe" },
        context: makeCaller({ isMaster: true }),
      }),
    ).rejects.toThrow(/FORCE DELETE/);

    await expect(
      (forceDeleteModuleLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { logKey: "email_logs", confirmPhrase: "FORCE DELETE", reason: "ab" },
        context: makeCaller({ isMaster: true }),
      }),
    ).rejects.toThrow(/at least 3 characters/i);
  });

  it("rolls up ai_call_logs and records summary audit row on audit_logs force delete", async () => {
    const ops: string[] = [];
    state.adminRpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      ops.push(`rpc:${fn}:${JSON.stringify(args)}`);
      return { data: 2, error: null };
    });
    state.adminFrom.mockImplementation((table: string) => {
      const chain = q(
        table === "ai_call_logs"
          ? { data: [{ id: 10 }, { id: 11 }], error: null }
          : { count: 4, error: null },
      );
      chain["delete"] = () => {
        ops.push(`delete:${table}`);
        return chain;
      };
      chain["insert"] = (row: unknown) => {
        ops.push(`insert:${table}:${JSON.stringify(row)}`);
        return chain;
      };
      return chain;
    });

    const aiRes = await (
      forceDeleteModuleLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{
        deleted: number;
        protected: number;
        logKey: string;
      }>
    )({
      data: { logKey: "ai_call_logs", confirmPhrase: " force delete ", reason: "Full AI reset" },
      context: makeCaller({ isMaster: true }),
    });
    expect(aiRes).toEqual({ deleted: 2, protected: 0, logKey: "ai_call_logs" });
    expect(ops[0]).toBe('rpc:ai_logs_rollup_and_delete:{"_ids":[10,11]}');
    expect(ops).toContain("delete:ai_request_history");

    ops.length = 0;
    const auditRes = await (
      forceDeleteModuleLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{
        deleted: number;
        protected: number;
        logKey: string;
      }>
    )({
      data: { logKey: "audit_logs", confirmPhrase: "FORCE DELETE", reason: "Compliance reset" },
      context: makeCaller({ isMaster: true }),
    });
    expect(auditRes).toEqual({ deleted: 4, protected: 0, logKey: "audit_logs" });
    const deleteIdx = ops.indexOf("delete:audit_logs");
    const insertIdx = ops.findIndex((o) => o.startsWith("insert:audit_logs:") && o.includes("audit_logs.force_deleted"));
    expect(deleteIdx).toBeGreaterThanOrEqual(0);
    expect(insertIdx).toBeGreaterThan(deleteIdx);
  });

  it("handles scope non_audit vs all (audit_logs last) in forceDeleteAllLogs", async () => {
    const order: string[] = [];
    state.adminRpc.mockResolvedValue({ data: 1, error: null });
    state.adminFrom.mockImplementation((table: string) => {
      const chain = q(table === "ai_call_logs" ? { data: [{ id: 1 }], error: null } : { count: 1, error: null });
      chain["delete"] = () => {
        order.push(table);
        return chain;
      };
      return chain;
    });

    const nonAudit = await (
      forceDeleteAllLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{
        results: Array<{ logKey: string; deleted: number; error?: string }>;
        totalDeleted: number;
      }>
    )({
      data: { scope: "non_audit", confirmPhrase: "FORCE DELETE", reason: "Stage reset" },
      context: makeCaller({ isMaster: true }),
    });
    expect(nonAudit.results.some((r) => r.logKey === "audit_logs")).toBe(false);
    expect(nonAudit.results.length).toBe(ALLOWED_LOG_KEYS.length - 1);

    const allScope = await (
      forceDeleteAllLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{
        results: Array<{ logKey: string; deleted: number; error?: string }>;
        totalDeleted: number;
      }>
    )({
      data: { scope: "all", confirmPhrase: "FORCE DELETE", reason: "Full reset" },
      context: makeCaller({ isMaster: true }),
    });
    expect(allScope.results.at(-1)?.logKey).toBe("audit_logs");
    expect(allScope.results.length).toBe(ALLOWED_LOG_KEYS.length);
  });

  it("enforces permissions, business scoping, validation, and AI rollup in clearBusinessLogs & forceDeleteBusinessLogs", async () => {
    const inserts: Array<{ table: string; row: unknown }> = [];
    state.adminRpc.mockResolvedValue({ data: 3, error: null });
    state.adminFrom.mockImplementation((table: string) => {
      const chain = q(
        table === "ai_call_logs" ? { data: [{ id: 5 }, { id: 6 }, { id: 7 }], error: null } : { count: 5, error: null },
      );
      chain["insert"] = (row: unknown) => {
        inserts.push({ table, row });
        return chain;
      };
      return chain;
    });

    // Rejects caller who is neither manager nor master admin
    await expect(
      (clearBusinessLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: { businessId: "BIZ1234567", logType: "automation_runs", mode: "all" },
        context: makeCaller({ isMaster: false, canManageBusiness: false }),
      }),
    ).rejects.toThrow(/permission/i);

    // Allows business manager to clear business logs & logs audit entry
    const bizRes = await (
      clearBusinessLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{ deleted: number }>
    )({
      data: { businessId: "BIZ1234567", logType: "webhook_deliveries", mode: "failed_only" },
      context: makeCaller({ isMaster: false, canManageBusiness: true }),
    });
    expect(bizRes.deleted).toBe(5);
    expect(inserts.some((i) => i.table === "audit_logs" && JSON.stringify(i.row).includes("business_log.cleared"))).toBe(true);

    // Rejects business manager from forceDeleteBusinessLogs (strictly Master Admin only)
    await expect(
      (forceDeleteBusinessLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: {
          businessId: "BIZ1234567",
          logType: "audit_logs",
          confirmPhrase: "FORCE DELETE",
          reason: "Manager cannot force delete",
        },
        context: makeCaller({ isMaster: false, canManageBusiness: true }),
      }),
    ).rejects.toThrow(/Only Master Admin/i);

    // Validates confirmPhrase & reason on forceDeleteBusinessLogs
    await expect(
      (forceDeleteBusinessLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: {
          businessId: "BIZ1234567",
          logType: "audit_logs",
          confirmPhrase: "nope",
          reason: "Valid reason",
        },
        context: makeCaller({ isMaster: true }),
      }),
    ).rejects.toThrow(/FORCE DELETE/);

    await expect(
      (forceDeleteBusinessLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>)({
        data: {
          businessId: "BIZ1234567",
          logType: "audit_logs",
          confirmPhrase: "FORCE DELETE",
          reason: "no",
        },
        context: makeCaller({ isMaster: true }),
      }),
    ).rejects.toThrow(/at least 3 characters/i);

    // Rolls up business ai_call_logs first and records cleanup + audit trail
    const forceAi = await (
      forceDeleteBusinessLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{ deleted: number }>
    )({
      data: {
        businessId: "BIZ1234567",
        logType: "ai_call_logs",
        confirmPhrase: "FORCE DELETE",
        reason: "Tenant wipe",
      },
      context: makeCaller({ isMaster: true }),
    });
    expect(forceAi.deleted).toBe(3);
    expect(state.adminRpc).toHaveBeenCalledWith("ai_logs_rollup_and_delete", { _ids: [5, 6, 7] });
  });

  it("executes inside sql.begin with SET LOCAL app.master_log_clear = 'on' when pgConfigured() is true", async () => {
    state.pgConfigured.mockReturnValue(true);
    const sqlStatements: string[] = [];

    const makeTx = () => {
      const fn = (strings: TemplateStringsArray, ...values: unknown[]) => {
        const text = strings.join("?");
        sqlStatements.push(`${text}::${JSON.stringify(values)}`);
        if (text.includes("FROM public.ai_call_logs")) {
          return Promise.resolve([{ id: 42 }]);
        }
        if (text.includes("ai_logs_rollup_and_delete")) {
          return Promise.resolve([{ deleted: 1 }]);
        }
        if (text.includes("WITH d AS")) {
          return Promise.resolve([{ n: 4 }]);
        }
        return Promise.resolve([]);
      };
      fn.unsafe = (query: string) => {
        sqlStatements.push(`UNSAFE:${query}`);
        return Promise.resolve([{ n: 6 }]);
      };
      return fn;
    };

    const sqlRoot = makeTx() as ReturnType<typeof makeTx> & {
      begin: (cb: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) => Promise<unknown>;
    };
    sqlRoot.begin = async (cb) => cb(makeTx());
    state.getPg.mockReturnValue(sqlRoot);

    const forceRes = await (
      forceDeleteModuleLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{
        deleted: number;
        protected: number;
        logKey: string;
      }>
    )({
      data: { logKey: "bulk_qr_events", confirmPhrase: "FORCE DELETE", reason: "VPS wipe" },
      context: makeCaller({ isMaster: true }),
    });
    expect(forceRes).toEqual({ deleted: 6, protected: 0, logKey: "bulk_qr_events" });
    expect(sqlStatements.some((s) => s.includes("SET LOCAL app.master_log_clear = 'on'"))).toBe(true);
    expect(sqlStatements.some((s) => s.includes('UNSAFE:WITH d AS (DELETE FROM public."bulk_qr_events"'))).toBe(true);

    sqlStatements.length = 0;
    const bizClearRes = await (
      clearBusinessLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{ deleted: number }>
    )({
      data: { businessId: "BIZ1234567", logType: "automation_runs", mode: "older_than", olderThanDays: 7 },
      context: makeCaller({ canManageBusiness: true }),
    });
    expect(bizClearRes.deleted).toBe(4);
    expect(sqlStatements.some((s) => s.includes("DELETE FROM public.automation_runs WHERE business_id ="))).toBe(true);
    expect(sqlStatements.some((s) => s.includes("'business_log.cleared'"))).toBe(true);

    sqlStatements.length = 0;
    const bizForceRes = await (
      forceDeleteBusinessLogs as unknown as (a: { data: unknown; context: unknown }) => Promise<{ deleted: number }>
    )({
      data: {
        businessId: "BIZ1234567",
        logType: "ai_call_logs",
        confirmPhrase: "FORCE DELETE",
        reason: "VPS tenant AI wipe",
      },
      context: makeCaller({ isMaster: true }),
    });
    expect(bizForceRes.deleted).toBe(1);
    expect(sqlStatements.some((s) => s.includes("SET LOCAL app.master_log_clear = 'on'"))).toBe(true);
    expect(sqlStatements.some((s) => s.includes("ai_logs_rollup_and_delete"))).toBe(true);
    expect(sqlStatements.some((s) => s.includes("DELETE FROM public.ai_request_history WHERE business_id ="))).toBe(true);
  });
});

describe("LiveSync logs domain", () => {
  it("maps 'logs' to all platform and business-scoped log/health/audit prefixes", () => {
    const platformOnly = queryKeysForLiveSync(["logs"], null, null);
    expect(platformOnly).toEqual([
      ["log-retention-center"],
      ["log-retention-single"],
      ["audit-logs"],
      ["ai-log-mgmt"],
      ["ai-log-info"],
      ["ai-request-logs"],
      ["ai-usage-summary"],
      ["ai-overview"],
      ["ai-diagnostics"],
      ["background-jobs"],
      ["ad-tracking-admin"],
      ["email-domain-admin"],
      ["api-tower"],
      ["bulk-qr"],
      ["admin-notifications"],
      ["sc"],
      ["url-redirects"],
    ]);

    const withBiz = queryKeysForLiveSync(["logs"], "BIZ999", "USR999");
    expect(withBiz).toContainEqual(["activity", "BIZ999"]);
    expect(withBiz).toContainEqual(["automations", "BIZ999"]);
    expect(withBiz).toContainEqual(["webhook-deliveries", "BIZ999"]);
    expect(withBiz).toContainEqual(["business-ai", "BIZ999"]);
    expect(withBiz).toContainEqual(["smart-nfc-attendance", "BIZ999"]);
    expect(withBiz).toContainEqual(["growth", "BIZ999"]);
    expect(withBiz).toContainEqual(["redirects", "BIZ999"]);
    expect(withBiz.length).toBe(24);
  });
});
