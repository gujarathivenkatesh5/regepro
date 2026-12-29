import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("database CHECK constraint compatibility", () => {
  it("uses valid customer_orders.source values ('online' | 'manual') in POS orders", () => {
    const ops = read("src/lib/ops-suite.functions.ts");
    const sources = [...ops.matchAll(/\.from<[^>]+>\("customer_orders"\)[\s\S]{0,900}?source:\s*"([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(sources.length).toBeGreaterThan(0);
    for (const src of sources) {
      expect(["online", "manual"]).toContain(src);
    }
  });

  it("uses valid loyalty_automation_executions.status values in scheduler", () => {
    const sched = read("src/lib/loyalty-scheduler.server.ts");
    const allowed = new Set(["executed", "skipped_consent", "skipped_cap", "failed"]);
    const matches = [
      ...sched.matchAll(/\.from\("loyalty_automation_executions"\)\s*\.insert\(\{[\s\S]{0,300}?status:\s*"([^"]+)"/g),
    ];
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches) {
      expect(allowed.has(m[1]!)).toBe(true);
    }
  });

  it("uses valid admin_action_audit.module values ('smart' | 'bulk' | 'admin') in modules admin", () => {
    const mod = read("src/lib/modules-admin.functions.ts");
    const allowed = new Set(["smart", "bulk", "admin"]);
    const matches = [
      ...mod.matchAll(/\.from\("admin_action_audit"\)\s*\.insert\(\{[\s\S]{0,300}?module:\s*"([^"]+)"/g),
    ];
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches) {
      expect(allowed.has(m[1]!)).toBe(true);
    }
  });

  it("uses valid integration_credentials.status values ('untested' | 'ok' | 'failed' | 'revoked') in owner Google", () => {
    const og = read("src/lib/social/owner-google.server.ts");
    const allowed = new Set(["untested", "ok", "failed", "revoked"]);
    const updates = [
      ...og.matchAll(/\.from\('integration_credentials'\)\.update\(\{[\s\S]{0,200}?status:\s*'([^']+)'/g),
    ];
    expect(updates.length).toBeGreaterThan(0);
    for (const m of updates) {
      expect(allowed.has(m[1]!)).toBe(true);
    }
    expect(og).not.toContain(".neq('status', 'error')");
  });

  it("loads public order/stay businessCard with supabaseAdmin because anon lacks country/deleted_at grants", () => {
    const pubOps = read("src/lib/operations-public.functions.ts");
    const fnMatch = pubOps.match(/async function businessCard[\s\S]*?\n\}/);
    expect(fnMatch).not.toBeNull();
    expect(fnMatch![0]).toContain("supabaseAdmin");
    expect(fnMatch![0]).not.toContain("createPublicClient");
  });

  it("exposes full edit and delete server functions for floors, tables, stations, reservations, and waitlist", () => {
    const ops = read("src/lib/ops-suite.functions.ts");
    for (const sym of [
      "export const saveFloor",
      "export const deleteFloor",
      "export const saveDiningTable",
      "export const deleteDiningTable",
      "export const saveKitchenStation",
      "export const deleteKitchenStation",
      "export const deleteReservation",
      "export const deleteWaitlistEntry",
      "export const deleteRecipe",
      "export const saveHardwarePrinter",
      "export const deleteHardwarePrinter",
      "export const saveIndustryRecord",
      "export const deleteIndustryRecord",
    ]) {
      expect(ops).toContain(sym);
    }

    const univ = read("src/lib/universal-ops.functions.ts");
    for (const sym of [
      "export const saveBusinessAsset",
      "export const deleteBusinessAsset",
      "export const saveAssetKit",
      "export const deleteAssetKit",
      "export const deleteAssetAllocation",
      "export const deleteMaintenanceLog",
      "export const saveBusinessDocument",
      "export const deleteBusinessDocument",
    ]) {
      expect(univ).toContain(sym);
    }

    const wos = read("src/lib/worldwide-os.functions.ts");
    for (const sym of [
      "export const updateInboxConversation",
      "export const deleteInboxConversation",
      "export const updatePortalDocument",
      "export const deletePortalDocument",
      "export const updateRecurringPlan",
      "export const deleteRecurringPlan",
    ]) {
      expect(wos).toContain(sym);
    }
  });
});
