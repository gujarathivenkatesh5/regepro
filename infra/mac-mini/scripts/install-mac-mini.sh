#!/usr/bin/env bash
# =============================================================================
# ReviewGeniePro — Automated Mac mini Production VPS Setup (Apple Silicon & Intel)
# Idempotent setup: Homebrew toolchain, directory layout, cryptographic secrets,
# optional pmset 24/7 power profile, Caddy/Cloudflared config, launchd plists,
# and Docker Compose backing services (PostgreSQL 16, PostgREST, GoTrue, Redis 7).
#
# Usage:
#   bash infra/mac-mini/scripts/install-mac-mini.sh [options]
#
# Options:
#   --domain <host>             Primary domain (default: reviewgeniepro.in)
#   --secondary-domain <host>   Optional secondary domain
#   --base-dir <path>           Install root (default: $HOME/reviewgeniepro)
#   --branch <branch>           Git branch for repo sync (default: main)
#   --repo <git-url>            Git clone URL if repo is not already present
#   --docker-only               Skip launchd plist generation/installation
#   --with-pmset                Configure macOS 24/7 server power settings (uses sudo)
#   --with-caddy                Install Caddy + Caddyfile + Caddy launchd plist (Method B)
#   --with-cloudflared          Install cloudflared + Tunnel launchd plist (Method A)
#   --ai-keys-secret <secret>   Preserve existing AI_KEYS_SECRET when migrating from KVM 4
#   --skip-brew                 Skip Homebrew package installation checks
#   --help                      Show this help message
# =============================================================================
set -euo pipefail

DOMAIN="reviewgeniepro.in"
SECONDARY_DOMAIN=""
BASE_DIR="${HOME}/reviewgeniepro"
BRANCH="main"
REPO_URL="https://github.com/gujarathivenkatesh5/regepro.git"
DOCKER_ONLY=false
WITH_PMSET=false
WITH_CADDY=false
WITH_CLOUDFLARED=false
EXISTING_AI_KEYS_SECRET=""
SKIP_BREW=false

usage() {
  sed -n '3,22p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:?--domain requires a value}"; shift 2 ;;
    --secondary-domain) SECONDARY_DOMAIN="${2:?--secondary-domain requires a value}"; shift 2 ;;
    --base-dir) BASE_DIR="${2:?--base-dir requires a value}"; shift 2 ;;
    --branch) BRANCH="${2:?--branch requires a value}"; shift 2 ;;
    --repo) REPO_URL="${2:?--repo requires a value}"; shift 2 ;;
    --docker-only) DOCKER_ONLY=true; shift ;;
    --with-pmset) WITH_PMSET=true; shift ;;
    --with-caddy) WITH_CADDY=true; shift ;;
    --with-cloudflared) WITH_CLOUDFLARED=true; shift ;;
    --ai-keys-secret) EXISTING_AI_KEYS_SECRET="${2:?--ai-keys-secret requires a value}"; shift 2 ;;
    --skip-brew) SKIP_BREW=true; shift ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown flag: $1" >&2; usage >&2; exit 1 ;;
  esac
done

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "ERROR: install-mac-mini.sh is designed for macOS (Darwin). For Ubuntu/Linux use infra/vps/scripts/install-vps.sh." >&2
  exit 1
fi

if [[ "${EUID}" -eq 0 ]]; then
  echo "ERROR: Do not run install-mac-mini.sh as root/sudo (Homebrew refuses root). Run as your normal macOS admin user; sudo will be prompted only if --with-pmset is passed." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
BASE_DIR="${BASE_DIR%/}"
REPO_DIR="${BASE_DIR}/repo"
CONFIG_DIR="${BASE_DIR}/config"
ENV_FILE="${CONFIG_DIR}/.env"
CADDYFILE_PATH="${CONFIG_DIR}/Caddyfile"
LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
USER_NAME="$(id -un)"

echo "================================================================="
echo "  ReviewGeniePro — Mac mini Production VPS Setup"
echo "  Arch: $(uname -m) | macOS: $(sw_vers -productVersion)"
echo "  Base Dir: ${BASE_DIR} | Domain: ${DOMAIN}"
echo "================================================================="

