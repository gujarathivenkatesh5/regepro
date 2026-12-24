// Public knowledge-base data for Email, SMS & WhatsApp marketing and every audience playbook.
// Keep every product capability honest: distinguish built-in flows, optional provider setup,
// and planned modules (e.g. dedicated Student Ambassador portal). No raw emojis or invented stats.

export type MessagingChannelId = "email" | "sms" | "whatsapp";
export type AudienceId = "businesses" | "agencies" | "affiliates" | "student_ambassadors" | "marketers";
export type TemplateChannel = "whatsapp" | "sms" | "email";
export type TemplateAudience = "customers" | "agencies" | "affiliates" | "ambassadors" | "events";

export interface ChannelGuide {
  id: MessagingChannelId;
  name: string;
  tagline: string;
  statusLabel: string;
  statusTone: "live" | "setup";
  basics: string[];
  builtInToday: string[];
  providerSetup: string[];
  inDepthTopics: { heading: string; points: string[] }[];
  bestFor: string[];
  avoid: string[];
  keyMetrics: { metric: string; meaning: string }[];
}

export interface ComparisonRow {
  factor: string;
  email: string;
  sms: string;
  whatsapp: string;
}

export interface AudiencePlaybook {
  id: AudienceId;
  label: string;
  badge: string;
  statusTone: "live" | "planned";
  headline: string;
  whoIsThisFor: string;
  roughQuickStart: string[];
  channelMix: { channel: string; whenToUse: string }[];
  inDepthWorkflows: { heading: string; body: string }[];
  industryNotes?: { group: string; focus: string }[];
  dos: string[];
  donts: string[];
  primaryCta: { label: string; to: string };
  secondaryCta: { label: string; to: string };
}

export interface MessageTemplate {
  id: string;
  title: string;
  channel: TemplateChannel;
  audience: TemplateAudience;
  language: string;
  subject?: string;
  body: string;
  note: string;
}

export interface FundamentalBlock {
  id: string;
  title: string;
  level: string;
  summary: string;
  points: string[];
}

export interface ChecklistItem {
  id: string;
  group: "Compliance" | "Email" | "SMS" | "WhatsApp" | "Tracking & Launch";
  text: string;
}

