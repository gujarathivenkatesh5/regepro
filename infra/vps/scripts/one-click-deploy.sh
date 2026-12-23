#!/usr/bin/env bash
# =============================================================================
# ReviewGeniePro — 1-Click Hostinger KVM 4 VPS Production Deployer
# Idempotent end-to-end installer & deployer for Ubuntu 24.04 LTS.
#
# Usage (from cloned repo on fresh Hostinger KVM 4 VPS):
#   sudo bash infra/vps/scripts/one-click-deploy.sh \
#     --domain reviewgeniepro.in \
#     --email admin@reviewgeniepro.in
#
# Optional flags:
#   --secondary-domain <host>   Optional future secondary domain (e.g. reviewgeniepro.app once DNS is linked)
#   --branch main               Git branch to deploy (default: main)
#   --repo <git-url>            Override repo URL if /opt/reviewgeniepro/repo doesn't exist
#   --skip-ssl                  Skip Certbot TLS setup (for IP-only / pre-DNS testing)
#   --ai-keys-secret <value>    Preserve an existing AI_KEYS_SECRET when migrating encrypted keys
#   --admin-email <email>       Optional: auto-create initial confirmed Master Admin account
#   --admin-password <pass>     Optional: password for initial Master Admin (generated if omitted)
# =============================================================================
set -euo pipefail

DOMAIN="reviewgeniepro.in"
SECONDARY_DOMAIN=""
EMAIL=""
BRANCH="main"
REPO_URL="https://github.com/gujarathivenkatesh5/regepro.git"
SKIP_SSL=false
EXISTING_AI_KEYS_SECRET=""
ADMIN_EMAIL=""
ADMIN_PASSWORD=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --secondary-domain) SECONDARY_DOMAIN="$2"; shift 2 ;;
    --email) EMAIL="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --repo) REPO_URL="$2"; shift 2 ;;
    --skip-ssl) SKIP_SSL=true; shift ;;
    --ai-keys-secret) EXISTING_AI_KEYS_SECRET="$2"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="$2"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD="$2"; shift 2 ;;
    *) echo "Unknown flag: $1" >&2; exit 1 ;;
  esac
done

if [[ "${EUID}" -ne 0 ]]; then
  echo "ERROR: Run as root: sudo bash $0 ..." >&2
  exit 1
fi
if [[ "${SKIP_SSL}" == "false" && -z "${EMAIL}" ]]; then
  echo "ERROR: --email <letsencrypt-email> is required (or pass --skip-ssl)." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
APP_ROOT="/opt/reviewgeniepro"
REPO_DIR="${APP_ROOT}/repo"
ENV_FILE="/etc/reviewgeniepro/.env"

echo "================================================================="
echo "  ReviewGeniePro 1-Click Hostinger KVM 4 VPS Deployment"
echo "  Domain: ${DOMAIN} | Branch: ${BRANCH} | Skip SSL: ${SKIP_SSL}"
echo "================================================================="

# 1. Preflight hardware & OS checks
echo "[1/10] Running preflight checks..."
FREE_DISK_GB="$(df -BG / | awk 'NR==2 {gsub("G",""); print $4}')"
TOTAL_RAM_MB="$(free -m | awk '/Mem:/ {print $2}')"
if [[ "${FREE_DISK_GB}" -lt 10 ]]; then
  echo "ERROR: At least 10 GB free disk required on / (found ${FREE_DISK_GB} GB)." >&2
  exit 1
fi
if [[ "${TOTAL_RAM_MB}" -lt 3500 ]]; then
  echo "WARNING: Only ${TOTAL_RAM_MB} MB RAM detected (Hostinger KVM 4 provides 16 GB)." >&2
fi
echo "Preflight OK: ${FREE_DISK_GB} GB free disk, ${TOTAL_RAM_MB} MB RAM."

# 2. Base OS installation (Node 22, Docker, Nginx, Certbot, UFW, Fail2ban, swap, logrotate, systemd)
echo "[2/10] Running base VPS installation..."
bash "${SCRIPT_DIR}/install-vps.sh"

# 3. Auto-generate & safely merge secrets in /etc/reviewgeniepro/.env (zero duplicate keys!)
echo "[3/10] Configuring secrets in ${ENV_FILE}..."
GENERATED_TMP="$(mktemp)"
chmod 600 "${GENERATED_TMP}"
trap 'rm -f "${GENERATED_TMP}"' EXIT
bash "${SCRIPT_DIR}/generate-keys.sh" > "${GENERATED_TMP}"

python3 - "${ENV_FILE}" "${GENERATED_TMP}" "${DOMAIN}" "${SECONDARY_DOMAIN}" "${EXISTING_AI_KEYS_SECRET}" <<'PY'
import sys, pathlib

