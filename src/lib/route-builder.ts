// One place that builds every in-app address. Components never hand-assemble record URLs.
import { ENTITY_TYPES, normalisePublicId, type EntityType } from "./public-ids";

export const BUSINESS_SECTIONS = {
  overview: "overview",
  reviews: "feedback",
  "review-platforms": "platforms",
  campaigns: "campaigns",
  "qr-codes": "qr",
  social: "content",
  locations: "organisation",
  integrations: "integrations",
  "api-settings": "aiconfig",
  analytics: "insights",
  reports: "reports",
  settings: "profile",
} as const;
export type BusinessSection = keyof typeof BUSINESS_SECTIONS;
export const BUSINESS_SECTION_IDS = Object.keys(BUSINESS_SECTIONS) as BusinessSection[];

export function isBusinessSection(s: string): s is BusinessSection {
  return Object.prototype.hasOwnProperty.call(BUSINESS_SECTIONS, s);
}

/** Canonical record address: /dashboard/<collection>/<ID>. */
export function recordPath(type: EntityType, publicId: string): string {
  return `/dashboard/${ENTITY_TYPES[type].collection}/${normalisePublicId(publicId)}`;
}

export function businessSectionPath(publicId: string, section: BusinessSection): string {
  return `${recordPath("business", publicId)}/${section}`;
}

export function absoluteUrl(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Where the full working screen for a record lives (existing pages keep their internal keys). */
export type WorkspaceTarget =
  | { to: "/manage/$businessId"; params: { businessId: string }; search: { tab?: string } }
  | { to: "/organizations/$orgId"; params: { orgId: string } }
  | { to: "/invoice/$invoiceId"; params: { invoiceId: string } }
  | { to: "/api-center"; search: { tab: string; business?: string } }
  | { to: "/account" }
  | { to: "/dashboard" };

const TYPE_TAB: Partial<Record<EntityType, string>> = {
  branch: "organisation", customer: "customers", review: "feedback", review_request: "invite", campaign: "campaigns",
  qr_code: "qr", subscription: "plan", payment: "plan", refund: "plan", api_key: "integrations", webhook: "integrations",
  report: "reports", media: "content", staff: "staff",
};

export function workspaceTarget(r: { entity_type: string; entity_key: string; business_id: string | null; group_id: string | null }): WorkspaceTarget {
  const t = r.entity_type as EntityType;
  if (t === "business") return { to: "/manage/$businessId", params: { businessId: r.entity_key }, search: {} };
  if ((t === "agency" || t === "enterprise" || t === "group") && r.group_id) return { to: "/organizations/$orgId", params: { orgId: r.group_id } };
  if (t === "invoice") return { to: "/invoice/$invoiceId", params: { invoiceId: r.entity_key } };
  if (t === "location") return { to: "/api-center", search: r.business_id ? { tab: "places", business: r.business_id } : { tab: "places" } };
  if (t === "api_config") return { to: "/api-center", search: r.business_id ? { tab: "credentials", business: r.business_id } : { tab: "credentials" } };
  if (t === "user") return { to: "/account" };
  const tab = TYPE_TAB[t];
  if (r.business_id) return { to: "/manage/$businessId", params: { businessId: r.business_id }, search: tab ? { tab } : {} };
  return { to: "/dashboard" };
}

/** Static directory of the main app areas (shown in the Route Directory and Quick Access menu). */
export const ROUTE_DIRECTORY: { path: string; label: string; area: string }[] = [
  { path: "/dashboard", label: "My businesses", area: "Workspace" },
  { path: "/organizations", label: "Agencies & enterprises", area: "Workspace" },
  { path: "/work", label: "My work (staff)", area: "Workspace" },
  { path: "/api-center", label: "API & Integrations Center", area: "API & integrations" },
  { path: "/api-center?tab=places", label: "Place ID Manager", area: "API & integrations" },
  { path: "/api-center?tab=credentials", label: "API credentials", area: "API & integrations" },
  { path: "/api-center?tab=health", label: "Integration health", area: "API & integrations" },
  { path: "/api-center?tab=shortcuts", label: "Developer shortcuts", area: "API & integrations" },
  { path: "/api-center?tab=tools", label: "ID lookup & URL builder", area: "API & integrations" },
  { path: "/dashboard/businesses/<ID>", label: "Business record", area: "Records" },
  { path: "/dashboard/businesses/<ID>/<section>", label: "Business section (overview, reviews, review-platforms, campaigns, qr-codes, social, locations, integrations, api-settings, analytics, reports, settings)", area: "Records" },
  { path: "/dashboard/<collection>/<ID>", label: "Any record by its ID", area: "Records" },
  { path: "/admin", label: "Platform admin", area: "Admin" },
  { path: "/admin?tab=access", label: "Permission Center (Access Control)", area: "Admin" },
  { path: "/account", label: "Account & password", area: "Account" },
];
