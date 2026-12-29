// Landing page model: section types, editor field labels, and industry templates.
// Pages are stored as JSON sections in `landing_pages.sections`; the public page renders them.
import { z } from "zod";
import type { Cta } from "./growth-rules";

export const SECTION_TYPES = [
  "announcement",
  "hero",
  "stats",
  "about",
  "services",
  "products",
  "pricing",
  "offer",
  "banner_cta",
  "gallery",
  "video",
  "testimonials",
  "faq",
  "team",
  "facilities",
  "contact",
  "lead_form",
  "map",
  "social",
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export type SectionItem = { title: string; text: string; extra: string };
export type Section = {
  id: string;
  type: SectionType;
  visible: boolean;
  title: string;
  subtitle: string;
  body: string;
  items: SectionItem[];
  settings: Record<string, string>;
};

type Meta = {
  label: string;
  hint: string;
  items?: { title: string; text?: string; extra?: string; max?: number };
  settings?: { key: string; label: string; placeholder?: string }[];
  noBody?: boolean;
};

export const SECTION_META: Record<SectionType, Meta> = {
  announcement: {
    label: "Announcement bar",
    hint: "One short line at the very top with optional tone and link.",
    settings: [
      { key: "tone", label: "Style (brand/success/warning/muted)", placeholder: "brand" },
      { key: "linkUrl", label: "Optional link (https://…)", placeholder: "https://" },
    ],
    noBody: true,
  },
  hero: {
    label: "Hero (headline)",
    hint: "Big headline, optional eyebrow badge, cover image, short line under it, and main buttons.",
    settings: [
      { key: "badge", label: "Eyebrow badge (optional)", placeholder: "Rated #1 in your city" },
      { key: "align", label: "Alignment (center/left)", placeholder: "center" },
      { key: "overlay", label: "Cover overlay (soft/strong/none)", placeholder: "soft" },
      { key: "bgImage", label: "Cover image URL (optional)", placeholder: "https://…" },
    ],
  },
  stats: {
    label: "Stats & highlights",
    hint: "Key numbers and trust badges (e.g. 10+ yrs, 4.9★, 5,000+ Clients).",
    items: { title: "Label (e.g. Happy clients)", extra: "Value (e.g. 5,000+)", max: 8 },
    noBody: true,
  },
  banner_cta: {
    label: "Call-to-action banner",
    hint: "Bold mid-page conversion band with headline, note and your main action buttons.",
    settings: [
      { key: "buttonLabel", label: "Button text (optional)", placeholder: "Get started" },
      { key: "buttonUrl", label: "Button link (https:// or #enquiry)", placeholder: "#enquiry" },
    ],
  },
  about: { label: "About the business", hint: "A short introduction." },
  services: {
    label: "Services",
    hint: "Services with optional price.",
    items: { title: "Service", text: "Description", extra: "Price (optional)" },
  },
  products: {
    label: "Products",
    hint: "Products with optional price and image link.",
    items: { title: "Product", text: "Description / variants", extra: "Price (optional)" },
  },
  pricing: {
    label: "Pricing & packages",
    hint: "Packages with what's included.",
    items: { title: "Package name", text: "What's included", extra: "Price" },
  },
  offer: {
    label: "Offer / coupon",
    hint: "A special offer with discount pill, validity and terms.",
    settings: [
      { key: "discount", label: "Highlight pill (optional)", placeholder: "20% OFF" },
      { key: "code", label: "Coupon code (optional)", placeholder: "DIWALI10" },
      { key: "validity", label: "Valid until", placeholder: "31 Dec 2026" },
      { key: "terms", label: "Terms", placeholder: "One per customer" },
    ],
  },
  gallery: {
    label: "Image gallery",
    hint: "Upload images or paste https:// links with a short description for each.",
    items: { title: "Image description (alt text)", extra: "Image link (https://…)", max: 24 },
    noBody: true,
  },
  video: {
    label: "Video",
    hint: "A YouTube video.",
    settings: [{ key: "url", label: "YouTube link", placeholder: "https://youtu.be/…" }],
    noBody: true,
  },
  testimonials: {
    label: "Customer testimonials",
    hint: "Only real words from real customers, with their permission.",
    items: { title: "Customer name", text: "What they said" },
  },
  faq: {
    label: "FAQs",
    hint: "Questions customers often ask.",
    items: { title: "Question", text: "Answer" },
    noBody: true,
  },
  team: {
    label: "Team",
    hint: "People customers will meet.",
    items: { title: "Name", text: "Short bio (optional)", extra: "Role" },
  },
  facilities: {
    label: "Facilities",
    hint: "Parking, AC, wheelchair access…",
    items: { title: "Facility" },
    noBody: true,
  },
  contact: {
    label: "Contact information",
    hint: "Shows your phone, WhatsApp, address and hours from the profile.",
  },
  lead_form: {
    label: "Enquiry form",
    hint: "Collects enquiries straight into your Leads list. Customize fields, button and thank-you message in the Form Builder tab.",
    settings: [
      { key: "nameLabel", label: "Name field label", placeholder: "Name" },
      { key: "namePlaceholder", label: "Name placeholder", placeholder: "Your full name" },
      { key: "phoneLabel", label: "Phone field label", placeholder: "Phone" },
      { key: "phoneRequired", label: "Require phone? (yes/no)", placeholder: "no" },
      { key: "showEmail", label: "Show email field? (yes/no)", placeholder: "yes" },
      { key: "emailLabel", label: "Email field label", placeholder: "Email" },
      { key: "interestsLabel", label: "Interest heading", placeholder: "Interested in" },
      {
        key: "interests",
        label: "Interest options (comma separated)",
        placeholder: "Wedding, Pre-wedding, Event",
      },
      { key: "askTime", label: "Ask preferred date/time? (yes/no)", placeholder: "yes" },
      { key: "timeLabel", label: "Date/time field label", placeholder: "Preferred date / time" },
      { key: "askContact", label: "Ask contact method? (yes/no)", placeholder: "yes" },
      { key: "question", label: "Extra question 1 (optional)", placeholder: "How many guests?" },
      { key: "questionRequired", label: "Require question 1? (yes/no)", placeholder: "no" },
      { key: "question2", label: "Extra question 2 (optional)", placeholder: "Event city / venue?" },
      { key: "showMessage", label: "Show message box? (yes/no)", placeholder: "yes" },
      { key: "messageLabel", label: "Message box label", placeholder: "Message (optional)" },
      { key: "button", label: "Button text", placeholder: "Send enquiry" },
      {
        key: "consentText",
        label: "Consent text",
        placeholder: "I agree that this business may contact me about my enquiry.",
      },
      {
        key: "thankYouTitle",
        label: "Thank-you heading",
        placeholder: "Thank you! Your enquiry was sent.",
      },
      {
        key: "thankYouBody",
        label: "Thank-you message",
        placeholder: "The business will contact you soon.",
      },
      { key: "whatsappFollowup", label: "Show WhatsApp button after submit? (yes/no)", placeholder: "yes" },
      { key: "redirectUrl", label: "Redirect URL after submit (https://…)", placeholder: "https://" },
    ],
  },
  map: { label: "Google Map", hint: "A map of your address from the profile.", noBody: true },
  social: {
    label: "Social links",
    hint: "Your Instagram, Facebook, YouTube… from the profile.",
    noBody: true,
  },
};

export function newSection(
  type: SectionType,
  init: Partial<Omit<Section, "id" | "type">> = {},
): Section {
  return {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2),
    type,
    visible: true,
    title: init.title ?? SECTION_META[type].label,
    subtitle: init.subtitle ?? "",
    body: init.body ?? "",
    items: init.items ?? [],
    settings: init.settings ?? {},
  };
}

