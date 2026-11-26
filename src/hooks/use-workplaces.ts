import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-auth";

/** Businesses where the signed-in person is active staff, with their role permissions. */
export function useWorkplaces() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["workplaces", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_workplaces");
      if (error) throw error;
      return data;
    },
  });
}
