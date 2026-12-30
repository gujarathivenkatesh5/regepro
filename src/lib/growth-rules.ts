import { whatsappHref } from "./whatsapp";
// Pure rules for the reputation & growth suite: reply logic by rating, staff mentions, landing pages,
// calls-to-action, invitations, analytics maths and industry-relevant tool ordering. Covered by
// src/test/growth-rules.test.ts.

export type Sentiment = "positive" | "neutral" | "negative";

export const LEAD_CONTACT_METHODS = ["", "call", "whatsapp", "email"] as const;
export type LeadContactMethod = (typeof LEAD_CONTACT_METHODS)[number];

/** Public phone inquiries use the same contact-method value the lead API accepts. */
export function leadPreferredContact(hasPhone: boolean): "call" | "email" {
  return hasPhone ? "call" : "email";
}

/** 4–5 stars positive, 3 neutral, 1–2 negative. Based on the rating only (never on guesses about the person). */
export function sentimentFor(rating: number): Sentiment {
  if (rating >= 4) return "positive";
  if (rating === 3) return "neutral";
  return "negative";
}

export const RESPONSE_TONES = [
  { id: "professional", label: "Professional" },
  { id: "friendly", label: "Friendly" },
  { id: "warm", label: "Warm" },
  { id: "formal", label: "Formal" },
  { id: "empathetic", label: "Empathetic" },
  { id: "luxury", label: "Luxury / premium" },
  { id: "conversational", label: "Conversational" },
  { id: "concise", label: "Concise" },
  { id: "brand", label: "Our brand voice" },
] as const;
export type ResponseTone = (typeof RESPONSE_TONES)[number]["id"];

export const RESPONSE_LENGTHS = [
  { id: "very_short", label: "Very short", rule: "Under 25 words; natural random paragraph breaks (never locked)." },
  { id: "short", label: "Short", rule: "Under 45 words; natural random paragraph breaks (never locked)." },
  { id: "medium", label: "Medium", rule: "Under 80 words; natural random paragraph breaks (never locked)." },
  { id: "detailed", label: "Detailed", rule: "Under 130 words; natural random paragraph breaks (never locked)." },
] as const;
export type ResponseLength = (typeof RESPONSE_LENGTHS)[number]["id"];

export const RESPONSE_ACTIONS = [
  { id: "generate", label: "Generate reply" },
  { id: "alternatives", label: "3 alternatives" },
  { id: "improve", label: "Improve" },
  { id: "shorten", label: "Shorten" },
  { id: "expand", label: "Expand" },
  { id: "translate", label: "Translate" },
  { id: "professional", label: "More professional" },
  { id: "natural", label: "More natural" },
] as const;
export type ResponseAction = (typeof RESPONSE_ACTIONS)[number]["id"];

/** Owner-facing guidance for each star rating (section 3.4 of the spec). */
export function responseGuidance(rating: number): string[] {
  switch (rating) {
    case 5:
      return [
        "Thank the customer warmly and appreciate their feedback.",
        "Mention a service or experience only if the review itself mentions it.",
        "Keep a warm, professional tone.",
      ];
    case 4:
      return ["Thank the customer.", "Acknowledge what they said, including any small suggestion.", "Invite them to visit again."];
    case 3:
      return [
        "Appreciate the feedback.",
        "Recognise any concern the customer actually stated.",
        "Offer an appropriate way to improve or to talk further.",
      ];
    case 2:
      return [
        "Respond with empathy.",
        "Acknowledge the actual issue the customer described.",
        "Avoid defensive language and excuses.",
        "Offer a clear private channel to resolve it.",
      ];
    default:
      return [
        "Use a calm and respectful tone.",
        "Recognise the customer's concern.",
        "Never argue, blame, or suggest the review is fake.",
        "Invite private contact to resolve it.",
      ];
  }
}

const SENSITIVE = /\b(police|court|legal|lawyer|consumer forum|fraud|cheat|scam|harass|abuse|assault|injur|hospital|poison|allerg|unsafe|threat|refund)/i;

