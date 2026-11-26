import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Branches, departments, roles and shifts of a business — used by every people screen. */
export function usePeopleRefs(businessId: string) {
  return useQuery({
    queryKey: ["people-refs", businessId],
    queryFn: async () => {
      const [branches, departments, roles, shifts] = await Promise.all([
        supabase.from("branches").select("id, name, latitude, longitude, geofence_m, is_active").eq("business_id", businessId).order("position"),
        supabase.from("departments").select("id, name, branch_id").eq("business_id", businessId).order("position"),
        supabase.from("business_roles").select("*").eq("business_id", businessId).order("created_at"),
        supabase.from("shifts").select("*").eq("business_id", businessId).order("start_time"),
      ]);
      return {
        branches: branches.data ?? [],
        departments: departments.data ?? [],
        roles: roles.data ?? [],
        shifts: shifts.data ?? [],
      };
    },
  });
}

export function nameOf<T extends { id: string; name: string }>(list: T[], id: string | null | undefined, fallback = "—") {
  return (id && list.find((x) => x.id === id)?.name) || fallback;
}

export function errorText(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Something went wrong";
}
