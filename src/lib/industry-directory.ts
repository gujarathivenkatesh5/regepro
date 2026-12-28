// Business directory rules: 50 main categories (generated data), business models and operating structures,
// plus admin overrides (hide / rename / reorder). The base business type of a category drives roles,
// departments, default services and the dashboard menu, so existing businesses keep working unchanged.
import { INDUSTRY_CATEGORIES, type IndustryCategory, type IndustrySubcategory } from "./industry-directory.data";

export { INDUSTRY_CATEGORIES };
export type { IndustryCategory, IndustrySubcategory };

export const BUSINESS_MODELS = [
  "B2C – Business to Consumer", "B2B – Business to Business", "B2B2C – Business to Business to Consumer", "D2C – Direct to Consumer",
  "B2G – Business to Government", "B2E – Business to Employee", "B2B2B – Business to Business to Business",
  "C2C – Consumer to Consumer", "C2B – Consumer to Business", "D2G – Direct to Government",
  "Retail", "Wholesale", "Manufacturing", "Distribution", "Dealership", "Franchise", "Marketplace", "E-commerce", "Subscription",
  "Membership", "Rental", "Leasing", "On-demand Services", "Appointment-based Services", "Project-based Services", "Professional Services",
  "Agency", "Consulting", "Brokerage", "Aggregator", "Reseller", "Dropshipping", "Affiliate", "Licensing", "SaaS", "Platform Business",
  "Digital Products", "Physical Products", "Hybrid Business", "Non-profit", "Cooperative", "Social Enterprise",
] as const;

export const OPERATING_STRUCTURES = [
  "Single-location business", "Multi-branch business", "Chain business", "Franchise business", "Franchise owner", "Franchise operator",
  "Independent dealer", "Authorized dealer", "Exclusive distributor", "Multi-brand dealer", "Online-only business", "Offline-only business",
  "Omnichannel business", "Home-based business", "Mobile business", "Service-area business", "Appointment-based business",
  "Field-service business", "Manufacturing facility", "Warehouse-based business", "Export-oriented business", "Import-oriented business",
  "Enterprise group", "Marketplace seller",
] as const;

export type CategorySetting = { category_id: string; enabled: boolean; label: string | null; position: number | null };

/** Categories as the admin configured them: hidden ones removed (unless includeHidden), renamed, reordered. */
export function applyCategorySettings(settings: CategorySetting[], opts: { includeHidden?: boolean } = {}): (IndustryCategory & { enabled: boolean; defaultLabel: string })[] {
  const byId = new Map(settings.map((s) => [s.category_id, s]));
  return INDUSTRY_CATEGORIES
    .map((c) => {
      const s = byId.get(c.id);
      return { ...c, defaultLabel: c.label, label: s?.label?.trim() || c.label, enabled: s?.enabled ?? true, sort: s?.position ?? c.number };
    })
    .filter((c) => opts.includeHidden || c.enabled)
    .sort((a, b) => a.sort - b.sort || a.number - b.number)
    .map(({ sort: _sort, ...c }) => c);
}

export function findCategory(id: string | null | undefined): IndustryCategory | null {
  return INDUSTRY_CATEGORIES.find((c) => c.id === id) ?? null;
}

export function findSubcategory(categoryId: string | null | undefined, subId: string | null | undefined): IndustrySubcategory | null {
  return findCategory(categoryId)?.subcategories.find((s) => s.id === subId) ?? null;
}

/** The base business type a category uses (roles, departments, services, menu). Unknown → keep the current type. */
export function baseTypeFor(categoryId: string | null | undefined, current: string): string {
  return findCategory(categoryId)?.baseType ?? current;
}

/** Human label for a business's classification, most specific first. */
export function classificationLabel(b: { industry_category?: string | null; industry_subcategory?: string | null; industry_item?: string | null; custom_subcategory?: string | null }): string {
  const cat = findCategory(b.industry_category);
  if (!cat) return "";
  const sub = cat.subcategories.find((s) => s.id === b.industry_subcategory);
  return [cat.label, sub?.label, b.industry_item || b.custom_subcategory || undefined].filter(Boolean).join(" › ");
}

export type DirectoryHit = { categoryId: string; categoryLabel: string; subId?: string; subLabel?: string; item?: string; label: string };

/** Search all three levels (category, sub-category, specific type); best matches first, max `limit`. */
export function searchDirectory(query: string, categories: IndustryCategory[] = INDUSTRY_CATEGORIES, limit = 30): DirectoryHit[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hits: (DirectoryHit & { score: number })[] = [];
  const score = (text: string) => { const t = text.toLowerCase(); return t === q ? 0 : t.startsWith(q) ? 1 : t.includes(q) ? 2 : -1; };
  for (const c of categories) {
    const cs = score(c.label);
    if (cs >= 0) hits.push({ categoryId: c.id, categoryLabel: c.label, label: c.label, score: cs });
    for (const s of c.subcategories) {
      const ss = score(s.label);
      if (ss >= 0) hits.push({ categoryId: c.id, categoryLabel: c.label, subId: s.id, subLabel: s.label, label: `${s.label} — ${c.label}`, score: ss + 0.1 });
      for (const item of s.items ?? []) {
        const is = score(item);
        if (is >= 0) hits.push({ categoryId: c.id, categoryLabel: c.label, subId: s.id, subLabel: s.label, item, label: `${item} — ${s.label}`, score: is + 0.2 });
      }
    }
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, limit).map(({ score: _s, ...h }) => h);
}
