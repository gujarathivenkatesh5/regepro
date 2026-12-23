# ReviewGeniePro — Complete Hostinger KVM 4 VPS Guide

Simple, step-by-step guide to deploy **ReviewGeniePro** on your **Hostinger KVM 4 VPS** (Ubuntu 24.04 LTS) with **no Supabase Cloud account required** — everything runs on your own server.

- **Domain 1 (Main Website — Active):** `reviewgeniepro.in` & `www.reviewgeniepro.in`
- **Domain 2 (Optional Future Secondary Domain):** `reviewgeniepro.app` & `www.reviewgeniepro.app` *(not linked yet — skip until DNS points to the VPS)*
- **Repository:** `https://github.com/gujarathivenkatesh5/regepro.git`

---

## 1. Hostinger VPS Setup (First Time)

1. Open **Hostinger hPanel** → **VPS**.
2. Choose **OS:** `Ubuntu 24.04 64bit` (plain OS — no Docker template or control panel needed).
3. Copy your **VPS IPv4 address** (example: `147.93.xxx.xxx`) and note your `root` password or SSH key.

---

## 2. Point Your Domain to Your VPS

Do this for `reviewgeniepro.in` (and optionally later for `reviewgeniepro.app` once you want to link it) in **Hostinger hPanel → Domains → Manage → DNS / Nameservers**:

1. **Remove** the old Lovable `A` record(s) for `@` and `www` (or old Lovable `CNAME` for `www`).
   - **Keep** all email records (`MX`, `TXT` SPF/DKIM/DMARC, verification `TXT`).
2. **Add** these records (replace `YOUR_VPS_IP` with your VPS IPv4):

| Type | Name | Points to | TTL |
|---|---|---|---|
| `A` | `@` | `YOUR_VPS_IP` | `300` |
| `A` | `www` | `YOUR_VPS_IP` | `300` |

3. Wait 5–30 minutes, then confirm all 4 return your VPS IP:

```bash
dig +short reviewgeniepro.in www.reviewgeniepro.in
# Optional later, after linking reviewgeniepro.app:
# dig +short reviewgeniepro.app www.reviewgeniepro.app
```

> Full DNS cutover details: `infra/vps/HOSTINGER_DOMAIN_CUTOVER.md`.

---

## 3. Connect to Your VPS via SSH

