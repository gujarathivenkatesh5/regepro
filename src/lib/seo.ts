// Public-site SEO helpers: canonical origin, JSON-LD builders, industry page slugs and FAQ content.
// Covered by src/test/seo.test.ts.
import { BUSINESS_TYPES, type BusinessTypeInfo } from "@/lib/business-types";
import { BRAND_DEFAULTS, brandNumbers } from "@/lib/brand-contact";
import { BRAND, ICON_QUERY } from "@/lib/brand";
import { COMPANY } from "@/lib/company";

export const SITE_URL = "https://reviewgeniepro.in";
export const SITE_NAME = "ReviewGeniePro";
export const SITE_LOGO_URL = `${SITE_URL}/android-chrome-512x512.png${ICON_QUERY}`;
export const SITE_OG_IMAGE_URL = `${SITE_URL}${BRAND.ogImage}${ICON_QUERY}`;

/** Open Graph & Twitter image tags for ReviewGeniePro's own public pages (never added in __root.tsx so business pages keep their own image). */
export function brandSocialImageMeta() {
  return [
    { property: "og:image", content: SITE_OG_IMAGE_URL },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { property: "og:image:alt", content: `${SITE_NAME} — ${BRAND.tagline}` },
    { name: "twitter:image", content: SITE_OG_IMAGE_URL },
  ];
}

export function canonical(path: string) {
  return { rel: "canonical", href: `${SITE_URL}${path === "/" ? "/" : path.replace(/\/+$/, "")}` };
}
export function jsonLdScript(data: unknown) {
  // Escape "<" so content can never close the script tag.
  return { type: "application/ld+json", children: JSON.stringify(data).replace(/</g, "\\u003c") };
}

export function organizationLd() {
  const phone = brandNumbers(BRAND_DEFAULTS).call;
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: SITE_URL,
    logo: { "@type": "ImageObject", url: SITE_LOGO_URL, width: 512, height: 512 },
    image: SITE_OG_IMAGE_URL,
    description: "Business growth platform for Google reviews, customer feedback, CRM, staff attendance and QR marketing.",
    email: COMPANY.email,
    founder: { "@type": "Person", name: COMPANY.proprietor },
    address: { "@type": "PostalAddress", addressLocality: COMPANY.city, addressRegion: COMPANY.region, addressCountry: "IN" },
    ...(phone ? { telephone: `+91${phone}`, contactPoint: [{ "@type": "ContactPoint", telephone: `+91${phone}`, contactType: "sales", areaServed: "IN", availableLanguage: ["en", "hi", "te"] }] } : {}),
  };
}
export function websiteLd() {
  return { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: SITE_URL };
}
export function faqLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
  };
}
export function breadcrumbLd(trail: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, item: `${SITE_URL}${t.path}` })),
  };
}

/** URL slug for an industry: "food_beverage" → "food-beverage". */
export function industrySlug(id: string) { return id.replace(/_/g, "-"); }
export function industryBySlug(slug: string): BusinessTypeInfo | undefined {
  return BUSINESS_TYPES.find((t) => industrySlug(t.id) === slug && t.id !== "custom");
}
export function industryList(): BusinessTypeInfo[] {
  return BUSINESS_TYPES.filter((t) => t.id !== "custom");
}
export function industryFaq(t: BusinessTypeInfo): { q: string; a: string }[] {
  const services = t.services.slice(0, 4).map((s) => s.name.toLowerCase()).join(", ");
  return [
    { q: `How does ${SITE_NAME} help ${t.label.toLowerCase()} businesses get more Google reviews?`, a: `Customers scan your QR code, choose a star rating and what they liked (for example ${services}), and get a natural review draft they can edit and post on Google themselves. Every rating can reach Google — nothing is hidden.` },
    { q: `Can my ${t.roles[0]?.toLowerCase() ?? "staff"} be mentioned in reviews?`, a: "Only if the customer confirms that staff member served them. Staff names are never added automatically." },
    { q: "Does the AI invent details?", a: "No. Drafts use only what the customer picked and your business details. Customers can edit every word before posting." },
    { q: "What else is included besides reviews?", a: "Private feedback, review reply drafts, QR codes and posters, landing pages, leads and CRM, staff logins with attendance and leave, and growth reports." },
  ];
}

