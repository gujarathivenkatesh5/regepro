import { describe, expect, it } from "vitest";
import {
  computeIntelligenceBrief,
  extractDraftPlaceholders,
} from "@/lib/crm-intelligence";
import type { RecordFacts } from "@/lib/crm-prompts";

const NOW = Date.parse("2026-12-27T12:00:00Z");

const LEAD_BASE: RecordFacts = {
  business: {
    name: "ReviewGeniePro",
    category: "SaaS & Marketing",
    location: "Kurnool",
    description: "AI reviews, QR studio, loyalty stamp cards, and CRM pipeline.",
    services: [
      "AI Review Writing",
      "Digital Loyalty Stamp Cards",
      "Online Booking System",
      "CRM Pipeline",
    ],
  },
  actor: { name: "Venkatesh", role: "Business owner", isOwner: true },
  kind: "lead",
  name: "Sri Lakshmi Salon",
  stage: "New",
  source: "Walk-in",
  currency: "INR",
  interest: "More bookings and repeat loyalty visits",
  consent: "not given",
  hasConsent: false,
  contactChannels: ["Phone"],
  leadScore: 62,
  scoreBand: "warm",
  daysInStage: 4,
  ageDays: 4,
  overdueFollowUps: 1,
  openFollowUps: 1,
  activities: [],
  quotations: [],
};

