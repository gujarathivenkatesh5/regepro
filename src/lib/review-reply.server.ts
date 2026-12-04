// Shared review-reply preparation for the classic server function and the live-writing stream route:
// permission check, prompt built server-side from database data, and reply history saving.
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { getBusinessType } from "./business-types";
import { REVIEW_LANGUAGES } from "./review-rules";
import { RESPONSE_ACTIONS, RESPONSE_LENGTHS, RESPONSE_TONES, staffForResponse, type ResponseAction, type ResponseLength, type ResponseTone } from "./growth-rules";
import { buildResponsePrompt } from "./growth-prompts";

type Sb = SupabaseClient<Database>;

export const reviewReplyInput = z.object({
  reviewId: z.string().uuid(),
  tone: z.enum(RESPONSE_TONES.map((t) => t.id) as [ResponseTone, ...ResponseTone[]]),
  length: z.enum(RESPONSE_LENGTHS.map((l) => l.id) as [ResponseLength, ...ResponseLength[]]),
  language: z.union([z.literal("match"), z.enum(REVIEW_LANGUAGES)]),
  action: z.enum(RESPONSE_ACTIONS.map((a) => a.id) as [ResponseAction, ...ResponseAction[]]),
  currentText: z.string().max(4000).default(""),
});
export type ReviewReplyInput = z.infer<typeof reviewReplyInput>;

export const cleanReply = (raw: string) => raw.replace(/^["“]|["”]$/g, "").trim();

export async function prepareReviewReply(sb: Sb, data: ReviewReplyInput) {
  const { data: review } = await sb.from("review_inbox").select("*").eq("id", data.reviewId).maybeSingle();
  if (!review) throw new Error("Review not found");
  const { data: allowed } = await sb.rpc("can_manage_business", { _business_id: review.business_id });
  if (!allowed) throw new Error("You can't manage this business");
  const [b, services, team, settings, examples] = await Promise.all([
    sb.from("businesses").select("id, name, location, business_type, custom_business_type_name, owner_name").eq("id", review.business_id).maybeSingle(),
    sb.from("business_services").select("name").eq("business_id", review.business_id).order("position"),
    sb.from("business_team").select("name, role, gender").eq("business_id", review.business_id).order("position"),
    sb.from("business_review_settings").select("response_instructions, brand_voice, response_signature").eq("business_id", review.business_id).maybeSingle(),
    sb.from("review_inbox").select("reply_text").eq("business_id", review.business_id).in("reply_status", ["approved", "posted"]).neq("id", review.id).order("updated_at", { ascending: false }).limit(3),
  ]);
  if (!b.data) throw new Error("Business not found");
  const business = b.data;
  const teamList = (team.data ?? []).map((t) => ({ name: t.name, role: t.role, gender: t.gender ?? "" }));
  const owner = business.owner_name ? [{ name: business.owner_name, role: "Owner" }] : [];
  const staff = staffForResponse([...teamList, ...owner].filter((s) => s.role !== "Owner"), review.review_text, review.staff_mentioned);
  const editing = data.action !== "generate" && data.action !== "alternatives";
  if (editing && !data.currentText.trim()) throw new Error("Write or generate a reply first.");
  const count = data.action === "alternatives" ? 3 : 1;
  const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
  const taskSettings = await loadBusinessAiTaskSettings(sb, review.business_id, "growth");
  const prompt = buildResponsePrompt({
    businessName: business.name,
    businessCategory: business.custom_business_type_name || getBusinessType(business.business_type).label,
    location: business.location,
    services: (services.data ?? []).map((s) => s.name),
    reviewerName: review.reviewer_name,
    rating: review.rating,
    reviewText: review.review_text,
    staff,
    tone: data.tone,
    length: data.length,
    language: data.language,
    brandVoice: settings.data?.brand_voice ?? "",
    instructions: settings.data?.response_instructions ?? "",
    signature: settings.data?.response_signature ?? "",
    examples: (examples.data ?? []).map((e) => e.reply_text).filter(Boolean),
    action: data.action,
    currentText: data.currentText,
    count,
  });
  return { review, prompt, count, staff, taskSettings };
}

export async function saveGeneratedReplies(sb: Sb, review: { id: string; business_id: string }, replies: string[], data: ReviewReplyInput, userId: string) {
  const { error } = await sb.from("review_response_history").insert(replies.map((r) => ({
    review_id: review.id, business_id: review.business_id, kind: "generated", response_text: r,
    tone: data.tone, length: data.length, language: data.language, created_by: userId,
  })));
  if (error) throw new Error("The reply was written but could not be saved to history. Do not generate it again.");
}