# 1. Verify Homebrew & toolchain
echo "[1/7] Checking Homebrew and CLI toolchain..."
BREW_BIN=""
if command -v brew >/dev/null 2>&1; then
  BREW_BIN="$(command -v brew)"
elif [[ -x /opt/homebrew/bin/brew ]]; then
  BREW_BIN="/opt/homebrew/bin/brew"
elif [[ -x /usr/local/bin/brew ]]; then
  BREW_BIN="/usr/local/bin/brew"
else
  echo "ERROR: Homebrew is required on Mac mini." >&2
  echo "Install it first from https://brew.sh:" >&2
  echo '  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"' >&2
  exit 1
fi
eval "$("${BREW_BIN}" shellenv)"

if [[ "${SKIP_BREW}" == "false" ]]; then
  BREW_FORMULAE=(node@22 libpq redis jq rclone gnupg)
  [[ "${WITH_CADDY}" == "true" ]] && BREW_FORMULAE+=(caddy)
  [[ "${WITH_CLOUDFLARED}" == "true" ]] && BREW_FORMULAE+=(cloudflared)

  for pkg in "${BREW_FORMULAE[@]}"; do
    if brew list --formula "${pkg}" >/dev/null 2>&1; then
      echo "  - ${pkg}: installed"
    else
      echo "  - Installing ${pkg}..."
      brew install "${pkg}"
    fi
  done
fi

# Build deterministic PATH covering Apple Silicon + Intel Homebrew keg-only bins
BREW_PREFIX="$(brew --prefix)"
PATH_PARTS=()
for cand in \
  "${BREW_PREFIX}/opt/node@22/bin" \
  "${BREW_PREFIX}/opt/libpq/bin" \
  "${BREW_PREFIX}/bin" \
  "${BREW_PREFIX}/sbin" \
  "/usr/local/bin" \
  "/usr/bin" \
  "/bin" \
  "/usr/sbin" \
  "/sbin"; do
  if [[ -d "${cand}" ]] && [[ ":${PATH_PARTS[*]:-}:" != *":${cand}:"* ]]; then
    PATH_PARTS+=("${cand}")
  fi
done
PATH_ENV="$(IFS=:; echo "${PATH_PARTS[*]}")"
export PATH="${PATH_ENV}"

NODE_BIN="$(command -v node || true)"
if [[ -z "${NODE_BIN}" ]]; then
  echo "ERROR: node binary not found on PATH (${PATH_ENV})." >&2
  exit 1
fi
NODE_MAJOR="$("${NODE_BIN}" -v | sed 's/v//' | cut -d. -f1)"
if [[ "${NODE_MAJOR}" -lt 22 ]]; then
  echo "ERROR: Node.js 22+ is required (found $("${NODE_BIN}" -v) at ${NODE_BIN})." >&2
  exit 1
fi
echo "  Node.js: $("${NODE_BIN}" -v) (${NODE_BIN})"

CADDY_BIN="$(command -v caddy || echo "${BREW_PREFIX}/bin/caddy")"
CLOUDFLARED_BIN="$(command -v cloudflared || echo "${BREW_PREFIX}/bin/cloudflared")"

# Check Docker runtime availability (OrbStack / Colima / Docker Desktop)
DOCKER_READY=false
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  DOCKER_READY=true
  echo "  Docker: $(docker --version) (daemon running)"
else
  echo "  WARNING: Docker daemon is not running or docker CLI is missing." >&2
  echo "  Recommended Apple Silicon setup (OrbStack): brew install --cask orbstack && open -a OrbStack" >&2
  echo "  Open-source alternative (Colima):           brew install colima docker docker-compose && colima start --cpu 4 --memory 8 --disk 60" >&2
fi

