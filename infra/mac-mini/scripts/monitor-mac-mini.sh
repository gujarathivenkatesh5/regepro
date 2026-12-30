#!/usr/bin/env bash
# =============================================================================
# Health Monitor & Self-Healer for ReviewGeniePro on Mac mini (launchd)
# Checks: PostgreSQL (pg_isready + active connections), Redis, PostgREST (:3001),
# GoTrue (:9999), Gateway (:8080), Web App (:3000/api/health), Worker launchd PID,
# optional Cloudflared/Caddy daemons, and macOS disk/memory headroom.
# Auto-restarts unhealthy launchd services and sends optional webhook alerts.
#
# Scheduled every 5 minutes by in.reviewgeniepro.monitor.plist.
# =============================================================================
set -euo pipefail

for bin_dir in \
  "/usr/local/opt/libpq/bin" \
  "/usr/local/opt/node@22/bin" \
  "/usr/local/sbin" \
  "/usr/local/bin" \
  "/opt/homebrew/opt/libpq/bin" \
  "/opt/homebrew/opt/node@22/bin" \
  "/opt/homebrew/sbin" \
  "/opt/homebrew/bin"; do
  if [[ -d "${bin_dir}" ]] && [[ ":${PATH}:" != *":${bin_dir}:"* ]]; then
    PATH="${bin_dir}:${PATH}"
  fi
done
export PATH

BASE_DIR="${BASE_DIR:-${HOME}/reviewgeniepro}"
BASE_DIR="${BASE_DIR%/}"
ENV_FILE="${ENV_FILE:-${BASE_DIR}/config/.env}"

if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

ALERTS=()

launchd_target_and_dir() {
  if [[ "${EUID}" -eq 0 && -f "/Library/LaunchDaemons/in.reviewgeniepro.web.plist" ]]; then
    echo "system:/Library/LaunchDaemons"
  else
    echo "gui/$(id -u):${HOME}/Library/LaunchAgents"
  fi
}

launchd_pid() {
  local label="$1"
  launchctl list 2>/dev/null | awk -v lbl="${label}" '$3 == lbl {print $1}' | head -n 1
}

heal_launchd_job() {
  local label="$1"
  local meta domain_target plist_dir plist_path
  meta="$(launchd_target_and_dir)"
  domain_target="${meta%%:*}"
  plist_dir="${meta#*:}"
  plist_path="${plist_dir}/${label}.plist"

  [[ -f "${plist_path}" ]] || return 1
  if launchctl print "${domain_target}/${label}" >/dev/null 2>&1; then
    launchctl kickstart -k "${domain_target}/${label}" >/dev/null 2>&1 || return 1
  else
    launchctl bootstrap "${domain_target}" "${plist_path}" >/dev/null 2>&1 || return 1
  fi
  return 0
}

# 1. PostgreSQL readiness & connection saturation
PG_READY=false
if command -v pg_isready >/dev/null 2>&1; then
  pg_isready -h 127.0.0.1 -p 5432 -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-reviewgeniepro}" >/dev/null 2>&1 && PG_READY=true
elif command -v docker >/dev/null 2>&1; then
  docker exec rgp-postgres pg_isready -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-reviewgeniepro}" >/dev/null 2>&1 && PG_READY=true
fi

if [[ "${PG_READY}" != "true" ]]; then
  ALERTS+=("PostgreSQL pg_isready failed on 127.0.0.1:5432")
elif [[ -n "${DATABASE_URL:-}" ]] && command -v psql >/dev/null 2>&1; then
  CONNS="$(psql "${DATABASE_URL}" -tAc "SELECT count(*) FROM pg_stat_activity;" 2>/dev/null || echo "ERR")"
  if [[ "${CONNS}" == "ERR" ]]; then
    ALERTS+=("PostgreSQL connection check failed")
  elif [[ "${CONNS}" -ge 65 ]]; then
    ALERTS+=("PostgreSQL connections high: ${CONNS}/80")
  fi
fi

# 2. Redis ping
REDIS_OK=false
if [[ -n "${REDIS_PASSWORD:-}" ]]; then
  if command -v redis-cli >/dev/null 2>&1; then
    REDISCLI_AUTH="${REDIS_PASSWORD}" redis-cli -h 127.0.0.1 -p 6379 ping 2>/dev/null | grep -q PONG && REDIS_OK=true
  elif command -v docker >/dev/null 2>&1; then
    docker exec -e REDISCLI_AUTH="${REDIS_PASSWORD}" rgp-redis redis-cli ping 2>/dev/null | grep -q PONG && REDIS_OK=true
  fi
  if [[ "${REDIS_OK}" != "true" ]]; then
    ALERTS+=("Redis PING failed on 127.0.0.1:6379")
  fi
fi

# 3. PostgREST (:3001) & GoTrue (:9999)
if ! curl -fsS --max-time 5 "http://127.0.0.1:3001/" >/dev/null 2>&1; then
  ALERTS+=("PostgREST health check failed on 127.0.0.1:3001")
fi
if ! curl -fsS --max-time 5 "http://127.0.0.1:9999/health" >/dev/null 2>&1; then
  ALERTS+=("GoTrue health check failed on 127.0.0.1:9999")
