import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { toast } from "sonner";
import { ChevronDown, Gift, Loader2, LogOut, Mail, Plus, Stamp, Wallet } from "lucide-react";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PublicShell, publicHead } from "@/components/public/PublicShell";
import { ShareWithFriend } from "@/components/loyalty/ShareWithFriend";
import { CounterCode, cardAccent } from "@/components/loyalty/CustomerCardParts";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { useSession } from "@/hooks/use-auth";
import { db } from "@/lib/db";
import { cardCodeFrom, loyaltyErrorMessage } from "@/lib/loyalty-stamps";
import { CARD_EVENT_LABEL as KIND_LABEL } from "@/lib/wallet-admin";
import { oauthCallbackMessage, oauthErrorMessage, type OAuthProvider } from "@/lib/auth-errors";
import { InstallApp } from "@/components/system/InstallApp";

type WalletCard = {
  code: string; ref_code: string; name: string; stamps: number; total_stamps: number; rewards_available: number; rewards_redeemed: number;
  program_id: string; program_name: string; reward: string; stamps_required: number; color: string; active: boolean;
  referral_enabled: boolean; referrer_bonus_stamps: number; friend_bonus_stamps: number;
  business_name: string; logo_url: string | null; friends_rewarded: number;
  frozen?: boolean;
  history: { kind: string; amount: number; note: string; at: string }[];
};

export const Route = createFileRoute("/wallet")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { add?: string } => { const add = typeof s["add"] === "string" ? cardCodeFrom(s["add"]) : null; return add ? { add } : {}; },
  head: () => publicHead("My loyalty wallet", "All your stamp cards and rewards in one place."),
  component: WalletPage,
});

function WalletPage() {
  const { user, loading } = useSession();
  const { add } = Route.useSearch();
  if (loading) return <PublicShell title="My wallet"><div className="glass h-40 animate-pulse rounded-2xl" /></PublicShell>;
  return user ? <WalletHome email={user.email ?? ""} add={add} /> : <WalletSignIn add={add} />;
}

function WalletSignIn({ add }: { add?: string | undefined }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<OAuthProvider | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const back = () => { const u = new URL("/wallet", window.location.origin); if (add) u.searchParams.set("add", add); return u.toString(); };
  useEffect(() => {
    const callbackError = oauthCallbackMessage(window.location.search, window.location.hash);
    if (callbackError) setOauthError(callbackError);
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { toast.error("Please enter a valid email address"); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: back(), shouldCreateUser: true } });
    setBusy(false);
    if (error) toast.error(/rate|seconds/i.test(error.message) ? "Please wait a minute before asking for another link." : "Couldn't send the sign-in link. Please try again.");
    else setSent(true);
  }
  async function oauth(provider: OAuthProvider) {
    if (oauthBusy || busy) return;
    setOauthBusy(provider);
    setOauthError(null);
    try {
      const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: back() });
      if (result.redirected) return;
      if (result.error) {
        setOauthError(oauthErrorMessage(result.error, provider));
        return;
      }
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) throw new Error("Sign-in session was not saved");
    } catch (error) {
      setOauthError(oauthErrorMessage(error, provider));
    } finally {
      setOauthBusy(null);
    }
  }
  return (
    <PublicShell title="My loyalty wallet" subtitle="All your stamp cards and rewards, on any phone or computer">
      <InstallApp />
      {add && <p className="glass rounded-2xl p-4 text-center text-sm">Sign in to save card <span className="code-text">{add}</span> to your wallet.</p>}
      {sent ? (
        <div className="glass grid gap-2 rounded-2xl p-5 text-center"><Mail className="mx-auto h-8 w-8 text-primary" /><p className="font-medium">Check your email</p><p className="text-sm text-muted-foreground">We sent a sign-in link to {email}. Open it on this device to see your wallet.</p><Button variant="ghost" onClick={() => setSent(false)}>Use another email</Button></div>
      ) : (
        <form onSubmit={submit} className="glass grid gap-3 rounded-2xl p-5">
          <div className="grid gap-1.5"><Label htmlFor="w-email">Email</Label><Input id="w-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <Button type="submit" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Email me a sign-in link</Button>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" disabled={busy || oauthBusy !== null} onClick={() => oauth("google")}>{oauthBusy === "google" ? "Opening…" : "Google"}</Button>
            <Button type="button" variant="outline" disabled={busy || oauthBusy !== null} onClick={() => oauth("lovable")}><LovableMark /> {oauthBusy === "lovable" ? "Opening…" : "Lovable"}</Button>
          </div>
          {oauthError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{oauthError}</p>}
          <p className="text-xs text-muted-foreground">No password needed. You don't need an account to collect stamps; the wallet just keeps your cards together.</p>
        </form>
      )}
    </PublicShell>
  );
}