export const MESSAGING_CHANNELS: ChannelGuide[] = [
  {
    id: "email",
    name: "Email Marketing & Invitations",
    tagline: "Best for detailed messages, receipts, offers, gift cards, newsletters, and white-label B2B outreach.",
    statusLabel: "Live (requires SMTP or Resend for direct sends)",
    statusTone: "setup",
    basics: [
      "Email gives you full space for formatting, images, links, invoices, gift cards, and clear storytelling without a tight character limit.",
      "It works worldwide without DLT templates or Meta 24-hour session rules — but inbox delivery depends heavily on sender reputation and authentication.",
      "Use email whenever the reader needs to keep a record: review invitations, quotations, vouchers, onboarding credentials, reports, or agency proposals.",
    ],
    builtInToday: [
      "Direct consented review invitation emails with server-side opt-out and CRM consent re-checks (English, Hindi, Telugu, Tamil, Kannada messages).",
      "Gift card, voucher, and coupon email sharing with branded layout and redeemable links.",
      "Account, owner login, invitation, and password reset emails powered by SMTP with optional Resend failover and background queue support.",
      "Email & Domain Center for admins to inspect DNS SPF/DMARC/MX records and send live test emails.",
      "White-label branded sender support for agencies and multi-business setups.",
      "Honest note: a drag-and-drop bulk newsletter broadcast builder is not built yet — use email today for direct invitations, offer sharing, transactional alerts, and agency/affiliate outreach.",
    ],
    providerSetup: [
      "Server-level sending uses your SMTP credentials (for example Hostinger SMTP, Brevo, Amazon SES, or Mailgun) or a Resend API key.",
      "Verify your domain's SPF, DKIM, and DMARC DNS records so emails land in Primary instead of Spam.",
      "Send test emails first, keep a consistent From name and reply-to address, and honor every unsubscribe request immediately.",
    ],
    inDepthTopics: [
      {
        heading: "Authentication & Deliverability (SPF, DKIM, DMARC)",
        points: [
          "SPF lists which mail servers are allowed to send on behalf of your domain.",
          "DKIM cryptographically signs each email so receivers know it was not altered in transit.",
          "DMARC tells Gmail/Outlook what to do when SPF or DKIM fails (start with p=none to monitor, then move to quarantine/reject).",
          "Warm up new sending domains gradually: message engaged contacts first before emailing large cold lists.",
        ],
      },
      {
        heading: "Structure That Actually Gets Read",
        points: [
          "Subject line (35–55 characters): state the benefit or context plainly — no misleading 'RE:' or all-caps spam triggers.",
          "Preview text: extend the subject line instead of repeating 'View in browser'.",
          "One primary call-to-action per email (for example: Share your honest review, Redeem voucher, or Book appointment).",
          "Include plain-text fallback alongside HTML so strict corporate and mobile clients still display every word cleanly.",
        ],
      },
      {
        heading: "List Hygiene & Legal Consent",
        points: [
          "Only email people who opted in, purchased, enquired, or have a valid business relationship.",
          "Suppress hard bounces and unsubscribes immediately — repeated bounces damage the entire domain.",
          "Follow India's DPDP Act principles (clear purpose, consent record, easy opt-out), plus CAN-SPAM / GDPR if emailing abroad.",
        ],
      },
      {
        heading: "Lifecycle Sequences Worth Building",
        points: [
          "Welcome email: explain what to expect and link your digital business card or booking page.",
          "Post-visit follow-up: thank the customer and share a neutral review + private feedback link.",
          "Voucher / gift card reminder: send before expiry so customers return to redeem.",
          "B2B / Agency sequence: intro email, short case/demo walkthrough, polite Day-4 follow-up, breakup note.",
        ],
      },
    ],
    bestFor: [
      "Detailed review invitations and thank-you notes",
      "Gift cards, vouchers, invoices, and quotations",
      "Monthly updates, guides, and loyalty summaries",
      "Agency white-label outreach and client proposals",
      "Longer educational sequences where readers save the link",
    ],
    avoid: [
      "Sending to scraped or bought email lists",
      "Hiding the unsubscribe or opt-out instruction",
      "Attaching giant files instead of linking to a fast landing page or voucher URL",
      "Writing fake urgency or incentivizing only 5-star reviews",
    ],
    keyMetrics: [
      { metric: "Delivery / Bounce rate", meaning: "How many emails reached servers vs bounced. Keep hard bounces under 2%." },
      { metric: "Open rate", meaning: "Rough signal of subject-line relevance and sender trust (privacy proxies can inflate opens)." },
      { metric: "Click-through rate (CTR)", meaning: "Percentage who tapped your review, booking, voucher, or landing-page link." },
      { metric: "Unsubscribe / Spam complaint rate", meaning: "Keep spam complaints well below 0.1% to protect domain reputation." },
    ],
  },
  {
    id: "sms",
    name: "SMS Marketing & Alerts",
    tagline: "Fast, universal reach on every mobile phone — even without internet or smartphone apps.",
    statusLabel: "Live handoff + SMS QR (API gateway optional)",
    statusTone: "setup",
    basics: [
      "SMS reaches every phone on earth — feature phones and smartphones alike — without needing WhatsApp or mobile data.",
      "It is ideal for short, time-sensitive nudges: appointment reminders, queue tokens, OTPs, short review links, and urgent closures.",
      "Because messages are short and strictly regulated in India (TRAI DLT), keep SMS crisp, clear, and always permission-based.",
    ],
    builtInToday: [
      "One-tap consented SMS review invitation handoff (`sms:` links pre-filled in English, Hindi, Telugu, Tamil, and Kannada) with opt-out and CRM consent validation.",
      "Universal QR Maker with SMS QR codes (scan to pre-fill a recipient number and message on the customer's phone).",
      "Bulk QR distribution contact import supporting `sms` channels alongside `whatsapp` and `email`.",
      "Configurable SMS gateway webhook (`SMS_PROVIDER_WEBHOOK_URL` + API key for Twilio, MSG91, or any HTTPS gateway) powering automated alerts when configured on the server.",
      "Honest note: automated bulk SMS sending requires connecting your own SMS provider account and completing DLT registration in India — otherwise use the built-in consented one-tap handoff.",
    ],
    providerSetup: [
      "Choose a reliable SMS gateway (for example MSG91, Twilio, Gupshup, Kaleyra, or an approved HTTPS webhook provider).",
      "For India (TRAI DLT): register your Principal Entity ID, 6-letter Sender ID (Header), and exact message Templates before sending automated SMS.",
      "Use Transactional/Service routes for OTPs, bookings, and receipts; Promotional routes must scrub DND numbers and respect allowed daytime hours.",
      "Configure the webhook URL and API key in your server environment or API & Integrations Center to activate automated sending.",
    ],
    inDepthTopics: [
      {
        heading: "India TRAI DLT Rules Made Simple",
        points: [
          "Entity ID: proves your business is legally registered on a telecom DLT portal (Jio, Airtel, Vi, BSNL, or PingConnect).",
          "Header (Sender ID): the 6-character code shown as sender (e.g., RGENIE). Pick one aligned with your business name.",
          "Template ID: every automated SMS must match an approved template word-for-word, with `{#var#}` placeholders for dynamic names, dates, or links.",
          "DND & Timing: promotional SMS in India is restricted to 9:00 AM–9:00 PM IST and cannot be sent to DND-registered numbers without explicit consent.",
        ],
      },
      {
        heading: "Character Counts, Parts & Unicode Cost",
        points: [
          "Standard English (GSM-7): 160 characters = 1 SMS credit. Longer messages split into 153-character parts.",
          "Indian languages (Hindi, Telugu, Tamil, Kannada) or special punctuation/symbols trigger Unicode: only 70 characters = 1 SMS credit (67 chars/part after split).",
          "Always test character count before launching a campaign — one stray curly quote or symbol can double or triple your bill.",
        ],
      },
      {
        heading: "Writing High-Converting Short SMS",
        points: [
          "Lead with your business name so the reader immediately trusts the sender.",
          "Keep to one message goal and one permanent short link (like your ReviewGeniePro `/review/<BID>` or `/booking/...` link).",
          "Add a clear opt-out line for promotional blasts (e.g., 'Reply STOP to opt out' or contact preference link).",
        ],
      },
      {
        heading: "When SMS Beats WhatsApp & Email",
        points: [
          "Older or rural customer segments who do not check email or WhatsApp frequently.",
          "Low-network venues, clinics, workshops, diagnostic labs, and urgent schedule changes.",
          "Backup delivery channel when an email bounces or a WhatsApp number is unavailable.",
        ],
      },
    ],
    bestFor: [
      "Appointment reminders and queue-token updates",
      "Urgent hours changes, closures, or delivery alerts",
      "Short review links for walk-in customers with SMS consent",
      "Backup reach for customers without WhatsApp or email",
    ],
    avoid: [
      "Sending automated promotional SMS without DLT approval in India",
      "Exceeding 1–2 promotional SMS per customer per month",
      "Putting long raw URLs or multi-paragraph text inside SMS",
      "Using Unicode symbols accidentally in English SMS (cuts limit from 160 to 70 chars)",
    ],
    keyMetrics: [
      { metric: "Delivery report (DLR) %", meaning: "Confirmed handoff to the customer's handset. Watch for DND or invalid-number failures." },
      { metric: "Credits per message", meaning: "Check GSM-7 vs Unicode split so cost per lead stays predictable." },
      { metric: "Link click / scan conversion", meaning: "Track clicks via `?src=sms` campaign codes on review or booking links." },
      { metric: "Opt-out rate", meaning: "A spike in STOP replies means frequency is too high or audience targeting is too broad." },
    ],
  },
  {
    id: "whatsapp",
    name: "WhatsApp Marketing & Share Flows",
    tagline: "Highest local engagement in India for conversations, QR sharing, reviews, bookings, gift cards, and sales.",
    statusLabel: "Live share/handoff + QR (Cloud API optional)",
    statusTone: "live",
    basics: [
      "In India and many global markets, WhatsApp is where customers already chat with shops, clinics, salons, hotels, agencies, and service providers.",
      "There are three tiers: Personal WhatsApp (do not use for bulk marketing), WhatsApp Business App (great for small teams replying manually with catalogs and labels), and WhatsApp Business Cloud API (needed for automated, large-scale, template-based campaigns).",
      "WhatsApp rewards helpful, two-way conversations and punishes cold spam quickly with user blocks and number restrictions.",
    ],
    builtInToday: [
      "One-tap consented WhatsApp review invitations (`wa.me` links in English, Hindi, Telugu, Tamil, and Kannada) with opt-out and CRM consent checks.",
      "Universal QR Maker for WhatsApp QR codes (customers scan and open a pre-filled chat straight to your number).",
      "Digital Business Card and Landing Page one-tap WhatsApp enquiry buttons plus Digital Shop product enquiry messages.",
      "Gift card, voucher, coupon, and referral sharing to WhatsApp with PNG card export, QR code, and pre-written copy.",
      "Booking and order WhatsApp reminder links and Agency storefront WhatsApp lead capture.",
      "Optional Meta WhatsApp Business Cloud API integration (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, WABA ID) for queued automated alerts when configured.",
    ],
    providerSetup: [
      "Immediate setup (no API needed): add your valid WhatsApp number in Business Setup to activate all `wa.me` invitations, digital cards, QR codes, and share buttons.",
      "Automated API setup (optional): create a Meta Business Portfolio, verify your business, add a dedicated phone number to WhatsApp Business Cloud API, generate a permanent System User token, and submit templates for Meta approval.",
      "Never mix unofficial browser-automation blast tools with your main business number — they frequently cause permanent WhatsApp bans.",
    ],
    inDepthTopics: [
      {
        heading: "The 24-Hour Window & Meta Template Categories",
        points: [
          "Free-form replies are allowed inside a 24-hour customer service window after the customer messages you first.",
          "To start a conversation outside 24 hours via Cloud API, you must use a Meta-approved Template Message.",
          "Utility templates: booking confirmations, receipts, order status, account updates.",
          "Marketing templates: offers, gift cards, festival greetings, win-back nudges (higher per-message pricing from Meta).",
          "Authentication templates: OTPs and login verification codes.",
        ],
      },
      {
        heading: "Opt-In, Quality Rating & Ban Protection",
        points: [
          "Always collect explicit WhatsApp opt-in (via checkout checkbox, QR scan, paper register, or enquiry form) before messaging.",
          "Meta assigns every API number a Quality Rating (Green / Yellow / Red) driven by blocks and spam reports.",
          "Keep messages warm, short, clearly branded, and include an easy 'Reply STOP to opt out' option for promotional broadcasts.",
          "Segment instead of blasting everyone: loyal repeat customers engage far better than cold contacts from two years ago.",
        ],
      },
      {
        heading: "Regional Languages & Two-Way Conversational Flow",
        points: [
          "Customers reply much faster when greeted in their preferred language (Telugu, Hindi, Tamil, Kannada, Marathi, English, or natural Romanized style).",
          "End your message with a tiny low-friction question or single link rather than a wall of text.",
          "Use WhatsApp Business Labels (New Lead, Follow-Up, Quote Sent, Review Requested, Repeat VIP) to keep manual chats organized alongside ReviewGeniePro CRM.",
        ],
      },
      {
        heading: "Click-to-WhatsApp & QR Standee Funnels",
        points: [
          "Pair table tents, bill folders, parcel stickers, and Instagram/Facebook ads with a WhatsApp QR or pre-filled enquiry link.",
          "Use ReviewGeniePro source tags (`?src=wa-oct` or campaign QR codes) so you can trace which message actually brought scans, drafts, leads, or orders.",
        ],
      },
    ],
    bestFor: [
      "Friendly post-visit review invitations and customer support",
      "Sharing digital business cards, gift cards, vouchers, and referral links",
      "Digital shop enquiries, quotes, bookings, and order confirmations",
      "Agency client demos, affiliate sharing, and local shop follow-ups",
    ],
    avoid: [
      "Using unofficial bulk WhatsApp blaster extensions or cracked apps",
      "Messaging strangers who never opted in or met your business",
      "Copying huge 15-line paragraphs with multiple confusing links",
      "Offering discounts in exchange for specifically '5-star' reviews",
    ],
    keyMetrics: [
      { metric: "Read & Reply rate", meaning: "The strongest signal of healthy targeting — high replies lift sender trust." },
      { metric: "Block / Report rate", meaning: "Keep near zero. Rising blocks lower quality rating and risk restrictions." },
      { metric: "Click → Review / Lead / Sale", meaning: "Track using `?src=whatsapp` or dedicated campaign QR codes." },
      { metric: "Cost per conversation (API)", meaning: "Meta bills by conversation/template category — measure return, not just sends." },
    ],
  },
];

