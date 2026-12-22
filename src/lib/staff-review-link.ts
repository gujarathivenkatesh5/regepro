// Staff QR → Google review page: `/r/<businessId>?staff=<appreciation code>` opens the review page with that
// exact staff member already chosen. The code is the public QR code (never the private staff record ID); the
// server re-checks it against the same business on every load and every AI draft, and never falls back to anyone else.
import { CODE_RE } from "./appreciation-rules";
import type { StaffMember } from "./review-rules";

export type QrStaff = {
  code: string;
  name: string;
  designation: string;
  photo: string;
  departmentId?: string;
  departmentName?: string;
};
export type StaffLookup =
  | { state: "none" }
  | { state: "ok"; staff: QrStaff }
  | { state: "invalid" }
  | { state: "error" };

/** A staff code from the URL, or null when it is missing or malformed. */
export function cleanStaffCode(v: unknown): string | null {
  return typeof v === "string" && CODE_RE.test(v) ? v : null;
}

/** Short review link (by public BID) for one staff member's QR. */
export function staffReviewShortLink(origin: string, bid: string, code: string): string {
  return `${origin.replace(/\/$/, "")}/review/${encodeURIComponent(bid)}?staff=${code}`;
}

/** Review link for one staff member's QR. */
export function staffReviewLink(origin: string, businessId: string, code: string): string {
  return `${origin.replace(/\/$/, "")}/r/${businessId}?staff=${code}`;
}

/**
 * Accept the looked-up staff page only when it belongs to the business being reviewed and matches the
 * scanned code — a code from another business, or a replaced/switched-off code, is rejected (never swapped).
 */
export function verifyQrStaff(
  page: {
    business_id?: unknown;
    staff?: {
      code?: unknown;
      name?: unknown;
      designation?: unknown;
      job_title?: unknown;
      photo?: unknown;
      department_id?: unknown;
      department_name?: unknown;
    };
  } | null | undefined,
  businessId: string,
  code: string,
): StaffLookup {
  if (!page || String(page.business_id ?? "") !== businessId) return { state: "invalid" };
  const s = page.staff;
  const name = typeof s?.name === "string" ? s.name.trim() : "";
  if (!s || s.code !== code || !name) return { state: "invalid" };
  const designation = (typeof s.designation === "string" && s.designation.trim()) || (typeof s.job_title === "string" ? s.job_title.trim() : "");
  const departmentId = typeof s.department_id === "string" && s.department_id.trim() ? s.department_id.trim() : undefined;
  const departmentName = typeof s.department_name === "string" && s.department_name.trim() ? s.department_name.trim() : undefined;
  return {
    state: "ok",
    staff: {
      code,
      name,
      designation,
      photo: typeof s.photo === "string" ? s.photo : "",
      ...(departmentId ? { departmentId } : {}),
      ...(departmentName ? { departmentName } : {}),
    },
  };
}

/**
 * Staff list for the review writer: the scanned staff member first, preserving any recorded gender/role
 * from the matching team row (case-insensitive) without duplicating them.
 */
export function withQrStaff(team: StaffMember[], qr: QrStaff | null): StaffMember[] {
  if (!qr) return team;
  const qrName = qr.name.trim();
  const qrKey = qrName.toLowerCase();
  const existing = team.find((m) => m.name.trim().toLowerCase() === qrKey);
  const merged: StaffMember = {
    name: existing?.name.trim() || qrName,
    gender: existing?.gender.trim() || "",
    role: qr.designation.trim() || existing?.role.trim() || "",
  };
  return [merged, ...team.filter((m) => m.name.trim().toLowerCase() !== qrKey)];
}

/**
 * Staff review QR from "Staff QR & invitations" (`?src=<code>` of a staff-kind QR): the database says which
 * team member it belongs to. `null` means the link isn't a staff QR at all (normal attribution only).
 */
export function teamQrStaff(result: unknown): StaffLookup | null {
  if (!result || typeof result !== "object") return null;
  const r = result as { state?: unknown; name?: unknown; role?: unknown; department_id?: unknown; department_name?: unknown };
  if (r.state === "inactive") return { state: "invalid" };
  if (r.state !== "ok") return null;
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!name) return null;
  const departmentId = typeof r.department_id === "string" && r.department_id.trim() ? r.department_id.trim() : undefined;
  const departmentName = typeof r.department_name === "string" && r.department_name.trim() ? r.department_name.trim() : undefined;
  return {
    state: "ok",
    staff: {
      code: "",
      name,
      designation: typeof r.role === "string" ? r.role.trim() : "",
      photo: "",
      ...(departmentId ? { departmentId } : {}),
      ...(departmentName ? { departmentName } : {}),
    },
  };
}
