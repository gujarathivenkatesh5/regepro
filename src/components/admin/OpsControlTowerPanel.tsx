import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { SectionCard } from "@/components/manage/shared";
import { adminToggleGlobalOpsModule, getAdminOpsControlTower } from "@/lib/ops-suite.functions";

export function OpsControlTowerPanel() {
  const qc = useQueryClient();
  const loadFn = useServerFn(getAdminOpsControlTower);
  const toggleFn = useServerFn(adminToggleGlobalOpsModule);

  const q = useQuery({
    queryKey: ["admin-ops-control-tower"],
    queryFn: () => loadFn(),
  });

  if (q.isLoading) return <Loader2 className="my-8 size-6 animate-spin text-primary" />;
  if (q.error || !q.data) {
    return (
      <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm">
        <span>{q.error instanceof Error ? q.error.message : "Operations control tower could not be loaded."}</span>
        <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
      </div>
    );
  }
  const d = q.data;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Total Orders</p>
          <p className="text-2xl font-bold tabular-nums">{d.metrics.totalOrders}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Paid Volume</p>
          <p className="text-2xl font-bold tabular-nums">₹{d.metrics.paidVolume.toFixed(0)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">KOT Tickets</p>
          <p className="text-2xl font-bold tabular-nums">{d.metrics.kotCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">BOT Tickets</p>
          <p className="text-2xl font-bold tabular-nums">{d.metrics.botCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Printers</p>
          <p className="text-2xl font-bold tabular-nums">{d.metrics.printersConfigured}</p>
        </div>
      </div>

      <SectionCard
        title="Global Industry & Operations Modules"
        description="Enable or disable modules platform-wide. Changes preserve existing business data."
      >
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {d.modules.map((m) => (
            <div
              key={m.module_key}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs"
            >
              <div>
                <p className="font-semibold">{m.label}</p>
                <Badge variant="outline" className="mt-1 capitalize">
                  Min plan: {m.min_plan}
                </Badge>
              </div>
              <Switch
                checked={m.enabled_globally}
                onCheckedChange={(checked) =>
                  void toggleFn({ data: { moduleKey: m.module_key, enabled: checked } })
                    .then(() => {
                      toast.success(`${m.label} ${checked ? "enabled" : "disabled"}`);
                      return qc.invalidateQueries({ queryKey: ["admin-ops-control-tower"] });
                    })
                    .catch((e) =>
                      toast.error(e instanceof Error ? e.message : "Could not update module"),
                    )
                }
              />
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title="Recent Operations Audit Events"
        description="Immutable log of POS order creations, KOT/BOT transitions, table transfers, and payments."
      >
        <div className="divide-y divide-border text-xs">
          {d.recentEvents.length === 0 ? (
            <p className="py-4 text-muted-foreground">No operations events logged yet.</p>
          ) : (
            d.recentEvents.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    [{ev.business_id}]
                  </span>{" "}
                  <strong>{ev.event_type}</strong> — {ev.detail}
                </div>
                <span className="text-muted-foreground">
                  {new Date(ev.created_at).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}