export const CHANNEL_COMPARISON: ComparisonRow[] = [
  {
    factor: "Best role",
    email: "Detailed content, records, vouchers, B2B proposals",
    sms: "Urgent alerts, reminders, universal reach without data",
    whatsapp: "Two-way chats, local trust, media cards, fast replies",
  },
  {
    factor: "Reach requirements",
    email: "Needs email address + inbox hygiene",
    sms: "Any mobile phone (no app or internet required)",
    whatsapp: "Smartphone + WhatsApp installed + data",
  },
  {
    factor: "Length & media",
    email: "Unlimited formatted text, images, PDFs, links",
    sms: "160 chars (English) / 70 chars (Indian scripts) per part",
    whatsapp: "Rich text, images, PNG cards, QR, location, catalogs",
  },
  {
    factor: "Compliance / approval",
    email: "Opt-in, unsubscribe, SPF/DKIM/DMARC, DPDP/GDPR",
    sms: "India TRAI DLT (Entity, Header, Template), DND scrub",
    whatsapp: "Explicit opt-in, 24h window, Meta-approved templates (API)",
  },
  {
    factor: "Typical cost model",
    email: "Low cost per send (SMTP / ESP tier)",
    sms: "Per SMS part (higher for Unicode / Indian scripts)",
    whatsapp: "Free on manual wa.me; Meta category pricing on Cloud API",
  },
  {
    factor: "In ReviewGeniePro today",
    email: "Direct review invites, offer/gift-card email, DNS/test center, white-label sender (SMTP/Resend)",
    sms: "Consented one-tap handoff, SMS QR, bulk import, optional gateway webhook for alerts",
    whatsapp: "Consented one-tap handoff, WA QR, card/shop/voucher/referral shares, optional Cloud API",
  },
];

