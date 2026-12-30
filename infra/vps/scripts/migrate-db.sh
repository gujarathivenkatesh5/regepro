#!/usr/bin/env bash
# =============================================================================
# Idempotent PostgreSQL migration runner for ReviewGeniePro.
# Prerequisite: GoTrue container must already be running so `auth.users` exists.
# 1. Applies infra/vps/postgres/00-init-supabase-compat.sql (sets authenticator password)
# 2. Applies every drizzle/migrations/*.sql in strict C-locale lexicographical order
#    (safely skips `create extension if not exists pg_cron;` when pg_cron is absent
#    on stock postgres:16-alpine — BullMQ runs all schedules!)
# 3. Tracks applied files + SHA-256 checksums in public._vps_migration_history
# 4. Stops immediately on any SQL error; never drops production data automatically.
#
# Usage:
#   bash infra/vps/scripts/migrate-db.sh             # apply pending migrations
#   bash infra/vps/scripts/migrate-db.sh --dry-run   # list pending migrations only
# =============================================================================
set -euo pipefail
export LC_ALL=C

DRY_RUN=false
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
fi

ENV_FILE="${ENV_FILE:-/etc/reviewgeniepro/.env}"
if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is not set." >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
COMPAT_SQL="${REPO_ROOT}/infra/vps/postgres/00-init-supabase-compat.sql"
MIGRATIONS_DIR="${REPO_ROOT}/drizzle/migrations"

sha256_file() {
  local target="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "${target}" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "${target}" | awk '{print $1}'
  else
    openssl dgst -sha256 "${target}" | awk '{print $NF}'
  fi
}

echo "[migrate] Testing database connectivity..."
psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -c "SELECT current_database(), version();" >/dev/null

# Ensure GoTrue has initialized auth.users BEFORE applying migrations that reference/trigger it.
HAS_AUTH_USERS="$(psql "${DATABASE_URL}" -tAc "SELECT to_regclass('auth.users') IS NOT NULL;")"
if [[ "${HAS_AUTH_USERS}" != "t" ]]; then
  echo "ERROR: auth.users does not exist yet! Start the gotrue container first so it initializes the auth schema:" >&2
  echo "  docker compose -f infra/vps/docker-compose.yml --env-file /etc/reviewgeniepro/.env up -d postgres gotrue" >&2
  exit 1
fi

HAS_PG_CRON="$(psql "${DATABASE_URL}" -tAc "SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron');")"
if [[ "${HAS_PG_CRON}" == "t" ]]; then
  echo "[migrate] Native pg_cron extension is available."
else
  echo "[migrate] pg_cron not bundled in this Postgres image — skipping 'create extension pg_cron' via cron shim (BullMQ executes schedules)."
fi

if [[ "${DRY_RUN}" == "false" ]]; then
  echo "[migrate] Ensuring self-hosted compatibility bootstrap..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${COMPAT_SQL}" >/dev/null

  if [[ -n "${AUTHENTICATOR_PASSWORD:-}" ]]; then
    psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 \
      -v auth_pw="${AUTHENTICATOR_PASSWORD}" \
      <<< "ALTER ROLE authenticator WITH PASSWORD :'auth_pw';" >/dev/null
  fi
fi

APPLIED=0
SKIPPED=0
FAILED=0

