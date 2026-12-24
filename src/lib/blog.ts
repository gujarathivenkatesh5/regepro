// Public blog/guides for the marketing site. Articles are practical guides written by our team;
// they never cite invented customers, numbers or testimonials. Covered by src/test/catalog.test.ts.

export interface BlogPost {
  slug: string;
  title: string;
  description: string;
  category: "Reviews" | "Local SEO" | "CRM" | "Team" | "Marketing";
  published: string; // YYYY-MM-DD
  readMinutes: number;
  sections: { heading: string; paragraphs: string[] }[];
  related: string[]; // catalog slugs
}

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: "how-to-get-more-google-reviews-without-fake-reviews",
    title: "How to get more Google reviews — without fake reviews",
    description: "A practical, rule-friendly way for local and growing businesses to collect more genuine Google reviews.",
    category: "Reviews", published: "2026-11-23", readMinutes: 5,
    related: ["ai-review-writer", "qr-review-marketing"],
    sections: [
      { heading: "Ask at the right moment", paragraphs: ["The best time to ask is right after a good experience — at billing, at delivery, or when a customer thanks you. A QR code at the counter makes the ask quick and natural."] },
      { heading: "Make it easy", paragraphs: ["Most customers are willing but do not know what to write. Letting them tick what they liked and giving them an editable draft removes that blank-page moment.", "Keep it in their language. A customer in Kurnool may prefer Telugu; one in Pune may prefer Marathi or English."] },
      { heading: "Never filter by rating", paragraphs: ["Google's policies do not allow review gating — sending only happy customers to Google. Let every customer reach your review page, and offer private feedback as an extra choice, not a replacement."] },
      { heading: "Never buy or script reviews", paragraphs: ["Paid or copy-pasted reviews can get removed and harm your listing. Drafts should only use what the customer chose, and the customer should post them personally."] },
    ],
  },
  {
    slug: "how-to-reply-to-negative-google-reviews",
    title: "How to reply to a negative Google review",
    description: "A calm, five-step way to answer unhappy customers in public and win back trust.",
    category: "Reviews", published: "2026-11-23", readMinutes: 4,
    related: ["review-reply-studio"],
    sections: [
      { heading: "Reply quickly and calmly", paragraphs: ["Future customers read your replies more than the complaint. A short, polite reply within a day shows you care."] },
      { heading: "Use a simple structure", paragraphs: ["Thank them, apologise for the experience, mention one specific step you are taking, invite them to contact you directly, and sign off with a name."] },
      { heading: "Avoid arguments and private details", paragraphs: ["Never share bills, phone numbers or health details in a public reply. Move the conversation to a call or message."] },
    ],
  },
  {
    slug: "qr-code-placement-ideas-for-shops-and-restaurants",
    title: "Where to place review QR codes in your shop or restaurant",
    description: "Counter, table, bill folder, packaging — which QR spots work best and why.",
    category: "Marketing", published: "2026-11-23", readMinutes: 3,
    related: ["qr-review-marketing", "staff-appreciation"],
    sections: [
      { heading: "Where customers wait", paragraphs: ["Billing counters, waiting areas and table tents are where customers have a free minute. Place the code at eye level with a short line like \"Liked your visit? Tell others.\""] },
      { heading: "Use separate codes to learn", paragraphs: ["Separate codes for the counter, tables and each staff member show which spot actually brings reviews and appreciation."] },
      { heading: "Print to last", paragraphs: ["Use a permanent link so you never need to reprint when you change details. Choose a size people can scan from about one metre."] },
    ],
  },
  {
    slug: "simple-lead-follow-up-system-for-small-businesses",
    title: "A simple lead follow-up system for small businesses",
    description: "Stop losing enquiries: stages, owners and follow-up dates that a small team can actually keep up with.",
    category: "CRM", published: "2026-11-23", readMinutes: 4,
    related: ["crm-software", "landing-page-builder"],
    sections: [
      { heading: "One place for every enquiry", paragraphs: ["Calls, walk-ins, WhatsApp and website forms should all land in one list. If it is not written down, it will be forgotten."] },
      { heading: "Give every lead an owner and a next date", paragraphs: ["A lead without an owner is nobody's job. A lead without a next follow-up date goes cold."] },
      { heading: "Record why you lost", paragraphs: ["Price, timing or no reply — noting the reason shows what to fix next month."] },
    ],
  },
  {
    slug: "staff-attendance-and-payroll-basics",
    title: "Staff attendance and payroll basics for growing teams",
    description: "How attendance, leave and overtime come together into a fair monthly payslip.",
    category: "Team", published: "2026-11-23", readMinutes: 4,
    related: ["hrms-software"],
    sections: [
      { heading: "Start with clean attendance", paragraphs: ["Check-in and check-out times from a shared clock avoid disputes. Flag late or missing entries for review instead of cutting pay automatically."] },
      { heading: "Agree pay rules in writing", paragraphs: ["Monthly, daily or hourly pay, allowances, deductions and overtime rates should be clear before the month starts."] },
      { heading: "Approve, then lock", paragraphs: ["Once a month's payroll is approved, lock it. Changes should need a deliberate reopen, so payslips stay trustworthy."] },
    ],
  },
  {
    slug: "email-sms-whatsapp-marketing-guide-for-local-businesses",
    title: "Email, SMS & WhatsApp marketing: which channel to use and when",
    description: "A practical comparison of Email, SMS, and WhatsApp for local shops, clinics, salons, hotels, and growing brands — basics to execution.",
    category: "Marketing", published: "2026-12-24", readMinutes: 6,
    related: ["email-sms-whatsapp-marketing", "qr-review-marketing", "digital-business-card"],
    sections: [
      { heading: "Pick the channel that fits the moment", paragraphs: ["Use WhatsApp for warm two-way conversations, review invites, digital shop enquiries, and voucher share cards. Use SMS for short, urgent alerts and appointment reminders that must reach phones even without data. Use Email for detailed quotes, gift cards, invoices, onboarding packets, and B2B proposals."] },
      { heading: "Start simple before connecting APIs", paragraphs: ["Begin with permanent QR codes and consented one-tap WhatsApp/SMS links — zero API approval delay. Add SMTP/Resend for direct email delivery, DLT-registered SMS gateways for automated reminders, and Meta WhatsApp Cloud API only when volume justifies approved templates."] },
      { heading: "Keep every message respectful and measurable", paragraphs: ["Always match the customer's language, keep one clear link per message, tag campaigns with ?src= codes, and never tie discounts to positive ratings or hide low ratings from Google."] },
    ],
  },
  {
    slug: "whatsapp-sms-dlt-consent-rules-india",
    title: "Consent, TRAI DLT, SPF/DKIM & WhatsApp template rules explained simply",
    description: "Plain-language compliance checklist for sending Email, SMS, and WhatsApp campaigns safely in India and abroad.",
    category: "Marketing", published: "2026-12-24", readMinutes: 5,
    related: ["email-sms-whatsapp-marketing"],
    sections: [
      { heading: "Email deliverability relies on DNS trust", paragraphs: ["Configure SPF, DKIM, and DMARC on your sending domain so Gmail and Outlook trust your messages. Honor unsubscribe requests immediately and never email scraped or purchased lists."] },
      { heading: "India SMS automation requires TRAI DLT", paragraphs: ["Register your Principal Entity ID, 6-character Header (Sender ID), and exact message Templates on a DLT portal before automated sends. Watch character encoding: English GSM-7 fits 160 characters per credit, while Indian scripts use Unicode at 70 characters per credit."] },
      { heading: "WhatsApp rewards opt-ins and penalizes spam", paragraphs: ["Free-form replies are allowed inside a 24-hour customer service window. Starting new conversations via WhatsApp Cloud API requires Meta-approved templates (Utility, Marketing, or Authentication) and strong user quality ratings. Avoid unofficial blast tools."] },
    ],
  },
  {
    slug: "agency-affiliate-student-ambassador-growth-guide",
    title: "Marketing playbooks for agencies, affiliates & student ambassadors",
    description: "How agencies, referral partners, and college students introduce ReviewGeniePro ethically using live QR demos, audits, and follow-ups.",
    category: "Marketing", published: "2026-12-24", readMinutes: 5,
    related: ["email-sms-whatsapp-marketing", "student-ambassadors", "qr-review-marketing"],
    sections: [
      { heading: "Agencies & white-label partners", paragraphs: ["Lead with a free Presence Audit or 30-second mobile QR demo instead of cold software pitches. Keep every client's contact list, DLT header, Meta account, and email domain isolated inside their own workspace, and report real scans, replies, leads, and redemptions monthly."] },
      { heading: "Affiliates & referral partners", paragraphs: ["Pick one or two niches you know well, record short screen walkthroughs of real features, disclose your referral link openly, and earn commission on real completed payments within the attribution window."] },
      { heading: "Student ambassadors & campus field sales", paragraphs: ["Our dedicated in-app Student Ambassador management module is planned and not built yet, so students start today via the live Affiliate Programme. Visit nearby shops safely during off-peak hours, let owners test the demo QR on their own phone, follow up politely with permission, and never collect cash fees personally."] },
    ],
  },
];

export function postBySlug(slug: string) { return BLOG_POSTS.find((p) => p.slug === slug); }