From your Mac/Windows terminal (or Hostinger's browser terminal):

```bash
ssh root@YOUR_VPS_IP
```

---

## 4. Run 1-Click Deployment (Fresh Server)

Paste this **single command** on the VPS:

```bash
git clone https://github.com/gujarathivenkatesh5/regepro.git && cd regepro && sudo bash infra/vps/scripts/one-click-deploy.sh --domain reviewgeniepro.in --email admin@reviewgeniepro.in
# Optional later once reviewgeniepro.app DNS is linked:
# --secondary-domain reviewgeniepro.app
```

What this automatically does for you:
1. Installs Node.js 22, Docker, Nginx, Certbot (SSL), UFW firewall, Fail2ban, swap, logrotate, and systemd services.
2. Generates every self-hosted secret in `/etc/reviewgeniepro/.env` (Postgres, Redis, JWT, PostgREST, GoTrue, Cron, Encryption).
3. Starts PostgreSQL 16, Redis 7, GoTrue (Auth), and PostgREST.
4. Applies all database migrations, including the **Universal URL Redirect Manager**, and auto-verifies `reviewgeniepro.in` (+ `www`).
5. Issues free Let's Encrypt **HTTPS SSL** certificates with automatic renewal for `reviewgeniepro.in` (and optionally `--secondary-domain` if provided).
6. Builds and starts the web app (`:3000`) and BullMQ background worker with health checks and automatic rollback.
7. Installs daily backup (`1:15 AM UTC`) and 5-minute health monitor cron jobs.

> If DNS isn't ready yet, add `--skip-ssl` now and run SSL later:
> ```bash
> sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/ssl-setup.sh admin@reviewgeniepro.in reviewgeniepro.in
> # Optional future secondary domain (only after DNS points to this VPS):
> # sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/ssl-setup.sh admin@reviewgeniepro.in reviewgeniepro.app
> ```

---

## 5. Create Your First Master Admin (Optional)

You can pass it straight to `one-click-deploy.sh`:

```bash
--admin-email admin@reviewgeniepro.in --admin-password 'StrongPassword123!'
```

*(If you omit `--admin-password`, the script generates one and prints it once in the terminal — save it immediately.)*

---

## 6. Restore Your Existing Database Backup (Optional)

If you are migrating your existing backup (e.g. `rudraads_261221.backup`):

1. Upload the backup from your Mac to the VPS:
   ```bash
   scp /path/to/rudraads_261221.backup root@YOUR_VPS_IP:/tmp/restore.backup
   ```
2. On the VPS, run:
   ```bash
   sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/restore.sh /tmp/restore.backup
   sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/migrate-db.sh
   sudo systemctl restart reviewgeniepro-web reviewgeniepro-worker
   ```
3. Delete the temporary file when verified: `rm -f /tmp/restore.backup`.

> Important: If your backup contains encrypted AI keys/API credentials, preserve the exact same `AI_KEYS_SECRET` with `--ai-keys-secret <old-value>` or in `/etc/reviewgeniepro/.env`.

---

## 7. Verify Everything Is Live

Open in your browser:
- `https://reviewgeniepro.in/api/health` → `{"status":"ok",...}`
- `https://reviewgeniepro.in` → Main Website (HTTPS padlock)
- `https://reviewgeniepro.in/admin` → Check **URL Redirects → Authorized domains** (`reviewgeniepro.in` & `www.reviewgeniepro.in` **Verified**)
- *(Optional future: once `reviewgeniepro.app` DNS is linked, provision SSL and verify `https://reviewgeniepro.app/api/health`.)*

Once verified, remove the custom domains inside **Lovable → Project Settings → Domains**.

---

## 8. Configure Optional Integrations Later

Edit `/etc/reviewgeniepro/.env`:

```bash
sudo nano /etc/reviewgeniepro/.env
```

Optional keys you can add anytime:
- **AI Fallback Keys:** `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`
- **Payments (Razorpay):** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- **Email (SMTP):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- **Apple Wallet & Google Wallet:** see **Master Admin → Apple & Google Wallet** for exact keys
- **Google Business Profile API:** add inside **API & Integrations Center → API credentials**
- **Off-server backups:** `BACKUP_RCLONE_REMOTE`, `BACKUP_PASSPHRASE`

Restart after any `.env` edit:

```bash
sudo systemctl restart reviewgeniepro-web reviewgeniepro-worker
```

---

## 9. Daily Operations & Troubleshooting

| Task | Command |
|---|---|
| Deploy latest GitHub update | `sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/deploy.sh main` |
| Check service status | `sudo systemctl status reviewgeniepro-web reviewgeniepro-worker nginx` |
| Live web logs | `sudo journalctl -u reviewgeniepro-web -f` |
| Live worker logs | `sudo journalctl -u reviewgeniepro-worker -f` |
| Check Docker containers | `sudo docker ps` |
| Run DB migrations only | `sudo ENV_FILE=/etc/reviewgeniepro/.env bash /opt/reviewgeniepro/repo/infra/vps/scripts/migrate-db.sh` |
| Run manual backup | `sudo bash /opt/reviewgeniepro/current/infra/vps/scripts/backup.sh` |
| Check SSL auto-renewal | `sudo certbot renew --dry-run` |

### Quick Fixes
- **502 Bad Gateway:** Wait 10s and run `sudo systemctl restart reviewgeniepro-web && sudo journalctl -u reviewgeniepro-web -n 40`.
- **SSL failed:** Make sure all 4 DNS `A` records match `YOUR_VPS_IP` (`dig +short ...`) and ports `80`/`443` are open in Hostinger's VPS firewall.
- **Database changes missing:** Re-run `migrate-db.sh` above and restart `rgp-postgrest`.