/** 1-star reviews and reviews with safety/legal words go to a human before any reply is posted. */
export function needsEscalation(rating: number, text: string): boolean {
  return rating <= 1 || SENSITIVE.test(text);
}

export type StaffRef = { name: string; role: string; gender?: string };

/**
 * A staff member may be named in a reply only when the review names them (or the owner tagged the review
 * with that person). Matching is on the full name or the first name, case-insensitive, as whole words.
 */
export function staffForResponse(staff: StaffRef[], reviewText: string, tagged: string): StaffRef | null {
  return staffListForResponse(staff, reviewText, tagged)[0] ?? null;
}

/**
 * Returns ALL verified staff members named in the review or comma-separated `tagged` field (max 6),
 * so replies to multi-staff reviews (e.g. Salesman + Valet Parking) credit every person accurately.
 */
export function staffListForResponse(
  staff: StaffRef[],
  reviewText: string,
  tagged: string,
  max = 6,
): StaffRef[] {
  const out: StaffRef[] = [];
  const seen = new Set<string>();
  const add = (s: StaffRef) => {
    const key = s.name.trim().toLowerCase();
    if (!key || seen.has(key) || out.length >= max) return;
    seen.add(key);
    out.push(s);
  };

  // 1. Honor explicit comma-separated staff tags first (matches formatStaffNames()).
  const HONORIFICS = new Set(["dr", "mr", "ms", "mrs", "sr", "jr", "prof", "shri", "smt", "km"]);
  const keyTokenOf = (full: string): string => {
    const tokens = full
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !HONORIFICS.has(t));
    return tokens[0] ?? "";
  };
  const tags = (tagged ?? "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  for (const tag of tags) {
    const exact = staff.find((s) => s.name.trim().toLowerCase() === tag);
    if (exact) {
      add(exact);
      continue;
    }
    const tagKey = keyTokenOf(tag);
    if (tagKey) {
      const byKey = staff.filter((s) => keyTokenOf(s.name) === tagKey);
      if (byKey.length === 1) add(byKey[0]!);
    }
  }

  // 2. Scan review text for verified full or key first names as whole words (ignoring honorific prefixes like "Dr.").
  const text = ` ${(reviewText ?? "").toLowerCase()} `;
  for (const s of staff) {
    const full = s.name.trim().toLowerCase();
    if (full.length < 2) continue;
    const keyToken = keyTokenOf(full);
    const re = (w: string) => new RegExp(`[^\\p{L}]${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\p{L}]`, "u");
    if (re(full).test(text) || (keyToken.length >= 3 && re(keyToken).test(text))) add(s);
  }
  return out;
}

/** Simple URL slug: lowercase letters, numbers and single dashes, max 60 characters. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// ---------- Calls to action ----------
export const CTA_KINDS = [
  { id: "none", label: "No button" },
  { id: "call", label: "Call now" },
  { id: "whatsapp", label: "WhatsApp now" },
  { id: "directions", label: "Get directions" },
  { id: "form", label: "Enquiry form (book / quote / enquire)" },
  { id: "review", label: "Leave a review" },
  { id: "link", label: "Other link (catalogue, brochure, shop)" },
] as const;
export type CtaKind = (typeof CTA_KINDS)[number]["id"];
export type Cta = { kind: CtaKind; label: string; url?: string };

export type CtaBusiness = { id: string; phone: string; whatsapp: string; maps_direction_link: string; name: string; location: string; country?: string | null };

/** Digits only with country-aware dialing (falls back to Indian 10-digit default when country is omitted). */
export function phoneDigits(v: string, country?: string | null): string {
  const d = v.replace(/\D/g, "");
  if (!d) return "";
  if (v.trim().startsWith("+")) return d.length >= 7 && d.length <= 15 ? d : "";
  if (country && country.trim()) {
    const cleanCountry = country.trim().toLowerCase();
    const isIndia = cleanCountry === "india" || cleanCountry === "in";
    if (!isIndia) {
      return d.length >= 7 && d.length <= 15 ? d : "";
    }
  }
  if (d.length === 10) return `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : "";
}

/** Where a button goes. Returns "" when the business hasn't given the needed detail, so the button is hidden. */
export function ctaHref(cta: Cta, b: CtaBusiness): string {
  switch (cta.kind) {
    case "call": {
      const d = phoneDigits(b.phone, b.country);
      return d ? `tel:+${d}` : "";
    }
    case "whatsapp": {
      const fromNumber = whatsappHref(b.whatsapp);
      if (fromNumber) return fromNumber;
      const d = phoneDigits(b.phone, b.country);
      return d ? `https://wa.me/${d}` : "";
    }
    case "directions":
      if (/^https:\/\//.test(b.maps_direction_link)) return b.maps_direction_link;
      return b.name || b.location
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name} ${b.location}`.trim())}`
        : "";
    case "form":
      return "#enquiry";
    case "review":
      return `/r/${b.id}`;
    case "link":
      return cta.url && /^https:\/\//.test(cta.url) ? cta.url : "";
    default:
      return "";
  }
}

