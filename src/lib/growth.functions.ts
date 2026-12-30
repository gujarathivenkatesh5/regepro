import { BUSINESS_ID_RE } from "@/lib/business-id";
import { repairReviewText } from "./review-quality";
// Owner/admin AI tools for the growth suite. Every function checks can_manage_business with the caller's
// own session (RLS also applies to every read/write here).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { generateText } from "./ai.server";
import { cleanAiOutput } from "./ai-text-cleaner";
import { cleanReply, prepareReviewReply, reviewReplyInput, saveGeneratedReplies } from "./review-reply.server";
import { getBusinessType } from "./business-types";
import { REVIEW_LANGUAGES } from "./review-rules";
import {
  RESPONSE_ACTIONS,
  RESPONSE_LENGTHS,
  RESPONSE_TONES,
  staffForResponse,
  type ResponseAction,
  type ResponseLength,
  type ResponseTone,
} from "./growth-rules";
import {
  buildContentPrompt,
  buildInsightsPrompt,
  buildLandingPrompt,
  buildResponsePrompt,
  CONTENT_TOOLS,
  type ContentTool,
} from "./growth-prompts";
import { draftAiObjectList, draftAiText, draftAiTextList, hasDuplicateAiText, parseStructuredAiOutput } from "./ai-output";

type Sb = SupabaseClient<Database>;
const businessId = z.string().regex(BUSINESS_ID_RE);
const languageSchema = z.enum(REVIEW_LANGUAGES);

async function loadContext(sb: Sb, id: string, userId?: string) {
  let db = sb;
  const master = userId ? await isMasterAdmin({ supabase: sb, userId }) : false;
  if (master) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    db = supabaseAdmin;
  } else {
    const { data: allowed } = await sb.rpc("can_manage_business", { _business_id: id });
    if (!allowed) throw new Error("You can't manage this business");
  }
  const [b, services, team] = await Promise.all([
    db.from("businesses").select("id, name, location, business_type, custom_business_type_name, description, owner_name, owner_gender").eq("id", id).maybeSingle(),
    db.from("business_services").select("name").eq("business_id", id).order("position"),
    db.from("business_team").select("name, role, gender").eq("business_id", id).order("position"),
  ]);
  if (b.error) throw b.error;
  if (services.error) throw services.error;
  if (team.error) throw team.error;
  if (!b.data) throw new Error("Business not found");
  const business = b.data;
  return {
    db,
    business,
    category: business.custom_business_type_name || getBusinessType(business.business_type).label,
    services: (services.data ?? []).map((s) => s.name),
    team: (team.data ?? []).map((t) => ({ name: t.name, role: t.role, gender: t.gender ?? "" })),
  };
}

export const generateReviewReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => reviewReplyInput.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const startedAt = Date.now();
    const prep = await prepareReviewReply(sb, data, context.userId);
    const { buildSafeReplyTelemetry, resolveEffectiveReplyLanguage } = await import("./reply-integration");
    const resolvedLanguage = resolveEffectiveReplyLanguage(data.language, prep.review.review_text);
    const raw = await generateText(prep.prompt, "low", "default", { businessId: prep.review.business_id, feature: "review_reply", taskSettings: prep.taskSettings });
    let repairedItems: { text: string; scriptProblem: string | null }[];
    if (prep.count > 1) {
      const parsed = parseStructuredAiOutput(raw, z.object({ replies: draftAiTextList(prep.count, prep.count, 4000) }));
      repairedItems = parsed.replies.map((r) => repairReviewText(cleanReply(r), resolvedLanguage));
      if (hasDuplicateAiText(repairedItems.map((i) => i.text))) throw new Error("The AI answer included duplicate reply options. Please try again.");
    } else {
      const one = repairReviewText(cleanReply(raw), resolvedLanguage);
      repairedItems = [{ text: z.string().trim().min(1).max(4000).parse(one.text), scriptProblem: one.scriptProblem }];
    }
    const replies = repairedItems.map((i) => i.text);
    const { assertSafeContent } = await import("./review-safety");
    const { classifyReviewReply } = await import("./business-context");
    const { assessReplyQuality } = await import("./review-quality");
    const classification = classifyReviewReply(prep.review.rating, prep.review.review_text, prep.staffList);
    repairedItems.forEach((item) => {
      assertSafeContent(item.text, "review_reply");
      const q = assessReplyQuality({
        reply: item.text,
        rating: prep.review.rating,
        hasCriticism: classification.hasCriticism,
        mentionedStaff: prep.staffList,
        scriptProblem: item.scriptProblem,
        language: resolvedLanguage,
      });
      if (q.warnings.length > 0) {
        console.warn("reply_quality_check", JSON.stringify(buildSafeReplyTelemetry({
          channel: "reply_rpc",
          primaryType: classification.primaryType,
          requestedLanguage: data.language,
          resolvedLanguage,
          score: q.score,
          warnings: q.warnings,
          latencyMs: Date.now() - startedAt,
        })));
      }
    });
    await saveGeneratedReplies(prep.db, prep.review, replies, data, context.userId);
    return { replies, staffMentioned: prep.staff?.name ?? null, replyType: classification.primaryType };
  });

