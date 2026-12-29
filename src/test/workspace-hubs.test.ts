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
    const seen = new Map<string, string>();
    for (const hub of OWNER_WORKSPACE_HUBS) {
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

  it("maps every view in work.$staffId.tsx VIEWS and registry MODULES ids into work hubs", () => {
    const workSrc = readFileSync("src/routes/_authenticated/work.$staffId.tsx", "utf8");
    const m = workSrc.match(/const VIEWS = \[([\s\S]*?)\] as const/);
    expect(m).toBeTruthy();
    const views = Array.from(m![1]!.matchAll(/"([^"]+)"/g), (x) => x[1]!);

    const regSrc = readFileSync("src/components/ops/registry.tsx", "utf8");
    const regMods = Array.from(regSrc.matchAll(/\bid:\s*"([^"]+)"/g), (x) => x[1]!);

    const mapped = new Set(WORK_WORKSPACE_HUBS.flatMap((h) => h.viewIds));
    for (const v of [...views, ...regMods]) {
      expect(mapped.has(v), `Missing work view/module '${v}' in WORK_WORKSPACE_HUBS`).toBe(true);
    }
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
      { id: "custom_extra", label: "Custom" },
    ]);
    expect(grouped.map((g) => g.id)).toEqual(["me", "ops", "other"]);
  });
});