export function ctaEvent(kind: CtaKind): "phone_click" | "whatsapp_click" | "directions_click" | "cta_click" {
  if (kind === "call") return "phone_click";
  if (kind === "whatsapp") return "whatsapp_click";
  if (kind === "directions") return "directions_click";
  return "cta_click";
}

// ---------- Invitations ----------
export const INVITE_LANGUAGES = ["English", "Telugu", "Hindi", "Tamil", "Kannada"] as const;
export type InviteLanguage = (typeof INVITE_LANGUAGES)[number];

/** Neutral review requests: no pressure, no rewards, no "5 stars please". */
export function inviteMessage(language: InviteLanguage, businessName: string, link: string, customerName = ""): string {
  const hi = customerName.trim();
  switch (language) {
    case "Telugu":
      return `నమస్తే${hi ? ` ${hi}` : ""}, ${businessName}ని ఎంచుకున్నందుకు ధన్యవాదాలు. మీ నిజాయితీ అభిప్రాయం మాకు మెరుగుపడటానికి సహాయపడుతుంది — మంచిదైనా, మెరుగుపడాల్సినదైనా. మీకు వీలైతే ఇక్కడ పంచుకోండి: ${link}`;
    case "Hindi":
      return `नमस्ते${hi ? ` ${hi}` : ""}, ${businessName} चुनने के लिए धन्यवाद। आपकी ईमानदार राय हमें बेहतर बनने में मदद करती है — अच्छी हो या सुधार की ज़रूरत हो। अगर आप चाहें तो यहाँ साझा करें: ${link}`;
    case "Tamil":
      return `வணக்கம்${hi ? ` ${hi}` : ""}, ${businessName}-ஐத் தேர்ந்தெடுத்ததற்கு நன்றி. உங்கள் நேர்மையான கருத்து எங்களை மேம்படுத்த உதவும் — நல்லதோ, மேம்பட வேண்டியதோ. விரும்பினால் இங்கே பகிருங்கள்: ${link}`;
    case "Kannada":
      return `ನಮಸ್ಕಾರ${hi ? ` ${hi}` : ""}, ${businessName} ಆಯ್ಕೆ ಮಾಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ ಪ್ರಾಮಾಣಿಕ ಅಭಿಪ್ರಾಯ ನಮಗೆ ಸುಧಾರಿಸಲು ಸಹಾಯ ಮಾಡುತ್ತದೆ — ಒಳ್ಳೆಯದಾಗಲಿ, ಸುಧಾರಿಸಬೇಕಾದದ್ದಾಗಲಿ. ಇಷ್ಟವಿದ್ದರೆ ಇಲ್ಲಿ ಹಂಚಿಕೊಳ್ಳಿ: ${link}`;
    default:
      return `Hi${hi ? ` ${hi}` : ""}, thank you for choosing ${businessName}. Your honest feedback helps us improve — whether it was great or could be better. If you have a minute, you can share it here: ${link}`;
  }
}

