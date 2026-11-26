import { useQuery } from "@tanstack/react-query";
import { readAllPages } from "@/lib/complete-read";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { smartConnectReferences } from "@/lib/smart-connect-admin.functions";

// Shared reads for the admin-only Smart Connect centre. Every table here is admin-only by database rules.

export function useScBusinesses() {
  const load = useServerFn(smartConnectReferences);
  return useQuery({
    queryKey: ["sc", "businesses"],
    queryFn: async () => {
      return (await load({ data: { businessId: null } })).businesses;
    },
  });
}

export function useScSettings() {
  return useQuery({
    queryKey: ["sc", "settings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("smart_connect_settings").select("base_url").eq("id", true).maybeSingle();
      if (error) throw error;
      return { base_url: data?.base_url ?? "" };
    },
  });
}

export function useScProducts() {
  return useQuery({
    queryKey: ["sc", "products"],
    queryFn: async () => {
      return readAllPages((from, to) => supabase.from("physical_products").select("*").order("name").order("id").range(from, to));
    },
  });
}

/** Branches, staff and published landing pages of one business, for assignment pickers. */
export function useScBusinessRefs(businessId: string | null) {
  const load = useServerFn(smartConnectReferences);
  return useQuery({
    queryKey: ["sc", "refs", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const id = businessId;
      if (!id) throw new Error("Choose a business first.");
      return load({ data: { businessId: id } });
    },
  });
}

export function errText(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Something went wrong";
}

export const NONE = "__none__";
