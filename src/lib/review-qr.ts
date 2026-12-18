// Review QR codes: one record type (review_qr_codes) for the Main Business QR, location, service-area, staff and
// custom QR codes. The printed link is permanent (/qr/<public id>); what it opens is decided when it is scanned.
import type { LocationChoice, PublicLocations } from "./review-locations";

const TYPE_LABEL: Record<string, string> = {
  main: "Main Business", location: "Location", service_area: "Service area", staff: "Staff member", custom: "Custom",
  business: "Business", branch: "Branch", department: "Department", service: "Service", campaign: "Campaign", review_destination: "Review destination",
};
export const qrTypeLabel = (kind: string) => TYPE_LABEL[kind] ?? "QR";

/** Types an owner can create by hand. The Main Business QR and each location's QR are made automatically. */
export const CREATABLE_QR_KINDS = [
  { id: "staff", label: "Staff member" },
  { id: "location", label: "Location / service area" },
  { id: "department", label: "Department" },
  { id: "service", label: "Service" },
  { id: "campaign", label: "Campaign" },
  { id: "custom", label: "Custom purpose" },
] as const;

export const PUBLIC_QR_ID_RE = /^[a-z0-9]{14}$/;
export function cleanQrPublicId(v: unknown): string {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return PUBLIC_QR_ID_RE.test(s) ? s : "";
}
/** The link printed inside a QR. It never changes, whatever the owner later edits. */
export function qrPermanentLink(origin: string, publicId: string): string {
  return `${origin.replace(/\/+$/, "")}/qr/${publicId}`;
}

export type QrRowState = "active" | "inactive" | "replaced" | "deleted";
export function qrRowState(r: { active: boolean; deleted_at?: string | null; archived_at?: string | null; replaced_at?: string | null }): QrRowState {
  if (r.replaced_at) return "replaced";
  if (r.deleted_at || r.archived_at) return "deleted";
  return r.active ? "active" : "inactive";
}

export type QrResolveState = "ok" | "not_found" | "inactive" | "removed" | "replaced" | "business_unavailable" | "location_unavailable" | "error";
export type QrResolved = { state: Exclude<QrResolveState, "ok"> } | { state: "ok"; business: string; src: string; kind: string };
const STATES: QrResolveState[] = ["ok", "not_found", "inactive", "removed", "replaced", "business_unavailable", "location_unavailable", "error"];
/** Reads the database answer defensively; anything unexpected is an error, never a guess at another destination. */
export function parseQrResolved(raw: unknown): QrResolved {
  if (!raw || typeof raw !== "object") return { state: "error" };
  const o = raw as Record<string, unknown>;
  const state = o["state"];
  if (typeof state !== "string" || !STATES.includes(state as QrResolveState)) return { state: "error" };
  if (state !== "ok") return { state: state as Exclude<QrResolveState, "ok"> };
  const business = o["business"], src = o["src"], kind = o["kind"];
  if (typeof business !== "string" || !business || typeof src !== "string" || !/^[a-z0-9-]{2,40}$/.test(src) || typeof kind !== "string") return { state: "error" };
  return { state: "ok", business, src, kind };
}
export const QR_MESSAGES: Record<Exclude<QrResolveState, "ok">, { title: string; text: string }> = {
  not_found: { title: "QR code not recognised", text: "This QR code isn't one of ours, or it was removed. Please ask the business for their current QR code." },
  inactive: { title: "This QR code is switched off", text: "The business has turned this QR code off. Please ask them for their current QR code." },
  removed: { title: "This QR code is no longer in use", text: "The business removed this QR code or the location it belonged to. Please ask them for their current QR code." },
  replaced: { title: "This QR code was replaced", text: "The business now uses a new QR code. Please ask them for the current one." },
  business_unavailable: { title: "This business isn't available right now", text: "Its review page can't be opened at the moment. Please try again later." },
  location_unavailable: { title: "This location isn't taking reviews right now", text: "The location this QR code belongs to is not available. Please ask the business for help." },
  error: { title: "We couldn't open this QR code", text: "Something went wrong on our side. Please scan it again in a moment." },
};

