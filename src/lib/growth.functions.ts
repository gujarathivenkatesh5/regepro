import { BUSINESS_ID_RE } from "@/lib/business-id";
// Owner/admin AI tools for the growth suite. Every function checks can_manage_business with the caller's
// own session (RLS also applies to every read/write here).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { generateText } from "./ai.server";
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
import { hasDuplicateAiText, parseStructuredAiOutput, uniqueAiTextList } from "./ai-output";

type Sb = SupabaseClient<Database>;
const businessId = z.string().regex(BUSINESS_ID_RE);
const languageSchema = z.enum(REVIEW_LANGUAGES);

async function loadContext(sb: Sb, id: string) {
  const { data: allowed } = await sb.rpc("can_manage_business", { _business_id: id });
  if (!allowed) throw new Error("You can't manage this business");
  const [b, services, team] = await Promise.all([
    sb.from("businesses").select("id, name, location, business_type, custom_business_type_name, description, owner_name, owner_gender").eq("id", id).maybeSingle(),
    sb.from("business_services").select("name").eq("business_id", id).order("position"),
    sb.from("business_team").select("name, role").eq("business_id", id).order("position"),
  ]);
  if (!b.data) throw new Error("Business not found");
  const business = b.data;
  return {
    business,
    category: business.custom_business_type_name || getBusinessType(business.business_type).label,
    services: (services.data ?? []).map((s) => s.name),
    team: (team.data ?? []).map((t) => ({ name: t.name, role: t.role })),
  };
}

export const generateReviewReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => reviewReplyInput.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const prep = await prepareReviewReply(sb, data);
    const raw = await generateText(prep.prompt, "low", "default", { businessId: prep.review.business_id, feature: "review_reply", taskSettings: prep.taskSettings });
    let replies: string[];
    if (prep.count > 1) {
      const parsed = parseStructuredAiOutput(raw, z.object({ replies: uniqueAiTextList(prep.count, prep.count, 4000) }).strict());
      replies = parsed.replies.map(cleanReply);
      if (hasDuplicateAiText(replies)) throw new Error("The AI answer included duplicate reply options. Please try again.");
    } else {
      replies = [z.string().trim().min(1).max(4000).parse(cleanReply(raw))];
    }
    await saveGeneratedReplies(sb, prep.review, replies, data, context.userId);
    return { replies, staffMentioned: prep.staff?.name ?? null };
  });

const insightsSchema = z.object({
  summary: z.string().trim().min(1).max(1200),
  positiveThemes: uniqueAiTextList(0, 5, 200),
  negativeThemes: uniqueAiTextList(0, 5, 200),
  frequentlyMentioned: uniqueAiTextList(0, 6, 200),
  opportunities: uniqueAiTextList(0, 5, 200),
}).strict();
export type ReviewInsights = z.infer<typeof insightsSchema> & { basedOn: number; createdAt: string };

export const analyzeReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }): Promise<ReviewInsights> => {
    const sb = context.supabase;
    const ctx = await loadContext(sb, data.businessId);
    const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
    const [inbox, feedback, drafts] = await Promise.all([
      sb.from("review_inbox").select("rating, review_text, staff_mentioned, service_mentioned").eq("business_id", data.businessId).gte("created_at", since).limit(100),
      sb.from("feedback").select("rating, comments, service").eq("business_id", data.businessId).gte("created_at", since).limit(60),
      sb.from("review_drafts").select("rating, experience, final_text, services, staff_name").eq("business_id", data.businessId).eq("approved", true).gte("created_at", since).limit(60),
    ]);
    const reviews = [
      ...(inbox.data ?? []).map((r) => ({ rating: r.rating, text: r.review_text ?? "", staff: r.staff_mentioned ?? "", service: r.service_mentioned ?? "" })),
      ...(feedback.data ?? []).map((r) => ({ rating: r.rating, text: r.comments ?? "", staff: "", service: r.service ?? "" })),
      ...(drafts.data ?? []).map((r) => ({ rating: r.rating, text: r.experience?.trim() ? r.experience : r.final_text ?? "", staff: r.staff_name ?? "", service: (r.services ?? []).join(", ") })),
    ].filter((r) => r.text.trim().length >= 5);
    if (reviews.length < 3) throw new Error("Add at least 3 reviews or feedback with text to get insights.");

    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(sb, data.businessId, "insights");

    const parsed = parseStructuredAiOutput(await generateText(buildInsightsPrompt({ businessName: ctx.business.name, category: ctx.category, reviews }), "medium", "default", { businessId: data.businessId, feature: "insights", taskSettings }), insightsSchema);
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

const landingServicesSchema = z.array(z.object({ title: z.string().trim().min(1).max(120), text: z.string().trim().min(1).max(500) }).strict()).max(8)
  .superRefine((items, ctx) => { if (hasDuplicateAiText(items.map((item) => item.title))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Services must be distinct" }); });
const landingFaqSchema = z.array(z.object({ q: z.string().trim().min(1).max(200), a: z.string().trim().min(1).max(600) }).strict()).min(3).max(5)
  .superRefine((items, ctx) => { if (hasDuplicateAiText(items.map((item) => item.q))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Questions must be distinct" }); });
const landingSchema = z.object({
  headline: z.string().trim().min(1).max(70),
  subheadline: z.string().trim().min(1).max(140),
  description: z.string().trim().min(1).max(1500),
  benefits: uniqueAiTextList(3, 5, 250),
  services: landingServicesSchema,
  cta: z.string().trim().min(1).max(25),
  faqs: landingFaqSchema,
  seoTitle: z.string().trim().min(1).max(60),
  metaDescription: z.string().trim().min(1).max(155),
}).strict();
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
    const ctx = await loadContext(context.supabase, data.businessId);
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(context.supabase, data.businessId, "growth");
    const out = parseStructuredAiOutput(
        await generateText(
          buildLandingPrompt({
            businessName: ctx.business.name,
            category: ctx.category,
            location: ctx.business.location,
            description: ctx.business.description,
            services: ctx.services,
            ...data,
          }),
          "medium", "default", { businessId: data.businessId, feature: "growth", taskSettings }),
      landingSchema,
    );
    await context.supabase.from("content_generations").insert({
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
    const ctx = await loadContext(context.supabase, data.businessId);
    const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
    const taskSettings = await loadBusinessAiTaskSettings(context.supabase, data.businessId, "growth");
    const parsed = parseStructuredAiOutput(
        await generateText(
          buildContentPrompt({
            ...data,
            businessName: ctx.business.name,
            category: ctx.category,
            location: ctx.business.location,
            description: ctx.business.description,
            services: ctx.services,
          }), "low", "default", { businessId: data.businessId, feature: "growth", taskSettings }),
      z.object({ options: uniqueAiTextList(data.count, data.count, 5000) }).strict(),
    );
    return { options: parsed.options };
  });
