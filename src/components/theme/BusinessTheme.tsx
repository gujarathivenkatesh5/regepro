import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { resolveBusinessTheme } from "@/lib/theme";
import { useTheme } from "./ThemeProvider";

/** Query for one business's public theme (by internal id or Business ID). Always refetched so saved changes show on reload. */
export function businessThemeQuery(key: string | null | undefined) {
  return {
    queryKey: ["business-theme", key ?? ""],
    enabled: !!key,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("public_business_theme", { _key: key ?? "" });
      if (error) throw error;
      return resolveBusinessTheme(data);
    },
  };
}

/** Customer-facing business pages call this so they show that business's own theme (or the Master Admin's enforced one). */
export function useBusinessPageTheme(key: string | null | undefined) {
  const { setBusinessTheme } = useTheme();
  const q = useQuery(businessThemeQuery(key));
  useEffect(() => {
    if (q.data) setBusinessTheme(q.data);
  }, [q.data, setBusinessTheme]);
  useEffect(() => () => setBusinessTheme(null), [key, setBusinessTheme]);
}

/** Drop-in for pages whose top component is hard to reach: renders nothing, applies the theme. */
export function BusinessPageTheme({ businessKey }: { businessKey: string | null | undefined }) {
  useBusinessPageTheme(businessKey);
  return null;
}