const itemSchema = z.object({
  title: z.string().max(200).default(""),
  text: z.string().max(1500).default(""),
  extra: z.string().max(500).default(""),
});
export const sectionSchema = z.object({
  id: z.string().min(1).max(60),
  type: z.enum(SECTION_TYPES),
  visible: z.boolean().default(true),
  title: z.string().max(200).default(""),
  subtitle: z.string().max(400).default(""),
  body: z.string().max(4000).default(""),
  items: z.array(itemSchema).max(40).default([]),
  settings: z.record(z.string().max(500)).default({}),
});
export const sectionsSchema = z.array(sectionSchema).max(30);

/** Reads stored JSON safely; unknown or broken sections are dropped instead of breaking the page. */
export function parseSections(v: unknown): Section[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((s) => {
    const r = sectionSchema.safeParse(s);
    return r.success ? [r.data as Section] : [];
  });
}

export function moveSection(list: Section[], id: string, dir: -1 | 1): Section[] {
  const i = list.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  const from = next[i],
    to = next[j];
  if (!from || !to) return list;
  [next[i], next[j]] = [to, from];
  return next;
}

export function moveSectionTo(list: Section[], id: string, targetId: string): Section[] {
  const source = list.findIndex((section) => section.id === id);
  const target = list.findIndex((section) => section.id === targetId);
  const moving = list[source];
  if (!moving || target < 0 || source === target) return list;
  const next = list.filter((section) => section.id !== id);
  next.splice(target, 0, moving);
  return next;
}

