// Our own company's contact identity (not customer businesses). Pure helpers, covered by src/test/brand-contact.test.ts.
// Values come from the `brand_settings` row; BRAND_DEFAULTS is only the fallback while it loads.

export type BrandSettings = {
  brand_name: string;
  primary_phone: string;
  primary_enabled: boolean;
  secondary_phone: string;
  secondary_enabled: boolean;
  call_target: "primary" | "secondary" | string;
  whatsapp_target: "primary" | "secondary" | string;
  whatsapp_enabled: boolean;
  whatsapp_message: string;
  brand_email: string;
  tagline: string;
  announcement: string;
  announcement_enabled: boolean;
  show_on_customer_pages: boolean;
  qr_branding_enabled: boolean;
  website_url: string;
  cta_text: string;
  cta_attribution: string;
  cta_style: "compact" | "card" | string;
  cta_placement: "footer" | "after_content" | string;
  cta_show_mobile: boolean;
  cta_show_desktop: boolean;
  cta_version: number;
};

export const BRAND_DEFAULTS: BrandSettings = {
  brand_name: "ReviewGeniePro",
  primary_phone: "8885288817",
  primary_enabled: true,
  secondary_phone: "",
  secondary_enabled: false,
  call_target: "primary",
  whatsapp_target: "primary",
  whatsapp_enabled: true,
  whatsapp_message: "Hi ReviewGeniePro team, I would like to know more about growing my business with you.",
  brand_email: "hello@reviewgeniepro.in",
  tagline: "Grow Your Business With Us",
  announcement: "Request a free consultation — call or WhatsApp our team",
  announcement_enabled: true,
  show_on_customer_pages: true,
  qr_branding_enabled: true,
  website_url: "",
  cta_text: "Want smart reviews for your business? Call 8885288817",
  cta_attribution: "Powered by ReviewGeniePro",
  cta_style: "compact",
  cta_placement: "footer",
  cta_show_mobile: true,
  cta_show_desktop: true,
  cta_version: 1,
};

export const BRAND_CTAS = [
  "Contact Our Team",
  "Chat With Our Team on WhatsApp",
  "Call Our Marketing Team",
  "Get Started Today",
  "Request a Free Consultation",
  "Explore Our Services",
  "Partner With Us",
  "Grow Your Business With Us",
] as const;

/** 10-digit Indian mobile, or "" when invalid. Accepts +91 / 0 prefixes and spaces. */
export function normaliseIndianMobile(v: string): string {
  let d = v.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}
export function displayPhone(ten: string): string {
  return ten.length === 10 ? `+91 ${ten.slice(0, 5)} ${ten.slice(5)}` : ten;
}
export function telHref(ten: string): string { return `tel:+91${ten}`; }
export function waHref(ten: string, message = ""): string {
  return `https://wa.me/91${ten}${message.trim() ? `?text=${encodeURIComponent(message.trim())}` : ""}`;
}

function pick(s: BrandSettings, target: string): string {
  const primary = s.primary_enabled ? normaliseIndianMobile(s.primary_phone) : "";
  const secondary = s.secondary_enabled ? normaliseIndianMobile(s.secondary_phone) : "";
  return target === "secondary" ? secondary || primary : primary || secondary;
}
/** Numbers actually shown: call number, WhatsApp number (null when switched off), and all enabled numbers. */
export function brandNumbers(s: BrandSettings) {
  const call = pick(s, s.call_target);
  const whatsapp = s.whatsapp_enabled ? pick(s, s.whatsapp_target) : "";
  const all = [s.primary_enabled ? normaliseIndianMobile(s.primary_phone) : "", s.secondary_enabled ? normaliseIndianMobile(s.secondary_phone) : ""].filter(Boolean);
  return { call: call || null, whatsapp: whatsapp || null, all: [...new Set(all)] };
}

/** Pages that belong to customer businesses — they keep their own contacts; our number appears only as an extra "Powered by" section. */
const CUSTOMER_PREFIXES = ["/r/", "/review/", "/b/", "/card/", "/p/", "/thanks/", "/quote/"];
export function isCustomerPage(pathname: string): boolean {
  return CUSTOMER_PREFIXES.some((p) => pathname.startsWith(p));
}
/** Our own marketing pages get floating call/WhatsApp buttons and the sticky mobile bar. */
const MARKETING_PAGES = ["/", "/about", "/contact", "/auth", "/register", "/features", "/pricing", "/faq", "/industries", "/privacy", "/terms", "/refund-policy", "/affiliate-program", "/partners", "/audit"];
const MARKETING_PREFIXES = ["/industries/"];
export function isMarketingPage(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  return MARKETING_PAGES.includes(p) || MARKETING_PREFIXES.some((x) => p.startsWith(x));
}

