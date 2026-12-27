import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { DELETE_POLICIES, deleteError, type DeletePolicy } from "@/lib/customer-delete-policy";

type Options = { effective: DeletePolicy; chosen: DeletePolicy | null; allowed: DeletePolicy[]; platform_default: DeletePolicy };
const DEFAULT = "__platform__";

/** Owner choice of what happens to loyalty cards when a customer is deleted, limited to rules Master Admin permits. */
export function CustomerDeletePolicySetting({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const key = ["customer-delete-options", businessId];
  const q = useQuery({ queryKey: key, queryFn: async () => {
    const { data, error } = await supabase.rpc("customer_delete_options", { _business_id: businessId });
    if (error) throw error;
    return data as unknown as Options;
  } });
  const m = useMutation({
    mutationFn: async (policy: string) => {
      const { error } = await supabase.rpc("set_customer_delete_policy", { _business_id: businessId, _policy: (policy === DEFAULT ? null : policy) as string });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Deletion rule saved");
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["customer-delete-preview"] });
    },
    onError: (e) => toast.error(deleteError(e)),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading deletion rule…</p>;
  if (q.error || !q.data) return <p role="alert" className="text-sm text-destructive">The deletion rule couldn't be loaded.</p>;
  const d = q.data;
  const label = (id: DeletePolicy) => DELETE_POLICIES.find((p) => p.id === id)?.label ?? id;
  return (
    <div className="grid gap-1 sm:col-span-2">
      <SimpleSelect id="crm-delete-policy" label="When a customer is deleted" disabled={m.isPending} value={d.chosen && d.allowed.includes(d.chosen) ? d.chosen : DEFAULT} onChange={(v) => m.mutate(v)}
        options={[{ value: DEFAULT, label: `Platform default — ${label(d.platform_default)}` }, ...d.allowed.map((id) => ({ value: id, label: label(id) }))]} />
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {m.isPending && <Loader2 className="size-3 animate-spin" aria-hidden />}
        <span>{m.isPending ? "Saving deletion rule…" : `Now using: ${label(d.effective)}. Other rules can be enabled only by the platform.`}</span>
      </p>
    </div>
  );
}
