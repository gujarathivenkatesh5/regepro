# ReviewGeniePro — Production Security Hardening Checklist

## Network & Host Security
- [ ] UFW enabled: default deny incoming, allow only OpenSSH, HTTP (80), HTTPS (443)
- [ ] PostgreSQL (`5432`), PostgREST (`3001`), GoTrue (`9999`), Redis (`6379`), Node (`3000`) bound strictly to `127.0.0.1`
- [ ] SSH key-only authentication enabled (`PasswordAuthentication no`, `PermitRootLogin prohibit-password`)
- [ ] Fail2ban active for `sshd` and `nginx-limit-req`
- [ ] Automatic Ubuntu security updates enabled (`unattended-upgrades`)
- [ ] Nginx `server_tokens off`, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`

## Secrets & Credentials
- [ ] `/etc/reviewgeniepro/.env` permissions set to `640 root:rgp`
- [ ] ZERO secrets committed to GitHub
- [ ] Fresh `JWT_SECRET`, `POSTGRES_PASSWORD`, `AUTHENTICATOR_PASSWORD`, `REDIS_PASSWORD`, `CRON_SECRET`, `INTERNAL_EMAIL_SECRET` generated on VPS
- [ ] Original `AI_KEYS_SECRET` preserved ONLY via encrypted secret transfer if migrating encrypted DB credentials
- [ ] Redis `FLUSHALL`, `FLUSHDB`, and `CONFIG` commands disabled
- [ ] Wallet P12/service-account credentials kept strictly server-side (never `VITE_*`)

## Database & Multi-Tenant Isolation
- [ ] All 1,087+ PostgreSQL RLS policies active (verify with `verify-db.sh`)
- [ ] `anon` and `authenticated` roles have `rolbypassrls = false`
- [ ] `service_role` JWT used ONLY in server-side modules (never exposed to browser)
- [ ] All 3 storage buckets (`hr-documents`, `finance-receipts`, `design-assets`) have `public = false`
- [ ] Storage endpoint (`/storage/v1/*`) verifies HS256 JWT signature and executes PostgreSQL RLS inside scoped transactions before disk I/O
- [ ] Path traversal protection tested against `..`, `%2e%2e`, backslashes, and null bytes

## Application & API Security
- [ ] CSRF middleware active for TanStack server functions (`src/start.ts`)
- [ ] Nginx rate limiting active on `/rest/v1/`, `/auth/v1/`, `/api/ai/review-reply-stream`, `/api/public/review-stream`
- [ ] `/api/public/jobs/*` restricted to `127.0.0.1` in Nginx AND protected by timing-safe `CRON_SECRET`
- [ ] Razorpay webhook verifies HMAC signature with `RAZORPAY_WEBHOOK_SECRET` and re-reads orders/refunds from Razorpay API
- [ ] Outgoing webhooks enforce SSRF public-host checks (`assertPublicHost`)
- [ ] Cross-tenant denial tests executed for Customer, Staff, Owner, Org, and Master Admin roles after cutover
- [ ] `npm audit --omit=dev` reviewed regularly in CI

## Backups & Auditability
- [ ] Daily automated backups running (`backup.sh`) with SHA-256 verification
- [ ] Off-server backup replication enabled (`BACKUP_RCLONE_REMOTE`) — same-VPS backups alone are NOT disaster recovery!
- [ ] Restore drill verified in an isolated database before production cutover
- [ ] `audit_logs` and `permission_audit_logs` reviewed for write integrity
