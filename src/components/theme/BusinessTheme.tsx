import { useEffect, useLayoutEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { type BusinessThemeChoice } from "@/lib/theme";
import { resolveBusinessThemeWithCatalog } from "@/lib/theme-catalog";
import { useTheme } from "./ThemeProvider";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Query for one business's public theme (by internal id or Business ID). Always refetched so saved changes show on reload. */
export function businessThemeQuery(
  key: string | null | undefined,
  initialTheme?: BusinessThemeChoice | null,
) {
  return {
    queryKey: ["business-theme", key ?? ""],
    enabled: !!key,
    staleTime: 0,
    ...(initialTheme ? { initialData: initialTheme, initialDataUpdatedAt: 0 } : {}),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("public_business_theme", { _key: key ?? "" });
      if (error) throw error;
      return resolveBusinessThemeWithCatalog(data);
    },
  };
}

/** Customer-facing business pages call this so they show that business's own theme (or the Master Admin's enforced one).
 * Passing `initialTheme` from the SSR route loader prevents flashing the visitor's theme before the RPC returns. */
export function useBusinessPageTheme(
  key: string | null | undefined,
  initialTheme?: BusinessThemeChoice | null,
) {
  const { setBusinessTheme } = useTheme();
  const q = useQuery(businessThemeQuery(key, initialTheme));
  useIsomorphicLayoutEffect(() => {
    if (initialTheme) setBusinessTheme(initialTheme);
  }, [initialTheme, setBusinessTheme]);
  useEffect(() => {
    if (q.data) setBusinessTheme(q.data);
  }, [q.data, setBusinessTheme]);
  useEffect(() => () => setBusinessTheme(null), [key, setBusinessTheme]);
}

/** Drop-in for pages whose top component is hard to reach: renders nothing, applies the theme. */
export function BusinessPageTheme({
  businessKey,
  initialTheme,
}: {
  businessKey: string | null | undefined;
  initialTheme?: BusinessThemeChoice | null;
}) {
  useBusinessPageTheme(businessKey, initialTheme);
  return null;
}
