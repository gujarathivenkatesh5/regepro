/**
 * Which admin permission each Bulk QR / Smart Connect action needs. Mirrors the database checks in
 * `bulk_qr_dist_action`, `bulk_qr_group_action`, `smart_codes_bulk` and `bulk_qr_restore_revoked` (tests: src/test/revoked-permissions.test.ts).
 */
import type { PlatformPermission } from "../platform-admin";

export const DIST_ACTIONS = ["edit", "send", "mark_failed", "pause", "resume", "recall", "reinstate", "revoke", "archive", "restore", "delete", "delete_qr", "notes", "assign_staff", "set_campaign"] as const;
export type DistActionName = (typeof DIST_ACTIONS)[number];

export function distActionPerm(action: DistActionName): PlatformPermission {
  switch (action) {
    case "edit": case "notes": case "assign_staff": case "set_campaign": return "bulk.recipients.manage";
    case "send": case "mark_failed": return "bulk.distribute";
    case "pause": case "resume": return "bulk.pause";
    case "recall": case "reinstate": return "bulk.recall";
    case "revoke": return "bulk.revoke";
    case "archive": case "restore": return "bulk.archive";
    case "delete": case "delete_qr": return "bulk.delete";
  }
}

export const GROUP_ACTIONS = ["edit", "pause", "resume", "archive", "restore", "delete", "delete_unclaimed", "revoke", "restore_revoked"] as const;
export type GroupActionName = (typeof GROUP_ACTIONS)[number];

/** Campaign pause/resume is also allowed with the general "pause distribution" permission. */
export function groupActionPerms(target: "campaign" | "batch", action: GroupActionName): PlatformPermission[] {
  if (action === "revoke") return ["bulk.revoke"];
  if (action === "restore_revoked") return ["revoked.restore"];
  if (target === "campaign") {
    if (action === "delete") return ["bulk.campaigns.delete"];
    if (action === "pause" || action === "resume") return ["bulk.campaigns.manage", "bulk.pause"];
    return ["bulk.campaigns.manage"];
  }
  return action === "delete" || action === "delete_unclaimed" ? ["bulk.batches.delete"] : ["bulk.batches.manage"];
}

export type SmartLifecycle = "mark_printed" | "archive" | "soft_delete" | "restore" | "retire" | "purge" | "revoke" | "restore_revoked";
export function smartLifecyclePerm(action: SmartLifecycle): PlatformPermission {
  if (action === "mark_printed") return "smart.qr.edit";
  if (action === "revoke") return "smart.qr.revoke";
  if (action === "restore_revoked") return "revoked.restore";
  return "smart.qr.delete";
}

/** Recall, revoke and delete of a QR linked to an activated business also need the override permission (and a reason). */
export const OVERRIDABLE_ACTIONS = ["recall", "revoke", "delete", "delete_qr"] as const;
export function overridePerms(action: DistActionName, activated: boolean): PlatformPermission[] {
  const base = action === "delete_qr" ? ["bulk.delete", "revoked.delete"] as PlatformPermission[] : [distActionPerm(action)];
  return activated && (OVERRIDABLE_ACTIONS as readonly string[]).includes(action) ? [...base, "bulk.activated.override"] : base;
}

/** Actions that change a revocation, so they always need a written reason. */
export const MIN_REASON = 3;
export function reasonOk(reason: string): boolean {
  return reason.trim().length >= MIN_REASON;
}

/** Why a revoked bulk QR cannot be restored (null = eligible). Mirrors `bulk_qr_restore_revoked`. */
export function bulkRestoreBlock(q: {
  status: string; business_id: string | null; owner_id?: string | null; deleted_at: string | null;
  batch: { deleted_at: string | null; revoked_at: string | null } | null;
  campaign: { deleted_at: string | null; status: string; expires_at?: string | null } | null;
}, now: Date = new Date()): string | null {
  if (q.status !== "revoked") return "Not revoked";
  if (q.business_id || q.owner_id) return "Linked to a business — activated QR codes are never returned to unclaimed inventory";
  if (q.deleted_at) return "QR is deleted";
  if (!q.batch || q.batch.deleted_at) return "Its batch is deleted";
  if (q.batch.revoked_at) return "Its batch is revoked — restore the batch first";
  if (!q.campaign || q.campaign.deleted_at) return "Its campaign is deleted";
  if (q.campaign.status === "revoked") return "Its campaign is revoked — restore the campaign first";
  if (q.campaign.expires_at && new Date(q.campaign.expires_at) <= now) return "Its campaign has expired — extend the campaign first";
  return null;
}

/** Statuses that never appear in active Bulk QR lists, selectors, counts or normal exports. */
export const BULK_HIDDEN_STATUSES = ["revoked", "deleted"] as const;
export function inActiveBulkLists(q: { status: string; deleted_at: string | null }): boolean {
  return !q.deleted_at && !(BULK_HIDDEN_STATUSES as readonly string[]).includes(q.status);
}
