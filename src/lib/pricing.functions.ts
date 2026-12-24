// Public plan prices & details for /pricing: only public catalogue columns of standard (non-custom) plans, never business data.
import { createServerFn } from "@tanstack/react-start";
import type { DbPrice } from "./pricing";

export const publicPlanPrices = createServerFn({ method: "GET" }).handler(async (): Promise<DbPrice[]> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("plans")
      .select("id, name, description, position, monthly_price, annual_price, trial_days, status, is_public, support_level, features, max_staff, max_branches, max_departments, max_ai_drafts_month, max_ai_requests_month, max_bookings_month, max_quotations_month, max_storage_mb, max_businesses, max_agency_clients, max_qr_codes, max_nfc_chips")
      .eq("is_custom", false)
      .order("position");
    return ((data ?? []) as DbPrice[]).map((r) => ({
      id: r.id,
      name: r.name ?? null,
      description: r.description ?? null,
      position: r.position ?? 0,
      monthly_price: r.monthly_price,
      annual_price: r.annual_price,
      trial_days: r.trial_days ?? 0,
      status: r.status,
      is_public: r.is_public ?? true,
      support_level: r.support_level ?? null,
      features: r.features ?? null,
      max_staff: r.max_staff ?? null,
      max_branches: r.max_branches ?? null,
      max_departments: r.max_departments ?? null,
      max_ai_drafts_month: r.max_ai_drafts_month ?? null,
      max_ai_requests_month: r.max_ai_requests_month ?? null,
      max_bookings_month: r.max_bookings_month ?? null,
      max_quotations_month: r.max_quotations_month ?? null,
      max_storage_mb: r.max_storage_mb ?? null,
      max_businesses: r.max_businesses ?? null,
      max_agency_clients: r.max_agency_clients ?? null,
      max_qr_codes: r.max_qr_codes ?? null,
      max_nfc_chips: r.max_nfc_chips ?? null,
    }));
  } catch { return []; }
});
