import { describe, expect, it } from "vitest";
import { dashboardHome } from "@/lib/dashboard-home";

describe("dashboardHome", () => {
  it("sends the Master Admin to the admin dashboard", () => {
    expect(dashboardHome({ master: true, orgs: [{ id: "o1", kind: "agency" }] })).toEqual({ to: "/admin" });
  });
  it("sends a delegated platform admin (Super Admin) to the admin dashboard", () => {
    expect(dashboardHome({ master: false, hasAdminAccess: true, orgs: [] })).toEqual({ to: "/admin" });
  });
  it("sends an agency member to their agency dashboard", () => {
    expect(dashboardHome({ master: false, orgs: [{ id: "o1", kind: "agency" }] })).toEqual({ to: "/organizations/$orgId", params: { orgId: "o1" } });
  });
  it("sends an enterprise member to their enterprise dashboard", () => {
    expect(dashboardHome({ master: false, orgs: [{ id: "e1", kind: "enterprise" }] })).toEqual({ to: "/organizations/$orgId", params: { orgId: "e1" } });
  });
  it("shows the organisation list when someone belongs to several", () => {
    expect(dashboardHome({ master: false, orgs: [{ id: "o1", kind: "agency" }, { id: "e1", kind: "enterprise" }] })).toEqual({ to: "/organizations" });
  });
  it("sends a business owner to the business dashboard, never the public site", () => {
    expect(dashboardHome({ master: false, orgs: [] })).toEqual({ to: "/dashboard" });
  });
});
