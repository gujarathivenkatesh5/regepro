export type QrLifecycleRecord = {
  deleted_at?: string | null;
  removed_at?: string | null;
  retired_at?: string | null;
  archived_at?: string | null;
};

/** Defensive display checks supplement, never replace, database filters. */
export function operationalQr(record: QrLifecycleRecord): boolean {
  return !record.deleted_at && !record.removed_at && !record.retired_at && !record.archived_at;
}

export function previousQrActive(previous: boolean | null): boolean {
  return previous ?? false;
}

export function permanentQrDeletionAllowed(isMasterAdmin: boolean, retentionConfigured: boolean): boolean {
  return isMasterAdmin && retentionConfigured;
}