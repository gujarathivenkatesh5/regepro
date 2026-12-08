import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeSvg } from "@/lib/icon-registry";

export type IconAssignments = { map: Map<string, string>; custom: Map<string, string> };

export const ICON_ASSIGNMENTS_KEY = ["icon-assignments"] as const;

/** Master Admin icon choices plus cleaned custom SVGs; one cached read shared by every icon on the page. */
export function useIconAssignments() {
  return useQuery({
    queryKey: ICON_ASSIGNMENTS_KEY,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    queryFn: async (): Promise<IconAssignments> => {
      const [a, s] = await Promise.all([
        supabase.from("icon_assignments").select("entity_key, icon_key").limit(5000),
        supabase.from("svg_icon_assets").select("icon_key, svg_markup").limit(1000),
      ]);
      const map = new Map<string, string>();
      for (const r of a.data ?? []) map.set(r.entity_key, r.icon_key);
      const custom = new Map<string, string>();
      for (const r of s.data ?? []) {
        const clean = sanitizeSvg(r.svg_markup ?? "");
        if (clean.ok) custom.set(r.icon_key, clean.svg);
      }
      return { map, custom };
    },
  });
}