export const AUDIENCE_PLAYBOOKS: AudiencePlaybook[] = [
  {
    id: "businesses",
    label: "All Businesses",
    badge: "Live today",
    statusTone: "live",
    headline: "Turn walk-ins, enquiries, and past buyers into genuine reviews and repeat sales",
    whoIsThisFor:
      "Local shops, clinics, hospitals, dentists, restaurants, cafes, salons, spas, hotels, jewellers, photographers, coaching centres, real estate, auto garages, gyms, home services, B2B offices, and multi-branch brands across all 50+ supported categories.",
    roughQuickStart: [
      "Add your mobile number, WhatsApp number, email, Google review link, and permanent ReviewGeniePro QR code during setup.",
      "Ask right after a great moment using your counter/table QR or a consented WhatsApp/SMS/Email link — never filter out unhappy customers.",
      "Reply to every public review inside Review Reply Studio and follow up private feedback quickly via phone or WhatsApp.",
      "Enable Loyalty Stamps or Gift Cards / Vouchers and share them over WhatsApp or Email to bring customers back.",
      "Review Insights weekly to see which staff member, branch, service, or `?src=` channel generates the most feedback and leads.",
    ],
    channelMix: [
      { channel: "WhatsApp", whenToUse: "Same-day thank-you, review invite, booking/order reminder, voucher share, digital shop enquiries." },
      { channel: "SMS", whenToUse: "Short appointment reminders, queue tokens, urgent closures, or customers without WhatsApp." },
      { channel: "Email", whenToUse: "Invoices, quotations, gift cards, detailed packages, corporate clients, and monthly updates." },
    ],
    inDepthWorkflows: [
      {
        heading: "1. The Post-Visit Review Loop (Zero Review Gating)",
        body: "Place printed business and staff QR codes where customers pause (billing counter, waiting lounge, packaging). For customers who explicitly opted in, send one polite WhatsApp, SMS, or Email link within 2–24 hours in their preferred language. Every star rating keeps Google Reviews accessible, and private feedback stays available alongside it.",
      },
      {
        heading: "2. Booking, Order & No-Show Reduction",
        body: "Send a confirmation immediately after booking (Email or WhatsApp), a short reminder 3–24 hours before (SMS or WhatsApp), and a polite post-service check-in afterward. Fewer no-shows immediately recover lost daily revenue.",
      },
      {
        heading: "3. Loyalty, Occasions & Win-Back Campaigns",
        body: "Segment repeat customers from one-time buyers inside CRM. Share digital stamp cards, birthday/anniversary greetings, seasonal vouchers, or a gentle 60-day 'We miss you' note with customers who granted promotional consent.",
      },
    ],
    industryNotes: [
      { group: "Food, Cafes & Bakeries", focus: "Table/bill QR, WhatsApp order enquiries, combo voucher drops, weekend reminder nudges." },
      { group: "Hospitals, Clinics & Dentists", focus: "Strict consent & privacy (no health details in public replies), SMS/WhatsApp appointment reminders, calm consultation follow-ups." },
      { group: "Salons, Spas & Fitness", focus: "Staff QR scorecards, monthly package renewals, rebooking nudges, birthday/festive gift cards." },
      { group: "Retail, Jewellery & Fashion", focus: "New-collection WhatsApp/Email cards, catalog QR, loyalty stamp rewards, wedding-season enquiry follow-up." },
      { group: "Photography, Hotels & Events", focus: "Delivery email + gallery link, gentle post-event review invite, referral sharing with family groups." },
      { group: "Education, Auto & Home Services", focus: "Parent/student WhatsApp reminders, service-due SMS alerts, quotation emails tied to CRM stages." },
    ],
    dos: [
      "Always ask in the customer's natural language (English, Hindi, Telugu, Tamil, Kannada, and more).",
      "Keep every message short, personal, and tied to a single clear link.",
      "Capture explicit opt-in consent and immediately honor opt-outs.",
    ],
    donts: [
      "Never hide Google Reviews for low ratings or buy/script fake reviews.",
      "Never share medical details, bills, or phone numbers in public review replies.",
      "Never spam the same customer every week with identical promo blasts.",
    ],
    primaryCta: { label: "Start 7-day free trial", to: "/register" },
    secondaryCta: { label: "Explore all features", to: "/features" },
  },
  {
    id: "agencies",
    label: "Agencies & White-Label",
    badge: "Live today",
    statusTone: "live",
    headline: "Package reviews, QR marketing, and messaging workflows under your own brand",
    whoIsThisFor:
      "Digital marketing agencies, local SEO freelancers, social media managers, web studios, PR consultants, signage/print vendors, and franchise operators managing multiple client businesses.",
    roughQuickStart: [
      "Apply on the Partners page to activate white-label branding, custom domain storefront, and wholesale pricing tiers.",
      "Bundle ReviewGeniePro with your monthly retainers: Google profile support, QR standees, reply studio, landing pages, and messaging setup.",
      "Build your ready-to-send WhatsApp + Email outreach sequence using the Free Review & Presence Audit (`/audit`) as a low-friction opener.",
      "Onboard each client into their own isolated business workspace with their own sender name, language defaults, and permissions.",
      "Deliver monthly reports showing real QR scans, review drafts, private feedback resolved, leads captured, and voucher redemptions.",
    ],
    channelMix: [
      { channel: "Email", whenToUse: "Cold/warm B2B proposals, audit PDFs, monthly ROI summaries, DNS/sender onboarding guides." },
      { channel: "WhatsApp", whenToUse: "Quick demo links, voice notes, storefront previews, client approvals, and fast retainer closes." },
      { channel: "SMS", whenToUse: "Optional appointment/service alerts configured inside clients who need high-reach reminders." },
    ],
    inDepthWorkflows: [
      {
        heading: "1. The Audit-First Client Acquisition Funnel",
        body: "Instead of pitching software blindly, share a quick Free Review & Presence Audit (`/audit`) or show a 30-second mobile demo of the customer QR flow. Send the summary via Email for decision-makers and follow up politely on WhatsApp.",
      },
      {
        heading: "2. Setting Up Client Messaging Safely",
        body: "Keep every client's customer list, consent logs, and opt-outs strictly separated inside their own business tenant. Help clients configure their own DLT header (for SMS), Meta Business Portfolio (for WhatsApp Cloud API), and verified domain SPF/DKIM/DMARC (for Email) so reputation stays isolated.",
      },
      {
        heading: "3. Pricing & Retention Strategy",
        body: "Charge a simple monthly retainer combining platform access + done-for-you QR printing + reply approval + one monthly campaign/offer setup. Sticky operational tools (CRM, booking reminders, loyalty stamps, staff QR scorecards) dramatically reduce client churn.",
      },
    ],
    dos: [
      "Explain clearly to clients what is built-in vs what needs third-party SMS/WhatsApp API approval.",
      "Show real activity (scans, leads, replies, redemptions) every month — never promise guaranteed Google rankings.",
      "Keep wholesale margins transparent and document onboarding steps per client.",
    ],
    donts: [
      "Never reuse one client's WhatsApp/Email sender reputation or contact list for another client.",
      "Never promise clients a fixed number of 5-star reviews or fake review growth.",
      "Never deploy unofficial bulk WhatsApp automation scripts on client phone numbers.",
    ],
    primaryCta: { label: "Agency & White-Label Partners", to: "/partners" },
    secondaryCta: { label: "Try Free Presence Audit", to: "/audit" },
  },
  {
    id: "affiliates",
    label: "Affiliates & Referrers",
    badge: "Live today",
    statusTone: "live",
    headline: "Earn recurring or referral commission by sharing honest demos with real businesses",
    whoIsThisFor:
      "Consultants, creators, YouTubers, community admins, software resellers, B2B freelancers, printing shop owners, and anyone who knows local business owners and wants to earn on real paid subscriptions.",
    roughQuickStart: [
      "Join the Affiliate Programme (`/affiliate`) and wait for approval — once approved, you receive your personal referral link, downloadable QR code, and assigned coupons if eligible.",
      "Pick 1–2 niches you already understand (for example clinics, salons, restaurants, or coaching centres) instead of pitching everyone generically.",
      "Share a real demo link or walk a shop owner through scanning a demo QR code right on their phone.",
      "Follow up gently via WhatsApp or Email within 3–5 days with the exact problem ReviewGeniePro solves for their category.",
      "Track clicks, sign-ups, real paid conversions, commissions, and payouts directly inside your Affiliate dashboard.",
    ],
    channelMix: [
      { channel: "WhatsApp", whenToUse: "Warm 1-to-1 intros, demo link sharing, voice-note follow-ups, and approved local-business groups." },
      { channel: "Email", whenToUse: "Newsletter features, written tutorials, agency/owner comparison posts, and B2B referral lists." },
      { channel: "SMS", whenToUse: "Simple short follow-up after an in-person meeting or event booth chat (only with permission)." },
    ],
    inDepthWorkflows: [
      {
        heading: "1. Content That Converts Better Than Raw Links",
        body: "Record a 45-second screen walkthrough showing: scan QR -> pick stars & highlights -> edit honest AI draft -> copy to Google. Show how staff QR cards and digital business cards work. Always put your personal referral link or QR neatly in the description/caption.",
      },
      {
        heading: "2. 30-Day Attribution & Coupon Strategy",
        body: "Commission tracks on real, completed payments by businesses registering through your link or assigned coupon within the attribution window. Refunded payments reverse automatically, and affiliates never receive private customer data of referred businesses.",
      },
      {
        heading: "3. Multi-Touch Ethical Follow-Up",
        body: "Day 1: Short intro + 30s demo link. Day 3: Quick question asking which category/branch they run. Day 7: Share the `/marketing-guide` or `/audit` page as free value. Stop if they decline.",
      },
    ],
    dos: [
      "Disclose your referral/affiliate relationship honestly when posting publicly.",
      "Demonstrate real features without exaggerating earnings or Google ranking guarantees.",
      "Respect group rules and permission before sharing links in WhatsApp/Telegram communities.",
    ],
    donts: [
      "Never create self-referrals, fake accounts, or spam unsolicited numbers.",
      "Never claim to be an employee or promise unauthorized discounts.",
      "Never run misleading ads pretending to be Google official support.",
    ],
    primaryCta: { label: "Join Affiliate Programme", to: "/affiliate-program" },
    secondaryCta: { label: "Open Affiliate Dashboard", to: "/affiliate" },
  },
  {
    id: "student_ambassadors",
    label: "Student Ambassadors & Field Sales",
    badge: "Dedicated module planned · Start via Affiliate today",
    statusTone: "planned",
    headline: "Learn real-world digital marketing & sales by helping local businesses around your campus",
    whoIsThisFor:
      "College students, MBA/BBA/CS/marketing learners, campus club leads, NSS/E-Cell volunteers, part-time field reps, and recent graduates who want hands-on experience in local business marketing, QR demos, WhatsApp/Email pitching, and ethical sales.",
    roughQuickStart: [
      "Important status note: the dedicated in-app Student Ambassador management module (campus applications, leaderboards & field-sales assignments) is currently planned and not built yet. Today, students and field reps start directly through the live Affiliate Programme (`/affiliate-program`).",
      "Once approved, save your personal referral QR code on your phone home screen and learn the 60-second demo flow before visiting any business.",
      "List 15–20 real local businesses near your college or town: cafes, bakeries, salons, gyms, PG/hostels, stationery/xerox shops, coaching centres, clinics, and mobile repair stores.",
      "Visit during calm off-peak hours (for example 3–5 PM for cafes/salons), ask politely for 2 minutes with the owner or manager, and let them try the demo QR on their own phone.",
      "If they are interested, collect permission to WhatsApp/SMS your referral link + guide, log your own simple follow-up sheet, and check back politely once.",
    ],
    channelMix: [
      { channel: "In-person + QR", whenToUse: "Highest trust for students visiting neighbourhood shops — show the live demo on mobile first." },
      { channel: "WhatsApp", whenToUse: "Send the demo link, your referral link/QR, and a short 3-line summary immediately after a shop agrees." },
      { channel: "Email / SMS", whenToUse: "Use email for college incubation cells/chains/coaching institutes; use short SMS only if they prefer calls/text over WhatsApp." },
    ],
    inDepthWorkflows: [
      {
        heading: "1. The 60-Second Local Shop Demo Script",
        body: "Greet politely -> 'Hi, I am a local student helping shops in [Area] make it super easy for happy customers to share honest Google reviews. Can I show a 30-second demo on your phone?' -> Let them scan the demo QR, tap a service, see the editable draft, and explain that it never hides negative ratings and also gives them a digital business card and QR poster.",
      },
      {
        heading: "2. How to Handle Common Questions Honestly",
        body: "'Does it post fake reviews?' -> No, customers pick what happened and edit every word before posting themselves. 'What does it cost?' -> Show the public `/pricing` page (7-day free trial, no card required to start). 'Can you do custom pricing or setup for us?' -> Connect them with our team via `/contact` or official WhatsApp.",
      },
      {
        heading: "3. Real Skills You Build (Beyond Commissions)",
        body: "Students gain practical portfolio experience in local SEO basics, WhatsApp/Email/SMS copywriting, QR funnel tracking, consultative discovery, ethical compliance (no spam/no gating), and conversion measurement — skills directly valued by agencies, startups, and SaaS teams.",
      },
      {
        heading: "4. What the Planned Dedicated Ambassador Module Will Add",
        body: "On the platform roadmap: structured student applications, college/campus territories, assigned field leads, milestone trackers, and dedicated ambassador commission views. Until launched, all tracking, QR codes, and payouts run cleanly inside the live Affiliate Programme.",
      },
    ],
    dos: [
      "Always introduce yourself honestly as a student/independent referral partner — never impersonate staff or Google.",
      "Visit safely during daytime hours, carry valid college ID, and respect 'No' immediately with a smile.",
      "Keep all promises aligned with live features on `/features` and `/pricing`.",
    ],
    donts: [
      "Never collect cash subscription fees personally — businesses pay directly on the official checkout page.",
      "Never ask for a shop owner's personal passwords, OTPs, or Google login credentials.",
      "Never spam student WhatsApp groups or scrape phone numbers from Google Maps to blast messages.",
    ],
    primaryCta: { label: "Start via Affiliate Programme", to: "/affiliate-program" },
    secondaryCta: { label: "Contact partnerships team", to: "/contact" },
  },
  {
    id: "marketers",
    label: "Marketing Teams & Everyone",
    badge: "Live today",
    statusTone: "live",
    headline: "Connect offline QR, paid ads, SEO, CRM, and Email/SMS/WhatsApp into one measurable funnel",
    whoIsThisFor:
      "In-house marketing managers, founders, growth hackers, event organizers, sales teams, creators, and anyone wanting a complete rough-to-pro playbook for turning attention into tracked customer growth.",
    roughQuickStart: [
      "Create one clear campaign code per channel (for example `?src=insta-reel`, `?src=bill-qr`, `?src=wa-oct`, `?src=email-launch`) so reports never blur together.",
      "Point every campaign to the right landing page (`/p/<businessId>/<slug>`), booking page, digital card, or Free Audit (`/audit`).",
      "Capture enquiries with explicit consent checkboxes for Email, SMS, and WhatsApp follow-up straight into the CRM pipeline.",
      "Use AI Content Studio to draft grounded copy variations from real business facts — always edit and verify before publishing.",
      "Measure end-to-end conversions weekly: Impressions -> Scans/Clicks -> Leads/Drafts -> Qualified/Bookings -> Real Paid Revenue.",
    ],
    channelMix: [
      { channel: "WhatsApp", whenToUse: "Fastest response to warm ad clicks, event sign-ups, voucher drops, and referral loops." },
      { channel: "SMS", whenToUse: "Day-of event reminders, webinar/workshop alerts, time-sensitive operational updates." },
      { channel: "Email", whenToUse: "Top-of-funnel guides, lead nurturing sequences, retargeting summaries, stakeholder reports." },
    ],
    inDepthWorkflows: [
      {
        heading: "1. Full-Funnel Channel Orchestration",
        body: "Use Discovery (SEO, India directory pages, Instagram/YouTube Reels, QR posters, Paid Ads) to pull people to a fast Landing Page or Digital Card -> capture consent -> confirm immediately via Email/WhatsApp -> remind via SMS/WhatsApp -> close inside CRM -> invite an honest review & loyalty card after delivery.",
      },
      {
        heading: "2. Practical A/B Testing Without Overcomplicating",
        body: "Change only ONE variable per test (subject line, opening sentence, send time, or CTA wording). Wait until enough recipients see each version before picking a winner. Record learnings in a simple weekly sheet so your copy improves every month.",
      },
      {
        heading: "3. Real ROI Formula Anyone Can Check",
        body: "Profitable marketing = (Revenue from tracked customers - Discounts/Vouchers - Message/Ad Spend) / Spend. Ignore vanity metrics like raw sends or unverified impressions when evaluating campaign budgets.",
      },
    ],
    dos: [
      "Match message tone to intent: helpful & brief for cold clicks, personal & detailed for warm leads.",
      "Keep landing pages mobile-first, fast, and focused on one action.",
      "Check Website SEO Audit and permanent redirect rules so old QR/campaign links never break.",
    ],
    donts: [
      "Never run ad tracking or promotional messaging without respecting consent preferences.",
      "Never let AI invent prices, testimonials, certifications, or guaranteed outcomes.",
      "Never send all traffic to a generic homepage when a focused offer/landing page converts far better.",
    ],
    primaryCta: { label: "Explore live features", to: "/features" },
    secondaryCta: { label: "Read all blog guides", to: "/blog" },
  },
];

