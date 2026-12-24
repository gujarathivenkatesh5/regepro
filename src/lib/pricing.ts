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

/** Public plan id → admin plan list id (the DB calls Professional "pro"). */
export const DB_PLAN_ID: Record<string, string> = { free: "trial", starter: "starter", growth: "growth", professional: "pro", agency: "agency" };
export type DbPrice = { id: string; monthly_price: number | null; annual_price: number | null; trial_days: number; status: string };
/** Live prices and availability from admin-configured plans override the marketing list. */
export function mergePlanPrices(plans: PublicPlan[], db: DbPrice[]): (PublicPlan & { annual: number | null; trialDays: number | null; active: boolean })[] {
  return plans.map((p) => {
    const row = db.find((d) => d.id === (DB_PLAN_ID[p.id] ?? p.id));
    if (!row) return { ...p, annual: null, trialDays: null, active: true };
    if (row.status !== "active") return { ...p, price: null, annual: null, trialDays: row.trial_days || null, active: false };
    if (p.cta === "contact") return { ...p, annual: null, trialDays: row.trial_days || null, active: true };
    const monthly = row.monthly_price == null ? null : Number(row.monthly_price);
    const rawAnnual = row.annual_price != null && Number(row.annual_price) > 0 ? Number(row.annual_price) : null;
    const annual = rawAnnual ?? (monthly && monthly > 0 ? monthly * 12 : null);
    return { ...p, price: monthly, annual, trialDays: row.trial_days || null, active: true };
  });
}
