import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import type { DesignCategory } from "@/lib/print-card/categories";

export type SizePresetRow = Tables<"design_size_presets">;
export type PaletteRow = Tables<"design_palettes">;

/** Active design types (the Master Admin also sees hidden ones). */
export function useDesignCategories() {
  return useQuery({
    queryKey: ["design-categories"],
    staleTime: 5 * 60_000,
    queryFn: () => readAllPages<DesignCategory>((f, t) => supabase.from("design_categories").select("*").order("group_key").order("sort").order("key").range(f, t)),
  });
}

/** Official size presets plus this business's own (businessId null = official only, for the Master Admin). */
export function useSizePresets(businessId: string | null) {
  return useQuery({
    queryKey: ["design-size-presets", businessId ?? "official"],
    queryFn: () =>
      readAllPages<SizePresetRow>((f, t) => {
        const q = supabase.from("design_size_presets").select("*");
        return (businessId ? q.or(`business_id.is.null,business_id.eq.${businessId}`) : q.is("business_id", null)).order("name").order("id").range(f, t);
      }),
  });
}

export function usePalettes(businessId: string | null) {
  return useQuery({
    queryKey: ["design-palettes", businessId],
    enabled: !!businessId,
    queryFn: () => readAllPages<PaletteRow>((f, t) => supabase.from("design_palettes").select("*").eq("business_id", businessId!).order("name").order("id").range(f, t)),
  });
}
