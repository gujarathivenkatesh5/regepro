import { describe, expect, it } from "vitest";
import { invitationBlockMessage, reviewInvitationBlock } from "@/lib/review-invitation-rules";

describe("review invitation safeguards", () => {
  it("requires explicit consent for targeted invitations but not a generic link", () => {
    expect(reviewInvitationBlock({ channel: "whatsapp", recipient: "9876543210", consent: false, optOuts: [] })).toBe("consent_required");
    expect(reviewInvitationBlock({ channel: "link", recipient: "", consent: false, optOuts: [] })).toBeNull();
  });

  it("requires a valid recipient for the selected direct-message channel", () => {
    expect(reviewInvitationBlock({ channel: "email", recipient: "customer@example.com", consent: true, optOuts: [] })).toBeNull();
    expect(reviewInvitationBlock({ channel: "email", recipient: "not-an-email", consent: true, optOuts: [] })).toBe("invalid_email");
    expect(reviewInvitationBlock({ channel: "sms", recipient: "not a phone", consent: true, optOuts: [] })).toBe("invalid_phone");
  });

  it("blocks normalized contacts on the business opt-out list", () => {
    expect(reviewInvitationBlock({ channel: "whatsapp", recipient: "98765 43210", consent: true, optOuts: ["+91 98765 43210"] })).toBe("opted_out");
    expect(invitationBlockMessage("opted_out")).toContain("Don't send");
  });
  it("does not let a checkbox override missing CRM consent for a matched contact", () => {
    expect(reviewInvitationBlock({ channel: "email", recipient: "customer@example.com", consent: true, optOuts: [], crmConsent: false })).toBe("crm_consent_missing");
    expect(invitationBlockMessage("crm_consent_missing")).toContain("CRM");
  });
});