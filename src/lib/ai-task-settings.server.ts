import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { AiFeature } from "./ai-features";
import type { AiTaskPromptSettings } from "./ai-task-settings";

export async function loadBusinessAiTaskSettings(
  supabase: SupabaseClient<Database>,
  businessId: string,
  feature: AiFeature,
): Promise<AiTaskPromptSettings | undefined> {
  const { data, error } = await supabase
    .from("business_ai_task_settings")
    .select("instructions, business_context, tone, language, output_format")
    .eq("business_id", businessId)
    .eq("feature", feature)
    .maybeSingle();
  if (error) throw new Error("Couldn't load this business's AI task settings.");
  return data ?? undefined;
}