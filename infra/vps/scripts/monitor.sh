#!/usr/bin/env bash
# =============================================================================
# Lightweight Hostinger KVM 4 Health & Resource Monitor for ReviewGeniePro.
# Schedule via cron: */5 * * * * /opt/reviewgeniepro/current/infra/vps/scripts/monitor.sh
# =============================================================================
set -euo pipefail

ENV_FILE="${ENV_FILE:-/etc/reviewgeniepro/.env}"
if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

ALERTS=()

# 1. HTTP health check
if ! curl -fsS --max-time 5 "http://127.0.0.1:3000/api/health" >/dev/null 2>&1; then
  ALERTS+=("Web app /api/health check failed")
fi

# 2. Systemd services
for svc in reviewgeniepro-web reviewgeniepro-worker nginx docker; do
  if ! systemctl is-active --quiet "${svc}"; then
    ALERTS+=("Service ${svc} is NOT active")
  fi
done

# 3. Disk usage threshold (85%)
DISK_PCT="$(df / | awk 'NR==2 {gsub("%",""); print $5}')"
if [[ "${DISK_PCT}" -ge 85 ]]; then
  ALERTS+=("Root disk usage is high: ${DISK_PCT}%")
fi

# 4. RAM usage threshold (90%)
RAM_PCT="$(free | awk '/Mem:/ {printf("%d", ($3/$2)*100)}')"
if [[ "${RAM_PCT}" -ge 90 ]]; then
  ALERTS+=("Memory usage is high: ${RAM_PCT}%")
fi

# 5. PostgreSQL active connections
if [[ -n "${DATABASE_URL:-}" ]]; then
  CONNS="$(psql "${DATABASE_URL}" -tAc "SELECT count(*) FROM pg_stat_activity;" 2>/dev/null || echo "ERR")"
  if [[ "${CONNS}" == "ERR" ]]; then
    ALERTS+=("PostgreSQL connection check failed")
  elif [[ "${CONNS}" -ge 65 ]]; then
    ALERTS+=("PostgreSQL connections high: ${CONNS}/80")
  fi
fi

# 6. Redis ping
if [[ -n "${REDIS_PASSWORD:-}" ]]; then
  if ! REDISCLI_AUTH="${REDIS_PASSWORD}" redis-cli -h 127.0.0.1 ping 2>/dev/null | grep -q PONG; then
    ALERTS+=("Redis PING failed")
  fi
fi

if [[ "${#ALERTS[@]}" -gt 0 ]]; then
  MSG="[ReviewGeniePro Monitor] $(date -u +%Y-%m-%dT%H:%M:%SZ): ${ALERTS[*]}"
  echo "${MSG}" >&2
  if [[ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]] && command -v jq >/dev/null 2>&1; then
    PAYLOAD="$(jq -n --arg text "${MSG}" '{text: $text}')"
    curl -fsS -X POST -H "Content-Type: application/json" \
      -d "${PAYLOAD}" \
      "${BACKUP_ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
  exit 1
fi

echo "[monitor] OK (disk=${DISK_PCT}%, ram=${RAM_PCT}%, db_conns=${CONNS:-n/a})"
