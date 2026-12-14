import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { adminTestGoogleWallet, adminWalletStatus } from "@/lib/wallet.functions";

const APPLE_STEPS: [string, string][] = [
  ["APPLE_WALLET_TEAM_ID", "Your 10-character Apple Developer Team ID."],
  ["APPLE_WALLET_PASS_TYPE_ID", "The Pass Type ID you created, e.g. pass.in.reviewgeniepro.loyalty."],
  ["APPLE_WALLET_P12_BASE64", "The Pass Type ID certificate exported from Keychain as a .p12 file, base64-encoded."],
  ["APPLE_WALLET_P12_PASSWORD", "The password you set when exporting the .p12 file (leave empty if none)."],
  ["APPLE_WALLET_WWDR_PEM", "Apple's WWDR intermediate certificate (G4) in PEM text form."],
];
const GOOGLE_STEPS: [string, string][] = [
  ["GOOGLE_WALLET_ISSUER_ID", "Your Issuer ID from the Google Pay & Wallet Console."],
  ["GOOGLE_WALLET_SERVICE_ACCOUNT", "The full JSON key file of a Google Cloud service account that is added as a user on that issuer."],
];

function Row({ ok, name, hint }: { ok: boolean; name: string; hint: string }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 py-1.5">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0"><span className="font-mono text-xs">{name}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
    </li>
  );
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
  const stat = (label: string, v: unknown) => <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold">{String(v ?? 0)}</p></div>;
  return (
    <div className="grid gap-4">
      <div className="glass rounded-2xl p-5">
        <h2 className="text-lg font-semibold">Apple & Google Wallet</h2>
        <p className="mt-1 text-sm text-muted-foreground">Platform wallet accounts for customer stamp cards and visit packs. Customers see "Add to Apple Wallet" / "Add to Google Wallet" on their card page (visit packs: Google Wallet) once a platform is set up. Balances always come from ReviewGeniePro; passes update when stamps, rewards, visits, refunds or a hold change.</p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          {stat("Apple passes", counts["apple_passes"])}
          {stat("iPhones registered", counts["apple_devices"])}
          {stat("Google stamp card passes", counts["google_passes"])}
          {stat("Google visit pack passes", counts["google_pack_passes"])}
          {stat("Google voucher passes", counts["google_voucher_passes"])}
          {stat("Google balance & membership passes", counts["google_account_passes"])}
          {stat("Updates needing manual retry", counts["dead_letters"])}
          {stat("Google updates waiting", counts["queue"])}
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
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Apple Wallet</h3><Badge variant={appleReady && apple?.ok ? "default" : "secondary"}>{appleReady ? (apple?.ok ? "Ready" : "Check certificate") : "Not set up"}</Badge></div>
          <p className="mt-1 text-xs text-muted-foreground">Needs a paid Apple Developer account. Add these in Project Settings → Secrets.</p>
          <ul className="mt-2">{APPLE_STEPS.map(([k, h]) => <Row key={k} name={k} hint={h} ok={secrets.apple[k as keyof typeof secrets.apple]} />)}</ul>
          {apple && (apple.ok ? <p className="mt-2 text-sm">Certificate valid until {apple.expires ? new Date(apple.expires).toLocaleDateString() : "—"}.</p> : <ul className="mt-2 list-disc pl-5 text-sm text-destructive">{apple.problems.map((p) => <li key={p}>{p}</li>)}</ul>)}
          <p className="mt-3 text-xs text-muted-foreground">iPhones refresh a pass when it is opened or pulled down on its back. Instant lock-screen updates (Apple push) are not switched on yet.</p>
        </div>
        <div className="glass rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Google Wallet</h3><Badge variant={googleReady ? "default" : "secondary"}>{googleReady ? "Configured" : "Not set up"}</Badge></div>
          <p className="mt-1 text-xs text-muted-foreground">Free Google Wallet issuer account. Add these in Project Settings → Secrets.</p>
          <ul className="mt-2">{GOOGLE_STEPS.map(([k, h]) => <Row key={k} name={k} hint={h} ok={!!secrets.google[k as keyof typeof secrets.google]} />)}</ul>
          {secrets.google.GOOGLE_WALLET_SERVICE_ACCOUNT && !secrets.google.serviceAccountReadable && <p className="mt-2 text-sm text-destructive">The service account key isn't valid JSON with client_email and private_key.</p>}
          <Button className="mt-3" variant="outline" size="sm" disabled={!googleReady || g.isPending} onClick={() => g.mutate()}>{g.isPending ? "Testing…" : "Test Google connection"}</Button>
          {g.data && <p className={`mt-2 text-sm ${g.data.ok ? "" : "text-destructive"}`}>{g.data.message}</p>}
          <p className="mt-3 text-xs text-muted-foreground">New Google issuer accounts start in demo mode: only test users you add can save passes until Google approves publishing.</p>
        </div>
      </div>
    </div>
  );
}
