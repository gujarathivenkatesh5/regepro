import { describe, expect, it } from "vitest";
import { deleteAiKeySafely, deleteAiProviderSafely } from "@/lib/ai-provider-delete.server";
import type { UntypedDbClient } from "@/lib/untyped-db";

type Op = { table: string; op: string; payload?: unknown; filters: [string, string, unknown][] };

function makeDb(fixtures: Record<string, Record<string, unknown>[]>) {
  const ops: Op[] = [];
  const client = {
    from(table: string) {
      const state: Op = { table, op: "select", filters: [] };
      const rows = () =>
        (fixtures[table] ?? []).filter((row) =>
          state.filters.every(([kind, col, val]) =>
            kind === "eq" ? row[col] === val : Array.isArray(val) && val.includes(row[col]),
          ),
        );
      const q = {
        select() {
          state.op = "select";
          return q;
        },
        update(payload: unknown) {
          state.op = "update";
          state.payload = payload;
          return q;
        },
        delete() {
          state.op = "delete";
          return q;
        },
        eq(col: string, val: unknown) {
          state.filters.push(["eq", col, val]);
          return q;
        },
        in(col: string, val: unknown[]) {
          state.filters.push(["in", col, val]);
          return q;
        },
        order() {
          return q;
        },
        range(from: number, to: number) {
          ops.push({ ...state, filters: [...state.filters] });
          return Promise.resolve({ data: rows().slice(from, to + 1), error: null });
        },
        async maybeSingle() {
          ops.push({ ...state, filters: [...state.filters] });
          return { data: rows()[0] ?? null, error: null };
        },
        then<T>(resolve: (v: { data: unknown; error: null }) => T) {
          ops.push({ ...state, filters: [...state.filters] });
          return Promise.resolve({ data: state.op === "select" ? rows() : null, error: null }).then(resolve);
        },
      };
      return q;
    },
  };
  return { db: client as unknown as UntypedDbClient, ops };
}

describe("ai-provider-delete.server", () => {
  it("clears nullable refs and child batch/import/key/model rows before deleting provider", async () => {
    const { db, ops } = makeDb({
      ai_providers: [{ id: "p-1", name: "gemini", slug: "gemini", business_owned: false, business_id: null }],
      ai_provider_keys: [{ id: "k-1", provider_id: "p-1" }],
      ai_models: [{ id: "m-1", provider_id: "p-1" }],
    });
    const removed = await deleteAiProviderSafely(db, "p-1");
    expect(removed).toEqual({ id: "p-1", name: "gemini", slug: "gemini" });
    expect(ops.some((o) => o.table === "ai_request_history" && o.op === "update")).toBe(true);
    expect(ops.some((o) => o.table === "business_ai_branch_settings" && o.op === "select")).toBe(true);
    expect(ops.some((o) => o.table === "ai_key_batch_records" && o.op === "delete")).toBe(true);
    expect(ops.some((o) => o.table === "ai_key_import_jobs" && o.op === "delete")).toBe(true);
    expect(ops.some((o) => o.table === "ai_model_key_tests" && o.op === "delete")).toBe(true);
    expect(ops.at(-1)).toMatchObject({ table: "ai_providers", op: "delete" });
  });

  it("clears deleted provider pointers inside business branch routes JSON", async () => {
    const branchRows = [
      {
        business_id: "BIZ1",
        branch_id: "BR1",
        routes: {
          review: { provider_id: "p-1", model: "gemini-2.5-flash", backup_provider_id: null, backup_model: "", key_group: "fast" },
          crm: { provider_id: "p-other", model: "gpt-5", backup_provider_id: "p-1", backup_model: "gemini-2.5-flash", key_group: "" },
        },
      },
    ];
    const { db, ops } = makeDb({
      ai_providers: [{ id: "p-1", name: "gemini", slug: "gemini", business_owned: false, business_id: null }],
      business_ai_branch_settings: branchRows,
    });
    await deleteAiProviderSafely(db, "p-1");
    const branchUpd = ops.find((o) => o.table === "business_ai_branch_settings" && o.op === "update");
    expect(branchUpd?.payload).toEqual({
      routes: {
        review: { provider_id: null, model: "", backup_provider_id: null, backup_model: "", key_group: "fast" },
        crm: { provider_id: "p-other", model: "gpt-5", backup_provider_id: null, backup_model: "", key_group: "" },
      },
    });
  });

  it("refuses deleting a provider outside the caller business scope", async () => {
    const { db, ops } = makeDb({
      ai_providers: [{ id: "p-1", name: "gemini", slug: "gemini", business_owned: true, business_id: "BIZ-OTHER" }],
    });
    await expect(deleteAiProviderSafely(db, "p-1", "BIZ-MINE")).rejects.toThrow(/not|available/i);
    expect(ops.filter((o) => o.op !== "select")).toHaveLength(0);
  });

  it("verifies key ownership before clearing batch records or model tests", async () => {
    const { db, ops } = makeDb({
      ai_provider_keys: [{ id: "k-1", scope: "business", business_id: "BIZ-OTHER" }],
    });
    await expect(deleteAiKeySafely(db, "k-1", { kind: "business", businessId: "BIZ-MINE" })).rejects.toThrow(/not found/i);
    expect(ops.filter((o) => o.op !== "select")).toHaveLength(0);
  });
});
