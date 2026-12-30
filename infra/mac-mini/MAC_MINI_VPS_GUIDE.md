# ReviewGeniePro — Mac mini Production VPS Guide

Complete, production-ready runbook for hosting **ReviewGeniePro** 24/7 on an **Apple Silicon (M1 / M2 / M3 / M4) or Intel Mac mini** while keeping full parity with the Linux Hostinger KVM 4 setup.

---

## Architecture Overview on Mac mini

| Layer | Component | Port / Path | Managed By |
|---|---|---|---|
| **Edge / TLS** | **Method A:** Cloudflare Tunnel (`cloudflared`) **or** **Method B:** Caddy v2 | Outbound `443` / `80,443` | `launchd` (`in.reviewgeniepro.cloudflared` / `caddy`) |
| **Loopback Gateway** | `infra/local/local-gateway.mjs` (`/rest/v1`, `/auth/v1`, `/storage/v1`) | `127.0.0.1:8080` | `launchd` (`in.reviewgeniepro.gateway`) |
| **Web App** | TanStack Start / Nitro Node.js 22 | `127.0.0.1:3000` | `launchd` (`in.reviewgeniepro.web`) |
| **Background Worker** | BullMQ Worker & Scheduler | Redis + PG | `launchd` (`in.reviewgeniepro.worker`) |
| **Database** | PostgreSQL 16 (Alpine, multi-arch) | `127.0.0.1:5432` | Docker (`docker-compose.mac-mini.yml`) |
| **REST & Auth** | PostgREST `v12.2.3` + GoTrue `v2.167.0` | `127.0.0.1:3001`, `:9999` | Docker (`docker-compose.mac-mini.yml`) |
| **Queue & Cache** | Redis 7 (Alpine, AOF + `noeviction`) | `127.0.0.1:6379` | Docker (`docker-compose.mac-mini.yml`) |
| **Ops Automation** | Daily Backup (`01:15`) + 5-min Health Monitor | `~/reviewgeniepro/backups` | `launchd` (`backup`, `monitor`) |

> All data, logs, releases, and secrets live cleanly under `$HOME/reviewgeniepro` (customizable via `--base-dir`). Nothing touches `/etc` or `/opt` or requires disabling macOS System Integrity Protection (SIP).

---

## 1. Hardware, OS & Power Preparation

### 1.1 Prevent Sleep & Enable Auto-Restart After Power Loss
Run these settings once (or pass `--with-pmset` to `install-mac-mini.sh`):

```bash
sudo pmset -a sleep 0 disablesleep 0 disksleep 0 autorestart 1 womp 1
pmset -g
```

- `sleep 0` / `disksleep 0`: keeps the Mac mini & SSD awake 24/7.
- `autorestart 1`: powers the Mac mini back on automatically after an AC power loss.
- `womp 1`: enables Wake-on-LAN / Wake for network access.
- Also in **System Settings → Energy** (or **Displays**), disable **"Put hard disks to sleep when possible"** and turn on **"Start up automatically after a power failure"**.

### 1.2 UPS & FileVault Considerations (Critical for Unattended Reboots!)
- **UPS (Uninterruptible Power Supply):** Plug the Mac mini + fiber ONT/router into a small APC/CyberPower USB UPS and connect its USB data cable to the Mac mini so macOS can shut down cleanly before battery depletion and auto-boot cleanly when utility power returns (`autorestart 1`).
- **FileVault Disk Encryption Warning:**
  - If **FileVault is ON**, macOS stops at the pre-boot decryption screen after a power outage until someone types a password on an attached keyboard/display (or reboots intentionally via `sudo fdesetup authrestart`).
  - For a true **headless unattended VPS** in a locked/secure room or office, either **keep FileVault OFF** (and keep your `.env` secrets strictly `chmod 600` + off-server backups GPG-encrypted via `BACKUP_PASSPHRASE`), or enable **System Settings → Users & Groups → Automatically log in** *(only if physical security allows)* and promote the `launchd` plists to `/Library/LaunchDaemons/`.
- **Headless HDMI Dummy Plug (Optional):** Some Mac mini setups run slightly smoother with a \$5 HDMI dummy plug if you occasionally use Screen Sharing / VNC.

### 1.3 Static LAN IP & macOS Firewall
1. **Static LAN IP / DHCP Reservation:** In your router's DHCP settings, reserve a fixed LAN IP (e.g., `192.168.1.50`) for the Mac mini's Ethernet MAC address. Always connect via **Gigabit / 10GbE Ethernet**, not Wi-Fi.
2. **macOS Application Firewall (`socketfilterfw`):**
   ```bash
   sudo /usr/libexec/ApplicationFirewall/socketfilterfw --setglobalstate on
   sudo /usr/libexec/ApplicationFirewall/socketfilterfw --setstealthmode on
   ```
   All backing services (`5432`, `3001`, `9999`, `6379`, `8080`, `3000`) bind strictly to `127.0.0.1`, so they are never reachable from the LAN or public internet.