export const MESSAGE_TEMPLATES: MessageTemplate[] = [
  {
    id: "rev-wa-en",
    title: "Post-Visit Review Invite (Neutral, English)",
    channel: "whatsapp",
    audience: "customers",
    language: "English",
    body: "Hi [Name], thank you for visiting [Business Name] today! Your honest feedback helps us improve — whether everything went smoothly or something could be better. If you have 30 seconds, you can share it here: [Review Link]\n\nReply STOP if you prefer not to receive messages.",
    note: "Policy-safe: neutral wording, invites honest feedback at every rating, includes opt-out.",
  },
  {
    id: "rev-wa-hi",
    title: "Post-Visit Review Invite (Hindi)",
    channel: "whatsapp",
    audience: "customers",
    language: "Hindi",
    body: "नमस्ते [नाम], [बिज़नेस का नाम] चुनने के लिए धन्यवाद! आपकी ईमानदार राय हमें बेहतर बनने में मदद करती है — अच्छा अनुभव हो या सुधार का सुझाव। समय हो तो यहाँ साझा करें: [Review Link]",
    note: "Use only for customers who opted in to WhatsApp updates.",
  },
  {
    id: "rev-wa-te",
    title: "Post-Visit Review Invite (Telugu)",
    channel: "whatsapp",
    audience: "customers",
    language: "Telugu",
    body: "నమస్తే [పేరు], [వ్యాపారం పేరు]ని ఎంచుకున్నందుకు ధన్యవాదాలు! మీ నిజాయితీ అభిప్రాయం మాకు మెరుగుపడటానికి సహాయపడుతుంది — మంచిదైనా, మెరుగుపడాల్సినదైనా. వీలైతే ఇక్కడ పంచుకోండి: [Review Link]",
    note: "Matches ReviewGeniePro's neutral review invitation tone.",
  },
  {
    id: "rev-sms-en",
    title: "Short Post-Visit Review Invite (GSM-7 Safe)",
    channel: "sms",
    audience: "customers",
    language: "English",
    body: "[Business Name]: Thanks for visiting! Share your honest feedback here: [Short Link] Reply STOP to opt out.",
    note: "Under 160 ASCII characters (1 SMS credit). Register matching DLT template before automated India sends.",
  },
  {
    id: "book-sms-en",
    title: "Appointment / Booking Reminder",
    channel: "sms",
    audience: "customers",
    language: "English",
    body: "[Business Name]: Reminder for your appointment on [Date] at [Time]. Need to reschedule? Call [Phone] or view: [Link]",
    note: "Ideal Utility/Transactional template to reduce no-shows.",
  },
  {
    id: "rev-email-en",
    title: "Post-Service Thank-You & Review Request",
    channel: "email",
    audience: "customers",
    language: "English",
    subject: "Thank you for choosing [Business Name]",
    body: "Hi [Name],\n\nThank you for visiting [Business Name] for [Service]. We appreciate your time and trust.\n\nIf you have a minute, please share your honest feedback — positive or constructive — using this link:\n[Review Link]\n\nIf anything needed attention, you can also reply directly to this email and our team will help right away.\n\nWarm regards,\n[Your Name]\n[Business Name]",
    note: "Clear subject, single CTA, welcomes both public reviews and private replies.",
  },
  {
    id: "voucher-wa-en",
    title: "Gift Card / Voucher / Offer Share",
    channel: "whatsapp",
    audience: "customers",
    language: "English",
    body: "Hi [Name]! We created a special [Offer/Gift Card Name] for you at [Business Name].\nCode: [CODE]\nValid until: [Date]\nShow this message or claim here: [Link]\n\nReply STOP to opt out of promo messages.",
    note: "Requires promotional opt-in before sending.",
  },
  {
    id: "winback-email-en",
    title: "Friendly 60-Day Customer Check-In",
    channel: "email",
    audience: "customers",
    language: "English",
    subject: "Checking in from [Business Name]",
    body: "Hi [Name],\n\nIt has been a while since your last visit to [Business Name], and we hope everything is going well.\n\nWhenever you are ready for your next [Service/Order], you can view our updated timings and book in one tap here:\n[Booking or Card Link]\n\nTo stop receiving occasional updates from us, simply reply with UNSUBSCRIBE.\n\nBest,\n[Business Name]",
    note: "Helpful check-in rather than pushy discounts.",
  },
  {
    id: "agency-email-en",
    title: "Agency Outreach Pitch (Email)",
    channel: "email",
    audience: "agencies",
    language: "English",
    subject: "Quick idea to help [Business Name] capture more honest reviews",
    body: "Hi [Owner Name],\n\nI noticed [Business Name] serves customers in [City], and many happy customers leave without posting a Google review simply because they are not sure what to write.\n\nAt [Agency Name], we set up a simple QR standee + optional AI drafting flow (plus private feedback & digital card) so customers can share genuine reviews in their own language in under a minute.\n\nHappy to share a 2-minute live demo or free presence audit tailored to [Business Name] — would tomorrow afternoon work?\n\nBest regards,\n[Your Name]\n[Agency Name]",
    note: "Value-first B2B email — never promise fake ratings or guaranteed rankings.",
  },
  {
    id: "agency-wa-en",
    title: "Agency Warm Follow-Up (WhatsApp)",
    channel: "whatsapp",
    audience: "agencies",
    language: "English",
    body: "Hi [Owner Name], this is [Your Name] from [Agency Name]. Sharing a quick 30-sec sample of the QR review + digital card flow we build for [Category] businesses in [City]: [Demo Link]. Happy to walk you through it if helpful!",
    note: "Short, respectful, ideal after an initial call, intro, or email.",
  },
  {
    id: "affiliate-wa-en",
    title: "Affiliate Referral Intro (WhatsApp)",
    channel: "whatsapp",
    audience: "affiliates",
    language: "English",
    body: "Hi [Name], wanted to share a tool I recommend for local businesses called ReviewGeniePro. Customers scan a QR, pick what they liked, and get an honest editable draft in English/Hindi/Telugu/Tamil — plus digital cards, CRM, and staff QR codes.\n\n(Disclosure: this is my referral link.) Free 7-day trial here: [Your Affiliate Link]",
    note: "Transparent referral disclosure builds long-term trust.",
  },
  {
    id: "ambassador-wa-en",
    title: "Student Ambassador Post-Visit Follow-Up (WhatsApp)",
    channel: "whatsapp",
    audience: "ambassadors",
    language: "English",
    body: "Hello [Owner Name], thank you for taking 2 minutes to speak with me at [Shop Name] earlier! I am [Your Name], a student from [College Name] sharing ReviewGeniePro demos with local businesses in [Area].\n\nHere is the live demo link and 7-day free trial (my referral link): [Your Affiliate Link]\nLet me know if you'd like me to walk through setup with you on your phone!",
    note: "Honest intro, follows a real in-person visit with permission.",
  },
  {
    id: "event-sms-en",
    title: "Event / Workshop Reminder (SMS)",
    channel: "sms",
    audience: "events",
    language: "English",
    body: "[Brand]: Reminder — [Event Name] starts at [Time] today at [Venue/Link]. Check in with your QR: [Short Link] Reply STOP to opt out.",
    note: "Great for campus sessions, expos, webinars, and store launches.",
  },
];