for file in "${MIGRATIONS_DIR}"/*.sql; do
  name="$(basename "${file}")"
  checksum="$(sha256_file "${file}")"

  existing="$(psql "${DATABASE_URL}" -tAc "SELECT checksum_sha256 FROM public._vps_migration_history WHERE filename = '${name}';" 2>/dev/null || true)"
  if [[ -n "${existing}" ]]; then
    if [[ "${existing}" != "${checksum}" ]]; then
      echo "WARNING: Checksum mismatch for already-applied migration ${name} (recorded=${existing:0:12}, disk=${checksum:0:12}). Skipping safely." >&2
    fi
    SKIPPED=$((SKIPPED + 1))
    continue
  fi

  if [[ "${DRY_RUN}" == "true" ]]; then
    echo "[dry-run] PENDING: ${name}"
    APPLIED=$((APPLIED + 1))
    continue
  fi

  echo "[migrate] Applying ${name}..."
  if [[ "${HAS_PG_CRON}" != "t" ]] && grep -qiE '^[[:space:]]*create[[:space:]]+extension[[:space:]]+(if[[:space:]]+not[[:space:]]+exists[[:space:]]+)?pg_cron[[:space:]]*;' "${file}"; then
    RUN_OK=0
    sed -E 's/^([[:space:]]*[cC][rR][eE][aA][tT][eE][[:space:]]+[eE][xX][tT][eE][nN][sS][iI][oO][nN][[:space:]]+([iI][fF][[:space:]]+[nN][oO][tT][[:space:]]+[eE][xX][iI][sS][tT][sS][[:space:]]+)?[pP][gG]_[cC][rR][oO][nN][[:space:]]*;)/-- [vps-shim] \1/' "${file}" \
      | psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 --single-transaction >/dev/null || RUN_OK=$?
  else
    RUN_OK=0
    psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 --single-transaction -f "${file}" >/dev/null || RUN_OK=$?
  fi

  if [[ "${RUN_OK}" -eq 0 ]]; then
    psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -c \
      "INSERT INTO public._vps_migration_history (filename, checksum_sha256) VALUES ('${name}', '${checksum}');" >/dev/null
    APPLIED=$((APPLIED + 1))
  else
    echo "ERROR: Migration failed on ${name}. Stopping immediately without proceeding." >&2
    FAILED=$((FAILED + 1))
    exit 1
  fi
done

echo "[migrate] Done. Applied: ${APPLIED}, Skipped: ${SKIPPED}, Failed: ${FAILED}."

if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/01-fix-wallet-queue-triggers.sql" ]]; then
  echo "[migrate] Applying additive wallet-queue trigger patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/01-fix-wallet-queue-triggers.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/02-saas-reseller-and-email.sql" ]]; then
  echo "[migrate] Applying SaaS reseller & email_logs schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/02-saas-reseller-and-email.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/03-stamppass-complete.sql" ]]; then
  echo "[migrate] Applying additive StampPass 1.4.2 complete loyalty suite schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/03-stamppass-complete.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/04-footfall-proximity-engine.sql" ]]; then
  echo "[migrate] Applying Footfall, Proximity & Retention Engine schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/04-footfall-proximity-engine.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/05-enterprise-theme-system.sql" ]]; then
  echo "[migrate] Applying Enterprise Global Theme & Branding schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/05-enterprise-theme-system.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/06-vps-media-storage.sql" ]]; then
  echo "[migrate] Applying VPS Persistent Media Storage schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/06-vps-media-storage.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/07-smart-nfc-attendance.sql" ]]; then
  echo "[migrate] Applying Smart NFC Attendance & Location Restriction schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/07-smart-nfc-attendance.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/08-business-operations-suite.sql" ]]; then
  echo "[migrate] Applying Complete Business Operations Suite schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/08-business-operations-suite.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/09-icon-brand-media-growth.sql" ]]; then
  echo "[migrate] Applying Icon, Brand, Multi-Image Galleries & Growth Profile schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/09-icon-brand-media-growth.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/10-universal-assets-contracts.sql" ]]; then
  echo "[migrate] Applying Universal Equipment, Kits & Contracts Engine schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/10-universal-assets-contracts.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/11-industry-capabilities.sql" ]]; then
  echo "[migrate] Applying Database-Driven Industry Capability Engine schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/11-industry-capabilities.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/12-allow-vps-media-urls.sql" ]]; then
  echo "[migrate] Applying VPS media URL constraints patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/12-allow-vps-media-urls.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/13-worldwide-business-os.sql" ]]; then
  echo "[migrate] Applying Worldwide All-in-One Business OS schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/13-worldwide-business-os.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/14-universal-customisation-engine.sql" ]]; then
  echo "[migrate] Applying Universal Business Feature Customisation Engine schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/14-universal-customisation-engine.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/15-api-control-tower.sql" ]]; then
  echo "[migrate] Applying API Management Control Tower schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/15-api-control-tower.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/16-web-push-and-automations.sql" ]]; then
  echo "[migrate] Applying Web Push & Proximity Automation schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/16-web-push-and-automations.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/17-loyalty-counter-live-qr.sql" ]]; then
  echo "[migrate] Applying Loyalty Counter Live Rotating QR schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/17-loyalty-counter-live-qr.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/18-fix-role-grants-and-sync.sql" ]]; then
  echo "[migrate] Applying role grants, RLS & trigger sync patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/18-fix-role-grants-and-sync.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/19-five-review-lengths.sql" ]]; then
  echo "[migrate] Applying 5 review length constraints patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/19-five-review-lengths.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/20-atomic-automation-queue.sql" ]]; then
  echo "[migrate] Applying atomic automation_queue claim RPC patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/20-atomic-automation-queue.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/21-url-redirect-manager.sql" ]]; then
  echo "[migrate] Applying Universal URL Redirect Manager schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/21-url-redirect-manager.sql" >/dev/null

  # Dynamically register the deployed APP_ORIGIN / PUBLIC_ORIGIN / SITE_URL / DOMAIN hostnames
  # into public.redirect_domains so same-domain redirects work automatically on any host.
  for raw_origin in "${APP_ORIGIN:-}" "${PUBLIC_ORIGIN:-}" "${SITE_URL:-}" "${DOMAIN:-}"; do
    [[ -z "${raw_origin}" ]] && continue
    host="$(printf '%s' "${raw_origin}" | sed -E 's#^[hH][tT][tT][pP][sS]?://##; s#/.*$##; s#:[0-9]+$##; s#\.$##' | tr '[:upper:]' '[:lower:]')"
    [[ -z "${host}" ]] && continue
    echo "[migrate] Registering deployed redirect domain: ${host}"
    psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -v deploy_host="${host}" <<'SQL' >/dev/null
INSERT INTO public.redirect_domains (domain, scope, business_id, path_prefix, allow_external_destinations, verified, max_redirects, notes)
VALUES (:'deploy_host', 'platform', NULL, '/', true, true, 50000, 'Auto-registered from deploy origin')
ON CONFLICT ((lower(domain)), (lower(path_prefix))) DO UPDATE
SET verified = true, scope = 'platform';
SQL
    if [[ "${host}" != www.* && "${host}" != "localhost" && ! "${host}" =~ ^[0-9.]+$ ]]; then
      psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -v deploy_host="www.${host}" <<'SQL' >/dev/null
INSERT INTO public.redirect_domains (domain, scope, business_id, path_prefix, allow_external_destinations, verified, max_redirects, notes)
VALUES (:'deploy_host', 'platform', NULL, '/', true, true, 50000, 'Auto-registered www alias from deploy origin')
ON CONFLICT ((lower(domain)), (lower(path_prefix))) DO UPDATE
SET verified = true, scope = 'platform';
SQL
    fi
  done
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/22-backfill-existing-businesses.sql" ]]; then
  echo "[migrate] Backfilling newly added per-business tables for existing businesses..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/22-backfill-existing-businesses.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/23-ad-tracking.sql" ]]; then
  echo "[migrate] Applying Universal Ad Tracking & Attribution schema..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/23-ad-tracking.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/24-roles-access-sync.sql" ]]; then
  echo "[migrate] Applying platform roles, permission catalog & grant sync patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/24-roles-access-sync.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/25-master-admin-qr-logs-perms.sql" ]]; then
  echo "[migrate] Applying Master Admin QR deletion, log cleanup & permissions patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/25-master-admin-qr-logs-perms.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/26-checkout-vouchers-discounts-trial.sql" ]]; then
  echo "[migrate] Applying checkout vouchers, auto-discounts & new-user offers patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/26-checkout-vouchers-discounts-trial.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/27-reallocate-business-id.sql" ]]; then
  echo "[migrate] Applying Master Admin Business ID reallocation patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/27-reallocate-business-id.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/28-bulk-qr-lead-delete-and-master-perms.sql" ]]; then
  echo "[migrate] Applying Bulk QR lead deletion & Master Admin permissions patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/28-bulk-qr-lead-delete-and-master-perms.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/29-full-wallet-management.sql" ]]; then
  echo "[migrate] Applying full Customer Wallet Management patch (all 4 wallet types, hold/active/delete)..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/29-full-wallet-management.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/30-mobile-login-account-sync.sql" ]]; then
  echo "[migrate] Applying mobile login lookup & existing account sync patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/30-mobile-login-account-sync.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/31-ai-provider-delete-cascade.sql" ]]; then
  echo "[migrate] Applying AI provider & key delete cascade patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/31-ai-provider-delete-cascade.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/32-fix-qr-retention-touch-definer.sql" ]]; then
  echo "[migrate] Applying QR retention audit trigger SECURITY DEFINER patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/32-fix-qr-retention-touch-definer.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/33-qr-tracking-log-cleanup-and-otp.sql" ]]; then
  echo "[migrate] Applying unified QR/link tracking, log clear/auto-clear retention, and OTP login patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/33-qr-tracking-log-cleanup-and-otp.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/34-nfc-erase-softlock-unlock.sql" ]]; then
  echo "[migrate] Applying NFC erase, soft-lock, unlock & clone actions patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/34-nfc-erase-softlock-unlock.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/35-stamppass-full-parity.sql" ]]; then
  echo "[migrate] Applying full StampPass 1.4.2 parity patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/35-stamppass-full-parity.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/36-view-service-role-grants.sql" ]]; then
  echo "[migrate] Applying service_role SELECT grants on summary views..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/36-view-service-role-grants.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/37-service-role-trigger-and-helper-grants.sql" ]]; then
  echo "[migrate] Applying service_role EXECUTE grants on trigger & loyalty helper functions..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/37-service-role-trigger-and-helper-grants.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/38-advanced-log-retention-keys.sql" ]]; then
  echo "[migrate] Applying geofence & loyalty automation log retention keys patch..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/38-advanced-log-retention-keys.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/39-lift-ai-task-settings-limits.sql" ]]; then
  echo "[migrate] Lifting legacy char_length CHECK constraints on business_ai_task_settings..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/39-lift-ai-task-settings-limits.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" && -f "${REPO_ROOT}/infra/vps/postgres/40-crm-lead-assistant-and-soft-delete.sql" ]]; then
  echo "[migrate] Applying CRM lead soft-delete, DNC holds, and saved mixes/actions overlay..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${REPO_ROOT}/infra/vps/postgres/40-crm-lead-assistant-and-soft-delete.sql" >/dev/null
fi
if [[ "${DRY_RUN}" == "false" ]]; then
  echo "[migrate] Reloading PostgREST schema cache..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -c "NOTIFY pgrst, 'reload schema';" >/dev/null || true
fi
