import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Copy, RefreshCw, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { adminTestGoogleWallet, adminWalletStatus } from "@/lib/wallet.functions";
import { copyText } from "@/components/review/copy-text";
import { publicOrigin } from "@/lib/public-origin";

const APPLE_STEPS: [string, string][] = [
  ["APPLE_WALLET_TEAM_ID", "Your 10-character Apple Developer Team ID."],
  ["APPLE_WALLET_PASS_TYPE_ID", "The Pass Type ID you created, e.g. pass.in.reviewgeniepro.loyalty."],
  ["APPLE_WALLET_P12_BASE64", "The Pass Type ID certificate exported from Keychain as .p12, base64-encoded (single line)."],
  ["APPLE_WALLET_P12_PASSWORD", "The password set when exporting the .p12 file (optional if empty)."],
  ["APPLE_WALLET_WWDR_PEM", "Apple's WWDR intermediate certificate (G4) in PEM format (use \\n inside single-line .env)."],
];
const GOOGLE_STEPS: [string, string][] = [
  ["GOOGLE_WALLET_ISSUER_ID", "Numeric Issuer ID from the Google Pay & Wallet Console."],
  ["GOOGLE_WALLET_SERVICE_ACCOUNT", "Service account JSON key (raw single-line JSON OR base64-encoded JSON) added as an Issuer Admin/User."],
];

const APPLE_ENV_TEMPLATE = [
  "APPLE_WALLET_TEAM_ID=YOUR_10_CHAR_TEAM_ID",
  "APPLE_WALLET_PASS_TYPE_ID=pass.in.reviewgeniepro.loyalty",
  "APPLE_WALLET_P12_BASE64=BASE64_OF_YOUR_P12_FILE",
  "APPLE_WALLET_P12_PASSWORD=YOUR_P12_PASSWORD",
  'APPLE_WALLET_WWDR_PEM="-----BEGIN CERTIFICATE-----\\n...\\n-----END CERTIFICATE-----"',
  "APPLE_APNS_HOST=https://api.push.apple.com",
].join("\n");

const GOOGLE_ENV_TEMPLATE = [
  "GOOGLE_WALLET_ISSUER_ID=YOUR_NUMERIC_ISSUER_ID",
  "GOOGLE_WALLET_SERVICE_ACCOUNT=BASE64_OR_RAW_SERVICE_ACCOUNT_JSON",
].join("\n");

function Row({ ok, name, hint }: { ok: boolean; name: string; hint: string }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 py-1.5">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0"><span className="font-mono text-xs">{name}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
    </li>
  );
}

async function copyOrToast(text: string, label: string) {
  if (await copyText(text)) toast.success(`${label} copied`);
  else toast.error(`Couldn't copy ${label}`);
}

