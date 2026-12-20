import { describe, expect, it } from "vitest";
import { buildManageNav, MORE_TOOLS_GROUP, splitNavId } from "@/lib/manage-nav";

const groups = [
  {
    group: "Customers",
    items: [
      { id: "customers", label: "Customers" },
      { id: "loyalty", label: "Loyalty" },
      { id: "shop", label: "Shop" },
    ],
  },
  { group: "Finance", items: [{ id: "payroll", label: "Payroll" }] },
];
describe("business menu", () => {
  it("moves tools left out of the menu into More tools instead of hiding them", () => {
    const nav = buildManageNav(groups, {
      allowed: () => true,
      inMenu: (id) => id !== "shop",
      current: "overview",
    });
    expect(nav.at(-1)).toEqual({ group: MORE_TOOLS_GROUP, items: [{ id: "shop", label: "Shop" }] });
  });
  it("never lists sections the person is not allowed to open", () => {
    const nav = buildManageNav(groups, {
      allowed: (id) => id !== "payroll",
      inMenu: () => true,
      current: "overview",
    });
    expect(nav.flatMap((g) => g.items.map((i) => i.id))).not.toContain("payroll");
  });
  it("adds loyalty card-type shortcuts under Loyalty", () => {
    const ids = buildManageNav(groups, {
      allowed: () => true,
      inMenu: () => true,
      current: "overview",
    })[0]!.items.map((i) => i.id);
    expect(ids).toContain("loyalty#stamp-cards");
    expect(splitNavId("loyalty#stamp-cards")).toEqual({ tab: "loyalty", anchor: "stamp-cards" });
  });
  it("completely hides items flagged by keepHidden instead of moving them to More tools", () => {
    const nav = buildManageNav(groups, {
      allowed: () => true,
      inMenu: (id) => id !== "shop" && id !== "payroll",
      keepHidden: (id) => id === "payroll",
      current: "overview",
    });
    expect(nav.at(-1)).toEqual({ group: MORE_TOOLS_GROUP, items: [{ id: "shop", label: "Shop" }] });
    expect(nav.flatMap((g) => g.items.map((i) => i.id))).not.toContain("payroll");
  });
});
