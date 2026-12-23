# ReviewGeniePro — Hostinger KVM 4 VPS Deployment Runbook

Target domain: **`https://reviewgeniepro.in`** *(optional future secondary domain: `reviewgeniepro.app` — not linked yet)*  
Target server: **Hostinger KVM 4 VPS** (Ubuntu 24.04 LTS, 4 vCPU, 16 GB RAM, NVMe)

## Architecture

```text
Internet (HTTPS 443)
   │
   ▼
Nginx + Let's Encrypt SSL (reviewgeniepro.in)
   ├── /rest/v1/*      ──► PostgREST (127.0.0.1:3001) ──► PostgreSQL 16 (127.0.0.1:5432)
   ├── /auth/v1/*      ──► GoTrue    (127.0.0.1:9999) ──► PostgreSQL 16 (auth schema)
   ├── /storage/v1/*   ──► Node.js Storage Handler    ──► PostgreSQL RLS + /var/lib/reviewgeniepro/storage
   └── /*              ──► TanStack Start Node Server (127.0.0.1:3000)
                                 ├── Redis 7 (127.0.0.1:6379, maxmemory 512mb, noeviction)
                                 ├── BullMQ Worker (systemd: reviewgeniepro-worker)
                                 └── External APIs (OpenAI/Gemini/Anthropic, Razorpay, Google, Wallets, SMTP)
```

PostgreSQL (5432), PostgREST (3001), GoTrue (9999), Redis (6379), and the Node server (3000) are bound strictly to `127.0.0.1` and blocked by UFW.

## Resource Allocation (Safe for Hostinger KVM 4)

| Service | Memory Limit | CPU / Pool Bound |
|---|---:|---|
| PostgreSQL 16 | 4 GB (`shared_buffers = 2GB`) | 2.0 vCPU, `max_connections = 80` |
| TanStack Start Web (`rgp-web`) | 2.5 GB (`--max-old-space-size=2048`) | 2.0 vCPU, `PG_POOL_MAX = 10` |
| BullMQ Worker (`rgp-worker`) | 1.25 GB (`--max-old-space-size=1024`) | 1.0 vCPU, bounded concurrency (1–3) |
| Redis 7 | 768 MB (`maxmemory 512mb`, `noeviction`) | 0.5 vCPU, AOF enabled |
| PostgREST | 512 MB (`PGRST_DB_POOL = 16`) | 0.75 vCPU |
| GoTrue Auth | 512 MB | 0.5 vCPU |
| OS + Nginx + Certbot + Page Cache | ~6+ GB headroom | Shared + 2 GB swap buffer |

## 1-Click Deployment (Recommended on Fresh Hostinger KVM 4 VPS)

After pushing this repository (including `package-lock.json`) to GitHub and pointing DNS `A` records for `reviewgeniepro.in` and `www.reviewgeniepro.in` to your VPS IP:

```bash
sudo git clone https://github.com/gujarathivenkatesh5/regepro.git /opt/reviewgeniepro/repo
sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/one-click-deploy.sh \
  --domain reviewgeniepro.in \
  --email admin@reviewgeniepro.in \
  --admin-email you@reviewgeniepro.in
```

> Optional later: pass `--secondary-domain reviewgeniepro.app` once its DNS points to this VPS. Add `--skip-ssl` if DNS isn't propagated yet, or `--ai-keys-secret "<original>"` if migrating existing encrypted AI/OAuth credentials.

---

## Step-by-Step Deployment (Manual Alternative)

### 0. Prerequisites & Backup Gate
- **CRITICAL:** Before touching existing production data, export a full backup from Lovable (`More → Database → Manage → Settings → Export data`) and store it safely off-server.
- Copy your existing `AI_KEYS_SECRET` if you want to preserve encrypted BYOK AI provider keys, OAuth grants, and webhook secrets.
- Point DNS `A` records for `reviewgeniepro.in` and `www.reviewgeniepro.in` to the VPS public IPv4 address.

### 1. Clone Repository & Run Base Installer
```bash
sudo mkdir -p /opt/reviewgeniepro/repo
sudo git clone https://github.com/gujarathivenkatesh5/regepro.git /opt/reviewgeniepro/repo
cd /opt/reviewgeniepro/repo
sudo bash infra/vps/scripts/install-vps.sh
```

