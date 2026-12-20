# ReviewGeniePro — Backup & Disaster Recovery Runbook

## Recovery Objectives
- **Automated Backup Frequency:** Daily at `01:15 UTC` (plus automatic pre-deploy backup inside `deploy.sh`)
- **What Is Backed Up:**
  1. `database.dump` — PostgreSQL custom compressed format (`pg_dump -Fc`)
  2. `schema.sql` — Plain SQL schema snapshot for fast diffing/inspection
  3. `storage.tar.gz` — Persistent file storage (`/var/lib/reviewgeniepro/storage`: `hr-documents`, `finance-receipts`, `design-assets`)
  4. `env.backup` & `nginx-config.tar.gz` — Service & reverse proxy configs
  5. `SHA256SUMS` — Integrity checksums for every artifact
- **Off-Server Replication (Required for True DR):**
  Configure `rclone config` (e.g., Backblaze B2, Cloudflare R2, AWS S3, or Hetzner Storage Box) and set `BACKUP_RCLONE_REMOTE=remote:reviewgeniepro-backups` in `/etc/reviewgeniepro/.env`.
  > Backups stored solely on the same VPS do **not** protect against VPS disk failure or account compromise.

## Verify a Backup (Non-Destructive Dry Run)
```bash
bash /opt/reviewgeniepro/current/infra/vps/scripts/restore.sh /var/backups/reviewgeniepro/<TIMESTAMP>
```
This validates `SHA256SUMS` and `pg_restore --list` without touching the live database.

## Full Disaster Recovery Restore
1. On a replacement Ubuntu 24.04 VPS, run `infra/vps/scripts/install-vps.sh`.
2. Restore `/etc/reviewgeniepro/.env` from your off-server password manager / encrypted backup.
3. Start Docker backing services (`docker compose -f infra/vps/docker-compose.yml --env-file /etc/reviewgeniepro/.env up -d`).
4. Pull the latest verified backup from off-server storage:
   ```bash
   rclone copy remote:reviewgeniepro-backups/<TIMESTAMP> /var/backups/reviewgeniepro/<TIMESTAMP>
   ```
5. Execute verified restore:
   ```bash
   sudo bash infra/vps/scripts/restore.sh /var/backups/reviewgeniepro/<TIMESTAMP> --confirm-restore
   ```
6. Run `sudo bash infra/vps/scripts/verify-db.sh` and check `curl -fsS http://127.0.0.1:3000/api/health`.
7. Provision SSL (`ssl-setup.sh`) and update DNS `A` records if the IP changed.

## Quarterly Restore Drill
Restore the latest backup into a **temporary isolated database** (never overwrite production!) and verify:
- Table/row counts match source
- `finance_ledger` net totals reconcile
- Private files in `storage.objects` exist on disk and match checksums
- Sign-in, business switching, loyalty redemption, and cross-tenant isolation pass