export function duplicateSection(list: Section[], id: string): Section[] {
  const index = list.findIndex((section) => section.id === id);
  const original = list[index];
  if (!original || list.length >= 30) return list;
  const copy = newSection(original.type, {
    ...original,
    items: original.items.map((item) => ({ ...item })),
    settings: { ...original.settings },
  });
  return [...list.slice(0, index + 1), copy, ...list.slice(index + 1)];
}

/** YouTube embed URL from a normal link, or "" if it isn't YouTube. */
export function youtubeEmbed(url: string): string {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : "";
}

function hasUnsafeImageUrlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
    const ch = s[i];
    if (ch === ")" || ch === "'" || ch === '"' || ch === "\\") return true;
  }
  return /\s/.test(s);
}

export function safeImage(url: string): string {
  const v = url.trim();
  if (!v || hasUnsafeImageUrlChar(v)) return "";
  if (
    /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\?variant=[a-z]+)?$/i.test(
      v,
    )
  ) {
    return v;
  }
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password) return "";
    const out = u.toString();
    return hasUnsafeImageUrlChar(out) ? "" : out;
  } catch {
    return "";
  }
}

/** Allows safe https:// URLs or internal #anchor jumps only (blocks javascript: and data:). */
export function safeExternalLink(url: string): string {
  const v = url.trim();
  if (/^#[a-z0-9_-]{1,60}$/i.test(v)) return v;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : "";
  } catch {
    return "";
  }
}

// ---------- Templates ----------
export type TemplateBusiness = { name: string; location: string; description: string };
export type TemplateService = { name: string; description: string };
export type LandingTemplate = {
  id: string;
  label: string;
  types: string[]; // business types it is shown first for; [] = universal
  primary: Cta;
  secondary: Cta;
  build: (b: TemplateBusiness, services: TemplateService[]) => Section[];
};

const svcItems = (services: TemplateService[]) =>
  services.slice(0, 12).map((s) => ({ title: s.name, text: s.description, extra: "" }));
const where = (b: TemplateBusiness) => (b.location ? ` in ${b.location}` : "");
const enquiry = (title: string, interests: string, extra: Record<string, string> = {}) =>
  newSection("lead_form", {
    title,
    subtitle: "We'll get back to you soon.",
    settings: { interests, askTime: "yes", button: "Send enquiry", ...extra },
  });

const T = (
  id: string,
  label: string,
  types: string[],
  primary: Cta,
  secondary: Cta,
  build: LandingTemplate["build"],
): LandingTemplate => ({ id, label, types, primary, secondary, build });

const CALL: Cta = { kind: "call", label: "Call now" };
const WA: Cta = { kind: "whatsapp", label: "WhatsApp now" };
const FORM = (label: string): Cta => ({ kind: "form", label });

