import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { isContextualModuleAllowed, usesFoodDietaryCategory } from "@/lib/feature-registry";
import { resolveIndustryKeyForBusiness, resolveBlueprintKeysForBusiness } from "@/components/ops/common";
import { MODULE_CATALOG } from "@/lib/module-catalog";
import { canSeeModule, MODULES } from "@/components/ops/registry";
import {
  firstAllowedTabInHub,
  groupWorkTabs,
  MANAGE_HUB_GROUPS,
  OWNER_WORKSPACE_HUBS,
  resolveManageHubForTab,
  resolveOwnerHubDisplay,
  resolveOwnerSubTabDisplay,
  resolveWorkHubDisplay,
  resolveWorkHubForView,
  searchManageHubSubTabs,
  type WorkspaceDisplayContext,
  WORK_WORKSPACE_HUBS,
} from "@/lib/workspace-hubs";

describe("consolidated workspace hubs", () => {
  it("keeps sidebar compact with <= 8 groups and <= 25 hubs", () => {
    expect(MANAGE_HUB_GROUPS.length).toBeLessThanOrEqual(8);
    expect(OWNER_WORKSPACE_HUBS.length).toBeLessThanOrEqual(25);
    expect(WORK_WORKSPACE_HUBS.length).toBeLessThanOrEqual(8);
  });

  it("maps every non-planned MODULE_CATALOG key into an owner hub without duplicates", () => {
    const seenHubIds = new Set<string>();
    const seen = new Map<string, string>();
    for (const hub of OWNER_WORKSPACE_HUBS) {
      expect(seenHubIds.has(hub.id), `Duplicate owner hub id '${hub.id}'`).toBe(false);
      seenHubIds.add(hub.id);
      for (const sub of hub.subTabs) {
        expect(
          seen.has(sub.id),
          `Duplicate subTab '${sub.id}' in '${hub.id}' and '${seen.get(sub.id)}'`,
        ).toBe(false);
        seen.set(sub.id, hub.id);
      }
      expect(seen.has(hub.id)).toBe(true);
    }

    const liveKeys = MODULE_CATALOG.filter((m) => m.status !== "planned").map((m) => m.key);
    const missing = liveKeys.filter((k) => !seen.has(k));
    expect(missing).toEqual([]);
  });

  it("maps every view in work.$staffId.tsx VIEWS and registry MODULES ids into work hubs without duplicates", () => {
    const workSrc = readFileSync("src/routes/_authenticated/work.$staffId.tsx", "utf8");
    const m = workSrc.match(/const VIEWS = \[([\s\S]*?)\] as const/);
    expect(m).toBeTruthy();
    const views = Array.from(m![1]!.matchAll(/"([^"]+)"/g), (x) => x[1]!);

    const regSrc = readFileSync("src/components/ops/registry.tsx", "utf8");
    const regMods = Array.from(regSrc.matchAll(/\bid:\s*"([^"]+)"/g), (x) => x[1]!);

    const seenHubIds = new Set<string>();
    const seenViews = new Map<string, string>();
    for (const hub of WORK_WORKSPACE_HUBS) {
      expect(seenHubIds.has(hub.id), `Duplicate work hub id '${hub.id}'`).toBe(false);
      seenHubIds.add(hub.id);
      for (const viewId of hub.viewIds) {
        expect(
          seenViews.has(viewId),
          `Duplicate work viewId '${viewId}' in '${hub.id}' and '${seenViews.get(viewId)}'`,
        ).toBe(false);
        seenViews.set(viewId, hub.id);
      }
    }

    for (const v of [...views, ...regMods]) {
      expect(seenViews.has(v), `Missing work view/module '${v}' in WORK_WORKSPACE_HUBS`).toBe(true);
    }
    const validWorkIds = new Set([...views, ...regMods]);
    for (const [viewId] of seenViews) {
      expect(validWorkIds.has(viewId), `Stale non-existent viewId '${viewId}' in WORK_WORKSPACE_HUBS`).toBe(true);
    }
    expect(resolveWorkHubForView("reports").id).toBe("crm");
  });

  it("resolves deep-linked tabs & loyalty shortcuts back to their parent workspace hub", () => {
    expect(resolveManageHubForTab("kds_bot").id).toBe("kds_kot");
    expect(resolveManageHubForTab("recipes_reports").id).toBe("kds_kot");
    expect(resolveManageHubForTab("pos_billing").id).toBe("pos_floor");
    expect(resolveManageHubForTab("loyalty#stamp-cards").id).toBe("loyalty");
    expect(resolveManageHubForTab("billing").id).toBe("access");

    expect(resolveWorkHubForView("kds_kot").id).toBe("ops");
    expect(resolveWorkHubForView("payroll").id).toBe("team");
  });

  it("falls back to first allowed sub-tab if hub anchor is hidden for an industry", () => {
    const posHub = resolveManageHubForTab("pos_floor");
    expect(
      firstAllowedTabInHub(posHub, (id) => id === "orders" || id === "menu"),
    ).toBe("orders");
  });

  it("finds sub-tab tools accurately via searchManageHubSubTabs", () => {
    const hits = searchManageHubSubTabs("58mm", () => true);
    expect(hits.some((h) => h.id === "recipes_reports")).toBe(true);

    const kotHits = searchManageHubSubTabs("kitchen", (id) => id !== "kds_bot");
    expect(kotHits.some((h) => h.id === "kds_kot")).toBe(true);
    expect(kotHits.some((h) => h.id === "kds_bot")).toBe(false);
  });

  it("groups visible work tabs into non-empty hubs while preserving unknown custom tabs", () => {
    const grouped = groupWorkTabs([
      { id: "me", label: "My Summary" },
      { id: "kds_kot", label: "Kitchen (KOT)" },
      { id: "reports", label: "Sales reports" },
      { id: "custom_extra", label: "Custom" },
    ]);
    expect(grouped.map((g) => g.id)).toEqual(["me", "crm", "ops", "other"]);
    expect(grouped.find((g) => g.id === "crm")?.items.map((i) => i.id)).toEqual(["reports"]);
  });

  it("prevents duplicate hub controls, duplicate headings, and duplicate error alerts across dashboards", () => {
    const workSrc = readFileSync("src/routes/_authenticated/work.$staffId.tsx", "utf8");
    expect(workSrc).toContain('m.id !== "calendars" && (m.id !== "reports" || !crm.reports)');
    expect(workSrc).toContain('current !== "calendars" &&');
    expect(workSrc).toContain('(current !== "reports" || !crm.reports)');

    const kdsSrc = readFileSync("src/components/ops/KitchenBarDisplayPanel.tsx", "utf8");
    expect(kdsSrc).toContain("useEffect(() => {");
    expect(kdsSrc).toContain("setKind(defaultKind);");
    expect(kdsSrc).toContain("hubManaged?: boolean");
    expect(kdsSrc).toContain("View all stations (KOT + BOT)");

    const floorSrc = readFileSync("src/components/ops/RestaurantFloorPosPanel.tsx", "utf8");
    expect(floorSrc).toContain("setTab(initialTab);");
    expect(floorSrc).toContain("hubManaged?: boolean");
    expect(floorSrc).toContain("Prep Stations &amp; Tax Config");

    const regSrc = readFileSync("src/components/ops/registry.tsx", "utf8");
    expect(regSrc).toContain("{ hubManaged: true }");

    const overviewSrc = readFileSync("src/components/manage/OverviewTab.tsx", "utf8");
    const alertMatches = overviewSrc.match(/role="alert"/g) ?? [];
    expect(alertMatches.length).toBe(1);

    const manageSrc = readFileSync("src/routes/_authenticated/manage.$businessId.tsx", "utf8");
    expect(manageSrc).toContain("<OrdersTab businessId={businessId} hideHeading />");
    expect(manageSrc).toContain("<RoomsTab businessId={businessId} hideHeading />");
    expect(manageSrc).toMatch(/<ShootsTab[\s\S]*?businessId=\{businessId\}[\s\S]*?hideHeading/);
    expect(manageSrc).toContain('hideHeading={current === "worldwide_hub"}');
  });

  it("never leaks Kitchen, Bar & Dispatch, KOT, or Verticals titles to non-food businesses", () => {
    const salonCtx = {
      businessType: "beauty_personal_care",
      industryCategory: "salon_spa",
      operatingStructures: ["appointments_slots", "walk_in_queue"],
    };
    // Searching "kit" on a salon must NEVER match "Kitchen, Bar & Dispatch" or dispatch_board.
    const salonHits = searchManageHubSubTabs(
      "kit",
      (id) => isContextualModuleAllowed(id, salonCtx),
      salonCtx,
    );
    expect(salonHits.some((h) => h.id === "dispatch_board")).toBe(false);
    expect(salonHits.some((h) => /kitchen|kot|bot|bar\b/i.test(`${h.hubLabel} ${h.label}`))).toBe(
      false,
    );

    // Every non-food business type must avoid food/kitchen/verticals jargon across owner & staff hubs.
    for (const bt of BUSINESS_TYPES) {
      const ctx: WorkspaceDisplayContext & { operatingStructures: string[] } = {
        businessType: bt.id,
        industryCategory: null,
        operatingStructures: [],
      };
      const isFood = usesFoodDietaryCategory({ businessType: bt.id });
      const workOpsLabel = resolveWorkHubDisplay("ops", ctx, [
        "appointments",
        "pos_billing",
        "orders",
        "menu",
        "industry_tools",
      ]);
      expect(workOpsLabel, bt.id).not.toMatch(/\bverticals\b/i);
      if (!isFood) {
        expect(workOpsLabel, bt.id).not.toMatch(/\bkitchen\b|\bkot\b|\bbot\b/i);
      }
      for (const hub of OWNER_WORKSPACE_HUBS) {
        const activeSubIds = hub.subTabs
          .filter((s) => isContextualModuleAllowed(s.id, ctx))
          .map((s) => s.id);
        if (activeSubIds.length === 0) continue;
        const resolved = resolveOwnerHubDisplay(hub.id, ctx, activeSubIds);
        expect(resolved.label, `${bt.id}:${hub.id}`).not.toMatch(/\bverticals\b/i);
        if (!isFood) {
          expect(resolved.label, `${bt.id}:${hub.id}`).not.toMatch(/\bkitchen\b|\bbar &\b/i);
        }
        const subLabels: string[] = [];
        for (const subId of activeSubIds) {
          const subDisp = resolveOwnerSubTabDisplay(subId, ctx);
          expect(subDisp.label, `${bt.id}:${subId}`).not.toMatch(/\bverticals\b/i);
          if (!isFood) {
            expect(subDisp.label, `${bt.id}:${subId}`).not.toMatch(/\bkitchen\b|\bkot\b|\bbot\b/i);
          }
          subLabels.push(subDisp.label.toLowerCase());
        }
        // Zero duplicate sub-tab labels inside any resolved hub.
        expect(new Set(subLabels).size, `${bt.id}:${hub.id} dup sub-tabs`).toBe(subLabels.length);
      }
    }

    // Staff work tabs must localize "ops" hub and hide Kitchen labels for Salon.
    const salonWorkHubs = groupWorkTabs(
      [
        { id: "me", label: "My check-in" },
        { id: "appointments", label: "Appointments" },
        { id: "pos_billing", label: "Counter POS" },
      ],
      salonCtx,
    );
    const opsHub = salonWorkHubs.find((g) => g.id === "ops");
    expect(opsHub?.label).toBe("Salon Desk & Bookings");
  });

  it("maps business types to category-specific IndustryToolsHub and blueprint defaults", () => {
    expect(resolveIndustryKeyForBusiness("beauty_personal_care", "salon_spa")).toBe("salon");
    expect(resolveIndustryKeyForBusiness("healthcare_wellness", null)).toBe("clinic");
    expect(resolveIndustryKeyForBusiness("automotive", null)).toBe("automobile");
    expect(resolveIndustryKeyForBusiness("education_coaching", null)).toBe("education");
    expect(resolveIndustryKeyForBusiness("jewelry_accessories", null)).toBe("jewellery");
    expect(resolveIndustryKeyForBusiness("business_professional_services", "sports_fitness_wellness")).toBe("gym");

    expect(resolveBlueprintKeysForBusiness("beauty_personal_care", null)).toEqual(["salon"]);
    expect(resolveBlueprintKeysForBusiness("healthcare_wellness", null)).toEqual(["clinic"]);
    expect(resolveBlueprintKeysForBusiness("food_beverage", null)).toEqual(["restaurant"]);
    expect(resolveBlueprintKeysForBusiness("photography_videography", null)).toEqual(["photography"]);
    expect(resolveBlueprintKeysForBusiness("custom", null)).not.toEqual(["photography"]);

    // Every one of all 28 business types has a specialized Operations hub label (zero fallbacks)
    for (const bt of BUSINESS_TYPES) {
      const disp = resolveOwnerSubTabDisplay("industry_tools", { businessType: bt.id });
      expect(disp.label, bt.id).not.toBe("Business Hub");
      const hubDisp = resolveOwnerHubDisplay("industry_tools", { businessType: bt.id }, ["industry_tools"]);
      expect(hubDisp.label.length, bt.id).toBeGreaterThan(4);
    }
  });

  it("gates manager-only and domain-restricted modules cleanly instead of exposing them to everyone", () => {
    const basicStaff = { all: false, perms: ["staff.view"] };
    const shootCoord = {
      all: false,
      perms: ["shoots.manage", "projects.view", "projects.manage", "bookings.view", "crm.view"],
    };
    const marketer = { all: false, perms: ["marketing.manage"] };
    const cashier = { all: false, perms: ["pos.operate", "orders.manage", "finance.view"] };
    const owner = { all: true, perms: [] };

    const byId = new Map(MODULES.map((m) => [m.id, m]));
    for (const restrictedId of [
      "industry_setup",
      "industry_tools",
      "universal_workspace",
      "worldwide_hub",
      "customisation_engine",
      "growth_brand_hub",
    ]) {
      const mod = byId.get(restrictedId);
      expect(mod, restrictedId).toBeDefined();
      expect(canSeeModule(mod!, owner), `owner:${restrictedId}`).toBe(true);
      expect(canSeeModule(mod!, basicStaff), `basicStaff:${restrictedId}`).toBe(false);
    }

    expect(canSeeModule(byId.get("industry_setup")!, shootCoord)).toBe(false);
    expect(canSeeModule(byId.get("industry_tools")!, shootCoord)).toBe(true);
    expect(canSeeModule(byId.get("universal_workspace")!, shootCoord)).toBe(true);
    expect(canSeeModule(byId.get("customisation_engine")!, shootCoord)).toBe(true);
    expect(canSeeModule(byId.get("worldwide_hub")!, shootCoord)).toBe(true);
    expect(canSeeModule(byId.get("growth_brand_hub")!, marketer)).toBe(true);
    expect(canSeeModule(byId.get("industry_tools")!, cashier)).toBe(true);
    expect(canSeeModule(byId.get("worldwide_hub")!, cashier)).toBe(true);
  });
});