# 2. Create directory structure
echo "[2/7] Creating directory layout under ${BASE_DIR}..."
mkdir -p \
  "${REPO_DIR}" \
  "${BASE_DIR}/releases" \
  "${CONFIG_DIR}" \
  "${BASE_DIR}/data/postgres" \
  "${BASE_DIR}/data/redis" \
  "${BASE_DIR}/data/storage/hr-documents" \
  "${BASE_DIR}/data/storage/finance-receipts" \
  "${BASE_DIR}/data/storage/design-assets" \
  "${BASE_DIR}/data/storage/uploads" \
  "${BASE_DIR}/logs" \
  "${BASE_DIR}/backups"
chmod 750 "${CONFIG_DIR}" "${BASE_DIR}/data/storage"
chmod 700 "${BASE_DIR}/backups"

# 3. Sync repository into ${BASE_DIR}/repo
echo "[3/7] Syncing git repository at ${REPO_DIR}..."
if [[ ! -d "${REPO_DIR}/.git" ]]; then
  if [[ -d "${REPO_ROOT}/.git" && "${REPO_ROOT}" != "${REPO_DIR}" ]]; then
    rsync -a --exclude node_modules --exclude .output --exclude dist-worker "${REPO_ROOT}/" "${REPO_DIR}/"
  else
    git clone "${REPO_URL}" "${REPO_DIR}"
  fi
fi
if [[ -d "${REPO_DIR}/.git" ]]; then
  git -C "${REPO_DIR}" checkout "${BRANCH}" 2>/dev/null || true
fi

# 4. Initialize and merge secrets into ${BASE_DIR}/config/.env
echo "[4/7] Configuring secrets in ${ENV_FILE}..."
if [[ ! -f "${ENV_FILE}" ]]; then
  cp "${REPO_DIR}/infra/mac-mini/.env.mac-mini.example" "${ENV_FILE}"
fi
chmod 600 "${ENV_FILE}"

GENERATED_TMP="$(mktemp)"
chmod 600 "${GENERATED_TMP}"
trap 'rm -f "${GENERATED_TMP}"' EXIT
bash "${REPO_DIR}/infra/vps/scripts/generate-keys.sh" > "${GENERATED_TMP}"

python3 - "${ENV_FILE}" "${GENERATED_TMP}" "${BASE_DIR}" "${DOMAIN}" "${SECONDARY_DOMAIN}" "${EXISTING_AI_KEYS_SECRET}" <<'PY'
import sys, pathlib

env_path = pathlib.Path(sys.argv[1])
gen_path = pathlib.Path(sys.argv[2])
base_dir = sys.argv[3]
domain = sys.argv[4]
secondary_domain = sys.argv[5]
override_ai_secret = sys.argv[6]

def parse_kv(text):
    out = {}
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        out[k.strip()] = v.strip()
    return out

def is_placeholder(val):
    return (not val) or ("CHANGE_ME" in val)

existing = parse_kv(env_path.read_text())
gen = parse_kv(gen_path.read_text())

# Resolve foundational passwords first so derived URLs always match actual credentials
pg_pass = gen["POSTGRES_PASSWORD"] if is_placeholder(existing.get("POSTGRES_PASSWORD", "")) else existing["POSTGRES_PASSWORD"]
redis_pass = gen["REDIS_PASSWORD"] if is_placeholder(existing.get("REDIS_PASSWORD", "")) else existing["REDIS_PASSWORD"]

hosts = [domain, f"www.{domain}"]
if secondary_domain and secondary_domain != domain:
    hosts.extend([secondary_domain, f"www.{secondary_domain}"])

