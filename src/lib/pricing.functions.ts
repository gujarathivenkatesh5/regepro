// Public plan prices for the pricing page: only price columns of standard (non-custom) plans, never business data.
import { createServerFn } from "@tanstack/react-start";
import type { DbPrice } from "./pricing";

export const publicPlanPrices = createServerFn({ method: "GET" }).handler(async (): Promise<DbPrice[]> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.from("plans").select("id, monthly_price, annual_price, trial_days, status").eq("is_custom", false);
    return ((data ?? []) as DbPrice[]).map((r) => ({ id: r.id, monthly_price: r.monthly_price, annual_price: r.annual_price, trial_days: r.trial_days ?? 0, status: r.status }));
  } catch { return []; }
});