export function normalizeContact(v: string): string {
  const t = v.trim().toLowerCase();
  if (t.includes("@")) return t;
  return phoneDigits(t) || t.replace(/\s/g, "");
}

export function isOptedOut(optOuts: string[], contact: string): boolean {
  const c = normalizeContact(contact);
  return !!c && optOuts.map(normalizeContact).includes(c);
}

/** Links for sending from the owner's own phone/email apps. Nothing is sent automatically. */
export function inviteShareHref(channel: "whatsapp" | "sms" | "email", recipient: string, message: string, subject: string): string {
  const m = encodeURIComponent(message);
  if (channel === "whatsapp") {
    const d = phoneDigits(recipient);
    return d ? `https://wa.me/${d}?text=${m}` : `https://wa.me/?text=${m}`;
  }
  if (channel === "sms") return `sms:${phoneDigits(recipient) ? `+${phoneDigits(recipient)}` : ""}?body=${m}`;
  return `mailto:${encodeURIComponent(recipient.trim())}?subject=${encodeURIComponent(subject)}&body=${m}`;
}

// ---------- Review QR codes ----------
export const QR_KINDS = [
  { id: "branch", label: "Branch" },
  { id: "department", label: "Department" },
  { id: "staff", label: "Staff member" },
  { id: "service", label: "Service" },
  { id: "campaign", label: "Campaign" },
] as const;
export const SOURCE_RE = /^[a-z0-9-]{2,40}$/;

/** The `src` value on a review link, or "" when it isn't a valid code. */
export function cleanSource(v: unknown): string {
  return typeof v === "string" && SOURCE_RE.test(v) ? v : "";
}

// ---------- Analytics ----------
/** Conversion in percent with one decimal, or null when there were no recorded visits (never invented). */
export function conversionRate(visits: number, conversions: number): number | null {
  if (visits <= 0) return null;
  return Math.round((conversions / visits) * 1000) / 10;
}

