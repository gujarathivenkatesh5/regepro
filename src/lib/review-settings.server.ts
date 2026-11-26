// Reads a business's private AI review settings on the server. The table is not readable by visitors,
// so this uses the privileged client and returns only what each caller needs.
import { DEFAULT_REVIEW_SETTINGS, type ReviewSettings } from "./review-rules";

export async function loadReviewSettings(businessId: string): Promise<ReviewSettings & { customInstructions: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("business_review_settings")
    .select("default_language, allowed_languages, allow_mixed, default_tone, allow_tone_choice, default_length, allow_length_choice, angles, custom_instructions")
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) console.error("Loading review settings failed", error.message);
  if (!data) return { ...DEFAULT_REVIEW_SETTINGS, customInstructions: "" };
  return {
    defaultLanguage: data.default_language,
    allowedLanguages: data.allowed_languages,
    allowMixed: data.allow_mixed,
    defaultTone: data.default_tone,
    allowToneChoice: data.allow_tone_choice,
    defaultLength: data.default_length,
    allowLengthChoice: data.allow_length_choice,
    angles: data.angles,
    customInstructions: data.custom_instructions,
  };
}
