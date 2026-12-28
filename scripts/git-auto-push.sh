#!/usr/bin/env bash
# Safe commit + push helper for ReviewGeniePro.
# - Stages tracked changes (and new files except ignored/protected ones like .env* and FEATURES.txt)
# - Blocks accidental secrets and Lovable-managed migration folders
# - Runs typecheck + tests before committing/pushing (use --skip-tests to run typecheck only)
# - Never force-pushes or rewrites published history
#
# Usage:
#   bash scripts/git-auto-push.sh "feat: short commit message"
#   bash scripts/git-auto-push.sh --skip-tests "chore: quick text fix"
#   bash scripts/git-auto-push.sh --dry-run "preview checks only"

set -euo pipefail

SKIP_TESTS=false
DRY_RUN=false
MSG=""

for arg in "$@"; do
  case "$arg" in
    --skip-tests) SKIP_TESTS=true ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      if [[ -z "$MSG" ]]; then
        MSG="$arg"
      else
        MSG="$MSG $arg"
      fi
      ;;
  esac
done

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [[ "$BRANCH" == "HEAD" ]]; then
  echo "[auto-push] ERROR: Detached HEAD. Checkout a branch (e.g. main) first." >&2
  exit 1
fi

if [[ -z "$(git status --porcelain)" ]]; then
  echo "[auto-push] Nothing to commit — working tree is clean."
  exit 0
fi

# Block committing env/secret files or Lovable-managed folders if staged or untracked.
UNSAFE_FILES="$(git status --porcelain | cut -c4- | grep -E '(^\.env($|\.)|/\.env($|\.)|^supabase/migrations/|^drizzle/|\.pem$|\.key$|id_rsa|id_ed25519)' || true)"
if [[ -n "$UNSAFE_FILES" ]]; then
  echo "[auto-push] ERROR: Refusing to run with sensitive or protected files present:" >&2
  echo "$UNSAFE_FILES" >&2
  exit 1
fi

if [[ -z "$MSG" ]]; then
  MSG="chore: auto-update $(date -u '+%Y-%m-%d %H:%M UTC')"
fi

echo "[auto-push] Checking branch: ${BRANCH}"
echo "[auto-push] 1/4 Running TypeScript checks (app + worker)..."
npx tsc --noEmit
npx tsc -p tsconfig.worker.json --noEmit

if [[ "$SKIP_TESTS" == "false" ]]; then
  echo "[auto-push] 2/4 Running unit & regression tests..."
  npx vitest run
else
  echo "[auto-push] 2/4 Skipping tests (--skip-tests)."
fi

echo "[auto-push] 3/4 Staging updates (leaving FEATURES.txt untracked if present)..."
git add -A -- ':!FEATURES.txt'

# Scan only added lines in staged diff for common credential patterns.
STAGED_SECRETS="$(git diff --cached -U0 | grep -E '^\+[^+]' | grep -E 'sk-[A-Za-z0-9]{16,}|LOVABLE_API_KEY\s*=\s*["'\''][^"'\'']+|SERVICE_ROLE_KEY\s*=\s*["'\''][^"'\'']+|BEGIN (RSA|OPENSSH|PRIVATE) KEY|ghp_[A-Za-z0-9]{20,}' || true)"
if [[ -n "$STAGED_SECRETS" ]]; then
  git reset -q
  echo "[auto-push] ERROR: Possible secret detected in staged changes. Unstaged everything." >&2
  exit 1
fi

if git diff --cached --quiet; then
  echo "[auto-push] Nothing staged to commit (only untracked excluded files remain)."
  exit 0
fi

if [[ "$DRY_RUN" == "true" ]]; then
  echo "[auto-push] DRY RUN complete — staged files:"
  git diff --cached --stat
  git reset -q
  exit 0
fi

echo "[auto-push] 4/4 Committing and pushing to origin/${BRANCH}..."
git commit -m "$MSG"
git push origin "$BRANCH"
echo "[auto-push] Done! Pushed $(git rev-parse --short HEAD) to origin/${BRANCH}."
