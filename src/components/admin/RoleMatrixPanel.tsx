import { useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getRoleInventoryMatrix } from "@/lib/promotion.functions";

export function RoleMatrixPanel() {
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["admin-role-inventory-matrix"],
    queryFn: () => getRoleInventoryMatrix(),
  });

  const staticLayers = [
    { layer: "Platform", name: "Main Admin", key: "master", scope: "All platform & tenants", dashboard: "/admin (all tabs)", promo: "Full control", assigned: data?.mainAdmins ?? 0, active: true },
    ...(data?.platformRoles ?? []).map((r) => ({
      layer: "Platform Admin",
      name: r.name,
      key: r.key,
      scope: "Platform (delegated)",
      dashboard: "/admin (permission-gated)",
      promo: (r.permissions ?? []).filter((p: string) => p.startsWith("promotions.") || p === "growth.manage" || p === "payments.manage").join(", ") || "None",
      assigned: r.assignedCount,
      active: r.active,
    })),
    { layer: "Business Membership", name: "Business Owner", key: "business.owner", scope: "Assigned businesses", dashboard: "/dashboard, /manage/:id", promo: "Own business (when enabled)", assigned: data?.bizMemberCounts.owner ?? 0, active: true },
    { layer: "Business Membership", name: "Business Manager", key: "business.manager", scope: "Assigned businesses", dashboard: "/dashboard, /manage/:id", promo: "Own business (when enabled)", assigned: data?.bizMemberCounts.manager ?? 0, active: true },
    { layer: "Business Staff RBAC", name: "Staff & Custom Roles (9 presets + custom)", key: "business_roles.*", scope: "Business or Branch", dashboard: "/work", promo: "Granular promotions.* + loyalty.manage", assigned: data?.staffRolesCount ?? 0, active: true },
    { layer: "Organization", name: "Org Owner / Admin / Manager / Staff", key: "org.*", scope: "Organization & linked businesses", dashboard: "/organizations/$orgId", promo: "Scoped to managed businesses", assigned: Object.values(data?.orgCounts ?? {}).reduce((a, b) => a + b, 0), active: true },
    { layer: "Growth", name: "Affiliate Partner", key: "affiliate", scope: "Own referral codes & commissions", dashboard: "Affiliate portal", promo: "Referral codes only", assigned: data?.affiliatesCount ?? 0, active: true },
    { layer: "Customer", name: "Customer / Visitor", key: "customer", scope: "Public offers & own claims", dashboard: "/offer/:code, /r/:id, /book/:id", promo: "Browse & claim public offers", assigned: data?.customersCount ?? 0, active: true },
  ];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">Complete Project Role & Promotion Access Matrix</CardTitle>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {error ? (
          <div
            role="alert"
            className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
          >
            <span>{error instanceof Error ? error.message : "Could not load role inventory."}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" /> Loading role inventory…
          </p>
        ) : (
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-3">Layer</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Scope</th>
                  <th className="py-2 pr-3">Dashboard</th>
                  <th className="py-2 pr-3">Voucher & Coupon Access</th>
                  <th className="py-2 pr-3">Count</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {staticLayers.map((r) => (
                  <tr key={`${r.layer}-${r.key}`} className="border-b">
                    <td className="py-2 pr-3 text-xs text-muted-foreground">{r.layer}</td>
                    <td className="py-2 pr-3 font-medium">{r.name}<div className="text-xs font-mono text-muted-foreground">{r.key}</div></td>
                    <td className="py-2 pr-3">{r.scope}</td>
                    <td className="py-2 pr-3 text-xs">{r.dashboard}</td>
                    <td className="py-2 pr-3 text-xs">{r.promo}</td>
                    <td className="py-2 pr-3 font-medium">{r.assigned}</td>
                    <td className="py-2">{r.active ? "Active" : "Inactive"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}