// Reads a business's customer journey on the server (the table is only readable by its managers).
import { parseJourney, type JourneyConfig } from "./review-journey";

export async function loadReviewJourney(businessId: string): Promise<JourneyConfig> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.from("review_journeys").select("config").eq("business_id", businessId).maybeSingle();
  if (error) console.error("Loading review journey failed", error.message);
  return parseJourney(data?.config);
}