env_path = pathlib.Path(sys.argv[1])
gen_path = pathlib.Path(sys.argv[2])
domain = sys.argv[3]
secondary_domain = sys.argv[4]
override_ai_secret = sys.argv[5]

def parse_kv(text):
    out = {}
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        out[k.strip()] = v.strip()
    return out

gen = parse_kv(gen_path.read_text())
gen["APP_ORIGIN"] = f"https://{domain}"
gen["PUBLIC_ORIGIN"] = f"https://{secondary_domain}" if secondary_domain else f"https://{domain}"
gen["VITE_SUPABASE_URL"] = f"https://{domain}"
gen["SUPABASE_URL"] = "http://127.0.0.1:8080"
hosts = [domain, f"www.{domain}"]
if secondary_domain and secondary_domain != domain:
    hosts.extend([secondary_domain, f"www.{secondary_domain}"])
gen["GOTRUE_URI_ALLOW_LIST"] = ",".join(f"https://{h}/*" for h in hosts)
if override_ai_secret:
    gen["AI_KEYS_SECRET"] = override_ai_secret

lines = env_path.read_text().splitlines()
seen = set()
new_lines = []
for line in lines:
    s = line.strip()
    if s and not s.startswith("#") and "=" in s:
        k, v = s.split("=", 1)
        key = k.strip()
        val = v.strip()
        seen.add(key)
        # Replace only placeholders or empty required values; preserve operator-configured keys!
        if key in gen and (not val or "CHANGE_ME" in val or (key == "AI_KEYS_SECRET" and override_ai_secret)):
            new_lines.append(f"{key}={gen[key]}")
            continue
    new_lines.append(line)

for k, v in gen.items():
    if k not in seen:
        new_lines.append(f"{k}={v}")

env_path.write_text("\n".join(new_lines) + "\n")
PY
chown root:rgp "${ENV_FILE}"
chmod 640 "${ENV_FILE}"

if grep -q "CHANGE_ME_" "${ENV_FILE}"; then
  echo "ERROR: Unresolved CHANGE_ME_ placeholders remain in ${ENV_FILE}!" >&2
  grep "CHANGE_ME_" "${ENV_FILE}" | sed 's/=.*/=<CHANGE_ME>/' >&2
  exit 1
fi
echo "Secrets configured cleanly (0 placeholders, 0 duplicates)."

# 4. Ensure git repository lives at /opt/reviewgeniepro/repo
echo "[4/10] Syncing repository at ${REPO_DIR}..."
if [[ ! -d "${REPO_DIR}/.git" ]]; then
  if [[ -d "${REPO_ROOT}/.git" && "${REPO_ROOT}" != "${REPO_DIR}" ]]; then
    cp -a "${REPO_ROOT}" "${REPO_DIR}"
  else
    git clone "${REPO_URL}" "${REPO_DIR}"
  fi
fi
git -C "${REPO_DIR}" fetch origin "${BRANCH}" --prune || true
git -C "${REPO_DIR}" checkout "${BRANCH}" || true

# 5. Start backing stack safely (postgres + redis -> auth schema -> gotrue + postgrest)
echo "[5/10] Starting PostgreSQL 16, Redis 7, GoTrue & PostgREST..."
docker compose -f "${REPO_DIR}/infra/vps/docker-compose.yml" --env-file "${ENV_FILE}" up -d postgres redis
for i in $(seq 1 30); do
  if docker exec rgp-postgres pg_isready -U postgres -d reviewgeniepro >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec rgp-postgres psql -U postgres -d reviewgeniepro -v ON_ERROR_STOP=1 -c "CREATE SCHEMA IF NOT EXISTS auth;" >/dev/null
docker compose -f "${REPO_DIR}/infra/vps/docker-compose.yml" --env-file "${ENV_FILE}" up -d gotrue postgrest

echo "Waiting for GoTrue to become healthy..."
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:9999/health >/dev/null 2>&1; then
    echo "GoTrue is healthy."
    break
  fi
  sleep 1
done

# 6. Bootstrap compatibility layer, apply all 248 migrations & verify
echo "[6/10] Running database bootstrap, migrations, and verification..."
ENV_FILE="${ENV_FILE}" bash "${REPO_DIR}/infra/vps/scripts/migrate-db.sh"
docker restart rgp-postgrest >/dev/null
sleep 2
docker exec rgp-postgres psql -U postgres -d reviewgeniepro -c "NOTIFY pgrst, 'reload schema';" >/dev/null
ENV_FILE="${ENV_FILE}" bash "${REPO_DIR}/infra/vps/scripts/verify-db.sh"

