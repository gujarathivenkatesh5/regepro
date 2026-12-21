#!/usr/bin/env bash
# =============================================================================
# ReviewGeniePro Hostinger KVM 4 VPS Installer (Ubuntu 24.04 LTS)
# Installs: Node.js 22 LTS, Docker + Compose, Nginx, Certbot, UFW, Fail2ban,
#           logrotate, hardened SSH defaults, `rgp` service user, directories.
# Run as root on a fresh Ubuntu 24.04 LTS VPS:
#   sudo bash infra/vps/scripts/install-vps.sh
# =============================================================================
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "ERROR: Run as root (sudo bash install-vps.sh)." >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
APP_DIR="/opt/reviewgeniepro"
DATA_DIR="/var/lib/reviewgeniepro"
LOG_DIR="/var/log/reviewgeniepro"
ENV_DIR="/etc/reviewgeniepro"
BACKUP_DIR="/var/backups/reviewgeniepro"

echo "[1/9] Updating OS packages and installing base utilities..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y \
  ca-certificates curl gnupg lsb-release git jq unzip \
  nginx certbot python3-certbot-nginx \
  ufw fail2ban logrotate \
  postgresql-client redis-tools rclone

echo "[2/9] Installing Node.js 22 LTS..."
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v
npm -v

echo "[3/9] Installing Docker Engine & Compose plugin..."
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
systemctl enable --now docker

echo "[4/9] Ensuring 2 GB swap safety buffer..."
if [[ ! -f /swapfile ]]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "[5/9] Creating service user and persistent directories..."
if ! id -u rgp >/dev/null 2>&1; then
  useradd --system --create-home --home-dir "${APP_DIR}" --shell /usr/sbin/nologin rgp
fi
mkdir -p "${APP_DIR}/releases" "${DATA_DIR}/postgres" "${DATA_DIR}/redis" \
  "${DATA_DIR}/storage/hr-documents" "${DATA_DIR}/storage/finance-receipts" "${DATA_DIR}/storage/design-assets" \
  /var/www/reviewgeniepro-data/uploads \
  "${LOG_DIR}" "${ENV_DIR}" "${BACKUP_DIR}" /var/www/certbot
chown -R rgp:rgp "${APP_DIR}" "${DATA_DIR}/storage" /var/www/reviewgeniepro-data/uploads "${LOG_DIR}"
chmod 750 "${DATA_DIR}/storage" /var/www/reviewgeniepro-data/uploads "${BACKUP_DIR}" "${ENV_DIR}"
chown root:rgp "${ENV_DIR}"

echo "[6/9] Configuring UFW firewall (SSH, HTTP, HTTPS only — Postgres/Redis blocked)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
ufw status verbose

echo "[7/9] Configuring Fail2ban..."
cat > /etc/fail2ban/jail.d/reviewgeniepro.local <<'EOF'
[DEFAULT]
bantime = 1h
findtime = 10m
maxretry = 5

[sshd]
enabled = true

[nginx-limit-req]
enabled = true
filter = nginx-limit-req
logpath = /var/log/nginx/reviewgeniepro.error.log
maxretry = 10
EOF
systemctl enable --now fail2ban

echo "[8/9] Installing logrotate, Nginx loopback gateway (:8080), and systemd unit files..."
cp "${REPO_ROOT}/infra/vps/logrotate/reviewgeniepro" /etc/logrotate.d/reviewgeniepro
cp "${REPO_ROOT}/infra/vps/nginx/rgp-loopback.conf" /etc/nginx/conf.d/rgp-loopback.conf
cp "${REPO_ROOT}/infra/vps/systemd/reviewgeniepro-web.service" /etc/systemd/system/
cp "${REPO_ROOT}/infra/vps/systemd/reviewgeniepro-worker.service" /etc/systemd/system/
nginx -t && systemctl reload nginx || true
systemctl daemon-reload

echo "[9/9] Preparing environment file template..."
if [[ ! -f "${ENV_DIR}/.env" ]]; then
  cp "${REPO_ROOT}/infra/vps/.env.production.example" "${ENV_DIR}/.env"
  chown root:rgp "${ENV_DIR}/.env"
  chmod 640 "${ENV_DIR}/.env"
  echo "Created ${ENV_DIR}/.env — run generate-keys.sh or fill secrets before starting services!"
fi

echo ""
echo "================================================================="
echo "Hostinger KVM 4 base installation complete."
echo "Next steps:"
echo "  1. Run 'bash infra/vps/scripts/generate-keys.sh' and paste the generated values into /etc/reviewgeniepro/.env (replace CHANGE_ME placeholders — do NOT duplicate keys!)"
echo "  2. Start DB/Auth/Redis: docker compose -f infra/vps/docker-compose.yml --env-file /etc/reviewgeniepro/.env up -d"
echo "  3. Bootstrap + migrate DB (after gotrue finishes starting): bash infra/vps/scripts/migrate-db.sh"
echo "  4. Provision SSL: bash infra/vps/scripts/ssl-setup.sh your-email@domain.com"
echo "  5. Deploy app: bash infra/vps/scripts/deploy.sh"
echo "================================================================="
