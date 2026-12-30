// Shared review-reply preparation for the classic server function, the live-writing stream route,
// and background auto-reply drafts: permission check, prompt built server-side from database data
// using universal business skills, task-settings inheritance, and reply history saving.
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { getBusinessType } from "./business-types";
import { classificationLabel } from "./industry-directory";
import { REVIEW_LANGUAGES } from "./review-rules";
import { RESPONSE_ACTIONS, RESPONSE_LENGTHS, RESPONSE_TONES, staffListForResponse, type ResponseAction, type ResponseLength, type ResponseTone } from "./growth-rules";
import { buildResponsePrompt } from "./growth-prompts";
import { extractClosingPhrases, extractOpeningPhrases, extractRecurringPhrases, pickReplyDiversity } from "./review-diversity";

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

export async function loadReplyTaskSettings(_sb: Sb, businessId: string) {
  const { loadBusinessAiTaskSettings } = await import("./ai-task-settings.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const specific = await loadBusinessAiTaskSettings(supabaseAdmin, businessId, "review_reply");
  if (specific) return specific;
  return loadBusinessAiTaskSettings(supabaseAdmin, businessId, "growth");
}

/** Builds a reply prompt from database records using the universal business skills registry. */
export async function buildReplyPromptFromDb(
  sb: Sb,
  businessId: string,
  review: { id: string; reviewer_name: string; rating: number; review_text: string; staff_mentioned: string },
  opts: { tone: ResponseTone; length: ResponseLength; language: string; action: ResponseAction; currentText: string; count: number },
) {
  const [b, services, team, settings, examples] = await Promise.all([
    sb
      .from("businesses")
      .select("id, name, location, city, state, business_type, custom_business_type_name, industry_category, industry_subcategory, industry_item, custom_subcategory, operating_structures, owner_name")
      .eq("id", businessId)
      .maybeSingle(),
    sb.from("business_services").select("name, sub_services").eq("business_id", businessId).order("position"),
    sb.from("business_team").select("name, role, gender").eq("business_id", businessId).order("position"),
    sb.from("business_review_settings").select("response_instructions, custom_instructions, brand_voice, response_signature").eq("business_id", businessId).maybeSingle(),
    sb.from("review_inbox").select("reply_text").eq("business_id", businessId).in("reply_status", ["approved", "posted"]).neq("id", review.id).order("updated_at", { ascending: false }).limit(8),
  ]);
  if (b.error) throw b.error;
  if (services.error) throw services.error;
  if (team.error) throw team.error;
  if (settings.error) throw settings.error;
  if (examples.error) throw examples.error;
  if (!b.data) throw new Error("Business not found");
  const business = b.data;
  const geoLocation = [business.location, business.city, business.state]
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter((x, i, arr) => x && arr.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)
    .join(", ");
  const ownerKey = (business.owner_name ?? "").trim().toLowerCase();
  const nonOwnerTeam = (team.data ?? [])
    .filter((t) => {
      const role = t.role.trim().toLowerCase();
      const name = t.name.trim().toLowerCase();
      return role !== "owner" && (!ownerKey || name !== ownerKey);
    })
    .map((t) => ({ name: t.name.trim(), role: t.role.trim(), gender: (t.gender ?? "").trim() }));
  const staffList = staffListForResponse(nonOwnerTeam, review.review_text, review.staff_mentioned);
  const staff = staffList[0] ?? null;
  const serviceNames = [
    ...new Set(
      (services.data ?? [])
        .map((s) => {
          const subs = Array.isArray(s.sub_services) ? s.sub_services.map((x) => x.trim()).filter(Boolean) : [];
          return subs.length ? `${s.name.trim()} (${subs.slice(0, 12).join(", ")})` : s.name.trim();
        })
        .filter(Boolean),
    ),
  ];
  const recentReplies = (examples.data ?? []).map((e) => e.reply_text).filter(Boolean);
  const taskSettings = await loadReplyTaskSettings(sb, businessId);
  const prompt = buildResponsePrompt({
    businessName: business.name,
    businessCategory: business.custom_business_type_name || getBusinessType(business.business_type).label,
    businessType: business.business_type,
    customBusinessType: business.custom_business_type_name,
    ...(business.industry_category ? { industryCategory: business.industry_category } : {}),
    industryLabel: classificationLabel(business),
    ...(Array.isArray(business.operating_structures) && business.operating_structures.length
      ? { operatingStructures: business.operating_structures }
      : {}),
    location: geoLocation || business.location,
    services: serviceNames,
    reviewerName: review.reviewer_name,
    rating: review.rating,
    reviewText: review.review_text,
    staff,
    ...(staffList.length ? { staffList } : {}),
    tone: opts.tone,
    length: opts.length,
    language: opts.language,
    brandVoice: settings.data?.brand_voice ?? "",
    instructions: settings.data?.response_instructions?.trim() || settings.data?.custom_instructions?.trim() || "",
    signature: settings.data?.response_signature ?? "",
    examples: recentReplies.slice(0, 3),
    avoidOpenings: extractOpeningPhrases(recentReplies, 8),
    avoidClosings: extractClosingPhrases(recentReplies, 6),
    avoidPhrases: extractRecurringPhrases(recentReplies, 6),
    replyPlan: pickReplyDiversity(),
    action: opts.action,
    currentText: opts.currentText,
    count: opts.count,
  });
  return { prompt, staff, staffList, taskSettings };
}

export async function prepareReviewReply(sb: Sb, data: ReviewReplyInput, userId?: string) {
  let db = sb;
  let master = false;
  if (userId) {
    const roleRes = await sb.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (roleRes.data === true) {
      master = true;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      db = supabaseAdmin;
    }
  }
  const { data: review } = await db.from("review_inbox").select("*").eq("id", data.reviewId).maybeSingle();
  if (!review) throw new Error("Review not found");
  if (!master) {
    const { data: allowed } = await sb.rpc("can_manage_business", { _business_id: review.business_id });
    if (!allowed) throw new Error("You can't manage this business");
  }
  const editing = data.action !== "generate" && data.action !== "alternatives";
  if (editing && !data.currentText.trim()) throw new Error("Write or generate a reply first.");
  const count = data.action === "alternatives" ? 3 : 1;
  const { prompt, staff, staffList, taskSettings } = await buildReplyPromptFromDb(db, review.business_id, review, {
    tone: data.tone,
    length: data.length,
    language: data.language,
    action: data.action,
    currentText: data.currentText,
    count,
  });
  return { db, review, prompt, count, staff, staffList, taskSettings };
}

export async function saveGeneratedReplies(sb: Sb, review: { id: string; business_id: string }, replies: string[], data: ReviewReplyInput, userId: string) {
  const { error } = await sb.from("review_response_history").insert(replies.map((r) => ({
    review_id: review.id, business_id: review.business_id, kind: "generated", response_text: r,
    tone: data.tone, length: data.length, language: data.language, created_by: userId,
  })));
  if (error) throw new Error("The reply was written but could not be saved to history. Do not generate it again.");
}
