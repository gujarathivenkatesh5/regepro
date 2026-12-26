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
export type DbPrice = {
  id: string;
  name?: string | null;
  description?: string | null;
  position?: number;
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

export type MergedPublicPlan = PublicPlan & {
  annual: number | null;
  trialDays: number | null;
  active: boolean;
  isPublic?: boolean;
};

const BULLET_PREFIX_RE = /^\s*(?:[-•*]|\d+\.)\s+/;

/** Splits plans.description into a summary tagline and optional custom display bullets (lines starting with "- ", "• ", or "* "). */
export function parsePlanDescription(raw: string | null | undefined): { tagline: string; bullets: string[] } {
  const lines = (raw ?? "").split(/\r?\n/);
  const summaryLines: string[] = [];
  const bullets: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (BULLET_PREFIX_RE.test(trimmed)) {
      const item = trimmed.replace(BULLET_PREFIX_RE, "").trim();
      if (item) bullets.push(item);
    } else {
      summaryLines.push(trimmed);
    }
  }
  return { tagline: summaryLines.join(" "), bullets };
}

/** Encodes Master Admin's tagline and unlimited custom feature list cleanly into plans.description (no schema drift). */
export function formatPlanDescription(tagline: string, bullets: string[] | string): string {
  const summary = tagline.trim();
  const rawList = Array.isArray(bullets) ? bullets : bullets.split(/\r?\n/);
  const items = rawList
    .map((l) => l.trim().replace(BULLET_PREFIX_RE, "").trim())
    .filter(Boolean);
  const parts: string[] = [];
  if (summary) parts.push(summary);
  for (const item of items) parts.push(`- ${item}`);
  return parts.join("\n");
}

/** Returns ONLY Master Admin's custom display bullets (no auto-generated numeric limits and no hardcoded defaults). */
export function buildPlanBullets(row: Partial<DbPrice>): string[] {
  return parsePlanDescription(row.description).bullets;
}

/** Live prices, custom name, tagline, custom bullet list, ordering, and newly created public standard plans from Admin → Plans. */
export function mergePlanPrices(plans: PublicPlan[], db: DbPrice[]): MergedPublicPlan[] {
  const matchedDbIds = new Set<string>();
  const mapped: { item: MergedPublicPlan; pos: number; idx: number }[] = plans.map((p, idx) => {
    const dbId = DB_PLAN_ID[p.id] ?? p.id;
    const row = db.find((d) => d.id === dbId);
    if (!row) return { item: { ...p, annual: null, trialDays: null, active: true, isPublic: true }, pos: 1000 + idx, idx };
    matchedDbIds.add(row.id);
    const name = row.name?.trim() ? row.name.trim() : p.name;
    const parsed = parsePlanDescription(row.description);
    const hasCustomDescription = typeof row.description === "string";
    const tagline = parsed.tagline || (hasCustomDescription ? "" : p.tagline);
    const features = hasCustomDescription ? parsed.bullets : p.features;
    const isPublic = row.is_public !== false;
    const pos = typeof row.position === "number" ? row.position : 1000 + idx;
    if (row.status !== "active" || !isPublic) {
      return { item: { ...p, name, tagline, features, price: null, annual: null, trialDays: row.trial_days || null, active: false, isPublic }, pos, idx };
    }
    const monthly = row.monthly_price == null ? null : Number(row.monthly_price);
    const rawAnnual = row.annual_price != null && Number(row.annual_price) > 0 ? Number(row.annual_price) : null;
    const annual = rawAnnual ?? (monthly && monthly > 0 ? monthly * 12 : null);
    if (p.cta === "contact") {
      return { item: { ...p, name, tagline, features, price: monthly ?? p.price, annual, trialDays: row.trial_days || null, active: true, isPublic }, pos, idx };
    }
    return { item: { ...p, name, tagline, features, price: monthly, annual, trialDays: row.trial_days || null, active: true, isPublic }, pos, idx };
  });

  // Include any brand-new active & public standard plans created by Master Admin in Admin → Plans.
  const extras = db
    .filter((row) => !matchedDbIds.has(row.id) && row.status === "active" && row.is_public !== false)
    .map((row, extraIdx) => {
      const parsed = parsePlanDescription(row.description);
      const monthly = row.monthly_price == null ? null : Number(row.monthly_price);
      const rawAnnual = row.annual_price != null && Number(row.annual_price) > 0 ? Number(row.annual_price) : null;
      const annual = rawAnnual ?? (monthly && monthly > 0 ? monthly * 12 : null);
      const hasOnlinePrice = (monthly !== null && monthly >= 0) || (annual !== null && annual > 0);
      return {
        item: {
          id: row.id,
          name: row.name?.trim() || row.id,
          price: monthly,
          annual,
          tagline: parsed.tagline,
          features: parsed.bullets,
          cta: hasOnlinePrice ? ("signup" as const) : ("contact" as const),
          trialDays: row.trial_days || null,
          active: true,
          isPublic: true,
        },
        pos: typeof row.position === "number" ? row.position : 2000 + extraIdx,
        idx: plans.length + extraIdx,
      };
    });

  return [...mapped, ...extras]
    .sort((a, b) => a.pos - b.pos || a.idx - b.idx)
    .map((entry) => entry.item);
}