fi

# 4. Internal Loopback Gateway (:8080) with auto-restart
GW_URL="http://127.0.0.1:${LOCAL_GATEWAY_PORT:-8080}/auth/v1/health"
if ! curl -fsS --max-time 5 "${GW_URL}" >/dev/null 2>&1; then
  if heal_launchd_job "in.reviewgeniepro.gateway"; then
    sleep 2
    if curl -fsS --max-time 5 "${GW_URL}" >/dev/null 2>&1; then
      ALERTS+=("Gateway :${LOCAL_GATEWAY_PORT:-8080} failed (auto-restarted and recovered)")
    else
      ALERTS+=("Gateway :${LOCAL_GATEWAY_PORT:-8080} failed (auto-restart attempted, still down)")
    fi
  else
    ALERTS+=("Gateway :${LOCAL_GATEWAY_PORT:-8080} failed")
  fi
fi

# 5. Web App (:3000/api/health) with auto-restart
WEB_URL="http://127.0.0.1:${PORT:-3000}/api/health"
if ! curl -fsS --max-time 5 "${WEB_URL}" >/dev/null 2>&1; then
  if heal_launchd_job "in.reviewgeniepro.web"; then
    sleep 4
    if curl -fsS --max-time 5 "${WEB_URL}" >/dev/null 2>&1; then
      ALERTS+=("Web /api/health failed (auto-restarted and recovered)")
    else
      ALERTS+=("Web /api/health failed (auto-restart attempted, still down)")
    fi
  else
    ALERTS+=("Web /api/health failed")
  fi
fi

# 6. BullMQ Worker launchd job check (must have numeric PID)
WORKER_PID="$(launchd_pid "in.reviewgeniepro.worker" || true)"
if [[ ! "${WORKER_PID}" =~ ^[0-9]+$ ]]; then
  if heal_launchd_job "in.reviewgeniepro.worker"; then
    sleep 2
    WORKER_PID="$(launchd_pid "in.reviewgeniepro.worker" || true)"
    if [[ "${WORKER_PID}" =~ ^[0-9]+$ ]]; then
      ALERTS+=("Worker in.reviewgeniepro.worker was down (auto-restarted PID=${WORKER_PID})")
    else
      ALERTS+=("Worker in.reviewgeniepro.worker is NOT running (auto-restart failed)")
    fi
  else
    ALERTS+=("Worker in.reviewgeniepro.worker is NOT loaded/running")
  fi
fi

# 7. Optional installed edge daemons (cloudflared / caddy)
for edge_label in in.reviewgeniepro.cloudflared in.reviewgeniepro.caddy; do
  meta="$(launchd_target_and_dir)"
  plist_dir="${meta#*:}"
  if [[ -f "${plist_dir}/${edge_label}.plist" ]]; then
    edge_pid="$(launchd_pid "${edge_label}" || true)"
    if [[ ! "${edge_pid}" =~ ^[0-9]+$ ]]; then
      if heal_launchd_job "${edge_label}"; then
        ALERTS+=("${edge_label} was down (auto-restarted)")
      else
        ALERTS+=("${edge_label} is NOT running")
      fi
    fi
  fi
done

# 8. Disk usage headroom (check actual data volume holding BASE_DIR, fallback /)
DISK_TARGET="${BASE_DIR}"
[[ -d "${DISK_TARGET}" ]] || DISK_TARGET="/"
DISK_PCT="$(df -P "${DISK_TARGET}" | awk 'NR==2 {gsub("%",""); print $5}')"
if [[ "${DISK_PCT}" -ge 85 ]]; then
  ALERTS+=("Disk usage is high on ${DISK_TARGET}: ${DISK_PCT}%")
fi

# 9. macOS memory pressure check (non-fatal informational metric)
MEM_FREE_PCT="n/a"
if command -v memory_pressure >/dev/null 2>&1; then
  MEM_FREE_PCT="$(memory_pressure -Q 2>/dev/null | awk -F': ' '/System-wide memory free percentage/ {gsub("%",""); print $2}' | tr -d '[:space:]' || echo "n/a")"
  if [[ "${MEM_FREE_PCT}" =~ ^[0-9]+$ && "${MEM_FREE_PCT}" -le 10 ]]; then
    ALERTS+=("macOS memory free percentage critically low: ${MEM_FREE_PCT}%")
  fi
fi

if [[ "${#ALERTS[@]}" -gt 0 ]]; then
  MSG="[ReviewGeniePro Mac mini Monitor] $(date -u +%Y-%m-%dT%H:%M:%SZ): ${ALERTS[*]}"
  echo "${MSG}" >&2
  if [[ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]] && command -v jq >/dev/null 2>&1; then
    PAYLOAD="$(jq -n --arg text "${MSG}" '{text: $text}')"
    curl -fsS -X POST -H "Content-Type: application/json" \
      -d "${PAYLOAD}" \
      "${BACKUP_ALERT_WEBHOOK_URL}" >/dev/null 2>&1 || true
  fi
  exit 1
fi

echo "[monitor-mac] OK (disk=${DISK_PCT}%, mem_free=${MEM_FREE_PCT}%, db_conns=${CONNS:-n/a}, worker_pid=${WORKER_PID})"
