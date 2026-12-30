import { BUSINESS_ID_RE } from "@/lib/business-id";
// Owner/HR AI analysis of staff appreciation. Permission checked with the caller's session; reads go through RLS.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { generateText } from "./ai.server";
import { buildAppreciationAnalysisPrompt } from "./appreciation-prompts";
import { draftAiObjectList, draftAiText, draftAiTextList, parseStructuredAiOutput } from "./ai-output";

const analysisSchema = z.object({
  summary: draftAiText(1200),
  strengths: draftAiTextList(0, 5, 200),
  themes: draftAiTextList(0, 5, 200),
  improvements: draftAiTextList(0, 4, 200),
  standouts: draftAiObjectList(z.object({ name: draftAiText(100), note: draftAiText(300) }), 0, 4, (item) => item.name),
});
export type AppreciationAnalysis = z.infer<typeof analysisSchema> & { basedOn: number; createdAt: string };

export const analyzeAppreciation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), staffId: z.string().uuid().nullable().default(null) }).parse(d))
  .handler(async ({ data, context }): Promise<AppreciationAnalysis> => {
    const master = await isMasterAdmin(context);
    let sb = context.supabase;
    if (master) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      sb = supabaseAdmin;
    } else {
      const { data: allowed } = await sb.rpc("has_any_business_permission", {
        _business_id: data.businessId,
        _permissions: ["appreciation.view", "appreciation.manage"],
      });
      if (!allowed) throw new Error("You can't see staff appreciation for this business");
    }
    const { data: biz } = await sb.from("businesses").select("name").eq("id", data.businessId).maybeSingle();
    let q = sb
      .from("staff_appreciations")
      .select("rating, staff_name, designation, message, service_comment")
      .eq("business_id", data.businessId)
      .neq("status", "hidden")
      .gte("created_at", new Date(Date.now() - 365 * 86_400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(150);
    if (data.staffId) q = q.eq("staff_id", data.staffId);
    const { data: rows, error } = await q;
    if (error) throw new Error("Couldn't load appreciation reviews");
    const reviews = (rows ?? [])
      .map((r) => ({ rating: r.rating, staff: r.staff_name, designation: r.designation, text: [r.message, r.service_comment].filter(Boolean).join(" — ") }))
      .filter((r) => r.text.trim().length >= 5);
    if (reviews.length < 3) throw new Error("At least 3 appreciation messages with text are needed for an analysis.");
    const firstReview = reviews[0];
    if (!firstReview) throw new Error("At least 3 appreciation messages with text are needed for an analysis.");
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const taskSettings = await loadBusinessAiTaskSettings(supabaseAdmin, data.businessId, "staff");
    const { assertSafeContent } = await import("./review-safety");
    const parsed = parseStructuredAiOutput(
      await generateText(
          buildAppreciationAnalysisPrompt({ businessName: biz?.name ?? "the business", scope: data.staffId ? `one employee: ${firstReview.staff}` : "all staff", reviews }),
          "medium",
          "default",
          { businessId: data.businessId, feature: "staff", taskSettings },
        ),
      analysisSchema,
    );
    assertSafeContent(JSON.stringify(parsed), "appreciation_analysis");
    return { ...parsed, basedOn: reviews.length, createdAt: new Date().toISOString() };
  });
