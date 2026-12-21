#!/usr/bin/env bash
# =============================================================================
# Let's Encrypt SSL Setup for any ReviewGeniePro domain + www alias
# Handles fresh-VPS bootstrap cleanly (temporary HTTP ACME webroot vhost first,
# then swaps to full TLS virtual host with loopback gateway & security headers).
# Prerequisite: DNS A records for <domain> and www.<domain> must already point to this VPS IP.
# Usage:
#   sudo bash infra/vps/scripts/ssl-setup.sh admin@reviewgeniepro.in reviewgeniepro.in
#   sudo bash infra/vps/scripts/ssl-setup.sh admin@reviewgeniepro.in reviewgeniepro.app
# =============================================================================
set -euo pipefail

EMAIL="${1:-}"
DOMAIN="${2:-reviewgeniepro.in}"
WWW_DOMAIN="www.${DOMAIN#www.}"
DOMAIN="${DOMAIN#www.}"

if [[ -z "${EMAIL}" ]]; then
  echo "Usage: sudo bash ssl-setup.sh <letsencrypt-email> [domain]" >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
mkdir -p /var/www/certbot

echo "[ssl] 1/4 Installing temporary HTTP-only ACME challenge site..."
cat > "/etc/nginx/sites-available/${DOMAIN}.acme" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN} ${WWW_DOMAIN};

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 200 'ReviewGeniePro SSL bootstrap';
        add_header Content-Type text/plain;
    }
}
EOF
ln -sf "/etc/nginx/sites-available/${DOMAIN}.acme" "/etc/nginx/sites-enabled/${DOMAIN}"
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "[ssl] 2/4 Obtaining Let's Encrypt certificate for ${DOMAIN} and ${WWW_DOMAIN}..."
certbot certonly --webroot \
  -w /var/www/certbot \
  -d "${DOMAIN}" -d "${WWW_DOMAIN}" \
  --email "${EMAIL}" \
  --agree-tos --non-interactive --keep-until-expiring

echo "[ssl] 3/4 Installing production TLS Nginx virtual host (+ loopback :8080 gateway)..."
sed "s/reviewgeniepro\.app/${DOMAIN}/g" "${REPO_ROOT}/infra/vps/nginx/reviewgeniepro.app.conf" > "/etc/nginx/sites-available/${DOMAIN}"
ln -sf "/etc/nginx/sites-available/${DOMAIN}" "/etc/nginx/sites-enabled/${DOMAIN}"
rm -f "/etc/nginx/sites-available/${DOMAIN}.acme"

nginx -t
systemctl reload nginx

echo "[ssl] 4/4 Verifying automated certificate renewal timer..."
systemctl enable --now certbot.timer
certbot renew --dry-run

echo "[ssl] SSL provisioned successfully for https://${DOMAIN}"
