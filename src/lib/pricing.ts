// Public pricing plans (prices set by the owner — change only when they ask). Covered by src/test/seo.test.ts.
export type PublicPlan = { id: string; name: string; price: number | null; tagline: string; features: string[]; cta: "signup" | "contact"; popular?: boolean };

export const PUBLIC_PLANS: PublicPlan[] = [
  { id: "free", name: "Free", price: 0, tagline: "Try the basics", cta: "signup", features: ["1 business", "Review page & QR code", "AI review drafts", "Private feedback inbox"] },
  { id: "starter", name: "Starter", price: 499, tagline: "For a single shop or clinic", cta: "signup", features: ["Everything in Free", "QR posters & digital card", "Review reply drafts", "Staff QR codes"] },
  { id: "growth", name: "Growth", price: 999, tagline: "Grow reviews and leads", cta: "signup", popular: true, features: ["Everything in Starter", "Landing pages & AI content", "Leads, pipeline & follow-ups", "Growth reports"] },
  { id: "professional", name: "Professional", price: 1999, tagline: "Run sales and your team", cta: "signup", features: ["Everything in Growth", "Quotations & sales targets", "Staff logins, attendance & leave", "Branches & departments"] },
  { id: "agency", name: "Agency", price: 4999, tagline: "Manage client businesses", cta: "contact", features: ["Everything in Professional", "Multiple client businesses", "Team roles & permissions", "Priority support"] },
  { id: "enterprise", name: "Enterprise", price: null, tagline: "Chains and franchises", cta: "contact", features: ["Everything in Agency", "Multi-location reporting", "Custom onboarding", "Dedicated account manager"] },
  { id: "white_label", name: "White Label", price: null, tagline: "Your brand, our platform", cta: "contact", features: ["Your own brand and domain", "Resell to your clients", "Custom setup", "Partner support"] },
];

export function planPriceLabel(p: PublicPlan): string {
  if (p.price === null) return "Custom pricing";
  if (p.price === 0) return "₹0";
  return `₹${p.price.toLocaleString("en-IN")}/month`;
}

import { FEATURE_KEYS } from "@/lib/entitlements";

/** Public plan id → admin plan list id (the DB calls Professional "pro"). */
export const DB_PLAN_ID: Record<string, string> = { free: "trial", starter: "starter", growth: "growth", professional: "pro", agency: "agency" };
export type DbPrice = {
  id: string;
  name?: string | null;
  description?: string | null;
  monthly_price: number | null;
  annual_price: number | null;
  trial_days: number;
  status: string;
  is_public?: boolean;
  support_level?: string | null;
  features?: string[] | null;
  max_staff?: number | null;
  max_branches?: number | null;
  max_departments?: number | null;
  max_ai_drafts_month?: number | null;
  max_ai_requests_month?: number | null;
  max_bookings_month?: number | null;
  max_quotations_month?: number | null;
  max_storage_mb?: number | null;
  max_businesses?: number | null;
  max_agency_clients?: number | null;
  max_qr_codes?: number | null;
  max_nfc_chips?: number | null;
};

/** Builds clear customer-facing bullets from DB-managed plan limits, features, and support tier. */
export function buildPlanBullets(row: Partial<DbPrice>, fallback: string[]): string[] {
  const out: string[] = [];
  const lim = (v: number | null | undefined, label: string) => {
    if (v == null) return;
    out.push(v === 0 ? `${label}: not included` : `Up to ${Number(v).toLocaleString("en-IN")} ${label}`);
  };
  lim(row.max_businesses, "businesses");
  lim(row.max_branches, "branches");
  lim(row.max_staff, "staff members");
  lim(row.max_departments, "departments");
  lim(row.max_ai_drafts_month, "AI review drafts / month");
  lim(row.max_ai_requests_month, "AI requests / month");
  lim(row.max_bookings_month, "bookings / month");
  lim(row.max_quotations_month, "quotes / month");
  lim(row.max_qr_codes, "QR codes");
  lim(row.max_nfc_chips, "NFC chips");
  if (row.max_storage_mb != null) out.push(`${Number(row.max_storage_mb).toLocaleString("en-IN")} MB storage`);
  if (row.features === null) {
    out.push("Includes every feature module");
  } else if (Array.isArray(row.features) && row.features.length > 0) {
    const names = row.features
      .map((k) => FEATURE_KEYS.find((f) => f.key === k)?.label ?? k)
      .slice(0, 6);
    out.push(`Features: ${names.join(", ")}${row.features.length > 6 ? ` +${row.features.length - 6} more` : ""}`);
  }
  if (row.support_level && row.support_level !== "basic" && row.support_level !== "standard") {
    out.push(`${row.support_level.charAt(0).toUpperCase()}${row.support_level.slice(1)} support`);
  }
  return out.length > 0 ? out : fallback;
}

/** Live prices, descriptions, limits, and availability from admin-configured plans override the marketing list. */
export function mergePlanPrices(plans: PublicPlan[], db: DbPrice[]): (PublicPlan & { annual: number | null; trialDays: number | null; active: boolean })[] {
  return plans.map((p) => {
    const row = db.find((d) => d.id === (DB_PLAN_ID[p.id] ?? p.id));
    if (!row) return { ...p, annual: null, trialDays: null, active: true };
    const name = row.name?.trim() ? row.name.trim() : p.name;
    const tagline = row.description?.trim() ? row.description.trim() : p.tagline;
    const hasLiveDetails = "features" in row || "max_staff" in row || "max_branches" in row || "max_ai_drafts_month" in row;
    const features = hasLiveDetails ? buildPlanBullets(row, p.features) : p.features;
    if (row.status !== "active" || row.is_public === false) return { ...p, name, tagline, features, price: null, annual: null, trialDays: row.trial_days || null, active: false };
    if (p.cta === "contact") return { ...p, name, tagline, features, annual: null, trialDays: row.trial_days || null, active: true };
    const monthly = row.monthly_price == null ? null : Number(row.monthly_price);
    const rawAnnual = row.annual_price != null && Number(row.annual_price) > 0 ? Number(row.annual_price) : null;
    const annual = rawAnnual ?? (monthly && monthly > 0 ? monthly * 12 : null);
    return { ...p, name, tagline, features, price: monthly, annual, trialDays: row.trial_days || null, active: true };
  });
}