const insightsSchema = z.object({
  summary: draftAiText(1200),
  positiveThemes: draftAiTextList(0, 5, 200),
  negativeThemes: draftAiTextList(0, 5, 200),
  frequentlyMentioned: draftAiTextList(0, 6, 200),
  opportunities: draftAiTextList(0, 5, 200),
});
export type ReviewInsights = z.infer<typeof insightsSchema> & { basedOn: number; createdAt: string };

export const analyzeReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }): Promise<ReviewInsights> => {
    const ctx = await loadContext(context.supabase, data.businessId, context.userId);
    const sb = ctx.db;
    const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
    const [inbox, feedback, drafts] = await Promise.all([
      sb.from("review_inbox").select("rating, review_text, staff_mentioned, service_mentioned").eq("business_id", data.businessId).gte("created_at", since).order("created_at", { ascending: false }).limit(100),
      sb.from("feedback").select("rating, comments, service").eq("business_id", data.businessId).is("deleted_at", null).is("archived_at", null).gte("created_at", since).order("created_at", { ascending: false }).limit(60),
      sb.from("review_drafts").select("rating, experience, final_text, services, staff_name").eq("business_id", data.businessId).eq("approved", true).gte("created_at", since).order("created_at", { ascending: false }).limit(60),
    ]);
    if (inbox.error) throw new Error(`Couldn't load reviews: ${inbox.error.message}`);
    if (feedback.error) throw new Error(`Couldn't load feedback: ${feedback.error.message}`);
    if (drafts.error) throw new Error(`Couldn't load approved review drafts: ${drafts.error.message}`);
    const reviews = [
      ...(inbox.data ?? []).map((r) => ({ rating: r.rating, text: r.review_text ?? "", staff: r.staff_mentioned ?? "", service: r.service_mentioned ?? "" })),
      ...(feedback.data ?? []).map((r) => ({ rating: r.rating, text: r.comments ?? "", staff: "", service: r.service ?? "" })),
      ...(drafts.data ?? []).map((r) => ({ rating: r.rating, text: r.experience?.trim() ? r.experience : r.final_text ?? "", staff: r.staff_name ?? "", service: (r.services ?? []).join(", ") })),
    ].filter((r) => r.text.trim().length >= 5);
    if (reviews.length < 3) throw new Error("Add at least 3 reviews or feedback with text to get insights.");

    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const taskSettings = await loadBusinessAiTaskSettings(supabaseAdmin, data.businessId, "insights");

    const { assertSafeContent } = await import("./review-safety");
    const parsed = parseStructuredAiOutput(await generateText(buildInsightsPrompt({ businessName: ctx.business.name, category: ctx.category, reviews }), "medium", "default", { businessId: data.businessId, feature: "insights", taskSettings }), insightsSchema);
    assertSafeContent(JSON.stringify(parsed), "review_insights");
    const result: ReviewInsights = { ...parsed, basedOn: reviews.length, createdAt: new Date().toISOString() };
    const { error } = await sb.from("content_generations").insert({
      business_id: data.businessId,
      tool: "review_insights",
      output: JSON.stringify(result),
      created_by: context.userId,
    });
    if (error) console.error("Saving insights failed", error.message);
    return result;
  });