desired = {
    **gen,
    "BASE_DIR": base_dir,
    "APP_DIR": base_dir,
    "POSTGRES_DATA_DIR": f"{base_dir}/data/postgres",
    "REDIS_DATA_DIR": f"{base_dir}/data/redis",
    "STORAGE_ROOT": f"{base_dir}/data/storage",
    "MEDIA_STORAGE_PATH": f"{base_dir}/data/storage/uploads",
    "BACKUP_ROOT": f"{base_dir}/backups",
    "MAC_MINI_LAUNCHD": "true",
    "APP_ORIGIN": f"https://{domain}",
    "PUBLIC_ORIGIN": f"https://{secondary_domain}" if secondary_domain else f"https://{domain}",
    "VITE_SUPABASE_URL": f"https://{domain}",
    "MEDIA_PUBLIC_BASE_URL": f"https://{domain}",
    "SUPABASE_URL": "http://127.0.0.1:8080",
    "GOTRUE_URI_ALLOW_LIST": ",".join(f"https://{h}/*" for h in hosts),
    "POSTGRES_PASSWORD": pg_pass,
    "REDIS_PASSWORD": redis_pass,
    "DATABASE_URL": f"postgres://postgres:{pg_pass}@127.0.0.1:5432/reviewgeniepro",
    "REDIS_URL": f"redis://:{redis_pass}@127.0.0.1:6379/0",
}
if override_ai_secret:
    desired["AI_KEYS_SECRET"] = override_ai_secret

lines = env_path.read_text().splitlines()
seen = set()
new_lines = []
for line in lines:
    s = line.strip()
    if s and not s.startswith("#") and "=" in s:
        k, v = s.split("=", 1)
        key = k.strip()
        val = v.strip()
        seen.add(key)
        if key in desired and (is_placeholder(val) or (key == "AI_KEYS_SECRET" and override_ai_secret)):
            new_lines.append(f"{key}={desired[key]}")
            continue
    new_lines.append(line)

for k, v in desired.items():
    if k not in seen:
        new_lines.append(f"{k}={v}")

env_path.write_text("\n".join(new_lines) + "\n")
PY
chmod 600 "${ENV_FILE}"

if grep -q "CHANGE_ME_" "${ENV_FILE}"; then
  echo "ERROR: Unresolved CHANGE_ME_ placeholders remain in ${ENV_FILE}!" >&2
  grep "CHANGE_ME_" "${ENV_FILE}" | sed 's/=.*/=<CHANGE_ME>/' >&2
  exit 1
fi
echo "  Secrets ready in ${ENV_FILE} (chmod 600, 0 placeholders)."

# 5. Optional pmset 24/7 server power settings
if [[ "${WITH_PMSET}" == "true" ]]; then
  echo "[5/7] Applying 24/7 Mac mini power management (pmset, requires sudo)..."
  sudo pmset -a sleep 0 disablesleep 0 disksleep 0 autorestart 1 womp 1
  pmset -g | sed 's/^/  /'
else
  echo "[5/7] Skipping pmset (pass --with-pmset to configure 24/7 no-sleep & auto-restart)."
fi

# 6. Caddy config + launchd plist rendering
echo "[6/7] Rendering configuration & launchd plists..."
if [[ "${WITH_CADDY}" == "true" ]]; then
  if [[ ! -f "${CADDYFILE_PATH}" ]]; then
    cp "${REPO_DIR}/infra/mac-mini/Caddyfile.example" "${CADDYFILE_PATH}"
    echo "  Created ${CADDYFILE_PATH} (APP_DOMAIN=${DOMAIN} via env)."
  else
    echo "  Preserved existing ${CADDYFILE_PATH}."
  fi
  if ! grep -q '^APP_DOMAIN=' "${ENV_FILE}"; then
    printf '\nAPP_DOMAIN=%s\n' "${DOMAIN}" >> "${ENV_FILE}"
  fi
fi

if [[ "${DOCKER_ONLY}" == "false" ]]; then
  mkdir -p "${LAUNCH_AGENTS_DIR}"
  PLISTS_TO_INSTALL=(
    in.reviewgeniepro.gateway.plist
    in.reviewgeniepro.web.plist
    in.reviewgeniepro.worker.plist
    in.reviewgeniepro.backup.plist
    in.reviewgeniepro.monitor.plist
  )
  [[ "${WITH_CLOUDFLARED}" == "true" ]] && PLISTS_TO_INSTALL+=(in.reviewgeniepro.cloudflared.plist)
  [[ "${WITH_CADDY}" == "true" ]] && PLISTS_TO_INSTALL+=(in.reviewgeniepro.caddy.plist)

  for plist_name in "${PLISTS_TO_INSTALL[@]}"; do
    src_plist="${REPO_DIR}/infra/mac-mini/launchd/${plist_name}"
    dst_plist="${LAUNCH_AGENTS_DIR}/${plist_name}"
    python3 - "${src_plist}" "${dst_plist}" \
      "${BASE_DIR}" "${HOME}" "${USER_NAME}" "${NODE_BIN}" "${PATH_ENV}" "${CADDY_BIN}" "${CLOUDFLARED_BIN}" <<'PY'