export function DigitalWalletsPanel() {
  const status = useServerFn(adminWalletStatus);
  const test = useServerFn(adminTestGoogleWallet);
  const q = useQuery({ queryKey: ["admin-wallet-status"], queryFn: () => status() });
  const g = useMutation({ mutationFn: () => test(), onSettled: () => void q.refetch() });
  if (q.isLoading) return <div className="glass rounded-2xl p-5 text-sm text-muted-foreground">Loading…</div>;
  if (q.error || !q.data) return <div className="glass rounded-2xl p-5 text-sm text-destructive">{q.error instanceof Error ? q.error.message : "Couldn't load wallet status."}</div>;
  const { counts, secrets, apple } = q.data;
  const recentRaw = counts["recent"];
  const recent = Array.isArray(recentRaw) ? recentRaw : [];
  const appleReady = Object.entries(secrets.apple).every(([k, v]) => v || k === "APPLE_WALLET_P12_PASSWORD");
  const googleReady = secrets.google.GOOGLE_WALLET_ISSUER_ID && secrets.google.serviceAccountReadable;
  const origin = publicOrigin();
  const passkitUrl = `${origin}/api/public/passkit`;
  const stat = (label: string, v: unknown) => <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold">{String(v ?? 0)}</p></div>;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Apple &amp; Google Wallet</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Platform wallet accounts for customer stamp cards, visit packs, vouchers, and membership cards. Customers see &ldquo;Add to Apple Wallet&rdquo; / &ldquo;Add to Google Wallet&rdquo; automatically as soon as credentials are added to <code className="rounded bg-muted px-1 text-xs">/etc/reviewgeniepro/.env</code> and services restart.
            </p>
          </div>
          <Button size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>
            <RefreshCw className={q.isFetching ? "animate-spin" : ""} /> Refresh status
          </Button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
          {stat("Apple passes", counts["apple_passes"])}
          {stat("iPhones registered", counts["apple_devices"])}
          {stat("Google stamp passes", counts["google_passes"])}
          {stat("Google visit packs", counts["google_pack_passes"])}
          {stat("Google vouchers", counts["google_voucher_passes"])}
          {stat("Google balance cards", counts["google_account_passes"])}
          {stat("Needs manual retry", counts["dead_letters"])}
          {stat("Updates waiting", counts["queue"])}
        </div>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          {([["Last successful test", "last_test_ok_at"], ["Last pass created", "last_pass_created_at"], ["Last update sent", "last_synced_at"]] as const).map(([label, k]) => (
            <div key={k} className="rounded-xl bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium">{counts[k] ? new Date(String(counts[k])).toLocaleString() : "Not yet"}</dd></div>
          ))}
        </dl>
        {Number(counts["queue_errors"] ?? 0) > 0 && <p className="mt-3 rounded-lg bg-destructive/10 p-2 text-sm text-destructive">{String(counts["queue_errors"])} Google update(s) failing. Latest: {String(counts["last_error"] ?? "")}</p>}
        {recent.length > 0 && (
          <div className="mt-4">
            <p className="text-sm font-medium">Recent Wallet activity</p>
            <ul className="mt-1 divide-y divide-border text-sm">{recent.map((r, i) => (
              <li key={`${r.created_at}-${i}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 py-1.5">
                {r.ok ? <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" /> : <XCircle className="h-4 w-4 shrink-0 text-destructive" />}
                <span className="min-w-0 truncate">{r.message}</span>
                <span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
              </li>
            ))}</ul>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="glass rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="min-w-0 font-semibold">Apple Wallet &amp; APNs Push</h3>
            <Badge variant={appleReady && apple?.ok ? "default" : "secondary"}>{appleReady ? (apple?.ok ? "Ready" : "Check certificate") : "Awaiting credentials"}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Requires a paid Apple Developer account. Add these keys to <code className="rounded bg-muted px-1">/etc/reviewgeniepro/.env</code> on your VPS and restart web + worker.</p>
          <ul className="mt-2">{APPLE_STEPS.map(([k, h]) => <Row key={k} name={k} hint={h} ok={secrets.apple[k as keyof typeof secrets.apple]} />)}</ul>
          <div className="mt-2 rounded-lg border border-border bg-muted/30 p-2.5 text-xs">
            <p className="font-medium text-foreground">PassKit Web Service URL (built-in)</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all font-mono">{passkitUrl}</code>
              <Button size="sm" variant="ghost" onClick={() => void copyOrToast(passkitUrl, "PassKit URL")}><Copy className="size-3.5" /></Button>
            </div>
            <p className="mt-1 text-muted-foreground">APNs host: <code className="font-mono">{secrets.apnsHost}</code></p>
          </div>
          {apple && (apple.ok ? <p className="mt-2 text-sm">Certificate valid until {apple.expires ? new Date(apple.expires).toLocaleDateString() : "—"}.</p> : <ul className="mt-2 list-disc pl-5 text-sm text-destructive">{apple.problems.map((p) => <li key={p}>{p}</li>)}</ul>)}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void copyOrToast(APPLE_ENV_TEMPLATE, "Apple .env template")}>
              <Copy className="size-3.5" /> Copy .env template
            </Button>
            <Button variant="secondary" size="sm" disabled={!appleReady || q.isFetching} onClick={() => void q.refetch()}>
              Re-check certificate
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Instant lock-screen updates (APNs HTTP/2 silent push) and branch geofence notifications turn on automatically as soon as your Pass Type ID <code className="font-mono">.p12</code> certificate is valid.</p>
        </div>

        <div className="glass rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="min-w-0 font-semibold">Google Wallet</h3>
            <Badge variant={googleReady ? "default" : "secondary"}>{googleReady ? "Configured" : "Awaiting credentials"}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Free Google Wallet issuer account. Add these keys to <code className="rounded bg-muted px-1">/etc/reviewgeniepro/.env</code> on your VPS and restart web + worker.</p>
          <ul className="mt-2">{GOOGLE_STEPS.map(([k, h]) => <Row key={k} name={k} hint={h} ok={!!secrets.google[k as keyof typeof secrets.google]} />)}</ul>
          <div className="mt-2 rounded-lg border border-border bg-muted/30 p-2.5 text-xs">
            <p className="font-medium text-foreground">Authorized Origin (add in Google Pay &amp; Wallet Console)</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all font-mono">{origin}</code>
              <Button size="sm" variant="ghost" onClick={() => void copyOrToast(origin, "Wallet origin")}><Copy className="size-3.5" /></Button>
            </div>
            <p className="mt-1 text-muted-foreground">Required permission: add the service account <code className="font-mono">client_email</code> under <strong>Users</strong> on your Issuer ID with Admin/Developer access.</p>
          </div>
          {secrets.google.GOOGLE_WALLET_SERVICE_ACCOUNT && !secrets.google.serviceAccountReadable && (
            <p className="mt-2 text-sm text-destructive">The service account key isn&apos;t valid JSON (or base64 JSON) with <code className="font-mono">client_email</code> and <code className="font-mono">private_key</code>.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void copyOrToast(GOOGLE_ENV_TEMPLATE, "Google .env template")}>
              <Copy className="size-3.5" /> Copy .env template
            </Button>
            <Button variant="secondary" size="sm" disabled={!googleReady || g.isPending} onClick={() => g.mutate()}>
              {g.isPending ? "Testing…" : "Test Google connection"}
            </Button>
          </div>
          {g.data && <p className={`mt-2 text-sm ${g.data.ok ? "" : "text-destructive"}`}>{g.data.message}</p>}
          <p className="mt-3 text-xs text-muted-foreground">New Google issuer accounts start in demo mode: only test users added in Google Pay &amp; Wallet Console can save passes until Google approves publishing access.</p>
        </div>
      </div>

      <div className="glass rounded-2xl p-5 text-xs text-muted-foreground">
        <p className="mb-1 text-sm font-semibold text-foreground">After pasting credentials into <code className="font-mono text-xs">/etc/reviewgeniepro/.env</code></p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Restart services: <code className="rounded bg-muted px-1 font-mono">sudo systemctl restart reviewgeniepro-web reviewgeniepro-worker</code></li>
          <li>Click <strong>Refresh status</strong> (Apple validates certificate expiry, Pass Type ID, and Team ID automatically).</li>
          <li>Click <strong>Test Google connection</strong> (verifies service-account JWT sign-in and Issuer ID permission).</li>
          <li>Open any active stamp card page (<code className="rounded bg-muted px-1 font-mono">/stamp-card/&lt;code&gt;</code>) — the Wallet buttons appear automatically.</li>
        </ol>
      </div>
    </div>
  );
}