export const MARKETING_FUNDAMENTALS: FundamentalBlock[] = [
  {
    id: "consent",
    title: "1. Consent, Privacy & Platform Rules",
    level: "Essential Basics",
    summary: "Great marketing lasts years because people actually want to hear from you.",
    points: [
      "Collect clear opt-in separately for promotional Email, SMS, and WhatsApp — keep the date/source recorded.",
      "Honor opt-outs immediately across all three channels; ReviewGeniePro re-checks opt-out lists and CRM consent on review invitations.",
      "Follow Google's review policy: no review gating (never hide Google on low stars), no paid/fake/scripted reviews.",
      "Respect regional laws: India DPDP Act & TRAI DLT for SMS, GDPR/CAN-SPAM for international recipients.",
    ],
  },
  {
    id: "qr-funnel",
    title: "2. Connecting Offline QR to Online Channels",
    level: "Core Workflow",
    summary: "Bridge real-world counters, bills, and events straight into tracked digital conversations.",
    points: [
      "Use permanent ReviewGeniePro links (`/review/<BID>`, `/card/<BID>`, `/go/<code>`) so printed posters never go dead.",
      "Place QR codes at eye level where customers naturally wait — billing desk, dining tables, delivery bags, reception.",
      "Create separate QR codes per staff member, branch, or campaign so reports show which spot drives actual scans and reviews.",
      "Offer a one-tap WhatsApp or Email option right next to the QR for customers who prefer completing later.",
    ],
  },
  {
    id: "segmentation",
    title: "3. Segmentation & Smart Send Timing",
    level: "Growth Level",
    summary: "Sending the right note to a smaller group always outperforms blasting everyone.",
    points: [
      "Split contacts by: first-time vs repeat VIP, service category, branch/city, booking status, and language preference.",
      "Review requests work best within 2–24 hours of a completed service while details are still fresh.",
      "Keep promotional frequency calm (typically 1–2 SMS/WhatsApp promos per month, plus timely transactional alerts).",
      "In India, schedule promotional SMS and WhatsApp broadcasts during polite daytime hours (9 AM–8:30 PM IST).",
    ],
  },
  {
    id: "language",
    title: "4. Copywriting & Multilingual Reach",
    level: "Practical Craft",
    summary: "Write like a helpful human neighbor, not a stiff corporate robot.",
    points: [
      "Lead with who is writing, why you are reaching out, and one single next step.",
      "Match the reader's language (English, Hindi, Telugu, Tamil, Kannada, Marathi, or simple Romanized wording).",
      "Use plain words and short lines — on mobile phones, most people scan the first two lines before deciding to tap.",
      "Avoid ALL CAPS, fake urgency, triple exclamation marks, and shortened mystery links that look like phishing.",
    ],
  },
  {
    id: "tracking",
    title: "5. Tracking, Attribution & Honest ROI",
    level: "In-Depth",
    summary: "Measure outcomes that pay bills — not just how many messages left your screen.",
    points: [
      "Tag every campaign link with `?src=<code>` (e.g. `wa-diwali`, `sms-remind`, `email-vip`, `campus-qr`).",
      "Track funnel drop-off: Sent -> Delivered -> Clicked/Scanned -> Lead/Draft/Booking -> Paid Sale.",
      "Test one change at a time (subject line, timing, or offer framing) and keep the clear winner.",
      "Calculate net return after message costs and discounts so every channel proves its worth.",
    ],
  },
  {
    id: "mistakes",
    title: "6. Common Mistakes That Destroy Reach",
    level: "Troubleshooting",
    summary: "Avoid the traps that silently push emails to Spam or get phone numbers restricted.",
    points: [
      "Buying cold phone/email lists instead of growing permission-based contacts from QR, bookings, and forms.",
      "Using unofficial WhatsApp blast tools instead of manual `wa.me` sharing or official Meta Cloud API.",
      "Ignoring English GSM-7 vs Unicode limits in SMS (turning a 1-credit message into 2–3 credits by accident).",
      "Skipping SPF/DKIM/DMARC on custom email domains, or sending 1,000 emails on day one from a cold domain.",
    ],
  },
];

