// Deleted review QR retention: mirrors review_qr_purge / review_qr_lifecycle_guard (migration 0153).
export const DEFAULT_QR_RETENTION_DAYS = 90;

export function recoveryEndsAt(deletedAt: string, recoveryUntil: string | null | undefined, retentionDays = DEFAULT_QR_RETENTION_DAYS): Date {
  if (recoveryUntil) return new Date(recoveryUntil);
  return new Date(new Date(deletedAt).getTime() + retentionDays * 86_400_000);
}

/** Permanent deletion is allowed once the recovery period has ended (the main admin may override earlier). */
export function purgeEligible(deletedAt: string, recoveryUntil: string | null | undefined, now = new Date(), retentionDays = DEFAULT_QR_RETENTION_DAYS): boolean {
  return recoveryEndsAt(deletedAt, recoveryUntil, retentionDays).getTime() <= now.getTime();
}

/** Restore is allowed during the recovery period; afterwards only the main admin may restore. */
export function canRestore(deletedAt: string, recoveryUntil: string | null | undefined, isMainAdmin: boolean, now = new Date(), retentionDays = DEFAULT_QR_RETENTION_DAYS): boolean {
  return isMainAdmin || !purgeEligible(deletedAt, recoveryUntil, now, retentionDays);
}

export function daysLeft(deletedAt: string, recoveryUntil: string | null | undefined, now = new Date(), retentionDays = DEFAULT_QR_RETENTION_DAYS): number {
  return Math.max(0, Math.ceil((recoveryEndsAt(deletedAt, recoveryUntil, retentionDays).getTime() - now.getTime()) / 86_400_000));
}