export function dayKeys(from: Date, to: Date): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  while (d.getTime() <= end && out.length < 400) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function countByDay(dates: string[], keys: string[]): number[] {
  const m = new Map(keys.map((k) => [k, 0]));
  for (const d of dates) {
    const k = d.slice(0, 10);
    if (m.has(k)) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return keys.map((k) => m.get(k) ?? 0);
}

/** Average hours between a review's date and the reply being marked approved/posted. Null without data. */
export function averageResponseHours(rows: { review_date: string; approved_at: string | null; posted_at: string | null }[]): number | null {
  const hrs = rows
    .map((r) => {
      const done = r.posted_at ?? r.approved_at;
      if (!done) return null;
      const h = (new Date(done).getTime() - new Date(`${r.review_date}T00:00:00Z`).getTime()) / 3_600_000;
      return h >= 0 ? h : null;
    })
    .filter((h): h is number => h !== null);
  if (!hrs.length) return null;
  return Math.round((hrs.reduce((a, b) => a + b, 0) / hrs.length) * 10) / 10;
}

// ---------- Industry-relevant tools ----------
export type ToolId =
  | "drafts"
  | "responses"
  | "insights"
  | "qr"
  | "invite"
  | "feedback"
  | "landing"
  | "leads"
  | "content"
  | "growth"
  | "quotes"
  | "projects"
  | "appointments"
  | "loyalty"
  | "promotions"
  | "ai_studio"
  | "automations";
export type Recommendation = { tool: ToolId; label: string; reason: string; template?: string };

const R = (tool: ToolId, label: string, reason: string, template?: string): Recommendation =>
  template ? { tool, label, reason, template } : { tool, label, reason };

const CORE: Recommendation[] = [
  R("responses", "Review reply studio", "Reply to every Google review in minutes."),
];

const BY_TYPE: Record<string, Recommendation[]> = {
  food_beverage: [
    R("invite", "Table QR & WhatsApp review requests", "A QR on each table and neutral WhatsApp requests."),
    R("promotions", "Happy hour offers & vouchers", "Create dine-in coupons and repeat visit deals."),
    R("loyalty", "Diner stamp cards & rewards", "Turn one-time diners into weekly regulars."),
    R("landing", "Food promotion page", "Promote a new menu or offer.", "restaurant_promo"),
    R("landing", "Table & catering enquiries", "Collect table and catering requests.", "catering"),
    R("feedback", "Customer feedback", "See private feedback from unhappy guests."),
  ],
  jewelry_accessories: [
    R("landing", "Gold buying page", "Explain gold buying / pledged-gold release clearly.", "gold_buying"),
    R("quotes", "Custom design & scheme quotes", "Estimate making charges, gold weight & margins."),
    R("leads", "Customer enquiries & quotes", "Follow up every enquiry."),
    R("landing", "Jewellery promotion page", "Show a festival offer or new launch.", "jewellery_promo"),
    R("loyalty", "VIP buyer rewards", "Reward repeat gold & diamond buyers."),
    R("content", "Local SEO content", "SEO title and description for your area."),
    R("invite", "WhatsApp contact", "Send review requests from WhatsApp."),
  ],
  photography_videography: [
    R("landing", "Wedding portfolio page", "Show packages and collect bookings.", "wedding_photo"),
    R("quotes", "Multi-day event quotations", "Plan Day 1–N sessions, gear & margins."),
    R("projects", "Shoots, teams & gallery timeline", "Track shoots, category teams & client proofs."),
    R("landing", "Photography packages", "A clear price list for sessions.", "service_catalogue"),
    R("leads", "Booking enquiries", "Track every date request."),
    R("qr", "Digital business card", "Share your card at events."),
  ],
  healthcare_wellness: [
    R("landing", "Appointment page", "Let patients request appointments.", "clinic_consult"),
    R("appointments", "Live bookings & OPD queue", "Manage doctor slots and walk-in tokens."),
    R("quotes", "Care plan & treatment estimates", "Provide transparent procedure estimates."),
    R("landing", "Doctor & service profiles", "Introduce doctors and treatments.", "doctor_profiles"),
    R("leads", "Patient enquiries", "Call back every patient request."),
    R("feedback", "Patient feedback", "Private feedback from patients."),
  ],
  retail_ecommerce: [
    R("landing", "Product catalogue", "Show products with WhatsApp enquiry.", "product_catalogue"),
    R("promotions", "Seasonal offers & discount codes", "Launch flash sales and store coupons."),
    R("loyalty", "Repeat shopper points & wallets", "Keep local shoppers coming back."),
    R("landing", "Product promotion page", "Launch a product or seasonal offer.", "offer_page"),
    R("leads", "WhatsApp enquiries & leads", "Never miss a customer question."),
  ],
  media_printing_advertising: [
    R("landing", "Agency service page", "Show services and collect client enquiries.", "agency_services"),
    R("quotes", "Campaign & retainer proposals", "Build phased deliverables with cost margins."),
    R("ai_studio", "AI Brand & Content Studio", "Generate ads, posts & campaign scripts fast."),
    R("content", "Campaign content studio", "Ads, captions and emails for clients."),
    R("leads", "Lead management", "Track quotations and clients."),
  ],
  beauty_personal_care: [
    R("landing", "Bridal packages page", "Show bridal and beauty packages.", "salon_bridal"),
    R("appointments", "Stylist booking & walk-in queue", "Fill open chair slots every hour."),
    R("quotes", "Bridal & multi-day makeup quotes", "Custom trial, wedding & reception package builder."),
    R("loyalty", "Beauty membership & stamp cards", "Boost repeat salon & spa visits."),
    R("landing", "Appointment requests", "Collect appointment requests.", "booking_page"),
    R("invite", "Review requests", "Ask happy clients and listen to others."),
  ],
  real_estate_construction: [
    R("landing", "Property promotion", "Share a project and collect site-visit requests.", "property_promo"),
    R("quotes", "BOQ & multi-phase site estimates", "Track phase schedules, materials & contractor costs."),
    R("projects", "Site phases & team schedules", "Coordinate civil, electrical & handover teams."),
    R("leads", "Site visit leads", "Follow up every buyer."),
  ],
  education_coaching: [
    R("landing", "Admission campaign page", "Course details and student enquiries.", "course_admission"),
    R("quotes", "Cohort & fee package quotes", "Create instalment & corporate batch proposals."),
    R("automations", "Admission follow-up workflows", "Never miss a parent callback or demo reminder."),
    R("leads", "Student enquiries", "Call back every parent and student."),
  ],
  automotive: [
    R("landing", "Vehicle service booking", "Service packages and bookings.", "vehicle_service"),
    R("quotes", "Job cards & repair estimates", "Quote spare parts, labour & painting margins."),
    R("automations", "Service due reminders", "Auto-remind owners for periodic checkups & reviews."),
    R("leads", "Service enquiries", "Track every booking request."),
  ],
  travel_tourism: [
    R("landing", "Room & package promotions", "Packages and reservation enquiries.", "room_packages"),
    R("quotes", "Custom itinerary & stay quotes", "Build multi-day trips with hotels, cabs & margin."),
    R("leads", "Reservation enquiries", "Respond to every booking request."),
  ],
  home_services_repairs: [
    R("landing", "Service booking page", "Services, prices and booking requests.", "service_catalogue"),
    R("leads", "Job enquiries", "Track every service call."),
    R("quotes", "Work estimates & invoices", "Send custom repair quotes & convert to bills."),
  ],
  business_professional_services: [
    R("landing", "Consulting profile page", "Showcase services, credentials and book consultations.", "agency_services"),
    R("quotes", "Proposal & retainer quotes", "Send phased proposals and convert accepted deals to invoices."),
    R("leads", "Client enquiries", "Track every corporate and advisory lead."),
  ],
  manufacturing_industrial: [
    R("landing", "Industrial catalogue page", "Showcase product lines, specs and MOQ enquiries.", "product_catalogue"),
    R("quotes", "RFQ & bulk quotations", "Quote custom batch runs, raw material costs & margins."),
    R("leads", "Distributor & B2B leads", "Follow up RFQs and trade buyers."),
  ],
  building_materials_hardware: [
    R("landing", "Materials & contractor page", "Show material rates and collect site supply requests.", "product_catalogue"),
    R("quotes", "BOQ & contractor estimates", "Prepare multi-phase supply estimates and bills."),
    R("leads", "Builder & contractor leads", "Track ongoing project quotations."),
  ],
  publishing_stationery: [
    R("landing", "Catalogue & print storefront", "List books, kits and custom printing packages.", "product_catalogue"),
    R("quotes", "Bulk print & school quotes", "Estimate custom print runs and bulk supplies."),
    R("leads", "Institutional enquiries", "Follow up schools, authors and bulk buyers."),
  ],
  fashion_lifestyle: [
    R("landing", "Lookbook & bridal boutique page", "Showcase collections, fittings and custom orders.", "salon_bridal"),
    R("quotes", "Bespoke order estimates", "Track measurements, fabric costs and trial stages."),
    R("invite", "Client review invites", "Turn fitting & boutique buyers into glowing reviews."),
  ],
  pets_agriculture_nature: [
    R("landing", "Pet care & vet booking page", "Let pet parents book grooming or vet consultations.", "booking_page"),
    R("quotes", "Care plans & boarding quotes", "Estimate multi-day boarding or nursery landscapes."),
    R("leads", "Client & pet enquiries", "Follow up boarding, vaccination and supply requests."),
  ],
  farming_rural_agritech: [
    R("landing", "Agri products & advisory page", "Showcase equipment, seeds and field agronomy visits.", "product_catalogue"),
    R("quotes", "Farm & irrigation proposals", "Quote drip/equipment installations and field programs."),
    R("leads", "Farmer & FPO enquiries", "Track subsidy, equipment and bulk seed enquiries."),
  ],
  chemical_pharma_distribution: [
    R("landing", "Distribution & B2B catalogue", "Present product lines and collect retailer/clinic orders.", "product_catalogue"),
    R("quotes", "B2B stockist quotations", "Send tiered rate sheets and GST quotations."),
    R("leads", "Pharmacy & distributor leads", "Follow up restock and dealer enquiries."),
  ],
  events_entertainment: [
    R("landing", "Event production showcase", "Highlight stages, packages and collect event enquiries.", "wedding_photo"),
    R("quotes", "Multi-day event quotations", "Plan Day 1–N schedules, gear, artists and margins."),
    R("leads", "Event & wedding leads", "Track venue walkthroughs and confirmed bookings."),
  ],
  rentals_leasing: [
    R("landing", "Fleet & equipment rentals page", "Show available vehicles, gear and rental terms.", "service_catalogue"),
    R("quotes", "Rental & lease quotations", "Calculate multi-day rentals, deposits and extras."),
    R("leads", "Booking & lease enquiries", "Confirm availability and follow up inquiries."),
  ],
  legal_notary_compliance: [
    R("landing", "Practice & consultation page", "Present practice areas and appointment booking.", "clinic_consult"),
    R("quotes", "Retainer & filing estimates", "Outline phase fees, court/filing charges and terms."),
    R("leads", "Client matter enquiries", "Follow up consultations and compliance prospects."),
  ],
  finance_banking: [
    R("landing", "Advisory & loan desk page", "Highlight financial services and callback requests.", "agency_services"),
    R("quotes", "Fee & advisory proposals", "Share structured engagement and audit proposals."),
    R("leads", "Client & loan leads", "Track document collection and application stages."),
  ],
  technology_communication: [
    R("landing", "IT solutions & SaaS page", "Present services, plans and demo booking.", "agency_services"),
    R("quotes", "Sprint & AMC quotations", "Estimate multi-phase implementation, hardware & AMC."),
    R("leads", "Demo & RFPs", "Track software, networking and hardware prospects."),
  ],
  religious_astrological_spiritual: [
    R("landing", "Ceremonies & consultation page", "Share pooja/ceremony timings and consultation booking.", "booking_page"),
    R("quotes", "Ceremony & event arrangements", "Organise multi-day ritual dates, items and team roles."),
    R("invite", "Devotee & visitor feedback", "Gather respectful community reviews and feedback."),
  ],
  government_public_services: [
    R("landing", "Citizen information portal", "Publish office hours, services and helpdesk links.", "universal_promo"),
    R("leads", "Public helpdesk requests", "Track citizen applications and follow-up status."),
    R("feedback", "Citizen feedback inbox", "Collect private service quality suggestions."),
  ],
  custom: [
    R("landing", "Business landing page", "A tailored page that brings customer enquiries.", "universal_promo"),
    R("quotes", "Custom quotations & schedules", "Build itemised or multi-day estimates with custom dates."),
    R("leads", "Lead & enquiry CRM", "One place for all customer enquiries and follow-ups."),
    R("qr", "Review QR & digital card", "Print QR posters and share your business card."),
  ],
};

const UNIVERSAL: Recommendation[] = [
  R("landing", "Business landing page", "A simple page that brings enquiries.", "universal_promo"),
  R("leads", "Lead capture", "One place for all enquiries."),
  R("qr", "Review QR & business card", "Print QR posters and share your card."),
  R("invite", "Review invitations", "Ask customers for honest feedback."),
];

/** Tools in the order that fits this business type; always includes the review tools and growth dashboard. */
export function recommendedTools(businessType: string): Recommendation[] {
  const list = [...CORE, ...(BY_TYPE[businessType] ?? UNIVERSAL), R("insights", "Review insights", "See what customers mention most."), R("growth", "Growth dashboard", "Visits, clicks and enquiries in one view.")];
  const seen = new Set<string>();
  return list.filter((r) => {
    const k = `${r.tool}:${r.template ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
