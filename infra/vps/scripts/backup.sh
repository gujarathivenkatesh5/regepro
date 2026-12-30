#!/usr/bin/env bash
# =============================================================================
# Automated Backup Script for ReviewGeniePro (PostgreSQL + Roles + Storage + Config)
# Preserves ALL GRANT/REVOKE RLS least-privilege statements (does NOT pass --no-privileges!).
# Schedule daily via cron: 15 1 * * * /opt/reviewgeniepro/current/infra/vps/scripts/backup.sh
# Supports off-server replication via rclone (set BACKUP_RCLONE_REMOTE in .env).
# Encrypts env backup with gpg when BACKUP_PASSPHRASE is set (never uploads plaintext secrets!).
# =============================================================================
set -euo pipefail

ENV_FILE="${ENV_FILE:-/etc/reviewgeniepro/.env}"
if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/reviewgeniepro}"
STORAGE_ROOT="${STORAGE_ROOT:-/var/lib/reviewgeniepro/storage}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="${BACKUP_ROOT}/${TIMESTAMP}"

alert_failure() {
  local msg="$1"
  echo "BACKUP ERROR: ${msg}" >&2
  if [[ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]] && command -v jq >/dev/null 2>&1; then
    local payload
    payload="$(jq -n --arg text "[ReviewGeniePro Backup FAILED] ${msg}" '{text: $text}')"
    curl -fsS -X POST -H "Content-Type: application/json" -d "${payload}" "${BACKUP_ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
}

trap 'alert_failure "Backup script exited unexpectedly at line $LINENO"' ERR

sha256_hash_dir() {
  local dir="$1"
  (
    cd "${dir}"
    local files=()
    local f
    for f in *; do
      [[ -f "${f}" && "${f}" != "SHA256SUMS" ]] && files+=("${f}")
    done
    if [[ ${#files[@]} -eq 0 ]]; then
      : > SHA256SUMS
      return 0
    fi
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum "${files[@]}" > SHA256SUMS
    elif command -v shasum >/dev/null 2>&1; then
      shasum -a 256 "${files[@]}" > SHA256SUMS
    else
      echo "ERROR: Neither sha256sum nor shasum found." >&2
      return 1
    fi
  )
}

mkdir -p "${DEST}"
chmod 700 "${DEST}"

echo "[backup] 1/5 Dumping PostgreSQL (custom compressed format, preserving GRANT/REVOKE privileges)..."
pg_dump "${DATABASE_URL}" -Fc --no-owner -f "${DEST}/database.dump"
pg_dump "${DATABASE_URL}" --schema-only --no-owner -f "${DEST}/schema.sql"
pg_dumpall "${DATABASE_URL}" --globals-only > "${DEST}/globals.sql" 2>/dev/null || true

echo "[backup] 2/5 Verifying dump readability..."
pg_restore --list "${DEST}/database.dump" >/dev/null

echo "[backup] 3/5 Archiving persistent storage & uploaded media..."
if [[ -d "${STORAGE_ROOT}" ]]; then
  tar -czf "${DEST}/storage.tar.gz" -C "$(dirname "${STORAGE_ROOT}")" "$(basename "${STORAGE_ROOT}")"
fi
MEDIA_STORAGE_PATH="${MEDIA_STORAGE_PATH:-/var/www/reviewgeniepro-data/uploads}"
if [[ -d "${MEDIA_STORAGE_PATH}" && "${MEDIA_STORAGE_PATH}" != "${STORAGE_ROOT}" ]]; then
  tar -czf "${DEST}/media-uploads.tar.gz" -C "$(dirname "${MEDIA_STORAGE_PATH}")" "$(basename "${MEDIA_STORAGE_PATH}")"
fi

echo "[backup] 4/5 Archiving Nginx config (env backup included ONLY when encrypted via BACKUP_PASSPHRASE)..."
NGINX_SITE_FILES=()
for cand in /etc/nginx/sites-available/reviewgeniepro.in /etc/nginx/sites-available/reviewgeniepro.app; do
  [[ -f "${cand}" ]] && NGINX_SITE_FILES+=("${cand}")
done
if [[ ${#NGINX_SITE_FILES[@]} -gt 0 ]]; then
  tar -czf "${DEST}/nginx-config.tar.gz" "${NGINX_SITE_FILES[@]}" 2>/dev/null || true
fi
if [[ -n "${BACKUP_PASSPHRASE:-}" ]] && command -v gpg >/dev/null 2>&1 && [[ -f "${ENV_FILE}" ]]; then
  gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase "${BACKUP_PASSPHRASE}" \
    -o "${DEST}/env.backup.gpg" "${ENV_FILE}"
  chmod 600 "${DEST}/env.backup.gpg"
fi

echo "[backup] 5/5 Writing SHA-256 checksums..."
sha256_hash_dir "${DEST}"

# Optional off-server upload (CRITICAL for true disaster recovery!)
if [[ -n "${BACKUP_RCLONE_REMOTE:-}" ]]; then
  echo "[backup] Uploading to off-server remote: ${BACKUP_RCLONE_REMOTE}/${TIMESTAMP}"
  rclone copy "${DEST}" "${BACKUP_RCLONE_REMOTE}/${TIMESTAMP}" --checksum
fi

# Rotate old local backups
find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d -mtime +"${RETENTION_DAYS}" -exec rm -rf {} +

echo "[backup] Completed and verified: ${DEST}"
ls -lh "${DEST}"
