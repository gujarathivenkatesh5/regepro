import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { queryKeysForScope } from "@/lib/config-sync";
import { isModuleAllowedForIndustry } from "@/lib/industry-capabilities";
import { evaluateFeatureApplicability } from "@/lib/feature-registry";

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("platform audit regressions — synchronization & applicability", () => {
  it("propagates all bidirectional dependent query keys in config-sync", () => {
    const keys = (scope: Parameters<typeof queryKeysForScope>[1]) =>
      queryKeysForScope("BIZ1", scope).map((k) => JSON.stringify(k));

    expect(keys("locations")).toContain(JSON.stringify(["review-platforms", "BIZ1"]));
    expect(keys("platforms")).toContain(JSON.stringify(["locations", "BIZ1"]));
    expect(keys("services")).toContain(JSON.stringify(["checklist", "BIZ1"]));

    const setup = keys("setup");
    for (const expected of [
      ["checklist", "BIZ1"],
      ["review-platforms", "BIZ1"],
      ["mod-cats", "BIZ1"],
      ["review-destination-business", "BIZ1"],
      ["public-review-config", "BIZ1"],
    ]) {
      expect(setup).toContain(JSON.stringify(expected));
    }

    const all = keys("all");
    expect(all).toContain(JSON.stringify(["reply-settings", "BIZ1"]));
    expect(all).toContain(JSON.stringify(["review-destination-business", "BIZ1"]));
  });

  it("allows cross-industry commerce/dispatch while keeping dine-in modules food-only", () => {
    expect(isModuleAllowedForIndustry("orders", "retail_ecommerce")).toBe(true);
    expect(isModuleAllowedForIndustry("dispatch_board", "rentals_leasing")).toBe(true);
    expect(isModuleAllowedForIndustry("orders", "food_beverage")).toBe(true);

    for (const foodOnly of ["kds_kot", "kds_bot", "pos_floor", "runner_pass", "reservations", "recipes_reports"]) {
      expect(isModuleAllowedForIndustry(foodOnly, "photography_videography"), foodOnly).toBe(false);
      expect(isModuleAllowedForIndustry(foodOnly, "healthcare_wellness"), foodOnly).toBe(false);
    }
  });

  it("does not report shoots as enabled for art_crafts_handmade_businesses", () => {
    const res = evaluateFeatureApplicability("shoots", {
      businessType: "fashion_lifestyle",
      industryCategory: "art_crafts_handmade_businesses",
    });
    expect(res.applicable).toBe(false);
  });

  it("wires live public-review-config freshness check into r.$businessId.tsx", () => {
    const r = read("src/routes/r.$businessId.tsx");
    expect(r).toContain("getPublicReviewConfig");
    expect(r).toContain("public-review-config");
    expect(r).toContain("configVersion");
  });

  it("gates work.$staffId.tsx modules with isModuleAllowedForIndustry", () => {
    const w = read("src/routes/_authenticated/work.$staffId.tsx");
    expect(w).toContain("getBusinessCapabilities");
    expect(w).toContain("isModuleAllowedForIndustry");
  });
});

describe("platform audit regressions — security, atomicity, fail-closed & pagination", () => {
  it("enforces admin requirement for null businessId in media.functions.ts", () => {
    const src = read("src/lib/media.functions.ts");
    expect(src).toMatch(/if\s*\(\s*!businessId\s*\)/);
    expect(src).toContain("isAdmin");
    expect(src).toContain("readAllPages");
  });

  it("uses a caller-JWT Supabase client in /api/media/$id.ts instead of supabaseAdmin RPC", () => {
    const src = read("src/routes/api/media/$id.ts");
    expect(src).not.toMatch(/supabaseAdmin\.rpc\(\s*["']can_manage_business["']/);
    expect(src).toContain("Authorization");
  });

  it("uses atomic balance CAS and frozen check in spinWheelDraw", () => {
    const src = read("src/lib/stamppass.functions.ts");
    expect(src).toMatch(/frozen/);
    expect(src).toMatch(/\.gte\(\s*["']visits_balance["']/);
    expect(src).toMatch(/\.eq\(\s*["']business_id["']/);
  });

  it("blocks inactive businesses in public-api.server.ts and stamppass-public.functions.ts", () => {
    expect(read("src/lib/public-api.server.ts")).toContain('"inactive"');
    expect(read("src/lib/stamppass-public.functions.ts")).toContain('"inactive"');
    expect(read("src/lib/loyalty-counter-qr.functions.ts")).toContain('"inactive"');
  });

  it("rate-limits public claim/display and presence audit endpoints", () => {
    expect(read("src/lib/loyalty-counter-qr.functions.ts")).toContain("bulk_qr_allow");
    expect(read("src/lib/audit-public.functions.ts")).toContain("bulk_qr_allow");
  });

  it("fails closed on weekly notification cap and paginates consents in loyalty-scheduler", () => {
    const src = read("src/lib/loyalty-scheduler.server.ts");
    expect(src).toMatch(/if\s*\(\s*res\.error\s*\)\s*\{[\s\S]{0,160}return false;/);
    expect(src).toContain("readAllPages");
  });

  it("does not silently swallow consent/visit errors in followups.functions.ts", () => {
    const src = read("src/lib/followups.functions.ts");
    expect(src).not.toMatch(/\.catch\(\s*\(\)\s*=>\s*\[\]\s+as\s+VisitRow\[\]\s*\)/);
    expect(src).not.toMatch(/\.catch\(\s*\(\)\s*=>\s*\[\]\s+as\s+ConsentRow\[\]\s*\)/);
  });

  it("uses exact counts in api-tower webhookStats and scopes dedup in background-job-runner", () => {
    expect(read("src/lib/api-tower.functions.ts")).toContain('count: "exact"');
    expect(read("src/lib/background-job-runner.server.ts")).toMatch(
      /review_response_history[\s\S]{0,220}business_id/,
    );
  });
});
