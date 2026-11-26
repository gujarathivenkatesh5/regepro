import { BUSINESS_ID_RE } from "@/lib/business-id";
// Global public ID rules (mirrors public.new_public_id / entity_prefix in the database).
// A public ID is a 3-letter entity prefix plus random characters, 8 or 10 characters in total.
// The database generates and stores every ID; these helpers only format, check and classify.

export const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no O/0/I/1
export const ID_LENGTHS = [8, 10] as const;
export type IdLength = (typeof ID_LENGTHS)[number];
export const DEFAULT_ID_LENGTH: IdLength = 10;

export const ENTITY_TYPES = {
  business: { prefix: "BUS", label: "Business", collection: "businesses" },
  agency: { prefix: "AGY", label: "Agency", collection: "agencies" },
  enterprise: { prefix: "ENT", label: "Enterprise", collection: "enterprises" },
  group: { prefix: "GRP", label: "Business group", collection: "groups" },
  user: { prefix: "USR", label: "User", collection: "users" },
  staff: { prefix: "STF", label: "Team member", collection: "staff" },
  branch: { prefix: "BRN", label: "Branch", collection: "branches" },
  location: { prefix: "LOC", label: "Location / Place ID", collection: "locations" },
  customer: { prefix: "CUS", label: "Customer", collection: "customers" },
  review: { prefix: "REV", label: "Review / feedback", collection: "reviews" },
  review_request: { prefix: "RRQ", label: "Review request", collection: "review-requests" },
  campaign: { prefix: "CAM", label: "Campaign", collection: "campaigns" },
  qr_code: { prefix: "QRC", label: "QR code", collection: "qr-codes" },
  subscription: { prefix: "SUB", label: "Subscription", collection: "subscriptions" },
  invoice: { prefix: "INV", label: "Invoice", collection: "invoices" },
  payment: { prefix: "PAY", label: "Payment", collection: "payments" },
  refund: { prefix: "RFD", label: "Refund", collection: "refunds" },
  api_config: { prefix: "API", label: "API configuration", collection: "api-settings" },
  api_key: { prefix: "KEY", label: "Business API key", collection: "api-keys" },
  webhook: { prefix: "WHK", label: "Webhook", collection: "webhooks" },
  report: { prefix: "RPT", label: "Report", collection: "reports" },
  ticket: { prefix: "TKT", label: "Support ticket", collection: "tickets" },
  notification: { prefix: "NTF", label: "Notification", collection: "notifications" },
  media: { prefix: "MED", label: "Media file", collection: "media" },
} as const;

export type EntityType = keyof typeof ENTITY_TYPES;
export const ENTITY_TYPE_IDS = Object.keys(ENTITY_TYPES) as EntityType[];

const PREFIX_TO_TYPE = new Map<string, EntityType>(ENTITY_TYPE_IDS.map((t) => [ENTITY_TYPES[t].prefix, t]));
const COLLECTION_TO_TYPE = new Map<string, EntityType>(ENTITY_TYPE_IDS.map((t) => [ENTITY_TYPES[t].collection, t]));

export const PUBLIC_ID_RE = /^[A-Z]{3}[A-HJ-NP-Z2-9]{5}(?:[A-HJ-NP-Z2-9]{2})?$/;
const LEGACY_BID_RE = /^BIZ[A-HJ-NP-Z2-9]{8}$/;
const LEGACY_ORG_RE = /^(AGY|ENT|GRP)[A-HJ-NP-Z2-9]{8}$/;
const LEGACY_NUMBER_RE = BUSINESS_ID_RE;

/** Uppercases and strips spaces/dashes so "bus-7k9 2m8x" and "BUS7K92M8X" match. */
export function normalisePublicId(value: unknown): string {
  return typeof value === "string" ? value.replace(/[^A-Za-z0-9]/g, "").toUpperCase() : "";
}

export function isValidPublicId(value: unknown, length?: IdLength): boolean {
  const id = normalisePublicId(value);
  if (!PUBLIC_ID_RE.test(id) || !PREFIX_TO_TYPE.has(id.slice(0, 3))) return false;
  return length === undefined || id.length === length;
}

/** Entity type for a canonical ID, from its prefix. */
export function entityTypeOf(value: unknown): EntityType | null {
  const id = normalisePublicId(value);
  return isValidPublicId(id) ? (PREFIX_TO_TYPE.get(id.slice(0, 3)) ?? null) : null;
}

export type LegacyKind = "bid" | "org" | "number";
/** Recognises older identifiers that still resolve to a canonical ID. */
export function legacyKindOf(value: unknown): LegacyKind | null {
  const id = normalisePublicId(value);
  if (LEGACY_BID_RE.test(id)) return "bid";
  if (LEGACY_ORG_RE.test(id)) return "org";
  if (typeof value === "string" && LEGACY_NUMBER_RE.test(value.trim())) return "number";
  return null;
}

/** Anything worth sending to the exact-ID resolver. */
export function looksLikeId(value: unknown): boolean {
  return isValidPublicId(value) || legacyKindOf(value) !== null;
}

export function entityTypeForCollection(collection: string): EntityType | null {
  return COLLECTION_TO_TYPE.get(collection.toLowerCase()) ?? null;
}

export function entityLabel(type: string): string {
  return (ENTITY_TYPES as Record<string, { label: string }>)[type]?.label ?? "Record";
}

/** Same algorithm as the database; used for previews and tests (the DB is the only real issuer). */
export function generatePublicId(type: EntityType, length: IdLength = DEFAULT_ID_LENGTH, randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const prefix = ENTITY_TYPES[type].prefix;
  const bytes = randomBytes(length - 3);
  let out = prefix;
  for (let i = 0; i < length - 3; i++) out += ID_ALPHABET[(bytes[i] ?? 0) % 32];
  return out;
}

/** Display form with a dash after the prefix (the stored ID never contains it). */
export function formatPublicId(id: string): string {
  const n = normalisePublicId(id);
  return n.length > 3 ? `${n.slice(0, 3)}-${n.slice(3)}` : n;
}