---

## 2. Container Runtime & Homebrew Toolchain

### 2.1 Choose Your Container Runtime (Recommended: OrbStack)
PostgreSQL 16, PostgREST, GoTrue, and Redis run inside Docker containers. Choose **one**:

- **Option 1 — OrbStack (Recommended for Apple Silicon M1–M4):**
  Fastest native macOS virtualization, minimal idle RAM/battery, seamless `127.0.0.1` port binding, and automatic start on login:
  ```bash
  brew install --cask orbstack
  open -a OrbStack
  ```
  In OrbStack Settings → **Memory**, set max memory to **8 GB+** (on a 16 GB Mac mini) or **12 GB+** (on a 24 GB+ Mac mini), and enable **Start at login**.

- **Option 2 — Colima (100% Open-Source CLI):**
  ```bash
  brew install colima docker docker-compose
  colima start --cpu 4 --memory 8 --disk 60 --vm-type vz --vz-rosetta
  brew services start colima
  ```

- **Option 3 — Docker Desktop for Mac:**
  Install Docker Desktop, open **Settings → Resources**, allocate at least **8 GB RAM** and **4 CPUs** (required because `postgresql.conf` sets `shared_buffers = 2GB` and `mem_limit: 4g`), and enable **Start Docker Desktop when you sign in**.

> **Architecture Note:** `postgres:16-alpine`, `redis:7-alpine`, `postgrest/postgrest:v12.2.3`, and `supabase/gotrue:v2.167.0` all publish native `linux/arm64` images for Apple Silicon. Leave `DOCKER_PLATFORM=` blank in `.env` for native speed; only set `DOCKER_PLATFORM=linux/amd64` if you explicitly want Rosetta 2 x86_64 emulation.

### 2.2 Homebrew CLI Dependencies
`install-mac-mini.sh` installs these automatically via Homebrew:
- `node@22` (Web app + BullMQ worker + local gateway)
- `libpq` (provides `psql`, `pg_dump`, `pg_restore`, `pg_isready` **without** starting a conflicting host Postgres server)
- `redis` (provides `redis-cli` — **do not** run `brew services start redis`, Docker owns `:6379`)
- `jq`, `rclone`, `gnupg` (health alerts, off-server backup replication, AES-256 GPG `.env` encryption)
- `cloudflared` (if `--with-cloudflared`) and/or `caddy` (if `--with-caddy`)

---

## 3. Automated Installation & Initial Deployment

Clone the repository and run `install-mac-mini.sh`:

```bash
git clone https://github.com/gujarathivenkatesh5/regepro.git ~/reviewgeniepro/repo
cd ~/reviewgeniepro/repo

# Method A (Recommended — Cloudflare Tunnel, no router port forwarding):
bash infra/mac-mini/scripts/install-mac-mini.sh \
  --domain reviewgeniepro.in \
  --with-pmset \
  --with-cloudflared

# OR Method B (Direct Public IP + Router Ports 80/443 + Caddy HTTPS):
# bash infra/mac-mini/scripts/install-mac-mini.sh \
#   --domain reviewgeniepro.in \
#   --with-pmset \
#   --with-caddy
```

Next, fill optional integrations in `~/reviewgeniepro/config/.env` (AI keys, Razorpay, SMTP, `CLOUDFLARE_TUNNEL_TOKEN`, `BACKUP_RCLONE_REMOTE`, `BACKUP_PASSPHRASE`), then bootstrap PostgreSQL and deploy:

```bash
# 1. Apply compatibility layer + all database migrations
ENV_FILE=~/reviewgeniepro/config/.env bash ~/reviewgeniepro/repo/infra/vps/scripts/migrate-db.sh

# 2. Reload PostgREST schema cache & verify RLS/roles/buckets
docker restart rgp-postgrest
ENV_FILE=~/reviewgeniepro/config/.env bash ~/reviewgeniepro/repo/infra/vps/scripts/verify-db.sh

# 3. Build, deploy atomically, and start all launchd services
bash ~/reviewgeniepro/repo/infra/mac-mini/scripts/deploy-mac-mini.sh main
```

Verify local loopback health before exposing to the public internet:

```bash
curl -fsS http://127.0.0.1:3000/api/health && echo ""
curl -fsS http://127.0.0.1:8080/auth/v1/health && echo ""
```

---

## 4. Network & SSL Setup (Choose Method A or Method B)

### Method A (Recommended): Cloudflare Tunnel (`cloudflared`)
**Zero router port forwarding. Works behind residential broadband, CG-NAT, and dynamic IPs.**

