#!/usr/bin/env bash
# =============================================================================
# Zero-Downtime Atomic Deployment Script for ReviewGeniePro (Mac mini VPS)
# Mirrors infra/vps/scripts/deploy.sh using macOS-native POSIX tools & launchd.
# Supports automatic rollback of the `current` symlink & services on failure.
#
# Usage:
#   bash infra/mac-mini/scripts/deploy-mac-mini.sh [branch]
#   BASE_DIR=$HOME/reviewgeniepro bash infra/mac-mini/scripts/deploy-mac-mini.sh main
# =============================================================================
set -euo pipefail

BRANCH="${1:-main}"
BASE_DIR="${BASE_DIR:-${HOME}/reviewgeniepro}"
BASE_DIR="${BASE_DIR%/}"
REPO_DIR="${BASE_DIR}/repo"
RELEASES_DIR="${BASE_DIR}/releases"
CURRENT_LINK="${BASE_DIR}/current"
ENV_FILE="${ENV_FILE:-${BASE_DIR}/config/.env}"
TIMESTAMP="$(date -u +%Y%m%d%H%M%S)"
RELEASE_DIR="${RELEASES_DIR}/${TIMESTAMP}"
PREV_RELEASE=""
MIGRATIONS_RAN=false

# Ensure Homebrew Apple Silicon & Intel toolchains are available even in non-interactive shells
for bin_dir in \
  "/usr/local/opt/libpq/bin" \
  "/usr/local/opt/node@22/bin" \
  "/usr/local/sbin" \
  "/usr/local/bin" \
  "/opt/homebrew/opt/libpq/bin" \
  "/opt/homebrew/opt/node@22/bin" \
  "/opt/homebrew/sbin" \
  "/opt/homebrew/bin"; do
  if [[ -d "${bin_dir}" ]] && [[ ":${PATH}:" != *":${bin_dir}:"* ]]; then
    PATH="${bin_dir}:${PATH}"
  fi
done
export PATH

resolve_link() {
  local target="$1"
  if readlink -f "${target}" >/dev/null 2>&1; then
    readlink -f "${target}"
  else
    python3 -c 'import os,sys; print(os.path.realpath(sys.argv[1]))' "${target}"
  fi
}

launchd_target_and_dir() {
  if [[ "${EUID}" -eq 0 && -f "/Library/LaunchDaemons/in.reviewgeniepro.web.plist" ]]; then
    echo "system:/Library/LaunchDaemons"
  else
    echo "gui/$(id -u):${HOME}/Library/LaunchAgents"
  fi
}

restart_launchd_job() {
  local label="$1"
  local meta domain_target plist_dir plist_path
  meta="$(launchd_target_and_dir)"
  domain_target="${meta%%:*}"
  plist_dir="${meta#*:}"
  plist_path="${plist_dir}/${label}.plist"

  if [[ ! -f "${plist_path}" ]]; then
    return 0
  fi

  if launchctl print "${domain_target}/${label}" >/dev/null 2>&1; then
    launchctl kickstart -k "${domain_target}/${label}"
  else
    launchctl bootstrap "${domain_target}" "${plist_path}"
  fi
}

ensure_launchd_loaded() {
  local label="$1"
  local meta domain_target plist_dir plist_path
  meta="$(launchd_target_and_dir)"
  domain_target="${meta%%:*}"
  plist_dir="${meta#*:}"
  plist_path="${plist_dir}/${label}.plist"

  if [[ -f "${plist_path}" ]] && ! launchctl print "${domain_target}/${label}" >/dev/null 2>&1; then
    launchctl bootstrap "${domain_target}" "${plist_path}"
  fi
}

if [[ -L "${CURRENT_LINK}" ]]; then
  PREV_RELEASE="$(resolve_link "${CURRENT_LINK}")"
fi

rollback() {
  echo "[deploy-mac] ERROR: Deployment failed!" >&2
  if [[ "${MIGRATIONS_RAN}" == "true" ]]; then
    echo "[deploy-mac] NOTE: Database migrations already ran for this deploy; verify schema compatibility if rolling back." >&2
  fi
  if [[ -n "${PREV_RELEASE}" && -d "${PREV_RELEASE}" ]]; then
    echo "[deploy-mac] Rolling back symlink to ${PREV_RELEASE}..." >&2
    ln -sfn "${PREV_RELEASE}" "${CURRENT_LINK}"
    restart_launchd_job "in.reviewgeniepro.gateway" || true
    restart_launchd_job "in.reviewgeniepro.web" || true
    restart_launchd_job "in.reviewgeniepro.worker" || true
  fi
  exit 1
}
trap rollback ERR

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: Environment file not found at ${ENV_FILE}. Run install-mac-mini.sh first." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

HEALTH_URL="http://127.0.0.1:${PORT:-3000}/api/health"

echo "[deploy-mac] 1/7 Pulling approved commit from origin/${BRANCH}..."
cd "${REPO_DIR}"
git fetch origin "${BRANCH}" --prune
git checkout "${BRANCH}"
git pull --ff-only origin "${BRANCH}"
COMMIT_SHA="$(git rev-parse --short HEAD)"
echo "[deploy-mac] Deploying commit ${COMMIT_SHA} -> ${RELEASE_DIR}"

echo "[deploy-mac] 2/7 Creating release workspace..."
mkdir -p "${RELEASE_DIR}"
git archive HEAD | tar -x -C "${RELEASE_DIR}"
cd "${RELEASE_DIR}"

