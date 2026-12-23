/** Where the logo sends a signed-in person: their own dashboard, never the public website. */
export type DashboardHome =
  | { to: "/admin" }
  | { to: "/organizations" }
  | { to: "/organizations/$orgId"; params: { orgId: string } }
  | { to: "/dashboard" };

export type HomeOrg = { id: string; kind: string; status?: string | null };

const TEAM_KINDS = new Set(["agency", "enterprise"]);

/** Master Admin or delegated platform admin → admin; agency/enterprise member → that organisation (or the list when several); everyone else → business dashboard. */
export function dashboardHome(input: { master: boolean; hasAdminAccess?: boolean; orgs: HomeOrg[] }): DashboardHome {
  if (input.master || input.hasAdminAccess) return { to: "/admin" };
  const teams = input.orgs.filter((o) => TEAM_KINDS.has(o.kind) && o.status !== "archived");
  if (teams.length === 1) return { to: "/organizations/$orgId", params: { orgId: teams[0]!.id } };
  if (teams.length > 1) return { to: "/organizations" };
  return { to: "/dashboard" };
}
