// Public-site SEO helpers: canonical origin, JSON-LD builders, industry page slugs and FAQ content.
// Covered by src/test/seo.test.ts.
import { BUSINESS_TYPES, type BusinessTypeInfo } from "@/lib/business-types";
import { BRAND_DEFAULTS, brandNumbers } from "@/lib/brand-contact";
import { COMPANY } from "@/lib/company";

export const SITE_URL = "https://new-good.lovable.app";
export const SITE_NAME = "Business Growth OS";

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
  return BUSINESS_TYPES.find((t) => industrySlug(t.id) === slug && t.id !== "other" && t.id !== "custom");
}
export function industryList(): BusinessTypeInfo[] {
  return BUSINESS_TYPES.filter((t) => t.id !== "other" && t.id !== "custom");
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
  { q: "How do I get started?", a: "Create an account and register your business, or call our team for a free consultation and we will set it up with you." },
];
