#!/usr/bin/env bash
# =============================================================================
# Safe Disaster Recovery Restore Script for ReviewGeniePro.
# Verifies SHA-256 checksums (REQUIRED) and pg_restore integrity BEFORE modifying anything.
# Preserves ALL GRANT/REVOKE least-privilege statements!
# Usage:
#   bash infra/vps/scripts/restore.sh /var/backups/reviewgeniepro/20261220T011500Z
#   bash infra/vps/scripts/restore.sh /path/to/backup --confirm-restore
# =============================================================================
set -euo pipefail

BACKUP_DIR="${1:-}"
CONFIRM="${2:-}"

if [[ -z "${BACKUP_DIR}" || ! -d "${BACKUP_DIR}" ]]; then
  echo "Usage: restore.sh <backup-directory> [--confirm-restore]" >&2
  exit 1
fi

ENV_FILE="${ENV_FILE:-/etc/reviewgeniepro/.env}"
if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

STORAGE_ROOT="${STORAGE_ROOT:-/var/lib/reviewgeniepro/storage}"

echo "[restore] 1/4 Verifying backup checksums (SHA256SUMS required)..."
if [[ ! -f "${BACKUP_DIR}/SHA256SUMS" ]]; then
  echo "ERROR: SHA256SUMS missing in ${BACKUP_DIR}. Aborting restore for safety." >&2
  exit 1
fi
(cd "${BACKUP_DIR}" && sha256sum -c SHA256SUMS)

echo "[restore] 2/4 Checking PostgreSQL archive integrity..."
pg_restore --list "${BACKUP_DIR}/database.dump" >/dev/null

if [[ "${CONFIRM}" != "--confirm-restore" ]]; then
  echo ""
  echo "Integrity verified! Dry-run stopped before restoring."
  echo "To restore into ${DATABASE_URL%%@*}@*** and ${STORAGE_ROOT}, re-run with:"
  echo "  bash $0 ${BACKUP_DIR} --confirm-restore"
  exit 0
fi

echo "[restore] 3/4 Restoring PostgreSQL database (clean, single transaction, preserving privileges)..."
systemctl stop reviewgeniepro-web reviewgeniepro-worker 2>/dev/null || true

pg_restore \
  --dbname="${DATABASE_URL}" \
  --clean --if-exists --no-owner \
  --single-transaction \
  "${BACKUP_DIR}/database.dump"

if [[ -f "${BACKUP_DIR}/storage.tar.gz" ]]; then
  echo "[restore] 4/4 Restoring persistent storage atomically..."
  PARENT_DIR="$(dirname "${STORAGE_ROOT}")"
  BASE_NAME="$(basename "${STORAGE_ROOT}")"
  STAGE_DIR="$(mktemp -d "${PARENT_DIR}/.restore-XXXXXX")"
  tar -xzf "${BACKUP_DIR}/storage.tar.gz" -C "${STAGE_DIR}"
  if [[ -d "${STORAGE_ROOT}" ]]; then
    mv "${STORAGE_ROOT}" "${STORAGE_ROOT}.pre-restore-$(date -u +%Y%m%d%H%M%S)"
  fi
  mv "${STAGE_DIR}/${BASE_NAME}" "${STORAGE_ROOT}"
  rmdir "${STAGE_DIR}"
  chown -R rgp:rgp "${STORAGE_ROOT}" 2>/dev/null || true
fi

echo "[restore] Restarting services..."
systemctl start reviewgeniepro-web reviewgeniepro-worker 2>/dev/null || true
echo "[restore] Complete. Run verify-db.sh and check /api/health!"
