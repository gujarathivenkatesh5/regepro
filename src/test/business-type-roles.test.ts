import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES, getBusinessType, getDefaultDepartments } from "@/lib/business-types";

describe("staff job suggestions per business type", () => {
  it("every business type offers a full list of jobs", () => {
    for (const t of BUSINESS_TYPES) expect(t.roles.length, t.id).toBeGreaterThanOrEqual(8);
  });
  it("includes the jobs owners asked for", () => {
    expect(getBusinessType("food_beverage").roles).toEqual(expect.arrayContaining(["Chef", "Waiter"]));
    expect(getBusinessType("photography_videography").roles).toEqual(expect.arrayContaining(["Editor"]));
  });
  it("no duplicate jobs within a type", () => {
    for (const t of BUSINESS_TYPES) expect(new Set(t.roles.map((r) => r.toLowerCase())).size, t.id).toBe(t.roles.length);
  });
  it("every business type has category-appropriate departments (no Kitchen for photography)", () => {
    for (const t of BUSINESS_TYPES) expect(t.departments.length, t.id).toBeGreaterThanOrEqual(5);
    const photoDepts = getDefaultDepartments("photography_videography");
    expect(photoDepts).toContain("Photography");
    expect(photoDepts).not.toContain("Kitchen");
    expect(photoDepts).not.toContain("Restaurant Service");
    expect(getDefaultDepartments("food_beverage")).toContain("Kitchen");
  });
});
