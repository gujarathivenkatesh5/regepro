import { isOptedOut, phoneDigits } from "./growth-rules";
import { EMAIL_RE, PHONE_RE } from "./review-rules";

export type ReviewInvitationChannel = "whatsapp" | "sms" | "email" | "link";
export type ReviewInvitationBlock = "opted_out" | "crm_consent_missing" | "consent_required" | "recipient_required" | "invalid_email" | "invalid_phone";

export function reviewInvitationBlock(input: {
  channel: ReviewInvitationChannel;
  recipient: string;
  consent: boolean;
  optOuts: string[];
  /** False means a matching CRM contact exists but has not consented to this channel. */
  crmConsent?: boolean;
}): ReviewInvitationBlock | null {
  const recipient = input.recipient.trim();
  if (recipient && isOptedOut(input.optOuts, recipient)) return "opted_out";
  if (input.crmConsent === false) return "crm_consent_missing";
  const targeted = input.channel !== "link" || !!recipient;
  if (targeted && !input.consent) return "consent_required";
  if (input.channel !== "link" && !recipient) return "recipient_required";
  if (input.channel === "email" && !EMAIL_RE.test(recipient)) return "invalid_email";
  if ((input.channel === "sms" || input.channel === "whatsapp") && (!PHONE_RE.test(recipient) || !phoneDigits(recipient))) return "invalid_phone";
  return null;
}

export function invitationBlockMessage(block: ReviewInvitationBlock): string {
  switch (block) {
    case "opted_out": return "This contact opted out. Don't send an invitation.";
    case "crm_consent_missing": return "The CRM shows this customer hasn't agreed to messages through this channel.";
    case "consent_required": return "Confirm that the customer agreed to receive this invitation.";
    case "recipient_required": return "Enter the customer's contact before opening a message app.";
    case "invalid_email": return "Enter a valid email address.";
    case "invalid_phone": return "Enter a valid phone number.";
  }
}