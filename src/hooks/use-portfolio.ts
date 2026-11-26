import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-auth";

/** Every business the signed-in person can open, with real counts from the database. */
export function usePortfolio() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["portfolio", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("portfolio_stats");
      if (error) throw error;
      return data;
    },
  });
}
