import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { BRAND_DEFAULTS, brandNumbers, type BrandSettings } from "@/lib/brand-contact";
import { reportCloudFailure } from "@/lib/cloud-health-store";

export const brandQuery = {
  queryKey: ["brand-settings"],
  queryFn: async (): Promise<BrandSettings> => {
    const { data, error, status } = await supabase.from("brand_settings").select("*").eq("id", 1).maybeSingle();
    // This read runs on every page and falls back quietly, so it is also the app's outage signal.
    if (error) reportCloudFailure({ message: error.message, code: error.code, status });
    if (error || !data) return BRAND_DEFAULTS;
    return data as BrandSettings;
  },
  staleTime: 5 * 60_000,
};

/** Our company's contact settings; shows the defaults (official number) until the saved settings arrive. */
export function useBrand() {
  const { data } = useQuery({ ...brandQuery, placeholderData: BRAND_DEFAULTS });
  const settings = data ?? BRAND_DEFAULTS;
  return { settings, numbers: brandNumbers(settings) };
}

export function trackBrand(kind: "qr_scan" | "call_click" | "whatsapp_click", campaign = "", page = "") {
  void supabase.rpc("track_brand_event", { _kind: kind, _campaign: campaign, _page: page || (typeof window !== "undefined" ? window.location.pathname : "") });
}