# Optional: create initial confirmed Master Admin account
if [[ -n "${ADMIN_EMAIL}" ]]; then
  set -a; source "${ENV_FILE}"; set +a
  ADMIN_PASS="${ADMIN_PASSWORD:-Rgp@$(openssl rand -hex 8)!9}"
  USER_JSON="$(curl -fsS -X POST "http://127.0.0.1:9999/admin/users" \
    -H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"${ADMIN_EMAIL}\",\"password\":\"${ADMIN_PASS}\",\"email_confirm\":true,\"user_metadata\":{\"name\":\"Master Admin\"}}" || true)"
  USER_ID="$(echo "${USER_JSON}" | jq -r '.id // empty' 2>/dev/null || true)"
  if [[ -n "${USER_ID}" ]]; then
    docker exec rgp-postgres psql -U postgres -d reviewgeniepro -v ON_ERROR_STOP=1 \
      -c "INSERT INTO public.user_roles (user_id, role) VALUES ('${USER_ID}', 'admin') ON CONFLICT (user_id, role) DO NOTHING;" >/dev/null
    echo "Initial Master Admin created: ${ADMIN_EMAIL} / ${ADMIN_PASS} (SAVE THIS NOW!)"
  else
    echo "NOTE: Initial admin user was not created (account may already exist)."
  fi
fi

# 7. Install Nginx loopback (:8080) gateway + Let's Encrypt SSL
echo "[7/10] Configuring Nginx loopback gateway and SSL..."
cp "${REPO_DIR}/infra/vps/nginx/rgp-loopback.conf" /etc/nginx/conf.d/rgp-loopback.conf
nginx -t && systemctl reload nginx
if [[ "${SKIP_SSL}" == "false" ]]; then
  bash "${REPO_DIR}/infra/vps/scripts/ssl-setup.sh" "${EMAIL}" "${DOMAIN}"
  if [[ -n "${SECONDARY_DOMAIN}" && "${SECONDARY_DOMAIN}" != "${DOMAIN}" ]]; then
    bash "${REPO_DIR}/infra/vps/scripts/ssl-setup.sh" "${EMAIL}" "${SECONDARY_DOMAIN}" || \
      echo "NOTE: Secondary SSL (${SECONDARY_DOMAIN}) skipped until its DNS points to this VPS."
  fi
else
  echo "Skipping SSL setup (--skip-ssl)."
fi

# 8. Build, atomically deploy web + worker, and enable systemd auto-start
echo "[8/10] Building and deploying web application + BullMQ worker..."
bash "${REPO_DIR}/infra/vps/scripts/deploy.sh" "${BRANCH}"
systemctl enable reviewgeniepro-web reviewgeniepro-worker

# 9. Install idempotent backup & monitor cron jobs
echo "[9/10] Installing automated backup and monitor cron jobs..."
CRON_MARKER="# ReviewGeniePro-managed"
EXISTING_CRON="$(crontab -l 2>/dev/null | grep -v "${CRON_MARKER}" || true)"
{
  [[ -n "${EXISTING_CRON}" ]] && echo "${EXISTING_CRON}"
  echo "15 1 * * * /opt/reviewgeniepro/current/infra/vps/scripts/backup.sh >> /var/log/reviewgeniepro/backup.log 2>&1 ${CRON_MARKER}"
  echo "*/5 * * * * /opt/reviewgeniepro/current/infra/vps/scripts/monitor.sh >> /var/log/reviewgeniepro/monitor.log 2>&1 ${CRON_MARKER}"
} | crontab -

# 10. Final end-to-end smoke test
echo "[10/10] Running final health checks..."
curl -fsS http://127.0.0.1:3000/api/health && echo ""
curl -fsS http://127.0.0.1:8080/auth/v1/health && echo ""
for svc in reviewgeniepro-web reviewgeniepro-worker nginx docker; do
  echo "service ${svc}: $(systemctl is-active "${svc}")"
done
if [[ "${SKIP_SSL}" == "false" ]]; then
  curl -fsS "https://${DOMAIN}/api/health" && echo ""
fi

echo ""
echo "================================================================="
echo "  1-Click Deployment COMPLETE!"
echo "  Live URL: https://${DOMAIN}"
echo "  Health:   https://${DOMAIN}/api/health"
echo "  Secrets:  ${ENV_FILE}"
echo ""
echo "  Remaining optional integrations to fill in ${ENV_FILE}:"
echo "    - AI fallback key (OPENAI_API_KEY / GEMINI_API_KEY / ANTHROPIC_API_KEY)"
echo "    - Razorpay direct keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET)"
echo "    - SMTP credentials (SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM)"
echo "    - Off-server backups (BACKUP_RCLONE_REMOTE + BACKUP_PASSPHRASE)"
echo "    - Apple/Google Wallet secrets (if enabled)"
echo "  After editing ${ENV_FILE}, run: sudo systemctl restart reviewgeniepro-web reviewgeniepro-worker"
echo "================================================================="