// Owner-editable draft: over-long fields are clipped and extra/duplicate items dropped instead of failing.
const landingServicesSchema = draftAiObjectList(z.object({ title: draftAiText(120), text: draftAiText(500) }), 0, 8, (item) => item.title);
const landingFaqSchema = draftAiObjectList(z.object({ q: draftAiText(200), a: draftAiText(600) }), 1, 5, (item) => item.q);
const landingSchema = z.object({
  headline: draftAiText(70),
  subheadline: draftAiText(140),
  description: draftAiText(1500),
  benefits: draftAiTextList(1, 5, 250),
  services: landingServicesSchema,
  cta: draftAiText(25),
  faqs: landingFaqSchema,
  seoTitle: draftAiText(60),
  metaDescription: draftAiText(155),
});
export type LandingContent = z.infer<typeof landingSchema>;

export const generateLandingContent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId,
        product: z.string().trim().max(200).default(""),
        audience: z.string().trim().max(200).default(""),
        objective: z.string().trim().max(200).default(""),
        offer: z.string().trim().max(300).default(""),
        language: languageSchema,
        tone: z.string().trim().max(40).default("friendly"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<LandingContent> => {
    const ctx = await loadContext(context.supabase, data.businessId, context.userId);
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const { loadOwnerAiGuidance } = await import("./review-settings.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [taskSettings, ownerGuidance] = await Promise.all([
      loadBusinessAiTaskSettings(supabaseAdmin, data.businessId, "growth"),
      loadOwnerAiGuidance(data.businessId),
    ]);
    const { assertSafeContent } = await import("./review-safety");
    const out = parseStructuredAiOutput(
        await generateText(
          buildLandingPrompt({
            businessName: ctx.business.name,
            category: ctx.category,
            location: ctx.business.location,
            description: ctx.business.description,
            services: ctx.services,
            brandVoice: ownerGuidance.brandVoice,
            customInstructions: ownerGuidance.customInstructions,
            ...data,
          }),
          "medium", "default", { businessId: data.businessId, feature: "growth", taskSettings }),
      landingSchema,
    );
    assertSafeContent(JSON.stringify(out), "landing_ai");
    await ctx.db.from("content_generations").insert({
      business_id: data.businessId,
      tool: "landing_ai",
      language: data.language,
      tone: data.tone,
      input: { product: data.product, audience: data.audience, objective: data.objective, offer: data.offer },
      output: JSON.stringify(out),
      created_by: context.userId,
    });
    return out;
  });

export const generateContent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId,
        tool: z.enum(CONTENT_TOOLS.map((t) => t.id) as [ContentTool, ...ContentTool[]]),
        topic: z.string().trim().max(300).default(""),
        audience: z.string().trim().max(200).default(""),
        offer: z.string().trim().max(300).default(""),
        language: languageSchema,
        tone: z.string().trim().max(40).default("friendly"),
        length: z.enum(["short", "medium", "long"]).default("medium"),
        count: z.number().int().min(1).max(3).default(3),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const ctx = await loadContext(context.supabase, data.businessId, context.userId);
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const { loadOwnerAiGuidance } = await import("./review-settings.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [taskSettings, ownerGuidance] = await Promise.all([
      loadBusinessAiTaskSettings(supabaseAdmin, data.businessId, "growth"),
      loadOwnerAiGuidance(data.businessId),
    ]);
    const { assertSafeContent } = await import("./review-safety");
    const parsed = parseStructuredAiOutput(
        await generateText(
          buildContentPrompt({
            ...data,
            businessName: ctx.business.name,
            category: ctx.category,
            location: ctx.business.location,
            description: ctx.business.description,
            services: ctx.services,
            brandVoice: ownerGuidance.brandVoice,
            customInstructions: ownerGuidance.customInstructions,
          }), "low", "default", { businessId: data.businessId, feature: "growth", taskSettings }),
      z.object({ options: draftAiTextList(data.count, data.count, 5000) }),
    );
    const cleanMode =
      data.tool === "whatsapp_message" || data.tool === "loyalty_campaign" || data.tool === "whatsapp_status"
        ? "whatsapp"
        : "plain";
    const options = parsed.options.map((o) =>
      assertSafeContent(cleanAiOutput(repairReviewText(o, data.language).text, { mode: cleanMode }), "growth_content"),
    );
    return { options };
  });
