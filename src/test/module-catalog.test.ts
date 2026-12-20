import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MODULE_AREAS,
  MODULE_CATALOG,
  catalogueRow,
  isPlanFeatureKey,
  moduleWarnings,
  plansIncluding,
  sectionHidden,
} from "@/lib/module-catalog";
import { FEATURE_KEYS } from "@/lib/entitlements";

// Development-time check: a new dashboard section or Growth OS module can't silently stay outside Master Admin.
const read = (p: string) => readFileSync(resolve(process.cwd(), "src", p), "utf8");
const manageTabs = [
  ...(
    read("routes/_authenticated/manage.$businessId.tsx").match(
      /const TABS = \[([\s\S]*?)\] as const/,
    )?.[1] ?? ""
  ).matchAll(/"([a-z_]+)"/g),
].map((m) => m[1]!);
const moduleIds = [
  ...read("components/ops/registry.tsx").matchAll(/\{\s*id:\s*"([a-z_]+)",\s*label:/g),
].map((m) => m[1]!);
const keys = new Set(MODULE_CATALOG.map((e) => e.key));

describe("module registry", () => {
  it("finds the owner sections and modules it checks", () => {
    expect(manageTabs.length).toBeGreaterThan(30);
    expect(moduleIds.length).toBeGreaterThan(40);
  });
  it("registers every owner-dashboard section", () => {
    expect(manageTabs.filter((t) => !keys.has(t))).toEqual([]);
  });
  it("registers every Growth OS module", () => {
    expect(moduleIds.filter((t) => !keys.has(t))).toEqual([]);
  });
  it("has no duplicate or orphaned registrations", () => {
    expect(keys.size).toBe(MODULE_CATALOG.length);
    const built = new Set([...manageTabs, ...moduleIds]);
    expect(
      MODULE_CATALOG.filter((e) => e.status !== "planned" && !built.has(e.key)).map((e) => e.key),
    ).toEqual([]);
  });
  it("uses only real plan features, areas and valid database keys", () => {
    const feats = new Set<string>(FEATURE_KEYS.map((f) => f.key));
    for (const e of MODULE_CATALOG) {
      if (e.parent) expect(feats.has(e.parent)).toBe(true);
      expect(MODULE_AREAS).toContain(e.area);
      expect(e.key).toMatch(/^[a-z_]{2,50}$/);
      if (e.status !== "live") expect(e.missing, e.key).toBeTruthy();
    }
  });
  it("keeps sections that are themselves plan features plan-checked, and starts others available on every plan", () => {
    expect(
      catalogueRow(
        MODULE_CATALOG.find((e) => e.key === "crm")!,
        0,
      ),
    ).toMatchObject({ plan_gated: true, parent_feature: null });
    expect(
      catalogueRow(
        MODULE_CATALOG.find((e) => e.key === "appointments")!,
        0,
      ),
    ).toMatchObject({ plan_gated: false, parent_feature: "bookings" });
    expect(isPlanFeatureKey("finance")).toBe(true);
  });
});

describe("plans and warnings", () => {
  const plans = [
    { id: "pro", features: null },
    { id: "basic", features: ["reviews"] },
    { id: "qr", features: [] },
  ];
  it("lists plans that include a module through its plan feature", () => {
    expect(plansIncluding({ key: "appointments", parent: "bookings" }, plans)).toEqual(["pro"]);
    expect(plansIncluding({ key: "responses", parent: "reviews" }, plans)).toEqual([
      "pro",
      "basic",
    ]);
    expect(plansIncluding({ key: "projects", parent: null }, plans)).toEqual([]);
  });
  it("warns about modules plans can't control, plan-controlled modules no plan includes, and switched-off ones", () => {
    const projects = MODULE_CATALOG.find((e) => e.key === "projects")!;
    expect(
      moduleWarnings(projects, {
        inDatabase: true,
        planGated: false,
        switchOn: true,
        parentOn: true,
        activePlans: plans,
      }),
    ).toEqual(["no_plan_feature"]);
    const appt = MODULE_CATALOG.find((e) => e.key === "appointments")!;
    expect(
      moduleWarnings(appt, {
        inDatabase: true,
        planGated: true,
        switchOn: true,
        parentOn: true,
        activePlans: [{ id: "qr", features: [] }],
      }),
    ).toEqual(["on_no_plan"]);
    expect(
      moduleWarnings(appt, {
        inDatabase: false,
        planGated: false,
        switchOn: true,
        parentOn: false,
        activePlans: plans,
      }),
    ).toEqual(["not_in_database", "switched_off"]);
    expect(
      moduleWarnings(
        MODULE_CATALOG.find((e) => e.status === "planned")!,
        { inDatabase: false, planGated: false, switchOn: true, parentOn: true, activePlans: plans },
      ),
    ).toEqual(["planned"]);
  });
});

describe("owner menu", () => {
  it("hides a section only when the server says it is off, never a core section", () => {
    expect(sectionHidden("appointments", undefined)).toBe(false);
    expect(sectionHidden("appointments", { appointments: true })).toBe(false);
    expect(sectionHidden("appointments", { appointments: false })).toBe(true);
    expect(sectionHidden("billing", { billing: false })).toBe(false);
    expect(sectionHidden("plan", { plan: false })).toBe(false);
    expect(sectionHidden("me", { me: false })).toBe(false);
  });
});
