// Which dashboard sections Master Admin allows for one business (platform switch, plan, business override, person restriction).
// Menu and screen visibility only — every screen's data is still protected by the database rules.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useModuleAccess(businessId: string | undefined) {
  const { data } = useQuery({
    queryKey: ["module-access", businessId],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("business_module_access", { _business_id: businessId! });
      if (error) throw error;
      return (data ?? {}) as Record<string, boolean>;
    },
  });
  return data;
}

export function FeatureOffNotice() {
  return (
    <div className="glass rounded-2xl p-8 text-center">
      <h2 className="text-xl font-semibold">This feature is turned off for your business</h2>
      <p className="mt-2 text-sm text-muted-foreground">It isn't included in your current plan, or the platform admin has switched it off. See Plan & billing, or contact your Business Growth OS admin.</p>
    </div>
  );
}
