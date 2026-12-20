// Owner "Plan & usage": what's used and allowed for every limit, which features are included, and any admin override with its end date.
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { SectionCard } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { supabase } from "@/integrations/supabase/client";
import { FEATURE_KEYS, LIMIT_KEYS, meter } from "@/lib/entitlements";

type Ent = { plan_id: string; plan_name: string; is_custom: boolean; expires_at: string | null; expired: boolean; billing_interval: string;
  features: Record<string, boolean>; limits: Record<string, number | null>; usage: Record<string, number>;
  overrides: { kind: string; key: string; value: number | null; unlimited: boolean; enabled: boolean | null; expires_at: string | null; reason: string }[] };

export function useEntitlements(businessId: string) {
  return useQuery({ queryKey: ["entitlements", businessId], queryFn: async () => {
    const { data, error } = await supabase.rpc("business_entitlements", { _business_id: businessId });
    if (error) throw error;
    return data as unknown as Ent;
  } });
}

export function PlanUsageCard({ businessId }: { businessId: string }) {
  const { data, isLoading, error, refetch } = useEntitlements(businessId);
  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return <SectionCard title="Plan & usage"><p role="alert" className="text-sm text-destructive">Your plan and usage could not be loaded. No allowance can be confirmed.</p><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry plan usage</Button></SectionCard>;
  const tracked = LIMIT_KEYS.filter((l) => l.key in data.usage);
  return (
    <SectionCard title="Plan & usage" description={`${data.plan_name}${data.is_custom ? " (custom plan)" : ""}${data.expires_at ? ` · ends ${new Date(data.expires_at).toLocaleDateString("en-IN")}` : ""}. Limits are enforced by the server.`}>
      <div className="grid gap-3 sm:grid-cols-2">{tracked.map((l) => {
        const m = meter(data.usage[l.key] ?? 0, data.limits[l.key] ?? null);
        const o = data.overrides.find((x) => x.kind === "limit" && x.key === l.key);
        return (
          <div key={l.key} className="grid gap-1 text-sm">
            <div className="flex justify-between gap-2"><span>{l.label}</span><span className={m.full ? "text-destructive" : "text-muted-foreground"}>{m.label}</span></div>
            {m.limit !== null && <Progress value={m.percent} aria-label={`${l.label} used`} />}
            {m.limit !== null && <p className="text-xs text-muted-foreground">{m.left} remaining · {m.percent}% used{m.full ? " · Limit reached" : ""}</p>}
            {o && <p className="text-xs text-muted-foreground">Set by admin{o.expires_at ? ` until ${new Date(o.expires_at).toLocaleDateString("en-IN")}` : ""}</p>}
          </div>);
      })}</div>
      <div className="mt-4 flex flex-wrap gap-2">{FEATURE_KEYS.map((f) => (
        <StatusBadge key={f.key} value={data.features[f.key] ? "active" : "inactive"} label={`${f.label}${data.features[f.key] ? "" : " — not included"}`} />))}</div>
    </SectionCard>
  );
}