1. In **Cloudflare Zero Trust → Networks → Tunnels → Create a tunnel**:
   - Choose **Cloudflared**, name it `reviewgeniepro-mac-mini`, and copy the tunnel token.
   - Paste it into `~/reviewgeniepro/config/.env`:
     ```env
     CLOUDFLARE_TUNNEL_TOKEN=eyJhIjoi...
     ```
2. Add **Public Hostname** routes on that tunnel (order matters — specific paths above catch-all!):
   - `reviewgeniepro.in` Path: `rest/v1/*` → Service: `HTTP` `127.0.0.1:8080`
   - `reviewgeniepro.in` Path: `auth/v1/*` → Service: `HTTP` `127.0.0.1:8080`
   - `reviewgeniepro.in` Path: `storage/v1/*` → Service: `HTTP` `127.0.0.1:8080`
   - `reviewgeniepro.in` Path: *(leave empty — catch-all)* → Service: `HTTP` `127.0.0.1:3000`
   - *(Optional)* `www.reviewgeniepro.in` → redirect to `https://reviewgeniepro.in` via Cloudflare Redirect Rules.
   > **Alternative Single-Origin Option:** If you prefer one catch-all tunnel rule (`http://127.0.0.1:8888`) instead of per-path rules, install Caddy too and uncomment the `:8888` block in `~/reviewgeniepro/config/Caddyfile`.
3. **Security Hardening in Cloudflare WAF:**
   Create a Cloudflare WAF Custom Rule blocking external requests whose URI Path starts with `/api/public/jobs/` or `/lovable/email/auth/` (action: **Block**). Internal BullMQ/GoTrue calls still hit `127.0.0.1:3000` directly without passing through Cloudflare.
4. Start/restart the tunnel daemon:
   ```bash
   launchctl kickstart -k "gui/$(id -u)/in.reviewgeniepro.cloudflared"
   ```

### Method B: Direct Fiber / Static IP + Caddy Automatic HTTPS
Use this only if your ISP gives you a public IPv4 (no CG-NAT) and you forward router TCP ports **80** and **443** to your Mac mini's static LAN IP.

1. Point DNS `A` records for `@` and `www` to your public IPv4.
2. Inspect `~/reviewgeniepro/config/Caddyfile` (copied from `infra/mac-mini/Caddyfile.example`).
3. **macOS Privileged Port Note (`80` & `443`):**
   macOS blocks non-root processes from binding ports `< 1024`. Choose either:
   - **Recommended:** Promote `in.reviewgeniepro.caddy.plist` to `/Library/LaunchDaemons/` (runs as `root` so Caddy binds 80/443 natively while your Node/Gateway/Worker services stay unprivileged):
     ```bash
     sudo cp ~/Library/LaunchAgents/in.reviewgeniepro.caddy.plist /Library/LaunchDaemons/
     launchctl bootout "gui/$(id -u)/in.reviewgeniepro.caddy" 2>/dev/null || true
     sudo launchctl bootstrap system /Library/LaunchDaemons/in.reviewgeniepro.caddy.plist
     ```
   - **Or** permit unprivileged port binding (`sudo sysctl -w net.inet.ip.portrange.reservedhigh=0`).

---

## 5. Migrating from Hostinger KVM 4 VPS to Mac mini

Follow this sequence for a clean, near-zero-downtime cutover:

1. **Preserve Critical Secrets FIRST:**
   Copy `AI_KEYS_SECRET` (required to decrypt saved business AI keys, OAuth grants, and webhooks!) and optionally `JWT_SECRET`, Razorpay, SMTP, and Wallet credentials from `/etc/reviewgeniepro/.env` on Hostinger KVM 4.
   When running `install-mac-mini.sh`, pass:
   ```bash
   bash infra/mac-mini/scripts/install-mac-mini.sh --domain reviewgeniepro.in --with-pmset --with-cloudflared --ai-keys-secret 'YOUR_OLD_AI_KEYS_SECRET'
   ```
   *(If you keep your old `JWT_SECRET`, also copy `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` from KVM 4 so existing sessions/API keys match, or regenerate fresh keys with `generate-keys.sh` and preserve only `AI_KEYS_SECRET`.)*

2. **Lower DNS TTL** on `reviewgeniepro.in` to `300` seconds (or `60`s on Cloudflare) 1 hour before cutover.

3. **Create a Fresh Verified Backup on Hostinger KVM 4:**
   ```bash
   # On Hostinger KVM 4:
   sudo bash /opt/reviewgeniepro/current/infra/vps/scripts/backup.sh
   ls -lt /var/backups/reviewgeniepro
   ```

4. **Transfer the Backup & Media to Your Mac mini:**
   ```bash
   # Run on Mac mini (replace <BACKUP_TS> and <KVM4_IP>):
   scp -r root@<KVM4_IP>:/var/backups/reviewgeniepro/<BACKUP_TS> ~/reviewgeniepro/backups/migration-kvm4
   # Also sync media uploads if stored outside STORAGE_ROOT:
   rsync -az root@<KVM4_IP>:/var/www/reviewgeniepro-data/uploads/ ~/reviewgeniepro/data/storage/uploads/
   ```