export const GENERAL_FAQ: { q: string; a: string }[] = [
  { q: `What is ${SITE_NAME}?`, a: `${SITE_NAME} is a business growth platform for local businesses. It helps you collect genuine Google reviews, handle customer feedback, manage leads and sales, track staff attendance and run QR marketing from one app.` },
  { q: "How does it work?", a: "Place a QR code at your counter or share your link. Customers rate their visit, pick what they liked and get a review draft they can edit and post on Google. You see every visit, draft and feedback in your dashboard." },
  { q: "Which businesses can use it?", a: "Restaurants, clinics, salons, jewellers, photographers, schools, retail stores, real estate, automobile, travel, home services and many more — over 20 categories come with ready-made services and staff roles." },
  { q: "Does it hide bad reviews?", a: "No. Every customer can reach your Google review page whatever rating they give. Customers can also choose to send private feedback to the owner." },
  { q: "Is there a free trial?", a: "Yes. Every new business starts with a 7-day free trial. No card is needed to start." },
  { q: "Can I manage several businesses or branches?", a: "Yes. One login can manage multiple businesses, each with branches, departments and staff logins with their own permissions." },
  { q: "Is my customers' data safe?", a: "Each business can only see its own data. Feedback, leads and customer records are private to the business and its permitted staff." },
  { q: "How do I get started?", a: "Create an account and register your business, or call our team on +91 88852 88817 for a free consultation and we will set it up with you." },
  { q: "Can I create custom QR codes for links, vCards, Wi-Fi, and locations?", a: "Yes. Every business owner gets a built-in Universal QR Maker to generate and download print-ready PNG and SVG QR codes for URLs, vCards, Google Maps locations, WhatsApp messages, Wi-Fi, email, phone, SMS, and plain text." },
  { q: "Which languages do AI reviews and replies support?", a: "Indian businesses get English, Indian English, and major Indian languages (including natural Romanized and mixed styles) by default. Owners can also manually opt in to 18 international languages for global customers." },
  { q: "Can I control staff and admin permissions?", a: "Yes. Granular permissions cover viewing, adding, editing, deleting, archiving, and restoring records across attendance, appointments, CRM, staff, and more. Admins can also create logins and reset one-time passwords securely without external OAuth." },
  { q: "Which review platforms are supported?", a: "Beyond Google, ReviewGeniePro supports 30+ multi-platform destinations including Justdial, Sulekha, IndiaMART, Zomato, Swiggy, Practo, Tripadvisor, Booking.com, MakeMyTrip, Goibibo, Agoda, Expedia, Airbnb, Facebook, Instagram, Bing Places, Apple Business Connect, G2, Capterra, WeddingWire, and your own custom links." },
  { q: "Does it support virtual businesses and service areas?", a: "Yes. Besides physical branches, you can add virtual/online options and service coverage areas (cities, localities, PIN codes) — each with its own QR code, review link, and location-level analytics." },
  { q: "How does ReviewGeniePro help with local SEO?", a: "Every business gets search-friendly landing pages, directory listings, SEO audits, and optional service/location keywords so customers and search engines clearly understand what you offer and where you serve." },
  { q: "How can I reach support or WhatsApp your team?", a: "Call or WhatsApp the ReviewGeniePro team anytime on +91 88852 88817 for onboarding, consultation, or technical support." },
  { q: "How do Email, SMS, and WhatsApp marketing work in ReviewGeniePro?", a: "Out of the box you get consented one-tap WhatsApp and SMS review handoffs in five languages, Universal QR codes, digital cards, voucher/referral share cards, and booking reminders. Direct emails (invitations, gift cards, account emails) use configured SMTP/Resend, while automated SMS (DLT-ready) and WhatsApp Cloud API alerts require your own provider credentials. Read the full playbook at /marketing-guide." },
  { q: "How can agencies, affiliates, and student ambassadors work with ReviewGeniePro?", a: "Agencies can apply for white-label partner storefronts (/partners), and referral partners can join the live Affiliate Programme (/affiliate-program). The dedicated in-app Student Ambassador management module is planned; students and field reps start today through the Affiliate Programme." },
];

/** Pure LocalBusiness JSON-LD builder for public cards, booking, and landing pages (additive, no side effects). */
export function buildLocalBusinessLd(b: {
  name: string;
  url: string;
  phone?: string;
  address?: string;
  areaServed?: string[];
  services?: string[];
}) {
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: b.name,
    url: b.url,
    ...(b.phone ? { telephone: b.phone } : {}),
    ...(b.address ? { address: { "@type": "PostalAddress", streetAddress: b.address } } : {}),
    ...(b.areaServed?.length ? { areaServed: b.areaServed } : {}),
    ...(b.services?.length
      ? {
          hasOfferCatalog: {
            "@type": "OfferCatalog",
            name: `${b.name} Services`,
            itemListElement: b.services.map((s) => ({
              "@type": "Offer",
              itemOffered: { "@type": "Service", name: s },
            })),
          },
        }
      : {}),
  };
}