export const LAUNCH_CHECKLIST: ChecklistItem[] = [
  { id: "c1", group: "Compliance", text: "Explicit customer opt-in collected (no scraped/bought lists) and opt-out process tested." },
  { id: "c2", group: "Compliance", text: "Review invitation wording is neutral — no review gating, no rewards tied to 5 stars." },
  { id: "c3", group: "Email", text: "SMTP or Resend configured with valid From address and verified SPF, DKIM, and DMARC records." },
  { id: "c4", group: "Email", text: "Test email sent via Email & Domain Center; plain-text + mobile readability checked." },
  { id: "c5", group: "SMS", text: "For automated India SMS: DLT Entity ID, Sender ID (Header), and exact message Templates approved." },
  { id: "c6", group: "SMS", text: "Character count checked (160 GSM-7 chars vs 70 Unicode chars for Indian languages) before sending." },
  { id: "c7", group: "WhatsApp", text: "Valid business WhatsApp number saved for instant wa.me, Digital Card, Shop, and QR flows." },
  { id: "c8", group: "WhatsApp", text: "If using Cloud API: Meta Business verified, permanent token saved, and templates approved." },
  { id: "c9", group: "Tracking & Launch", text: "Unique `?src=` or permanent QR campaign codes assigned for each channel/poster." },
  { id: "c10", group: "Tracking & Launch", text: "Landing page, booking link, or voucher page tested end-to-end on mobile before launching." },
];