export const LANDING_TEMPLATES: LandingTemplate[] = [
  T("universal_promo", "Business promotion", [], FORM("Enquire now"), CALL, (b, s) => [
    newSection("hero", {
      title: b.name || "Welcome",
      subtitle: b.description || `Trusted service${where(b)}.`,
    }),
    newSection("about", { title: `About ${b.name || "us"}`, body: b.description }),
    newSection("services", { title: "What we offer", items: svcItems(s) }),
    newSection("faq", { title: "Frequently asked questions" }),
    enquiry(
      "Send us an enquiry",
      s
        .slice(0, 6)
        .map((x) => x.name)
        .join(", "),
    ),
    newSection("contact", { title: "Visit or call us" }),
    newSection("map", { title: "Find us" }),
  ]),
  T("lead_form", "Lead capture form", [], FORM("Send enquiry"), WA, (b, s) => [
    newSection("hero", {
      title: `Talk to ${b.name || "us"}`,
      subtitle: "Tell us what you need — we'll call you back.",
    }),
    enquiry(
      "Your details",
      s
        .slice(0, 6)
        .map((x) => x.name)
        .join(", "),
    ),
    newSection("contact", { title: "Other ways to reach us" }),
  ]),
  T("service_catalogue", "Service catalogue", [], FORM("Book now"), WA, (b, s) => [
    newSection("hero", {
      title: `${b.name || "Our"} services`,
      subtitle: "Prices, packages and quick booking.",
    }),
    newSection("services", { title: "Services", items: svcItems(s) }),
    newSection("pricing", { title: "Packages" }),
    enquiry(
      "Book or ask a question",
      s
        .slice(0, 6)
        .map((x) => x.name)
        .join(", "),
    ),
    newSection("contact", { title: "Contact" }),
  ]),
  T(
    "product_catalogue",
    "Product catalogue",
    ["retail_ecommerce", "fashion_lifestyle", "jewelry_accessories"],
    WA,
    FORM("Enquire"),
    (b) => [
      newSection("hero", {
        title: `${b.name || "Our"} collection`,
        subtitle: "Ask on WhatsApp for availability and price.",
      }),
      newSection("products", { title: "Products" }),
      newSection("gallery", { title: "Gallery" }),
      enquiry("Ask about a product", ""),
      newSection("contact", { title: "Visit the store" }),
    ],
  ),
  T("booking_page", "Appointment / booking page", [], FORM("Request appointment"), CALL, (b, s) => [
    newSection("hero", {
      title: `Book with ${b.name || "us"}`,
      subtitle: "Pick a service and preferred time; we'll confirm.",
    }),
    newSection("services", { title: "Services", items: svcItems(s) }),
    enquiry(
      "Request an appointment",
      s
        .slice(0, 8)
        .map((x) => x.name)
        .join(", "),
      { button: "Request appointment" },
    ),
    newSection("contact", { title: "Location & timings" }),
  ]),
  T("offer_page", "Offer & coupon page", [], FORM("Claim offer"), WA, (b) => [
    newSection("announcement", { title: "Limited-time offer" }),
    newSection("hero", {
      title: `Special offer at ${b.name || "our store"}`,
      subtitle: "Details below.",
    }),
    newSection("offer", { title: "This month's offer", body: "Describe the offer here." }),
    enquiry("Claim the offer", ""),
    newSection("contact", { title: "Visit us" }),
  ]),
  T(
    "restaurant_promo",
    "Restaurant promotion / new menu",
    ["food_beverage"],
    WA,
    { kind: "directions", label: "Get directions" },
    (b, s) => [
      newSection("hero", {
        title: b.name || "Fresh food, made with care",
        subtitle: `Dine in, take away or order${where(b)}.`,
      }),
      newSection("products", { title: "Menu highlights", items: svcItems(s) }),
      newSection("offer", { title: "Today's offer" }),
      newSection("gallery", { title: "From our kitchen" }),
      newSection("facilities", { title: "Facilities" }),
      newSection("contact", { title: "Order or visit" }),
      newSection("map", { title: "Find us" }),
    ],
  ),
  T("catering", "Catering & table enquiries", ["food_beverage"], FORM("Enquire now"), CALL, (b) => [
    newSection("hero", {
      title: `Catering by ${b.name || "us"}`,
      subtitle: "Weddings, parties and office events.",
    }),
    newSection("pricing", { title: "Catering packages" }),
    enquiry("Catering / table enquiry", "Catering, Table booking, Party order", {
      question: "Number of guests",
    }),
    newSection("contact", { title: "Contact" }),
  ]),
  T(
    "gold_buying",
    "Gold buying / pledged gold release",
    ["jewelry_accessories", "finance_banking"],
    CALL,
    WA,
    (b) => [
      newSection("hero", {
        title: `Sell gold or release pledged gold at ${b.name || "our store"}`,
        subtitle: `Transparent process${where(b)}.`,
      }),
      newSection("services", {
        title: "How we can help",
        items: [
          {
            title: "Buy your gold",
            text: "Weighed and tested in front of you; payment as per the day's rate after stated deductions.",
            extra: "",
          },
          {
            title: "Release pledged gold",
            text: "We help close your gold loan so your ornaments are returned to you.",
            extra: "",
          },
          {
            title: "Buy pledged gold",
            text: "We settle the loan and buy the gold; you receive the balance after deductions. The gold is not returned.",
            extra: "",
          },
        ],
      }),
      newSection("faq", { title: "Questions customers ask" }),
      enquiry("Get a callback", "Sell gold, Release pledged gold, Buy pledged gold"),
      newSection("contact", { title: "Visit us" }),
      newSection("map", { title: "Location" }),
    ],
  ),
  T("jewellery_promo", "Jewellery promotion", ["jewelry_accessories"], WA, FORM("Enquire"), (b) => [
    newSection("hero", {
      title: `New collection at ${b.name || "our store"}`,
      subtitle: "Visit or ask on WhatsApp.",
    }),
    newSection("gallery", { title: "Collection" }),
    newSection("offer", { title: "Making-charge offer" }),
    enquiry("Ask about a design", "Necklace, Bangles, Rings, Earrings, Custom design"),
    newSection("contact", { title: "Visit the showroom" }),
  ]),
  T(
    "clinic_consult",
    "Clinic consultation & appointments",
    ["healthcare_wellness"],
    FORM("Book appointment"),
    CALL,
    (b, s) => [
      newSection("hero", {
        title: `Consult at ${b.name || "our clinic"}`,
        subtitle: "Request an appointment; we'll confirm the time.",
      }),
      newSection("services", { title: "Treatments", items: svcItems(s) }),
      newSection("team", { title: "Our doctors" }),
      newSection("faq", { title: "Before your visit" }),
      enquiry(
        "Request an appointment",
        s
          .slice(0, 8)
          .map((x) => x.name)
          .join(", "),
        { button: "Request appointment" },
      ),
      newSection("contact", { title: "Clinic timings & address" }),
    ],
  ),
  T(
    "doctor_profiles",
    "Doctor & treatment profiles",
    ["healthcare_wellness"],
    FORM("Book appointment"),
    CALL,
    (b) => [
      newSection("hero", { title: `Meet the doctors at ${b.name || "our clinic"}` }),
      newSection("team", { title: "Doctors" }),
      newSection("services", { title: "Treatment information" }),
      enquiry("Patient enquiry", ""),
    ],
  ),
  T(
    "wedding_photo",
    "Wedding photography portfolio",
    ["photography_videography"],
    FORM("Check availability"),
    WA,
    (b) => [
      newSection("hero", {
        title: `Wedding stories by ${b.name || "us"}`,
        subtitle: "Weddings, pre-weddings and events.",
      }),
      newSection("gallery", { title: "Portfolio" }),
      newSection("video", { title: "Highlight film" }),
      newSection("pricing", { title: "Packages" }),
      newSection("testimonials", { title: "Couples say" }),
      enquiry("Check your date", "Wedding, Pre-wedding, Event, Portrait", {
        question: "Event date and city",
      }),
    ],
  ),
  T(
    "property_promo",
    "Property promotion & site visits",
    ["real_estate_construction"],
    FORM("Book site visit"),
    CALL,
    (b) => [
      newSection("hero", { title: "Your next home", subtitle: `By ${b.name || "us"}${where(b)}.` }),
      newSection("products", { title: "Available properties" }),
      newSection("facilities", { title: "Amenities" }),
      newSection("gallery", { title: "Photos" }),
      enquiry("Book a site visit", "1 BHK, 2 BHK, 3 BHK, Plot, Commercial", {
        button: "Book site visit",
      }),
      newSection("map", { title: "Location" }),
    ],
  ),
  T(
    "course_admission",
    "Course admissions",
    ["education_coaching"],
    FORM("Enquire about admission"),
    CALL,
    (b, s) => [
      newSection("announcement", { title: "Admissions open" }),
      newSection("hero", {
        title: `Learn with ${b.name || "us"}`,
        subtitle: "Courses, batches and fees.",
      }),
      newSection("services", { title: "Courses", items: svcItems(s) }),
      newSection("team", { title: "Faculty" }),
      newSection("faq", { title: "Admission FAQs" }),
      enquiry(
        "Admission enquiry",
        s
          .slice(0, 8)
          .map((x) => x.name)
          .join(", "),
      ),
    ],
  ),
  T(
    "salon_bridal",
    "Salon bridal & beauty packages",
    ["beauty_personal_care"],
    FORM("Book now"),
    WA,
    (b) => [
      newSection("hero", { title: `Bridal & beauty at ${b.name || "our salon"}` }),
      newSection("pricing", { title: "Bridal packages" }),
      newSection("gallery", { title: "Looks" }),
      newSection("offer", { title: "Special offer" }),
      enquiry("Book a trial or appointment", "Bridal, Party makeup, Hair, Skin", {
        button: "Book now",
      }),
    ],
  ),
  T(
    "vehicle_service",
    "Vehicle service booking",
    ["automotive"],
    FORM("Book service"),
    CALL,
    (b, s) => [
      newSection("hero", {
        title: `Vehicle service at ${b.name || "our workshop"}`,
        subtitle: "Book a slot; pickup if available.",
      }),
      newSection("services", { title: "Service packages", items: svcItems(s) }),
      enquiry("Book a service", "General service, Repair, Washing, Insurance", {
        question: "Vehicle model",
      }),
      newSection("contact", { title: "Workshop" }),
    ],
  ),
  T(
    "room_packages",
    "Rooms & packages",
    ["travel_tourism", "events_entertainment"],
    FORM("Check availability"),
    CALL,
    (b) => [
      newSection("hero", { title: `Stay at ${b.name || "our hotel"}` }),
      newSection("pricing", { title: "Rooms & packages" }),
      newSection("facilities", { title: "Facilities" }),
      newSection("gallery", { title: "Photos" }),
      enquiry("Reservation enquiry", "Room, Event hall, Package", {
        question: "Dates and number of guests",
      }),
    ],
  ),
  T(
    "agency_services",
    "Agency / professional services",
    [
      "media_printing_advertising",
      "business_professional_services",
      "technology_communication",
      "legal_notary_compliance",
    ],
    FORM("Get a quote"),
    WA,
    (b, s) => [
      newSection("hero", {
        title: `${b.name || "We"} help businesses grow`,
        subtitle: b.description,
      }),
      newSection("services", { title: "Services", items: svcItems(s) }),
      newSection("pricing", { title: "Plans" }),
      newSection("testimonials", { title: "Clients say" }),
      enquiry(
        "Request a quotation",
        s
          .slice(0, 8)
          .map((x) => x.name)
          .join(", "),
        { button: "Get a quote" },
      ),
    ],
  ),
];

/** Templates for this business type first, then the universal ones (never mixed with unrelated industries). */
export function templatesFor(businessType: string): LandingTemplate[] {
  const own = LANDING_TEMPLATES.filter((t) => t.types.includes(businessType));
  const uni = LANDING_TEMPLATES.filter((t) => t.types.length === 0);
  return [...own, ...uni];
}

export function getTemplate(id: string): LandingTemplate {
  return LANDING_TEMPLATES.find((t) => t.id === id) ?? LANDING_TEMPLATES[0]!;
}

export const ctaSchema = z.object({
  kind: z.enum(["none", "call", "whatsapp", "directions", "form", "review", "link"]),
  label: z.string().max(40).default(""),
  url: z.string().max(500).optional(),
});

export function parseCta(v: unknown, fallback: Cta = { kind: "none", label: "" }): Cta {
  const r = ctaSchema.safeParse(v);
  if (!r.success) return fallback;
  const c: Cta = { kind: r.data.kind, label: r.data.label };
  if (r.data.url) c.url = r.data.url;
  return c;
}
