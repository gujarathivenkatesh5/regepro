import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { toast } from "sonner";
import { ChevronDown, Gift, Loader2, LogOut, Mail, Phone, Plus, Stamp, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { PublicShell, publicHead } from "@/components/public/PublicShell";
import { ShareWithFriend } from "@/components/loyalty/ShareWithFriend";
import { CounterCode, cardAccent } from "@/components/loyalty/CustomerCardParts";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-auth";
import { db } from "@/lib/db";
import {
  cleanOtpCode,
  formatMobileFromLoginEmail,
  isValidOtpCode,
  isValidWalletMobile,
  normalizeMobileWithDialCode,
  passwordStrongEnough,
} from "@/lib/account-rules";
import { cardCodeFrom, loyaltyErrorMessage } from "@/lib/loyalty-stamps";
import { CARD_EVENT_LABEL as KIND_LABEL } from "@/lib/wallet-admin";
import { walletSignInWithMobile, walletSignUpWithMobile } from "@/lib/wallet-auth.functions";
import { ALL_COUNTRY_OPTIONS } from "@/lib/world-locale";
import { InstallApp } from "@/components/system/InstallApp";
import { publicOrigin } from "@/lib/public-origin";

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
  validateSearch: (s: Record<string, unknown>): { add?: string; step?: "code" } => {
    const add = typeof s["add"] === "string" ? cardCodeFrom(s["add"]) : null;
    const step = s["step"] === "code" ? "code" : undefined;
    return { ...(add ? { add } : {}), ...(step ? { step } : {}) };
  },
  head: () => publicHead("My loyalty wallet", "All your stamp cards and rewards in one place."),
  component: WalletPage,
});

function WalletPage() {
  const { user, loading } = useSession();
  const { add, step } = Route.useSearch();
  if (loading) return <PublicShell title="My wallet"><div className="glass h-40 animate-pulse rounded-2xl" /></PublicShell>;
  return user ? <WalletHome email={user.email ?? ""} add={add} /> : <WalletSignIn add={add} startWithCode={step === "code"} />;
}

