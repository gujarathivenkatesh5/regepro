#!/usr/bin/env bash
# =============================================================================
# Generates fresh, cryptographically strong secrets and HS256 anon/service_role
# JWTs for a self-hosted ReviewGeniePro deployment.
# Prints to stdout ONLY — redirect safely to a chmod 600 file. Never commit!
# =============================================================================
set -euo pipefail

JWT_SECRET="$(openssl rand -base64 48 | tr -d '\n')"
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
AUTHENTICATOR_PASSWORD="$(openssl rand -hex 24)"
REDIS_PASSWORD="$(openssl rand -hex 24)"
CRON_SECRET="$(openssl rand -hex 32)"
INTERNAL_EMAIL_SECRET="$(openssl rand -hex 32)"
AI_KEYS_SECRET="$(openssl rand -base64 32 | tr -d '\n')"

read -r ANON_JWT SERVICE_ROLE_JWT < <(node -e '
const crypto = require("node:crypto");
const secret = process.argv[1];
const b64u = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const sign = (role) => {
  const header = b64u({ alg: "HS256", typ: "JWT" });
  const now = Math.floor(Date.now() / 1000);
  const payload = b64u({ role, iss: "reviewgeniepro", iat: now, exp: now + 60 * 60 * 24 * 365 * 10 });
  const sig = crypto.createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${sig}`;
};
console.log(sign("anon") + " " + sign("service_role"));
' "${JWT_SECRET}")

cat <<EOF
# Generated on $(date -u +%Y-%m-%dT%H:%M:%SZ) — store ONLY in /etc/reviewgeniepro/.env (chmod 640 root:rgp)
# NOTE: If migrating existing encrypted AI/OAuth secrets, KEEP your original AI_KEYS_SECRET!
JWT_SECRET=${JWT_SECRET}
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
AUTHENTICATOR_PASSWORD=${AUTHENTICATOR_PASSWORD}
REDIS_PASSWORD=${REDIS_PASSWORD}
DATABASE_URL=postgres://postgres:${POSTGRES_PASSWORD}@127.0.0.1:5432/reviewgeniepro
REDIS_URL=redis://:${REDIS_PASSWORD}@127.0.0.1:6379/0
SUPABASE_PUBLISHABLE_KEY=${ANON_JWT}
VITE_SUPABASE_PUBLISHABLE_KEY=${ANON_JWT}
SUPABASE_SERVICE_ROLE_KEY=${SERVICE_ROLE_JWT}
CRON_SECRET=${CRON_SECRET}
INTERNAL_EMAIL_SECRET=${INTERNAL_EMAIL_SECRET}
AI_KEYS_SECRET=${AI_KEYS_SECRET}
EOF
