# Connect Your Hostinger Domains (Lovable -> New Hostinger VPS)

Simple step-by-step guide to move **both** domains you bought in Hostinger from **Lovable** to your new **Hostinger KVM 4 VPS**:

- **Domain 1 (Main Website):** `reviewgeniepro.in` and `www.reviewgeniepro.in`
- **Domain 2 (App Domain):** `reviewgeniepro.app` and `www.reviewgeniepro.app`

> **Important:** You do **not** need a Supabase Cloud account. All database, auth, storage, Redis, and background workers run directly on your VPS.

---

## Step 1: Copy Your VPS Public IP

1. Log in to **Hostinger hPanel** -> **VPS** -> select your KVM 4 server.
2. Copy the **IPv4 address** (example: `147.93.xxx.xxx`).

---

## Step 2: Update DNS Records in Hostinger (Remove Lovable Target)

Do this for **both** `reviewgeniepro.in` and `reviewgeniepro.app`:

1. Go to **Hostinger hPanel** -> **Domains** -> click **Manage** next to the domain -> **DNS / Nameservers**.
2. **Delete** the old Lovable `A` record(s) for `@` and `www` (or the old Lovable `CNAME` record for `www`).
   - **Do NOT delete** your email records (`MX`, `TXT` SPF/DKIM/DMARC, or Google/Microsoft verification `TXT` records).
3. **Add** these 2 records (replace `YOUR_VPS_IP` with your VPS IPv4 from Step 1):

| Type | Name | Points to | TTL |
|---|---|---|---|
| `A` | `@` | `YOUR_VPS_IP` | `300` (5 min) |
| `A` | `www` | `YOUR_VPS_IP` | `300` (5 min) |

4. Repeat Steps 2–3 for the second domain (`reviewgeniepro.app`).
5. **Wait 5–30 minutes** for DNS to update globally.

### Optional: Disconnect in Lovable
After DNS points to your VPS (and you confirm the VPS site works), open **Lovable** -> **Project Settings -> Domains** and remove `reviewgeniepro.in` / `reviewgeniepro.app` there so Lovable stops trying to manage them.

---

## Step 3: Verify DNS Points to Your VPS

From your computer or VPS terminal:

```bash
dig +short reviewgeniepro.in
dig +short www.reviewgeniepro.in
dig +short reviewgeniepro.app
dig +short www.reviewgeniepro.app
```

All 4 lines should print **your `YOUR_VPS_IP`**.

---

## Step 4: Run the 1-Click Deploy on Your VPS

SSH into your VPS:

```bash
ssh root@YOUR_VPS_IP
```

Then run **one command**:

```bash
git clone https://github.com/gujarathivenkatesh5/regepro.git && cd regepro && sudo bash infra/vps/scripts/one-click-deploy.sh --domain reviewgeniepro.in --secondary-domain reviewgeniepro.app --email admin@reviewgeniepro.in
```

This single script automatically:
- Installs Docker, Nginx, Node 22, firewall, fail2ban, and swap
- Generates all self-hosted Postgres/GoTrue/PostgREST/Redis keys in `/etc/reviewgeniepro/.env`
- Runs all migrations (`01`–`21`), including the **Universal URL Redirect Manager**
- Seeds and verifies both `reviewgeniepro.in` (+ `www`) and `reviewgeniepro.app` (+ `www`)
- Provisions free Let's Encrypt **HTTPS SSL** certificates (with auto-renewal) for both domains
- Builds and starts the web app + background worker with automatic health check & rollback

---

## Step 5: Already Deployed Before DNS Finished? (SSL Only)

If you ran `one-click-deploy.sh --skip-ssl` earlier before DNS propagated, enable HTTPS on both domains once `dig` shows your VPS IP:

```bash
sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/ssl-setup.sh admin@reviewgeniepro.in reviewgeniepro.in
sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/ssl-setup.sh admin@reviewgeniepro.in reviewgeniepro.app
```

---

## Step 6: Verify Everything Is Live

Open these URLs in your browser:

- `https://reviewgeniepro.in/api/health` -> should return `{"status":"ok",...}`
- `https://reviewgeniepro.app/api/health` -> should return `{"status":"ok",...}`
- `https://reviewgeniepro.in` -> main website loads with HTTPS padlock
- `https://reviewgeniepro.in/admin` -> **URL Redirects -> Authorized domains** shows both `.in` and `.app` (+ `www`) as **Verified**

---

## Future Updates (1 Command)

Whenever new updates are pushed to GitHub:

```bash
sudo bash /opt/reviewgeniepro/repo/infra/vps/scripts/deploy.sh main
```

---

## Optional Secrets Later (`/etc/reviewgeniepro/.env`)

Open with `sudo nano /etc/reviewgeniepro/.env` whenever you are ready to enable:
- AI provider fallback keys (`OPENAI_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY`)
- Razorpay keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`)
- SMTP email settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`)
- Apple Wallet & Google Wallet credentials

After editing `/etc/reviewgeniepro/.env`, apply changes:

```bash
sudo systemctl restart reviewgeniepro-web reviewgeniepro-worker
```
