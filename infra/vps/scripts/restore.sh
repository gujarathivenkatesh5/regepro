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

sha256_verify_sums() {
  local dir="$1"
  (
    cd "${dir}"
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum -c SHA256SUMS
    elif command -v shasum >/dev/null 2>&1; then
      shasum -a 256 -c SHA256SUMS
    else
      echo "ERROR: Neither sha256sum nor shasum found." >&2
      return 1
    fi
  )
}

launchd_target_and_dir() {
  if [[ "${EUID}" -eq 0 && -f "/Library/LaunchDaemons/in.reviewgeniepro.web.plist" ]]; then
    echo "system:/Library/LaunchDaemons"
  else
    echo "gui/$(id -u):${HOME}/Library/LaunchAgents"
  fi
}

stop_app_services() {
  if [[ "$(uname -s)" != "Darwin" ]] && command -v systemctl >/dev/null 2>&1; then
    local svc
    for svc in reviewgeniepro-web reviewgeniepro-worker; do
      if systemctl cat "${svc}.service" >/dev/null 2>&1 && systemctl is-active --quiet "${svc}"; then
        systemctl stop "${svc}"
      fi
    done
  elif [[ "${MAC_MINI_LAUNCHD:-false}" == "true" || "$(uname -s)" == "Darwin" ]]; then
    local meta domain_target label
    meta="$(launchd_target_and_dir)"
    domain_target="${meta%%:*}"
    for label in in.reviewgeniepro.web in.reviewgeniepro.worker; do
      if launchctl print "${domain_target}/${label}" >/dev/null 2>&1; then
        launchctl bootout "${domain_target}/${label}"
      fi
    done
  fi
}

start_app_services() {
  if [[ "$(uname -s)" != "Darwin" ]] && command -v systemctl >/dev/null 2>&1; then
    local svc
    for svc in reviewgeniepro-web reviewgeniepro-worker; do
      if systemctl cat "${svc}.service" >/dev/null 2>&1; then
        systemctl start "${svc}"
      fi
    done
  elif [[ "${MAC_MINI_LAUNCHD:-false}" == "true" || "$(uname -s)" == "Darwin" ]]; then
    local meta domain_target plist_dir label plist_path
    meta="$(launchd_target_and_dir)"
    domain_target="${meta%%:*}"
    plist_dir="${meta#*:}"
    for label in in.reviewgeniepro.web in.reviewgeniepro.worker; do
      plist_path="${plist_dir}/${label}.plist"
      if [[ -f "${plist_path}" ]]; then
        if launchctl print "${domain_target}/${label}" >/dev/null 2>&1; then
          launchctl kickstart -k "${domain_target}/${label}"
        else
          launchctl bootstrap "${domain_target}" "${plist_path}"
        fi
      fi
    done
  fi
}

echo "[restore] 1/4 Verifying backup checksums (SHA256SUMS required)..."
if [[ ! -f "${BACKUP_DIR}/SHA256SUMS" ]]; then
  echo "ERROR: SHA256SUMS missing in ${BACKUP_DIR}. Aborting restore for safety." >&2
  exit 1
fi
sha256_verify_sums "${BACKUP_DIR}"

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
stop_app_services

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
  if [[ "$(uname -s)" != "Darwin" ]] && id -u rgp >/dev/null 2>&1; then
    chown -R rgp:rgp "${STORAGE_ROOT}"
  fi
fi

echo "[restore] Restarting services..."
start_app_services
echo "[restore] Complete. Run verify-db.sh and check /api/health!"
