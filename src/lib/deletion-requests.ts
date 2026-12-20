// Deletion requests: what may be asked for, who reviews it, and which buttons a person sees.
// The database functions (deletion_request_*) repeat every rule; this file only drives the screen.
export const REQUEST_TYPES = [
  { id: "customer", label: "Customer record", reviewer: "business", confirmHint: "the customer code" },
  { id: "staff", label: "Staff member", reviewer: "business", confirmHint: "the staff member's full name" },
  { id: "owner", label: "Co-owner access", reviewer: "platform", confirmHint: "the co-owner's email" },
  { id: "business", label: "Close this business account", reviewer: "platform", confirmHint: "the Business ID" },
] as const;
export type RequestType = (typeof REQUEST_TYPES)[number]["id"];
export type RequestStatus = "pending" | "approved" | "rejected" | "cancelled" | "completed";
export type ReviewerScope = "business" | "platform";
export type RequestHistoryEntry = { at?: string; action?: string; by?: string; note?: string };
export type DeletionRequest = {
  id: string; reference: string; business_id: string; subject_type: RequestType; subject_id: string; subject_label: string;
  reason: string; status: RequestStatus; reviewer_scope: ReviewerScope; requested_by: string | null; requested_by_email: string;
  dependencies: Record<string, unknown> | null; decision_note: string; decided_by_email: string; decided_at: string | null;
  completed_at: string | null; completion_report: Record<string, unknown> | null; history: RequestHistoryEntry[] | null; created_at: string;
};
export type Viewer = { userId: string | null; isAdmin: boolean; canManage: boolean };

export const MIN_REASON = 10;
export const MAX_REASON = 1000;
export const STATUS_FILTERS: readonly ("all" | RequestStatus)[] = ["all", "pending", "approved", "completed", "rejected", "cancelled"];

export function typeLabel(t: string): string {
  return REQUEST_TYPES.find((x) => x.id === t)?.label ?? t;
}
export function reviewerLabel(scope: ReviewerScope): string {
  return scope === "platform" ? "ReviewGeniePro admin" : "Business owner or manager";
}

/** Why the request form can't be sent yet; null when it can. */
export function requestBlockReason(i: { type: RequestType; subjectId: string; reason: string; confirm: string }): string | null {
  if (i.type !== "business" && !i.subjectId.trim()) return "Choose the record first.";
  const reason = i.reason.trim();
  if (reason.length < MIN_REASON) return `Give a reason of at least ${MIN_REASON} characters.`;
  if (reason.length > MAX_REASON) return "The reason is too long.";
  if (!i.confirm.trim()) return "Type the confirmation text.";
  return null;
}

/** Buttons shown for one request. Approval and rejection only while pending; completion can only be checked, never typed in. */
export function requestActions(r: Pick<DeletionRequest, "status" | "reviewer_scope" | "requested_by">, v: Viewer) {
  const reviewer = v.isAdmin || (r.reviewer_scope === "business" && v.canManage);
  const mine = !!v.userId && r.requested_by === v.userId;
  return {
    decide: r.status === "pending" && reviewer,
    cancel: (r.status === "pending" || r.status === "approved") && (mine || reviewer),
    verify: r.status === "approved" && (mine || v.isAdmin || v.canManage),
  };
}

/** What still has to happen after approval: approval itself removes nothing. */
export function nextStep(r: Pick<DeletionRequest, "status" | "subject_type">): string | null {
  if (r.status !== "approved") return null;
  switch (r.subject_type) {
    case "customer": return "Approved, nothing removed yet. Delete the customer in Customers, then press Check completion.";
    case "staff": return "Approved, nothing removed yet. Remove the staff member in Staff, then press Check completion.";
    case "owner": return "Approved, nothing removed yet. The co-owner's access is removed from the business's team access list, then press Check completion.";
    default: return "Approved, nothing removed yet. The admin moves the business to Deleted items from Businesses → Remove, then presses Check completion.";
  }
}

const STATES: Record<string, string> = {
  customer_record_removed: "Customer record removed. Loyalty cards follow the business's customer-deletion rule.",
  staff_in_recovery_period: "Staff member removed and kept in the recovery period.",
  staff_record_removed: "Staff record removed.",
  owner_access_removed: "Co-owner access removed.",
  business_in_deleted_items: "Business moved to Deleted items. It can still be restored during the recovery period.",
  business_permanently_deleted: "Business permanently deleted.",
};
/** Completion wording: only a report the database marked verified counts. */
export function completionText(report: Record<string, unknown> | null): string | null {
  if (!report || report["verified"] !== true) return null;
  const state = typeof report["state"] === "string" ? report["state"] : "";
  return `${STATES[state] ?? "Removal confirmed."} Stored files and backup copies are not covered by this check.`;
}

const DEP_LABELS: Record<string, string> = {
  loyalty_cards: "stamp cards", loyalty_accounts: "balance or membership cards", visit_packs: "visit packs", vouchers: "personal vouchers",
  customers: "customers", staff: "staff", locations: "locations", branches: "locations", owners: "owners", invoices: "invoices", quotations: "quotations", leads: "leads",
};
/** Linked records worth showing a reviewer: only counts above zero. */
export function dependencyLines(deps: Record<string, unknown> | null): string[] {
  if (!deps) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(deps)) {
    if (typeof v === "number" && v > 0) out.push(`${v} ${DEP_LABELS[k] ?? k.replace(/_/g, " ")}`);
  }
  if (deps["has_login"] === true) out.push("has a staff login");
  return out;
}

/** Search text safe to put inside a filter: letters, digits, spaces, @ . + - only. */
export function cleanSearch(term: string): string {
  return term.replace(/[^\p{L}\p{N} @.+-]/gu, "").trim().slice(0, 60);
}