function vEsc(v: string) { return v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => `\\${c}`); }
export function brandVcard(s: BrandSettings, siteUrl: string): string {
  const { all } = brandNumbers(s);
  return [
    "BEGIN:VCARD", "VERSION:3.0", `FN:${vEsc(s.brand_name)}`, `ORG:${vEsc(s.brand_name)}`,
    ...all.map((n, i) => `TEL;TYPE=${i === 0 ? "WORK,VOICE,PREF" : "WORK,VOICE"}:+91${n}`),
    s.brand_email ? `EMAIL;TYPE=WORK:${vEsc(s.brand_email)}` : "",
    siteUrl ? `URL:${siteUrl}` : "",
    `NOTE:${vEsc(s.tagline)}`, "END:VCARD",
  ].filter(Boolean).join("\r\n");
}

export const BUILT_IN_QR = [
  { code: "whatsapp", label: "WhatsApp contact", cta: "Chat With Our Team on WhatsApp" },
  { code: "call", label: "Direct call", cta: "Call Our Marketing Team" },
  { code: "vcard", label: "Save our contact", cta: "Save Our Contact" },
  { code: "contact", label: "Company enquiry", cta: "Request a Free Consultation" },
  { code: "register", label: "Get started", cta: "Get Started Today" },
] as const;
export type BrandDestination = "whatsapp" | "call" | "vcard" | "contact" | "register";

/** Where a scanned brand QR (/go/<code>) should send the visitor. */
export function resolveBrandDestination(dest: string, s: BrandSettings, campaign = ""): { kind: "external" | "internal" | "vcard"; href: string } {
  const n = brandNumbers(s);
  const q = campaign ? `?src=${encodeURIComponent(campaign)}` : "";
  if (dest === "whatsapp" && n.whatsapp) return { kind: "external", href: waHref(n.whatsapp, s.whatsapp_message) };
  if (dest === "call" && n.call) return { kind: "external", href: telHref(n.call) };
  if (dest === "vcard") return { kind: "vcard", href: "" };
  if (dest === "register") return { kind: "internal", href: `/register${q}` };
  return { kind: "internal", href: `/contact${q}` };
}
export function cleanCampaignCode(v: string): string {
  return v.toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

/** The one platform support CTA shown on customer-facing pages. Uses the support (primary) number only — never a business's
 *  own contact — and falls back to the official wording when the saved text does not contain that number. null when off. */
export function supportCta(s: BrandSettings): { attribution: string; text: string; phone: string; href: string; style: "compact" | "card"; placement: "footer" | "after_content"; mobile: boolean; desktop: boolean } | null {
  const phone = normaliseIndianMobile(s.primary_phone);
  if (!s.show_on_customer_pages || !phone || (!s.cta_show_mobile && !s.cta_show_desktop)) return null;
  const saved = (s.cta_text ?? "").trim();
  return {
    attribution: (s.cta_attribution ?? "").trim() || `Powered by ${s.brand_name}`,
    text: saved && saved.includes(phone) ? saved : `Want smart reviews for your business? Call ${phone}`,
    phone, href: telHref(phone),
    style: s.cta_style === "card" ? "card" : "compact",
    placement: s.cta_placement === "after_content" ? "after_content" : "footer",
    mobile: s.cta_show_mobile, desktop: s.cta_show_desktop,
  };
}
/** Small attribution printed under business QR codes/posters; never replaces the business's own details. "" when switched off. */
export function platformQrLine(s: BrandSettings): string {
  if (!s.qr_branding_enabled) return "";
  const phone = normaliseIndianMobile(s.primary_phone);
  const attribution = (s.cta_attribution ?? "").trim() || `Powered by ${s.brand_name}`;
  return phone ? `${attribution} · Call ${phone}` : attribution;
}
/** Show the platform support CTA on customer-facing pages? */
export function showPlatformPromo(s: BrandSettings): boolean {
  return supportCta(s) !== null;
}