export const MARKETING_GUIDE_FAQS: { q: string; a: string }[] = [
  {
    q: "Does ReviewGeniePro send bulk Email, SMS, and WhatsApp blasts automatically out of the box?",
    a: "No — we explain honestly what works immediately vs what requires provider setup. Out of the box, you get consented one-tap WhatsApp and SMS review handoffs, Universal QR codes, digital cards, voucher/referral share cards, and booking reminders. Direct emails (review invitations, gift cards, account emails) use your configured SMTP/Resend transport. Automated SMS and WhatsApp Cloud API alerts run only after you connect your approved SMS/DLT gateway or Meta WhatsApp Cloud API credentials.",
  },
  {
    q: "Which channel should a small business start with first?",
    a: "Most local businesses start with permanent QR codes plus consented WhatsApp sharing (fastest response, zero API setup cost), add Email for gift cards/quotations/invoices/detailed follow-ups, and add SMS when they need high-reach reminders or customers without WhatsApp.",
  },
  {
    q: "Do I need DLT registration for SMS in India?",
    a: "Yes, for any automated business SMS sent through an SMS gateway in India, TRAI requires Principal Entity registration, a 6-character Header (Sender ID), and pre-approved Templates. Manual one-tap SMS handoffs from your own business phone do not use a bulk gateway, though you should still follow customer consent and avoid spam.",
  },
  {
    q: "What is the difference between WhatsApp Business App and WhatsApp Cloud API?",
    a: "The WhatsApp Business App runs on a phone for manual chats, labels, and catalogs — ideal for smaller teams using ReviewGeniePro's one-tap `wa.me` links and QR codes. WhatsApp Business Cloud API connects servers directly to Meta for automated, template-approved notifications and higher volume, subject to Meta verification, 24-hour windows, and template fees.",
  },
  {
    q: "Can agencies use their own domain and branded email sender?",
    a: "Yes. Approved Agency & White-Label Partners can configure their brand identity, custom storefront domain, retail pricing tiers, and branded white-label emails (with proper SPF/DKIM/DMARC setup on their domain).",
  },
  {
    q: "How does the Affiliate Programme track commissions?",
    a: "Once approved, affiliates get a personal referral link, downloadable QR code, and assigned coupons where agreed. Commissions record automatically on real completed payments made within the 30-day attribution window. Refunds reverse commissions, self-referrals are blocked, and affiliates never see referred businesses' private data.",
  },
  {
    q: "Is the Student Ambassador module live right now?",
    a: "The dedicated in-app Student Ambassador management module (campus applications, field-lead assignment, and student leaderboards) is currently planned and not built yet. Students and field reps can start right away through the live Affiliate Programme (`/affiliate-program`) to get a personal referral link, QR code, and real commission tracking.",
  },
  {
    q: "Can I offer a discount or gift card in exchange for a 5-star Google review?",
    a: "No. Google's policies strictly prohibit incentivizing positive reviews or hiding Google Reviews from unhappy customers (review gating). Use neutral wording inviting honest feedback at every rating, and offer loyalty rewards or gift cards separately for visits, bookings, or general referrals.",
  },
];

export const MARKETING_GUIDE_STATS = [
  { label: "Core channels", value: "Email · SMS · WhatsApp" },
  { label: "Audience playbooks", value: "5 complete tracks" },
  { label: "Ready templates", value: `${MESSAGE_TEMPLATES.length} copy-ready scripts` },
  { label: "Invite languages", value: "EN · HI · TE · TA · KN" },
];