describe("crm-intelligence", () => {
  it("diagnoses vertical, SLA breach, overdue follow-up, consent risk, and matched services", () => {
    const brief = computeIntelligenceBrief(LEAD_BASE, NOW);
    expect(brief.recipientKind).toBe("business");
    expect(brief.detectedVertical).toBe("Salon, Spa & Beauty");
    expect(brief.slaStatus).toBe("critical"); // 4d vs 1d SLA for New
    expect(brief.priority).toBe("urgent");
    expect(brief.momentum).toBe("silent");
    expect(brief.risks.some((r) => r.includes("No contact consent"))).toBe(true);
    expect(brief.risks.some((r) => r.includes("overdue follow-up"))).toBe(true);
    expect(brief.matchedServices.map((s) => s.service)).toContain("Digital Loyalty Stamp Cards");
    expect(brief.nextBestAction.action.toLowerCase()).toContain("permission");
  });

  it("flags service recovery ahead of pitching when customer feedback rating is low", () => {
    const { stage: _omitted, ...customerBase } = LEAD_BASE;
    const brief = computeIntelligenceBrief(
      {
        ...customerBase,
        kind: "customer",
        name: "Ananya Rao",
        status: "active",
        hasConsent: true,
        consent: "WhatsApp",
        overdueFollowUps: 0,
        feedbackSummary: "2 feedback entries, avg 2.5/5",
      },
      NOW,
    );
    expect(brief.momentum).toBe("declining");
    expect(brief.risks.some((r) => r.includes("Low average feedback"))).toBe(true);
    expect(brief.nextBestAction.action.toLowerCase()).toContain("service recovery");
  });

  it("respects Do Not Contact flag with lowest priority and zero outreach", () => {
    const brief = computeIntelligenceBrief(
      {
        ...LEAD_BASE,
        kind: "customer",
        status: "do_not_contact",
        hasConsent: false,
        consent: "do not contact",
        overdueFollowUps: 0,
      },
      NOW,
    );
    expect(brief.priority).toBe("low");
    expect(brief.nextBestAction.channel).toBe("None");
    expect(brief.risks.some((r) => r.includes("Do Not Contact"))).toBe(true);
  });

  it("flags won lead without linked customer record and past expected close date", () => {
    const won = computeIntelligenceBrief(
      { ...LEAD_BASE, stage: "Won", hasConsent: true, overdueFollowUps: 0 },
      NOW,
    );
    expect(won.risks.some((r) => r.includes("not linked to a customer"))).toBe(true);

    const overdueClose = computeIntelligenceBrief(
      { ...LEAD_BASE, stage: "Proposal", expectedClose: "2026-12-01", daysInStage: 2, overdueFollowUps: 0 },
      NOW,
    );
    expect(overdueClose.risks.some((r) => r.includes("already passed"))).toBe(true);
  });

  it("extracts unfinished bracket placeholders cleanly from drafts", () => {
    const found = extractDraftPlaceholders(
      "Hi team! Plan starts at [add price] — book here: [add demo link] or reply [YES]!",
    );
    expect(found).toContain("[add price]");
    expect(found).toContain("[add demo link]");
    expect(found).not.toContain("[YES]");
  });

  it("detects broader verticals across legal, travel, logistics, jewellery, pets, therapy, and NGO", () => {
    const cases: [string, string][] = [
      ["Sharma Legal & Tax Advisors", "Legal, Accounting, CA & Tax"],
      ["Orbit Tours & Visa Services", "Travel, Tours & Visa"],
      ["Deccan Freight Logistics", "Manufacturing, Wholesale & Logistics"],
      ["Kalyan Bridal Boutique", "Jewellery, Fashion & Apparel"],
      ["Happy Paws Veterinary Clinic", "Pets, Veterinary & Agriculture"],
      ["Paws & Tails Pet Grooming", "Pets, Veterinary & Agriculture"],
      ["MindBridge Counselling Centre", "Therapy, Counselling & Care Services"],
      ["Seva Community Foundation", "Nonprofit, Community & Spiritual"],
    ];
    for (const [name, expected] of cases) {
      expect(computeIntelligenceBrief({ ...LEAD_BASE, name }, NOW).detectedVertical).toBe(expected);
    }
  });

  it("computes accurate outreach phases so Initial contact is never confused with Follow-up", () => {
    const initial = computeIntelligenceBrief(LEAD_BASE, NOW);
    expect(initial.outreachPhase).toBe("initial");
    expect(initial.outreachPhaseLabel).toBe("Initial contact");
    expect(initial.outreachPhaseRule).toContain("FIRST-TIME");

    const followup = computeIntelligenceBrief(
      {
        ...LEAD_BASE,
        stage: "Contacted",
        lastActivityAt: "2026-12-26T10:00:00Z",
        activities: [{ when: "2026-12-26", kind: "call", summary: "Spoke with owner", outcome: "Asked for overview", done: true }],
      },
      NOW,
    );
    expect(followup.outreachPhase).toBe("followup");

    const quote = computeIntelligenceBrief(
      {
        ...LEAD_BASE,
        stage: "Proposal",
        quotations: [{ number: "QT-101", total: 15000, status: "sent", title: "Growth Plan" }],
      },
      NOW,
    );
    expect(quote.outreachPhase).toBe("quote_followup");

    const stale = computeIntelligenceBrief(
      {
        ...LEAD_BASE,
        stage: "Contacted",
        lastActivityAt: "2026-12-01T10:00:00Z",
        activities: [{ when: "2026-12-01", kind: "whatsapp", summary: "Sent intro", outcome: "", done: true }],
      },
      NOW,
    );
    expect(stale.outreachPhase).toBe("reengage");

    const recovery = computeIntelligenceBrief(
      { ...LEAD_BASE, kind: "customer", status: "active", hasConsent: true, feedbackSummary: "2 entries, avg 2.0/5" },
      NOW,
    );
    expect(recovery.outreachPhase).toBe("recovery");

    const dnc = computeIntelligenceBrief(
      { ...LEAD_BASE, kind: "customer", status: "do_not_contact", hasConsent: false, consent: "do not contact" },
      NOW,
    );
    expect(dnc.outreachPhase).toBe("do_not_contact");
  });

  it("treats returning existing customers submitting a new lead enquiry warmly, and blocks linked do_not_contact customers", () => {
    const returningLead = computeIntelligenceBrief(
      {
        ...LEAD_BASE,
        kind: "lead",
        stage: "New",
        existingCustomerStatus: "active",
        linkedCustomerSummary: "CUST-102 · Sri Lakshmi Salon",
        activities: [],
      },
      NOW,
    );
    expect(returningLead.outreachPhase).toBe("won_retention");
    expect(returningLead.outreachPhaseLabel).toBe("Existing customer · new enquiry");
    expect(returningLead.outreachPhaseRule).toContain("Returning existing customer");
    expect(returningLead.outreachPhaseRule).toContain("NEVER pitch them like a cold stranger");

    const returningBySummaryOnly = computeIntelligenceBrief(
      {
        ...LEAD_BASE,
        kind: "lead",
        stage: "Contacted",
        linkedCustomerSummary: "CUST-102 · Sri Lakshmi Salon",
        activities: [],
      },
      NOW,
    );
    expect(returningBySummaryOnly.outreachPhase).toBe("won_retention");
    expect(returningBySummaryOnly.outreachPhaseLabel).toBe("Existing customer · new enquiry");

    const linkedDnc = computeIntelligenceBrief(
      {
        ...LEAD_BASE,
        kind: "lead",
        stage: "New",
        existingCustomerStatus: "do_not_contact",
        linkedCustomerSummary: "CUST-999 · status: do_not_contact",
        activities: [],
      },
      NOW,
    );
    expect(linkedDnc.outreachPhase).toBe("do_not_contact");
    expect(linkedDnc.priority).toBe("low");
    expect(linkedDnc.nextBestAction.channel).toBe("None");
    expect(linkedDnc.risks.some((r) => r.includes("Do Not Contact"))).toBe(true);
  });
});