5. **Dry-Run Verify & Restore on Mac mini:**
   ```bash
   # Dry-run verifies SHA256SUMS + pg_restore archive readability first:
   ENV_FILE=~/reviewgeniepro/config/.env bash ~/reviewgeniepro/repo/infra/vps/scripts/restore.sh \
     ~/reviewgeniepro/backups/migration-kvm4

   # Confirm restore (stops app launchd jobs, restores DB + storage, restarts jobs):
   ENV_FILE=~/reviewgeniepro/config/.env bash ~/reviewgeniepro/repo/infra/vps/scripts/restore.sh \
     ~/reviewgeniepro/backups/migration-kvm4 --confirm-restore

   # Re-run migrations, reload PostgREST cache, and verify schema integrity:
   ENV_FILE=~/reviewgeniepro/config/.env bash ~/reviewgeniepro/repo/infra/vps/scripts/migrate-db.sh
   docker restart rgp-postgrest
   ENV_FILE=~/reviewgeniepro/config/.env bash ~/reviewgeniepro/repo/infra/vps/scripts/verify-db.sh
   ```

6. **Smoke Test Before Switchover:**
   ```bash
   curl -fsS http://127.0.0.1:3000/api/health
   curl -fsS http://127.0.0.1:8080/auth/v1/health
   bash ~/reviewgeniepro/repo/infra/mac-mini/scripts/monitor-mac-mini.sh
   ```
   Test a login & review page locally, then switch your Cloudflare Tunnel / DNS `A` record to the Mac mini. Keep the KVM 4 server stopped (do not delete it for 48–72 hours) as an instant fallback.

---

## 6. Daily Maintenance, Monitoring & Rollback Cheat-Sheet

### Service Management (`launchctl`)
```bash
# List all ReviewGeniePro services & PIDs
launchctl list | grep in.reviewgeniepro

# Restart web or worker after editing ~/reviewgeniepro/config/.env
launchctl kickstart -k "gui/$(id -u)/in.reviewgeniepro.web"
launchctl kickstart -k "gui/$(id -u)/in.reviewgeniepro.worker"
launchctl kickstart -k "gui/$(id -u)/in.reviewgeniepro.gateway"

# Inspect detailed status of a service
launchctl print "gui/$(id -u)/in.reviewgeniepro.web"
```
*(If promoted to `/Library/LaunchDaemons`, replace `gui/$(id -u)` with `system` and prefix with `sudo`.)*

### Logs
```bash
tail -f ~/reviewgeniepro/logs/web.out.log ~/reviewgeniepro/logs/web.err.log
tail -f ~/reviewgeniepro/logs/worker.out.log ~/reviewgeniepro/logs/worker.err.log
tail -f ~/reviewgeniepro/logs/gateway.err.log
tail -f ~/reviewgeniepro/logs/monitor.log
tail -f ~/reviewgeniepro/logs/backup.log
```

### Deploy Updates & Health Checks
```bash
# Zero-downtime atomic deploy (auto-backs up, migrates, builds, swaps symlink, rolls back on failure)
bash ~/reviewgeniepro/repo/infra/mac-mini/scripts/deploy-mac-mini.sh main

# Manual health check
bash ~/reviewgeniepro/current/infra/mac-mini/scripts/monitor-mac-mini.sh

# Manual on-demand backup
ENV_FILE=~/reviewgeniepro/config/.env bash ~/reviewgeniepro/current/infra/vps/scripts/backup.sh
```

### Manual Rollback to Previous Release
`deploy-mac-mini.sh` keeps the last **5** built releases under `~/reviewgeniepro/releases/`. To roll back manually:
```bash
ls -1dt ~/reviewgeniepro/releases/*
ln -sfn ~/reviewgeniepro/releases/<PREVIOUS_TIMESTAMP> ~/reviewgeniepro/current
launchctl kickstart -k "gui/$(id -u)/in.reviewgeniepro.gateway"
launchctl kickstart -k "gui/$(id -u)/in.reviewgeniepro.web"
launchctl kickstart -k "gui/$(id -u)/in.reviewgeniepro.worker"
curl -fsS http://127.0.0.1:3000/api/health
```

### Docker Backing Stack Commands
```bash
# Check container health
docker compose -f ~/reviewgeniepro/repo/infra/mac-mini/docker-compose.mac-mini.yml \
  --env-file ~/reviewgeniepro/config/.env ps

# View Postgres / GoTrue / PostgREST logs
docker logs -f --tail 100 rgp-postgres
docker logs -f --tail 100 rgp-gotrue
docker logs -f --tail 100 rgp-postgrest
```
