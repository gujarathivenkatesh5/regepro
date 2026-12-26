#!/usr/bin/env bash
# =============================================================================
# Zero-Surprise Atomic Deployment Script for ReviewGeniePro (Hostinger KVM 4)
# Supports automatic rollback if health check fails after restart.
# Never deletes production data or runs destructive migrations automatically.
#
# Usage:
#   bash infra/vps/scripts/deploy.sh [branch]
# =============================================================================
set -euo pipefail

BRANCH="${1:-main}"
APP_ROOT="/opt/reviewgeniepro"
REPO_DIR="${APP_ROOT}/repo"
RELEASES_DIR="${APP_ROOT}/releases"
CURRENT_LINK="${APP_ROOT}/current"
ENV_FILE="/etc/reviewgeniepro/.env"
HEALTH_URL="http://127.0.0.1:3000/api/health"
TIMESTAMP="$(date -u +%Y%m%d%H%M%S)"
RELEASE_DIR="${RELEASES_DIR}/${TIMESTAMP}"
PREV_RELEASE=""
MIGRATIONS_RAN=false

if [[ -L "${CURRENT_LINK}" ]]; then
  PREV_RELEASE="$(readlink -f "${CURRENT_LINK}")"
fi

rollback() {
  echo "[deploy] ERROR: Deployment failed!" >&2
  if [[ "${MIGRATIONS_RAN}" == "true" ]]; then
    echo "[deploy] NOTE: Database migrations already ran for this deploy; review schema compatibility if rolling back." >&2
  fi
  if [[ -n "${PREV_RELEASE}" && -d "${PREV_RELEASE}" ]]; then
    echo "[deploy] Rolling back symlink to ${PREV_RELEASE}..." >&2
    ln -sfn "${PREV_RELEASE}" "${CURRENT_LINK}"
    systemctl restart reviewgeniepro-web reviewgeniepro-worker || true
  fi
  exit 1
}
trap rollback ERR

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

echo "[deploy] 1/7 Pulling approved commit from origin/${BRANCH}..."
cd "${REPO_DIR}"
git fetch origin "${BRANCH}" --prune
git checkout "${BRANCH}"
git pull --ff-only origin "${BRANCH}"
COMMIT_SHA="$(git rev-parse --short HEAD)"
echo "[deploy] Deploying commit ${COMMIT_SHA} -> ${RELEASE_DIR}"

echo "[deploy] 2/7 Creating release workspace..."
mkdir -p "${RELEASE_DIR}"
git archive HEAD | tar -x -C "${RELEASE_DIR}"
cd "${RELEASE_DIR}"

echo "[deploy] 3/7 Installing dependencies (including build devDependencies)..."
if [[ -f package-lock.json ]]; then
  NODE_ENV=development npm ci --include=dev --legacy-peer-deps --no-audit --no-fund
else
  NODE_ENV=development npm install --include=dev --legacy-peer-deps --no-audit --no-fund
fi

# Auto-provision Web Push VAPID keys once if missing/empty in /etc/reviewgeniepro/.env (never overwrites a valid pair)
if [[ -z "${VAPID_PUBLIC_KEY:-}" || -z "${VAPID_PRIVATE_KEY:-}" ]]; then
  echo "[deploy] Provisioning Web Push VAPID keys in ${ENV_FILE}..."
  VAPID_JSON="$(node --input-type=module -e 'import { generateVAPIDKeys } from "web-push"; console.log(JSON.stringify(generateVAPIDKeys()));' 2>/dev/null || node -e 'const wp=require("web-push"); console.log(JSON.stringify(wp.generateVAPIDKeys()));' 2>/dev/null || true)"
  if [[ -n "${VAPID_JSON}" ]]; then
    V_PUB="$(node -e 'const k=JSON.parse(process.argv[1]); process.stdout.write(k.publicKey || "");' "${VAPID_JSON}")"
    V_PRIV="$(node -e 'const k=JSON.parse(process.argv[1]); process.stdout.write(k.privateKey || "");' "${VAPID_JSON}")"
    if [[ -n "${V_PUB}" && -n "${V_PRIV}" ]]; then
      sed -i '/^VAPID_PUBLIC_KEY=/d;/^VAPID_PRIVATE_KEY=/d' "${ENV_FILE}"
      printf '\nVAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n' "${V_PUB}" "${V_PRIV}" >> "${ENV_FILE}"
      if ! grep -q '^VAPID_SUBJECT=[^[:space:]]' "${ENV_FILE}"; then
        sed -i '/^VAPID_SUBJECT=/d' "${ENV_FILE}"
        printf 'VAPID_SUBJECT=mailto:hello@reviewgeniepro.in\n' >> "${ENV_FILE}"
      fi
      chown root:rgp "${ENV_FILE}" 2>/dev/null || true
      chmod 640 "${ENV_FILE}" 2>/dev/null || true
      set -a
      # shellcheck disable=SC1090
      source "${ENV_FILE}"
      set +a
      echo "[deploy] Web Push VAPID keys provisioned (not printed)."
    fi
  else
    echo "[deploy] WARNING: web-push unavailable; skipped automatic VAPID provisioning." >&2
  fi
fi

echo "[deploy] 4/7 Running type checks and building web + worker..."
npx tsc --noEmit
npx tsc -p tsconfig.worker.json --noEmit
NODE_ENV=production npm run build:vps
npm run build:worker

echo "[deploy] 5/7 Running pre-deploy backup & safe migrations..."
if [[ -n "${DATABASE_URL:-}" ]]; then
  bash "${RELEASE_DIR}/infra/vps/scripts/backup.sh"
  bash "${RELEASE_DIR}/infra/vps/scripts/migrate-db.sh"
  MIGRATIONS_RAN=true
fi

echo "[deploy] 6/7 Switching active release symlink & restarting services..."
chown -R rgp:rgp "${RELEASE_DIR}"
ln -sfn "${RELEASE_DIR}" "${CURRENT_LINK}"
systemctl restart reviewgeniepro-web reviewgeniepro-worker

echo "[deploy] 7/7 Checking application health (${HEALTH_URL})..."
for attempt in $(seq 1 15); do
  BODY="$(curl -fsS --max-time 5 "${HEALTH_URL}" 2>/dev/null || true)"
  if echo "${BODY}" | grep -qE '"status":"(ok|degraded)"'; then
    echo "[deploy] Health check PASSED on attempt ${attempt} (commit ${COMMIT_SHA}): ${BODY}"
    ls -1dt "${RELEASES_DIR}"/* | tail -n +6 | xargs -r rm -rf
    exit 0
  fi
  sleep 2
done

echo "[deploy] Health check FAILED after 30s!" >&2
rollback
