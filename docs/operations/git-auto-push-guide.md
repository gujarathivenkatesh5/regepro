# Git Auto-Push & VPS Auto-Deploy Guide

> **Safety rule for ReviewGeniePro:** `main` syncs back to Lovable and triggers `.github/workflows/deploy.yml`.
> Never force-push (`git push --force`), never amend/rebase pushed commits, and do **not** auto-push on raw file saves. Use one of the safe options below.

---

## 1. One-Command Safe Push (Recommended)

Use [git-auto-push.sh](../../scripts/git-auto-push.sh). It checks for `.env*`/secret files and Lovable-managed migration folders, runs TypeScript checks (app + worker), runs Vitest, leaves `FEATURES.txt` untracked, commits, and pushes cleanly (no `--force`):

```bash
# Full check (typecheck + all tests + commit + push)
bash scripts/git-auto-push.sh "fix: short description"

# Faster push (typecheck only, skip tests)
bash scripts/git-auto-push.sh --skip-tests "chore: small copy update"

# Preview checks and staged files without committing or pushing
bash scripts/git-auto-push.sh --dry-run "preview"

# Auto-generated timestamp commit message
bash scripts/git-auto-push.sh
```

Make it even shorter by adding a shell alias in `~/.zshrc`:

```bash
echo 'alias rgpush="bash scripts/git-auto-push.sh"' >> ~/.zshrc
source ~/.zshrc
# Then from the repo folder:
rgpush "feat: my update"
```

---

## 2. Auto-Push Every Time You Run `git commit` (Optional Local Hook)

If you want `git commit` on this Mac to automatically push to `origin` right after committing, install a local `post-commit` hook (hooks stay local inside `.git/hooks/` and are never pushed):

```bash
cat > .git/hooks/post-commit <<'EOF'
#!/usr/bin/env bash
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [[ "$BRANCH" == "main" ]]; then
  echo "[post-commit] Auto-pushing ${BRANCH} to origin..."
  git push origin "$BRANCH"
fi
EOF
chmod +x .git/hooks/post-commit
```

To turn it off later:

```bash
rm -f .git/hooks/post-commit
```

*(To bypass once: `git commit --no-verify` does not skip `post-commit`; push control stays safest via `scripts/git-auto-push.sh`.)*

---

## 3. Auto-Deploy to the VPS on Every Push to `main`

The repo already includes [`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml). Every push to `main` runs typecheck, tests, web build, and worker build — and then deploys to the VPS **only if the GitHub Secrets below are configured**.

### Step A — Generate a dedicated SSH deploy key on your Mac (one-time)

```bash
ssh-keygen -t ed25519 -C "github-actions-reviewgeniepro" -f ~/.ssh/rgp_deploy_key
```

Press **Enter** twice for no passphrase (required for unattended GitHub Actions).

### Step B — Authorize the public key on the VPS

```bash
ssh-copy-id -i ~/.ssh/rgp_deploy_key.pub root@62.72.13.44
```

Verify passwordless login works:

```bash
ssh -i ~/.ssh/rgp_deploy_key -o BatchMode=yes root@62.72.13.44 'echo SSH_OK'
```

### Step C — Add secrets in GitHub

Open: **GitHub → `gujarathivenkatesh5/regepro` → Settings → Secrets and variables → Actions** (or the `production` environment under **Settings → Environments → production**), and add:

| Secret name | Value |
| --- | --- |
| `VPS_HOST` | `62.72.13.44` |
| `VPS_USER` | `root` |
| `VPS_SSH_KEY` | Full contents of `~/.ssh/rgp_deploy_key` (`cat ~/.ssh/rgp_deploy_key \| pbcopy`) |
| `VPS_PORT` | `22` *(optional)* |

Once saved, every push to `main` automatically runs:
1. Typecheck (app + worker)
2. `npm test`
3. `npm run build:vps` + `npm run build:worker`
4. `bash /opt/reviewgeniepro/repo/infra/vps/scripts/deploy.sh main` over SSH (with automatic rollback if health check fails)

> **Security note:** Never paste `~/.ssh/rgp_deploy_key` or your VPS password into chat, source code, or git commits.

---

## 4. Fix Your Git Author Name & Email (One-Time)

If git shows `Gujarathi Venkatesh <gujarathivenkatesh@Gujarathis-Mac-mini.local>`, set your real GitHub identity:

```bash
git config --global user.name "Gujarathi Venkatesh"
git config --global user.email "YOUR_GITHUB_EMAIL@example.com"
```

---

## 5. Manual VPS Deploy Fallback

Whenever you want to deploy immediately from your Mac Terminal:

```bash
ssh root@62.72.13.44 'bash /opt/reviewgeniepro/repo/infra/vps/scripts/deploy.sh main && curl -fsS https://reviewgeniepro.in/api/health && echo'
```

---

## 6. Troubleshooting

| Problem | Fix |
| --- | --- |
| `Permission denied (publickey,password)` | Run Step B (`ssh-copy-id`) or run the manual `ssh` command in your own Terminal. |
| Workflow succeeds but site didn't update | Check the **Deploy to Hostinger KVM 4 VPS** job log — if secrets are missing, it prints `skipping remote deploy`. |
| `non-fast-forward` error on push | Run `git pull --ff-only origin main` first (avoid force-pushing). |
| Secret scanner blocks commit | Remove the credential/key from the file and store it in `.env` / GitHub Secrets instead. |
| Want to undo a bad commit already on `main` | Run `git revert <commit-sha>` and push (never rewrite history on `main`). |
