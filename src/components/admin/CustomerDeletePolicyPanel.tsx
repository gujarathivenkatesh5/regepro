import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { DELETE_POLICIES, type DeletePolicy } from "@/lib/customer-delete-policy";

type Data = { default: DeletePolicy; allowed: DeletePolicy[]; can_manage: boolean };
const KEY = ["admin-customer-delete-policy"];

/** Master Admin: platform default and permitted customer-deletion rules for every business. */
export function CustomerDeletePolicyPanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: async () => {
    const { data, error } = await supabase.rpc("admin_customer_delete_policy");
    if (error) throw error;
    return data as unknown as Data;
  } });
  const [def, setDef] = useState<DeletePolicy>("RETAIN_LOYALTY_HISTORY");
  const [allowed, setAllowed] = useState<DeletePolicy[]>([]);
  useEffect(() => { if (q.data) { setDef(q.data.default); setAllowed(q.data.allowed); } }, [q.data]);
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("admin_save_customer_delete_policy", { _default: def, _allowed: allowed });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Customer deletion rules saved"); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: () => toast.error("Couldn't save. The default must be one of the allowed rules."),
  });
  if (q.isLoading) return <div className="glass rounded-2xl p-5 text-sm text-muted-foreground">Loading…</div>;
  if (q.error || !q.data) return <div className="glass rounded-2xl p-5 text-sm text-destructive">Customer deletion rules could not be loaded.</div>;
  const can = q.data.can_manage;
  const problem = !allowed.length ? "Allow at least one rule." : !allowed.includes(def) ? "The default must be one of the allowed rules." : null;
  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="text-lg font-semibold">Customer deletion & loyalty cards</h2>
      <p className="mt-1 text-sm text-muted-foreground">Decides what happens to a customer's loyalty cards when a business deletes that customer. Businesses can choose only the allowed rules. The rule is enforced by the database on every deletion.</p>
      <div className="mt-4 grid gap-2">
        {DELETE_POLICIES.map((p) => (
          <label key={p.id} className="flex items-center gap-3 text-sm">
            <Checkbox checked={allowed.includes(p.id)} disabled={!can} onCheckedChange={(c) => setAllowed(c ? [...allowed, p.id] : allowed.filter((x) => x !== p.id))} />
            Allow: {p.label}
          </label>
        ))}
        <SimpleSelect id="cdp-default" label="Platform default" value={def} onChange={(v) => setDef(v as DeletePolicy)} className="max-w-md" options={DELETE_POLICIES.map((p) => ({ value: p.id, label: p.label }))} />
      </div>
      {problem && <p className="mt-2 text-sm text-destructive">{problem}</p>}
      {can ? <Button className="mt-4" variant="hero" disabled={m.isPending || !!problem} onClick={() => m.mutate()}>Save deletion rules</Button> : <p className="mt-3 text-xs text-muted-foreground">Changing these needs the Growth & Revenue permission.</p>}
    </div>
  );
}