### 2. Generate Secrets & Configure `/etc/reviewgeniepro/.env`
```bash
sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/generate-keys.sh | sudo tee /etc/reviewgeniepro/.env.generated >/dev/null
sudo chmod 600 /etc/reviewgeniepro/.env.generated
```
Merge generated values into `/etc/reviewgeniepro/.env` (keeping `chmod 640 root:rgp`), then fill in:
- `OPENAI_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` (at least one built-in AI fallback key, or rely solely on admin BYOK keys)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOTRUE_EXTERNAL_GOOGLE_ENABLED=true` (optional for Google sign-in)
- Apple/Google Wallet secrets (if enabled)
- `BACKUP_RCLONE_REMOTE` (strongly recommended for off-server DR!)
- **If migrating existing encrypted keys:** replace the generated `AI_KEYS_SECRET` with the original value.

### 3. Start PostgreSQL 16, PostgREST, GoTrue & Redis 7
```bash
cd /opt/reviewgeniepro/repo
sudo docker compose -f infra/vps/docker-compose.yml --env-file /etc/reviewgeniepro/.env up -d postgres redis
# Create the auth schema so GoTrue can run its internal migrations cleanly
sudo docker exec rgp-postgres psql -U postgres -d reviewgeniepro -c "CREATE SCHEMA IF NOT EXISTS auth;"
sudo docker compose -f infra/vps/docker-compose.yml --env-file /etc/reviewgeniepro/.env up -d gotrue postgrest
sudo docker compose -f infra/vps/docker-compose.yml ps
```
> Wait until `rgp-gotrue` reports `healthy` before running step 4 — GoTrue owns and initializes `auth.users` cleanly before migrations attach triggers.

### 4. Bootstrap Compatibility Layer & Apply All 248 Migrations
```bash
sudo bash infra/vps/scripts/migrate-db.sh --dry-run
sudo bash infra/vps/scripts/migrate-db.sh
sudo bash infra/vps/scripts/verify-db.sh
```
Confirm:
- `public_tables` matches expected count (~307–312)
- `public_views` = 2
- `storage_buckets` = 3 (all `public = false`)
- All required roles exist (`anon`, `authenticated`, `service_role`, `authenticator`)

### 5. Import Production Data (If Migrating from Lovable Cloud)
1. Import `auth.users` preserving exact UUIDs and emails/encrypted passwords (or invite/reset users if password hashes are unavailable).
2. Import `public` schema data in FK-safe order (or use `pg_restore --data-only --disable-triggers` as superuser during a maintenance window, then re-verify sequences and triggers).
3. Copy any private files from `hr-documents`, `finance-receipts`, and `design-assets` into `/var/lib/reviewgeniepro/storage/<bucket>/<path>` and ensure matching `storage.objects` rows exist.
4. Run `sudo bash infra/vps/scripts/verify-db.sh` and reconcile row counts and `finance_ledger` totals against the source export!

### 6. Provision Let's Encrypt SSL & Nginx
```bash
sudo bash infra/vps/scripts/ssl-setup.sh admin@reviewgeniepro.in reviewgeniepro.in
```

### 7. Build & Launch App + BullMQ Worker
```bash
sudo bash infra/vps/scripts/deploy.sh main
sudo systemctl enable reviewgeniepro-web reviewgeniepro-worker
sudo systemctl status reviewgeniepro-web reviewgeniepro-worker
```
*(Alternative: if you prefer PM2 over systemd, use `pm2 start infra/vps/ecosystem.config.cjs && pm2 save`.)*

### 8. Configure Automated Backups & Monitoring Cron
```bash
sudo crontab -e
```
Add:
```cron
15 1 * * * /opt/reviewgeniepro/current/infra/vps/scripts/backup.sh >> /var/log/reviewgeniepro/backup.log 2>&1
*/5 * * * * /opt/reviewgeniepro/current/infra/vps/scripts/monitor.sh >> /var/log/reviewgeniepro/monitor.log 2>&1
```

### 9. Configure GitHub Actions Auto-Deployment
In GitHub → **Settings → Secrets and variables → Actions**, add:
- `VPS_HOST` — VPS IPv4 or SSH hostname
- `VPS_USER` — deploy SSH user
- `VPS_PORT` — SSH port (default `22`)
- `VPS_SSH_KEY` — dedicated ED25519 private key authorized on the VPS

### 10. Update External Webhook & OAuth Callbacks
- **Razorpay Dashboard:** point webhook URL to `https://reviewgeniepro.in/api/public/razorpay-webhook`
- **Google Cloud Console (Sign-in OAuth):** add redirect URI `https://reviewgeniepro.in/auth/v1/callback`
- **Google Business Profile / Social OAuth apps:** add `https://reviewgeniepro.in/api/public/oauth/<provider>/return`
- **Apple Wallet / PassKit:** verify pass webServiceURL points to `https://reviewgeniepro.in/api/public/passkit`

## Verification Matrix (Honest Status)

| Item | Status |
|---|---|
| Repository cloned & full audit completed | Completed locally |
| Lovable runtime dependencies replaced (AI, Razorpay, OAuth, Email, Cron, Node Vite config) | Completed locally |
| Persistent RLS-enforced `/storage/v1/*` adapter implemented | Completed locally |
| BullMQ worker & 8 scheduled UTC jobs implemented | Completed locally |
| `/api/health` endpoint implemented | Completed locally |
| Docker Compose, Nginx, systemd, PM2, logrotate, backup/restore/deploy/SSL/monitor scripts | Generated & syntax-checked |
| Live Hostinger VPS provisioning, DNS cutover, SSL issuance, DB data import, physical Wallet/device tests | **Requires execution on your Hostinger VPS** (cannot be executed from local workspace) |

## Rollback Procedure
If any issue occurs after cutover:
1. Run `ln -sfn /opt/reviewgeniepro/releases/<PREVIOUS_TIMESTAMP> /opt/reviewgeniepro/current && sudo systemctl restart reviewgeniepro-web reviewgeniepro-worker`.
2. For database recovery, follow `docs/vps-migration/DISASTER_RECOVERY.md`.
3. Keep DNS TTL low (300s) during cutover so DNS can point back immediately if needed.