function WalletSignIn({ add, startWithCode = false }: { add?: string | undefined; startWithCode?: boolean }) {
  const signInMobile = useServerFn(walletSignInWithMobile);
  const signUpMobile = useServerFn(walletSignUpWithMobile);
  const [method, setMethod] = useState<"mobile" | "email">(startWithCode ? "email" : "mobile");
  const [mobileMode, setMobileMode] = useState<"signin" | "signup">("signin");
  const [countryIso, setCountryIso] = useState("IN");
  const [mobile, setMobile] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [codeOnly, setCodeOnly] = useState(startWithCode);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const selectedDial = ALL_COUNTRY_OPTIONS.find((c) => c.iso === countryIso)?.dialCode ?? "91";
  const back = () => { const u = new URL("/wallet", window.location.origin); if (add) u.searchParams.set("add", add); return u.toString(); };
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);
  async function sendEmailOtp() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { toast.error("Please enter a valid email address"); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: back(), shouldCreateUser: true } });
    setBusy(false);
    if (error) toast.error(/rate|seconds/i.test(error.message) ? "Please wait a minute before asking for another link." : "Couldn't send the sign-in link. Please try again.");
    else { setOtp(""); setSent(true); setCodeOnly(false); setCooldown(60); }
  }
  async function submitEmail(e: FormEvent) {
    e.preventDefault();
    await sendEmailOtp();
  }
  async function verifyEmailOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { toast.error("Please enter the email address that received the code."); return; }
    const code = cleanOtpCode(otp);
    if (!isValidOtpCode(code)) { toast.error("Enter the 6-digit code from your email."); return; }
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: "email" });
    setBusy(false);
    if (error) toast.error("That code is invalid or expired. Check your latest email or resend it.");
  }
  async function submitMobile(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeMobileWithDialCode(mobile, selectedDial);
    if (!isValidWalletMobile(normalized)) {
      toast.error("Please enter a valid mobile number");
      return;
    }
    if (mobileMode === "signup" && !passwordStrongEnough(password)) {
      toast.error("Use at least 8 characters with a letter and a number");
      return;
    }
    if (!password) {
      toast.error("Enter your password");
      return;
    }
    setBusy(true);
    try {
      const tokens = mobileMode === "signup"
        ? await signUpMobile({ data: { mobile, dialCode: selectedDial, password, name: name.trim() } })
        : await signInMobile({ data: { mobile, dialCode: selectedDial, password } });
      const { error } = await supabase.auth.setSession(tokens);
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't sign in");
    } finally {
      setBusy(false);
    }
  }
  return (
    <PublicShell title="My loyalty wallet" subtitle="All your stamp cards and rewards, on any phone or computer">
      <InstallApp />
      {add && <p className="glass rounded-2xl p-4 text-center text-sm">Sign in to save card <span className="code-text">{add}</span> to your wallet.</p>}
      <div className="glass grid grid-cols-2 gap-1.5 rounded-2xl p-1.5" role="tablist" aria-label="Sign in method">
        <Button type="button" role="tab" aria-selected={method === "mobile"} variant={method === "mobile" ? "default" : "ghost"} onClick={() => { setMethod("mobile"); setSent(false); }}>
          <Phone className="size-4" /> Mobile number
        </Button>
        <Button type="button" role="tab" aria-selected={method === "email"} variant={method === "email" ? "default" : "ghost"} onClick={() => setMethod("email")}>
          <Mail className="size-4" /> Email link
        </Button>
      </div>
      {method === "mobile" ? (
        <form onSubmit={submitMobile} className="glass grid gap-3 rounded-2xl p-5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted/50 p-1">
            <Button type="button" size="sm" variant={mobileMode === "signin" ? "secondary" : "ghost"} onClick={() => setMobileMode("signin")}>Sign in</Button>
            <Button type="button" size="sm" variant={mobileMode === "signup" ? "secondary" : "ghost"} onClick={() => setMobileMode("signup")}>Create wallet</Button>
          </div>
          {mobileMode === "signup" && (
            <div className="grid gap-1.5">
              <Label htmlFor="w-name">Your name (optional)</Label>
              <Input id="w-name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="w-mobile">Mobile number</Label>
            <div className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-2">
              <select
                aria-label="Country dial code"
                className="h-10 rounded-md border border-input bg-background px-2 text-sm"
                value={countryIso}
                onChange={(e) => setCountryIso(e.target.value)}
              >
                {ALL_COUNTRY_OPTIONS.map((c) => (
                  <option key={c.iso} value={c.iso}>{c.iso} (+{c.dialCode})</option>
                ))}
              </select>
              <Input
                id="w-mobile"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder={countryIso === "IN" ? "98765 43210" : "Phone number"}
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">Works for India and international numbers (you can also type +country code).</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="w-password">Password</Label>
            <Input
              id="w-password"
              type="password"
              autoComplete={mobileMode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mobileMode === "signup" ? (
              <p className="text-xs text-muted-foreground">At least 8 characters with a letter and a number.</p>
            ) : (
              <p className="text-xs text-muted-foreground">Forgot your password? Contact the business or platform support to reset it.</p>
            )}
          </div>
          <Button type="submit" variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} {mobileMode === "signup" ? "Create wallet & continue" : "Sign in to my wallet"}
          </Button>
          <p className="text-xs text-muted-foreground">You don't need an account to collect stamps. Cards are added using your private card code so nobody can view your cards just by typing your number.</p>
        </form>
      ) : sent || codeOnly ? (
        <form onSubmit={verifyEmailOtp} className="glass grid gap-3 rounded-2xl p-5 text-center">
          <Mail className="mx-auto h-8 w-8 text-primary" />
          <p className="font-medium">{sent ? "Check your email" : "Enter your 6-digit sign-in code"}</p>
          <p className="text-sm text-muted-foreground">
            {sent ? (
              <>
                We sent a sign-in link and 6-digit code to{" "}
                <span className="font-medium text-foreground">{email}</span>. Open the link or enter
                the code below.
              </>
            ) : (
              "Enter the email address and 6-digit code from your sign-in email."
            )}
          </p>
          {codeOnly && (
            <div className="grid gap-1.5 text-left">
              <Label htmlFor="w-email-otp">Email</Label>
              <Input id="w-email-otp" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          )}
          <div className="grid justify-items-center gap-2 py-1">
            <InputOTP
              aria-label="6-digit sign-in code"
              maxLength={6}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={otp}
              onChange={(v) => setOtp(cleanOtpCode(v))}
            >
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <InputOTPSlot key={idx} index={idx} className="h-11 w-10 text-base font-semibold tabular-nums" />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </div>
          <Button type="submit" variant="hero" disabled={busy || !isValidOtpCode(otp)}>
            {busy && <Loader2 className="animate-spin" />} Verify code & open wallet
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <button
              type="button"
              className="text-primary hover:underline disabled:opacity-50 tabular-nums"
              disabled={busy || cooldown > 0}
              onClick={() => void sendEmailOtp()}
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend email"}
            </button>
            <button
              type="button"
              className="hover:text-foreground hover:underline"
              onClick={() => { setSent(false); setCodeOnly(false); setOtp(""); }}
            >
              Use another email
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={submitEmail} className="glass grid gap-3 rounded-2xl p-5">
          <div className="grid gap-1.5"><Label htmlFor="w-email">Email</Label><Input id="w-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <Button type="submit" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Email me a sign-in link & code</Button>
          <button
            type="button"
            className="text-center text-xs text-primary hover:underline"
            onClick={() => { setCodeOnly(true); setOtp(""); }}
          >
            I already have a 6-digit code
          </button>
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
  async function link(raw: string, quiet = false): Promise<boolean> {
    const c = cardCodeFrom(raw);
    if (!c) { toast.error("Enter the code shown under your card's QR"); return false; }
    setBusy(true);
    const { error } = await db.rpc("wallet_link_card", { _code: c });
    setBusy(false);
    if (error) { toast.error(loyaltyErrorMessage(error)); return false; }
    if (!quiet) toast.success("Card added to your wallet");
    setCode("");
    await qc.invalidateQueries({ queryKey: key });
    return true;
  }
  useEffect(() => {
    if (!add || tried.current === add) return;
    tried.current = add;
    void link(add).then((ok) => {
      if (ok) void navigate({ to: "/wallet", search: {}, replace: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [add]);
  const cards = data ?? [];
  const sum = (k: "stamps" | "rewards_available" | "rewards_redeemed") => cards.reduce((a, c) => a + c[k], 0);
  return (
    <PublicShell title="My loyalty wallet" subtitle={formatMobileFromLoginEmail(email) ?? email}>
      <InstallApp />
      <div className="grid grid-cols-3 gap-2 text-center">
        {[["Cards", cards.length], ["Rewards ready", sum("rewards_available")], ["Rewards used", sum("rewards_redeemed")]].map(([l, v]) => (
          <div key={l} className="glass rounded-2xl p-3"><p className="font-display text-2xl font-bold tabular-nums">{v}</p><p className="text-xs text-muted-foreground">{l}</p></div>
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
    void QRCode.toDataURL(`${publicOrigin()}/stamp-card/${card.code}`, { width: 420, margin: 1, errorCorrectionLevel: "M" }).then(setQr).catch(() => setQr(""));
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
          <div className="min-w-0"><p className="truncate text-[11px] font-semibold tracking-wide text-muted-foreground">{card.business_name}</p><p className="truncate text-base font-semibold">{card.program_name}</p><p className="truncate text-[13px] text-muted-foreground tabular-nums">{card.stamps} of {card.stamps_required} · {Math.max(0, card.stamps_required - card.stamps)} to go for {card.reward}</p></div>
          <ChevronDown className={`size-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-alt"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.round((card.stamps / Math.max(1, card.stamps_required)) * 100))}%`, ...accent?.bar }} /></div>
        {card.rewards_available > 0 && <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-success tabular-nums"><Gift className="size-4" /> {card.rewards_available} reward{card.rewards_available > 1 ? "s" : ""} ready</p>}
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
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5"><span className="min-w-0 truncate tabular-nums">{KIND_LABEL[h.kind] ?? h.kind}{h.amount !== 0 && h.kind !== "enroll" ? ` · ${h.amount > 0 ? h.amount : `−${-h.amount}`}` : ""}{h.note ? ` · ${h.note}` : ""}</span><span className="text-xs text-muted-foreground tabular-nums">{new Date(h.at).toLocaleDateString()}</span></li>
              ))}</ul>
            )}
          </section>
        </div>
      )}
    </article>
  );
}