/** What the review page learns from the QR that opened it. */
export type QrContext = { kind: string; locationState: "none" | "ok" | "unavailable"; locationId: string | null };
export function parseQrContext(raw: unknown): QrContext | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const kind = o["kind"], st = o["locationState"], id = o["locationId"];
  if (typeof kind !== "string" || (st !== "none" && st !== "ok" && st !== "unavailable")) return null;
  if (st === "ok" && typeof id !== "string") return null;
  return { kind, locationState: st, locationId: st === "ok" ? (id as string) : null };
}
/**
 * A QR tied to a location answers "where?" for the customer: that exact location, never another one.
 * blocked means the QR's location can't be used, so the page must stop instead of offering other locations.
 */
export function qrPlace(ctx: QrContext | null, locations: PublicLocations): { locked: LocationChoice | null; blocked: boolean } {
  if (!ctx || ctx.locationState === "none") return { locked: null, blocked: false };
  if (ctx.locationState === "ok" && ctx.locationId && locations.locations.some((l) => l.id === ctx.locationId)) return { locked: { kind: "location", id: ctx.locationId }, blocked: false };
  return { locked: null, blocked: true };
}

export type QrReportRow = {
  id: string; label: string; kind: string; active: boolean; auto: boolean; deleted: boolean; replaced: boolean; location_id: string | null; location: string; staff: string;
  requests: number; failures: number; visits: number; sessions: number; started: number; generated: number; copied: number; selected: number; opened: number; confirmed: number;
};
export type QrReport = {
  codes: QrReportRow[];
  direct: { sessions: number; generated: number; copied: number; opened: number; confirmed: number };
  totals: { requests: number; failures: number; visits: number; sessions: number; qr_sessions: number; generated: number; copied: number; opened: number; confirmed: number };
  failure_reasons: Record<string, number>;
  summary: { total: number; active: number; inactive: number; replaced: number; deleted: number; main: number; location: number; staff: number; other: number; businesses: number };
  diagnostics: { businesses_without_main?: number; locations_without_qr?: number; qr_on_unavailable_location?: number; busy_without_sessions?: { business_id: string; business_name: string; label: string; kind: string; requests: number }[] };
  businesses: { business_id: string; business_name: string; codes: number; requests: number; failures: number; sessions: number }[];
};
/** Share of review sessions that never opened a review platform. Null when there were no sessions. */
export function dropOffRate(sessions: number, opened: number): number | null {
  return sessions > 0 ? Math.round(((sessions - Math.min(opened, sessions)) / sessions) * 1000) / 10 : null;
}
export const QR_FAILURE_LABEL: Record<string, string> = {
  inactive: "QR switched off", removed: "QR or its location deleted", replaced: "QR replaced", business_unavailable: "Business unavailable", location_unavailable: "Location unavailable",
};
/** Compares QR types or staff without double counting: each QR's sessions are counted once in its own group. */
export function groupQrRows(rows: QrReportRow[], by: "kind" | "staff" | "location"): { key: string; codes: number; requests: number; sessions: number; generated: number; opened: number; confirmed: number }[] {
  const map = new Map<string, { key: string; codes: number; requests: number; sessions: number; generated: number; opened: number; confirmed: number }>();
  for (const r of rows) {
    const key = by === "kind" ? qrTypeLabel(r.kind) : by === "staff" ? r.staff : r.location;
    if (!key) continue;
    const g = map.get(key) ?? { key, codes: 0, requests: 0, sessions: 0, generated: 0, opened: 0, confirmed: 0 };
    g.codes += 1; g.requests += r.requests; g.sessions += r.sessions; g.generated += r.generated; g.opened += r.opened; g.confirmed += r.confirmed;
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.sessions - a.sessions || b.requests - a.requests || a.key.localeCompare(b.key));
}