echo "[deploy-mac] 3/7 Installing dependencies (including build devDependencies)..."
if [[ -f package-lock.json ]]; then
  NODE_ENV=development npm ci --include=dev --legacy-peer-deps --no-audit --no-fund
else
  NODE_ENV=development npm install --include=dev --legacy-peer-deps --no-audit --no-fund
fi

# Auto-provision Web Push VAPID keys once if missing/empty (portable Python updater, zero GNU sed -i!)
if [[ -z "${VAPID_PUBLIC_KEY:-}" || -z "${VAPID_PRIVATE_KEY:-}" ]]; then
  echo "[deploy-mac] Provisioning Web Push VAPID keys in ${ENV_FILE}..."
  VAPID_JSON="$(node --input-type=module -e 'import { generateVAPIDKeys } from "web-push"; console.log(JSON.stringify(generateVAPIDKeys()));' 2>/dev/null || node -e 'const wp=require("web-push"); console.log(JSON.stringify(wp.generateVAPIDKeys()));' 2>/dev/null || true)"
  if [[ -n "${VAPID_JSON}" ]]; then
    V_PUB="$(node -e 'const k=JSON.parse(process.argv[1]); process.stdout.write(k.publicKey || "");' "${VAPID_JSON}")"
    V_PRIV="$(node -e 'const k=JSON.parse(process.argv[1]); process.stdout.write(k.privateKey || "");' "${VAPID_JSON}")"
    if [[ -n "${V_PUB}" && -n "${V_PRIV}" ]]; then
      python3 - "${ENV_FILE}" "${V_PUB}" "${V_PRIV}" <<'PY'
import sys, pathlib
env_path = pathlib.Path(sys.argv[1])
v_pub, v_priv = sys.argv[2], sys.argv[3]
lines = [
    line for line in env_path.read_text().splitlines()
    if not line.lstrip().startswith(("VAPID_PUBLIC_KEY=", "VAPID_PRIVATE_KEY="))
]
has_subject = any(
    line.lstrip().startswith("VAPID_SUBJECT=") and line.split("=", 1)[1].strip()
    for line in lines
)
lines.append(f"VAPID_PUBLIC_KEY={v_pub}")
lines.append(f"VAPID_PRIVATE_KEY={v_priv}")
if not has_subject:
    lines = [l for l in lines if not l.lstrip().startswith("VAPID_SUBJECT=")]
    lines.append("VAPID_SUBJECT=mailto:hello@reviewgeniepro.in")
env_path.write_text("\n".join(lines) + "\n")
PY
      chmod 600 "${ENV_FILE}"
      set -a
      # shellcheck disable=SC1090
      source "${ENV_FILE}"
      set +a
      echo "[deploy-mac] Web Push VAPID keys provisioned (not printed)."
    fi
  else
    echo "[deploy-mac] WARNING: web-push unavailable; skipped automatic VAPID provisioning." >&2
  fi
fi

echo "[deploy-mac] 4/7 Running type checks and building web + worker..."
npx tsc --noEmit
npx tsc -p tsconfig.worker.json --noEmit
NODE_ENV=production npm run build:vps
npm run build:worker

echo "[deploy-mac] 5/7 Running pre-deploy backup & safe migrations..."
if [[ -n "${DATABASE_URL:-}" ]]; then
  ENV_FILE="${ENV_FILE}" bash "${RELEASE_DIR}/infra/vps/scripts/backup.sh"
  ENV_FILE="${ENV_FILE}" bash "${RELEASE_DIR}/infra/vps/scripts/migrate-db.sh"
  MIGRATIONS_RAN=true
fi

echo "[deploy-mac] 6/7 Switching active release symlink & restarting launchd services..."
ln -sfn "${RELEASE_DIR}" "${CURRENT_LINK}"
restart_launchd_job "in.reviewgeniepro.gateway"
restart_launchd_job "in.reviewgeniepro.web"
restart_launchd_job "in.reviewgeniepro.worker"
ensure_launchd_loaded "in.reviewgeniepro.backup"
ensure_launchd_loaded "in.reviewgeniepro.monitor"
ensure_launchd_loaded "in.reviewgeniepro.cloudflared"
ensure_launchd_loaded "in.reviewgeniepro.caddy"

echo "[deploy-mac] 7/7 Checking application health (${HEALTH_URL})..."
for attempt in $(seq 1 15); do
  BODY="$(curl -fsS --max-time 5 "${HEALTH_URL}" 2>/dev/null || true)"
  if echo "${BODY}" | grep -qE '"status":"(ok|degraded)"'; then
    echo "[deploy-mac] Health check PASSED on attempt ${attempt} (commit ${COMMIT_SHA}): ${BODY}"
    OLD_RELEASES=()
    while IFS= read -r old_dir; do
      [[ -n "${old_dir}" ]] && OLD_RELEASES+=("${old_dir}")
    done < <(ls -1dt "${RELEASES_DIR}"/* 2>/dev/null | tail -n +6 || true)
    if [[ ${#OLD_RELEASES[@]} -gt 0 ]]; then
      rm -rf "${OLD_RELEASES[@]}"
    fi
    exit 0
  fi
  sleep 2
done

echo "[deploy-mac] Health check FAILED after 30s!" >&2
rollback