function WalletHome({ email, add }: { email: string; add?: string | undefined }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const key = ["wallet-cards"];
  const { data, error, isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await db.rpc("wallet_my_cards");
      if (error) throw error;
      return (data ?? []) as WalletCard[];
    },
  });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const tried = useRef<string | null>(null);
  async function link(raw: string, quiet = false) {
    const c = cardCodeFrom(raw);
    if (!c) { toast.error("Enter the code shown under your card's QR"); return; }
    setBusy(true);
    const { error } = await db.rpc("wallet_link_card", { _code: c });
    setBusy(false);
    if (error) { toast.error(loyaltyErrorMessage(error)); return; }
    if (!quiet) toast.success("Card added to your wallet");
    setCode("");
    await qc.invalidateQueries({ queryKey: key });
  }
  useEffect(() => {
    if (!add || tried.current === add) return;
    tried.current = add;
    void link(add).then(() => navigate({ to: "/wallet", search: {}, replace: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [add]);
  const cards = data ?? [];
  const sum = (k: "stamps" | "rewards_available" | "rewards_redeemed") => cards.reduce((a, c) => a + c[k], 0);
  return (
    <PublicShell title="My loyalty wallet" subtitle={email}>
      <InstallApp />
      <div className="grid grid-cols-3 gap-2 text-center">
        {[["Cards", cards.length], ["Rewards ready", sum("rewards_available")], ["Rewards used", sum("rewards_redeemed")]].map(([l, v]) => (
          <div key={l} className="glass rounded-2xl p-3"><p className="font-display text-2xl font-bold">{v}</p><p className="text-xs text-muted-foreground">{l}</p></div>
        ))}
      </div>
      {error ? <p className="glass rounded-2xl p-4 text-sm text-destructive">Couldn't load your cards. Please refresh.</p>
        : isLoading ? <div className="glass h-40 animate-pulse rounded-2xl" />
        : cards.length === 0 ? <div className="glass grid gap-2 rounded-2xl p-5 text-center"><Wallet className="mx-auto h-8 w-8 text-primary" /><p className="font-medium">No cards yet</p><p className="text-sm text-muted-foreground">Open one of your stamp cards and tap "Save to my wallet", or enter its code below.</p></div>
        : cards.map((c) => <WalletCardView key={c.code} card={c} onRemoved={() => qc.invalidateQueries({ queryKey: key })} />)}
      <form onSubmit={(e) => { e.preventDefault(); void link(code); }} className="glass grid gap-2 rounded-2xl p-4">
        <Label htmlFor="w-add">Add a card by its code</Label>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><Input id="w-add" placeholder="e.g. 7KQ2XWPA" value={code} onChange={(e) => setCode(e.target.value)} /><Button type="submit" variant="glass" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} Add</Button></div>
        <p className="text-xs text-muted-foreground">The code is printed under the QR on your card page.</p>
      </form>
      <Button variant="ghost" onClick={async () => { await supabase.auth.signOut(); toast.success("Signed out"); }}><LogOut /> Sign out</Button>
    </PublicShell>
  );
}

function WalletCardView({ card, onRemoved }: { card: WalletCard; onRemoved: () => void }) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!open || qr) return;
    void QRCode.toDataURL(`${window.location.origin}/stamp-card/${card.code}`, { width: 420, margin: 1, errorCorrectionLevel: "M" }).then(setQr);
  }, [open, qr, card.code]);
  async function remove() {
    if (!window.confirm("Remove this card from your wallet? The card and its stamps are kept.")) return;
    const { error } = await db.rpc("wallet_unlink_card", { _code: card.code });
    if (error) toast.error(loyaltyErrorMessage(error)); else { toast.success("Removed from wallet"); onRemoved(); }
  }
  const accent = cardAccent(card.color);
  return (
    <article className="grid gap-3">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="rounded-2xl border border-primary/35 bg-card p-5 text-left shadow-[var(--shadow-card)] transition-colors hover:border-primary/60" style={accent?.frame}>
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
          {card.logo_url ? <img src={card.logo_url} alt="" className="size-11 rounded-xl border border-border bg-surface-alt object-contain p-1" /> : <span className="grid size-11 place-items-center rounded-xl border border-border bg-surface-alt text-primary"><Stamp className="size-5" /></span>}
          <div className="min-w-0"><p className="truncate text-[11px] font-semibold tracking-wide text-muted-foreground">{card.business_name}</p><p className="truncate text-base font-semibold">{card.program_name}</p><p className="truncate text-[13px] text-muted-foreground tabular-nums">{card.stamps} of {card.stamps_required} · {card.stamps_required - card.stamps} to go for {card.reward}</p></div>
          <ChevronDown className={`size-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-alt"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((card.stamps / card.stamps_required) * 100)}%`, ...accent?.bar }} /></div>
        {card.rewards_available > 0 && <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-success"><Gift className="size-4" /> {card.rewards_available} reward{card.rewards_available > 1 ? "s" : ""} ready</p>}
        {!card.active && <p className="mt-2 text-xs text-muted-foreground">Paused by the business. Your stamps are kept.</p>}
        {card.frozen && <p className="mt-2 text-xs text-muted-foreground">On hold — stamps and rewards are paused for now. Your stamps are kept.</p>}
      </button>
      {open && (
        <div className="grid gap-3">
          <CounterCode heading="Show this at the counter" qr={qr} alt="Card QR code" code={card.code} size="size-44" note={`Total stamps: ${card.total_stamps} · Rewards used: ${card.rewards_redeemed}`}>
            <div className="flex flex-wrap justify-center gap-2"><Button size="sm" variant="ghost" asChild><Link to="/stamp-card/$code" params={{ code: card.code }}>Open card page</Link></Button><Button size="sm" variant="ghost" onClick={remove}>Remove from wallet</Button></div>
          </CounterCode>
          {card.referral_enabled && card.active && <ShareWithFriend programId={card.program_id} refCode={card.ref_code} businessName={card.business_name} programName={card.program_name} reward={card.reward} referrerBonus={card.referrer_bonus_stamps} friendBonus={card.friend_bonus_stamps} friendsRewarded={card.friends_rewarded} />}
          <section className="glass rounded-2xl p-4">
            <h3 className="mb-2 text-sm font-semibold">History</h3>
            {card.history.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
              <ul className="divide-y divide-border text-sm">{card.history.map((h, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5"><span className="min-w-0 truncate">{KIND_LABEL[h.kind] ?? h.kind}{h.amount !== 0 && h.kind !== "enroll" ? ` · ${h.amount > 0 ? h.amount : `−${-h.amount}`}` : ""}{h.note ? ` · ${h.note}` : ""}</span><span className="text-xs text-muted-foreground">{new Date(h.at).toLocaleDateString()}</span></li>
              ))}</ul>
            )}
          </section>
        </div>
      )}
    </article>
  );
}
