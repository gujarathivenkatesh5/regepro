import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Network } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ops/common";
import { supabase } from "@/integrations/supabase/client";

/** Business owner: approve, decline or remove agencies/enterprises that asked to manage this business. */
export function OrgLinksCard({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { data = [], error, refetch } = useQuery({
    queryKey: ["org-links", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("business_org_links", { _business_id: businessId });
      if (error) throw error;
      return data ?? [];
    },
  });
  if (error) {
    return (
      <section role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4 text-sm">
        <span>{error instanceof Error ? error.message : "Could not load linked agencies and enterprises."}</span>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
      </section>
    );
  }
  if (!data.length) return null;
  const act = async (p: PromiseLike<{ error: { message: string } | null }>, ok: string) => { const { error } = await p; if (error) toast.error(error.message); else { toast.success(ok); await qc.invalidateQueries({ queryKey: ["org-links", businessId] }); } };
  return (
    <section className="glass rounded-2xl p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Network className="size-5 text-primary" /> Agencies & enterprises with access</h2>
      <p className="text-sm text-muted-foreground">Nobody outside your business can see or change anything until you approve. You can remove access any time.</p>
      <ul className="mt-3 grid gap-2 text-sm">{data.map((o) => (
        <li key={o.group_id} className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <span className="font-medium">{o.name}</span><span className="font-mono text-xs text-muted-foreground">{o.public_id}</span><span className="text-xs capitalize text-muted-foreground">{o.kind} · {o.access_level === "manage" ? "wants to manage" : "wants to view reports"}</span>
          <StatusBadge value={o.status === "active" ? "active" : o.status === "pending" ? "pending" : "inactive"} label={o.status} />
          <span className="flex flex-wrap gap-1 sm:ml-auto">
            {o.status === "pending" && <><Button size="sm" variant="hero" onClick={() => void act(supabase.rpc("org_decide_client", { _group_id: o.group_id, _business_id: businessId, _approve: true }), "Approved")}>Approve</Button>
              <Button size="sm" variant="ghost" onClick={() => void act(supabase.rpc("org_decide_client", { _group_id: o.group_id, _business_id: businessId, _approve: false }), "Declined")}>Decline</Button></>}
            {o.status === "active" && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm(`Remove ${o.name}'s access to this business?`)) void act(supabase.rpc("org_revoke_client", { _group_id: o.group_id, _business_id: businessId }), "Access removed"); }}>Remove access</Button>}
          </span>
        </li>))}</ul>
    </section>
  );
}
