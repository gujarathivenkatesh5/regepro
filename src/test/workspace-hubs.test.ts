import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MODULE_CATALOG } from "@/lib/module-catalog";
import {
  firstAllowedTabInHub,
  groupWorkTabs,
  MANAGE_HUB_GROUPS,
  OWNER_WORKSPACE_HUBS,
  resolveManageHubForTab,
  resolveWorkHubForView,
  searchManageHubSubTabs,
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
});
