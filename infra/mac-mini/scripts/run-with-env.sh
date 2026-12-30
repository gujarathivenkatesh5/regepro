#!/usr/bin/env bash
# =============================================================================
# Strict POSIX/Bash environment loader for macOS launchd services.
# macOS launchd does not natively parse .env files like systemd EnvironmentFile=.
# This wrapper loads ENV_FILE, optionally cds into APP_WORKDIR, ensures Homebrew
# tools are on PATH, and execs the target binary so launchd retains the exact PID
# and forwards SIGTERM/SIGINT directly to the process.
#
# Usage:
#   run-with-env.sh [--env-file PATH] [--workdir PATH] <command> [args...]
# =============================================================================
set -euo pipefail

prepend_path_if_dir() {
  local dir="$1"
  if [[ -d "${dir}" ]] && [[ ":${PATH}:" != *":${dir}:"* ]]; then
    PATH="${dir}:${PATH}"
  fi
}

# Ensure standard + Homebrew Apple Silicon (/opt/homebrew) and Intel (/usr/local) toolchains exist
for bin_dir in \
  "/usr/local/opt/libpq/bin" \
  "/usr/local/opt/node@22/bin" \
  "/usr/local/sbin" \
  "/usr/local/bin" \
  "/opt/homebrew/opt/libpq/bin" \
  "/opt/homebrew/opt/node@22/bin" \
  "/opt/homebrew/sbin" \
  "/opt/homebrew/bin"; do
  prepend_path_if_dir "${bin_dir}"
done
export PATH

DEFAULT_BASE="${BASE_DIR:-${HOME}/reviewgeniepro}"
ENV_FILE="${ENV_FILE:-${DEFAULT_BASE}/config/.env}"
APP_WORKDIR="${APP_WORKDIR:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="${2:?--env-file requires a path}"
      shift 2
      ;;
    --workdir)
      APP_WORKDIR="${2:?--workdir requires a path}"
      shift 2
      ;;
    --)
      shift
      break
      ;;
    *)
      break
      ;;
  esac
done

if [[ $# -eq 0 ]]; then
  echo "Usage: run-with-env.sh [--env-file PATH] [--workdir PATH] <command> [args...]" >&2
  exit 1
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: Environment file not found: ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

# Support cloudflared token auth without exposing the secret on the command line
if [[ -z "${TUNNEL_TOKEN:-}" && -n "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]]; then
  export TUNNEL_TOKEN="${CLOUDFLARE_TUNNEL_TOKEN}"
fi

if [[ -n "${APP_WORKDIR}" ]]; then
  if [[ ! -d "${APP_WORKDIR}" ]]; then
    echo "ERROR: APP_WORKDIR does not exist: ${APP_WORKDIR}" >&2
    exit 1
  fi
  cd "${APP_WORKDIR}"
fi

exec "$@"
