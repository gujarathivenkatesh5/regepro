import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { invitationBlockMessage, reviewInvitationBlock, type ReviewInvitationChannel } from "./review-invitation-rules";

const businessId = z.string().regex(BUSINESS_ID_RE);
const channelSchema = z.enum(["whatsapp", "sms", "email", "link"]);

type Sb = SupabaseClient<Database>;

async function assertManager(supabase: Sb, id: string) {
  const { data, error } = await supabase.rpc("can_manage_business", { _business_id: id });
  if (error || !data) throw new Error("You can't manage review invitations for this business.");
}

async function optOutContacts(supabase: Sb, id: string): Promise<string[]> {
  const { data, error } = await supabase.from("contact_opt_outs").select("contact").eq("business_id", id);
  if (error) throw new Error("Couldn't check the business opt-out list.");
  return (data ?? []).map((row: { contact: string }) => row.contact);
}

async function crmConsent(supabase: Sb, id: string, channel: ReviewInvitationChannel, recipient: string): Promise<boolean | undefined> {
  if (!recipient.trim()) return undefined;
  const { data, error } = await supabase.rpc("review_invitation_crm_consent", { _business_id: id, _channel: channel, _recipient: recipient });
  if (error) throw new Error("Couldn't verify saved customer consent. No invitation was prepared.");
  const match = data[0];
  return match?.matched ? match.consented : undefined;
}

export const prepareReviewInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    businessId,
    channel: channelSchema,
    recipient: z.string().trim().max(255).default(""),
    language: z.string().trim().max(60),
    message: z.string().trim().min(1).max(1500),
    consent: z.boolean().default(false),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await assertManager(context.supabase, data.businessId);
    const optOuts = data.recipient ? await optOutContacts(context.supabase, data.businessId) : [];
    const savedCrmConsent = await crmConsent(context.supabase, data.businessId, data.channel, data.recipient);
    const block = reviewInvitationBlock({
      channel: data.channel,
      recipient: data.recipient,
      consent: data.consent,
      optOuts,
      ...(savedCrmConsent !== undefined ? { crmConsent: savedCrmConsent } : {}),
    });
    if (block) throw new Error(invitationBlockMessage(block));
    const { data: row, error } = await context.supabase.from("review_invitations").insert({
      business_id: data.businessId,
      channel: data.channel,
      recipient: data.recipient,
      language: data.language,
      message: data.message,
      consent: data.consent,
      consent_at: data.consent ? new Date().toISOString() : null,
      status: "prepared",
      created_by: context.userId,
    }).select("id").single();
    if (error || !row) throw new Error("Couldn't prepare this review invitation.");
    return { id: row.id, status: "prepared" as const };
  });

export const recordReviewInvitationHandoff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, invitationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertManager(context.supabase, data.businessId);
    const { data: row, error } = await context.supabase.from("review_invitations")
      .select("id, channel, recipient, consent, status")
      .eq("id", data.invitationId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (error || !row || row.status !== "prepared") throw new Error("This invitation is no longer ready to open.");
    const optOuts = row.recipient ? await optOutContacts(context.supabase, data.businessId) : [];
    const savedCrmConsent = await crmConsent(context.supabase, data.businessId, row.channel as ReviewInvitationChannel, row.recipient);
    const block = reviewInvitationBlock({
      channel: row.channel as ReviewInvitationChannel,
      recipient: row.recipient,
      consent: row.consent,
      optOuts,
      ...(savedCrmConsent !== undefined ? { crmConsent: savedCrmConsent } : {}),
    });
    if (block) throw new Error(invitationBlockMessage(block));
    const { data: updated, error: updateError } = await context.supabase.from("review_invitations").update({
      status: "handoff_opened",
      handoff_opened_at: new Date().toISOString(),
    }).eq("id", data.invitationId).eq("business_id", data.businessId).eq("status", "prepared").select("id").maybeSingle();
    if (updateError || !updated) throw new Error("Couldn't record the handoff. No message was sent.");
    return { ok: true, status: "handoff_opened" as const };
  });