import sys, pathlib
src, dst, app_root, home_dir, user_name, node_bin, path_env, caddy_bin, cf_bin = sys.argv[1:10]
text = pathlib.Path(src).read_text()
replacements = {
    "__APP_ROOT__": app_root,
    "__HOME_DIR__": home_dir,
    "__USER_NAME__": user_name,
    "__NODE_BIN__": node_bin,
    "__PATH_ENV__": path_env,
    "__CADDY_BIN__": caddy_bin,
    "__CLOUDFLARED_BIN__": cf_bin,
}
for k, v in replacements.items():
    text = text.replace(k, v)
pathlib.Path(dst).write_text(text)
PY
    chmod 644 "${dst_plist}"
    plutil -lint "${dst_plist}" >/dev/null
    echo "  Installed & validated: ${dst_plist}"
  done
else
  echo "  --docker-only set: skipped LaunchAgents installation."
fi

# 7. Start Docker Compose backing services if daemon is available
echo "[7/7] Starting Docker backing services..."
if [[ "${DOCKER_READY}" == "true" ]]; then
  COMPOSE_FILE="${REPO_DIR}/infra/mac-mini/docker-compose.mac-mini.yml"
  docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" up -d postgres redis
  for _ in $(seq 1 30); do
    if docker exec rgp-postgres pg_isready -U postgres -d reviewgeniepro >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  docker exec rgp-postgres psql -U postgres -d reviewgeniepro -v ON_ERROR_STOP=1 \
    -c "CREATE SCHEMA IF NOT EXISTS auth;" >/dev/null
  docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" up -d gotrue postgrest
  echo "  PostgreSQL, Redis, GoTrue, and PostgREST containers started."
else
  echo "  Skipped container start until Docker daemon is running."
fi

echo ""
echo "================================================================="
echo "  Mac mini setup complete!"
echo "  Secrets file: ${ENV_FILE}"
echo "  Logs dir:     ${BASE_DIR}/logs"
echo ""
echo "  Next steps:"
echo "    1. Fill optional integrations in ${ENV_FILE}"
echo "       (AI keys, Razorpay, SMTP, CLOUDFLARE_TUNNEL_TOKEN, BACKUP_RCLONE_REMOTE)"
echo "    2. Run DB bootstrap + migrations:"
echo "       ENV_FILE=${ENV_FILE} bash ${REPO_DIR}/infra/vps/scripts/migrate-db.sh"
echo "       ENV_FILE=${ENV_FILE} bash ${REPO_DIR}/infra/vps/scripts/verify-db.sh"
echo "    3. Build & start web + worker + gateway atomically:"
echo "       BASE_DIR=${BASE_DIR} bash ${REPO_DIR}/infra/mac-mini/scripts/deploy-mac-mini.sh ${BRANCH}"
if [[ "${DOCKER_ONLY}" == "false" ]]; then
  echo ""
  echo "  Optional headless pre-login boot (/Library/LaunchDaemons):"
  echo "    If your Mac mini runs headless without auto-login after a power cut"
  echo "    (and FileVault is off), promote the plists to system LaunchDaemons:"
  echo "      sudo cp ${LAUNCH_AGENTS_DIR}/in.reviewgeniepro.*.plist /Library/LaunchDaemons/"
  echo "      # Add <key>UserName</key><string>${USER_NAME}</string> to non-Caddy plists"
  echo "      # (Keep Caddy running as root so it can bind ports 80/443)"
  echo "      sudo launchctl bootstrap system /Library/LaunchDaemons/in.reviewgeniepro.web.plist"
fi
echo "================================================================="
