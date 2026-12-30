import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  ChevronDown,
  CreditCard,
  ExternalLink,
  Gift,
  Loader2,
  LogOut,
  Mail,
  Phone,
  Plus,
  Search,
  Stamp,
  Ticket,
  Trash2,
  UserRound,
  Wallet,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { PublicShell, publicHead } from "@/components/public/PublicShell";
import { AddToWallet } from "@/components/loyalty/AddToWallet";
import { ShareWithFriend } from "@/components/loyalty/ShareWithFriend";
import { CounterCode, cardAccent } from "@/components/loyalty/CustomerCardParts";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { usePortfolio } from "@/hooks/use-portfolio";
import { useWorkplaces } from "@/hooks/use-workplaces";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import {
  cleanOtpCode,
  formatMobileFromLoginEmail,
  isMobileLoginEmail,
  isValidOtpCode,
  isValidWalletMobile,
  normalizeMobileWithDialCode,
  passwordStrongEnough,
} from "@/lib/account-rules";
import { cardCodeFrom, loyaltyErrorMessage } from "@/lib/loyalty-stamps";
import { getCustomerVoucher, getVisitPack } from "@/lib/loyalty-public.functions";
import { getLoyaltyAccount } from "@/lib/loyalty-accounts.functions";
import { getPublicChallengeCard, getPublicSpinCard } from "@/lib/stamppass-public.functions";
import { remainingVisits } from "@/lib/visit-packs";
import { ACCOUNT_TYPES } from "@/lib/loyalty-accounts";
import { formatMoney } from "@/lib/crm-rules";
import { CARD_EVENT_LABEL as KIND_LABEL } from "@/lib/wallet-admin";
import {
  walletGetProfile,
  walletSignInWithMobile,
  walletSignUpWithMobile,
  walletUpdateProfile,
} from "@/lib/wallet-auth.functions";
import {
  buildWalletMetadata,
  isValidOptionalDob,
  isValidOptionalEmail,
  todayIsoDate,
} from "@/lib/wallet-profile";
import {
  extractPassCodeAndKind,
  filterWalletCards,
  passRoutePath,
  readRecentWalletAccounts,
  readSavedPasses,
  rememberWalletAccount,
  removeRecentWalletAccount,
  removeSavedPassEntry,
  savePassEntry,
  type PassKind,
  type RecentWalletAccount,
  type SavedPassEntry,
  type WalletStatusFilter,
} from "@/lib/wallet-passbook";
import { hasAnyAdminAccess } from "@/lib/platform-admin";
import { ALL_COUNTRY_OPTIONS } from "@/lib/world-locale";
import { InstallApp } from "@/components/system/InstallApp";
import { BrowserPermissionsCard } from "@/components/shared/BrowserPermissionsCard";
import {
  LIVE_SYNC_CHANNEL_NAME,
  LIVE_SYNC_LOCAL_EVENT,
  LIVE_SYNC_STORAGE_KEY,
  emitLiveSync,
  parseLiveSyncPayload,
} from "@/lib/live-sync";
import { publicOrigin } from "@/lib/public-origin";
import { cn } from "@/lib/utils";

type WalletCard = {
  code: string;
  ref_code: string;
  name: string;
  stamps: number;
  total_stamps: number;
  rewards_available: number;
  rewards_redeemed: number;
  program_id: string;
  program_name: string;
  reward: string;
  stamps_required: number;
  color: string;
  active: boolean;
  referral_enabled: boolean;
  referrer_bonus_stamps: number;
  friend_bonus_stamps: number;
  business_name: string;
  logo_url: string | null;
  friends_rewarded: number;
  frozen?: boolean;
  history: { kind: string; amount: number; note: string; at: string }[];
};

const PENDING_WALLET_PROFILE_KEY = "rgp-pending-wallet-profile";

const PASS_KIND_LABEL: Record<SavedPassEntry["kind"], string> = {
  pack: "Visit pack",
  voucher: "Coupon / Voucher",
  account: "Balance / Membership",
  spin: "Spin-to-Win",
  challenge: "Streak challenge",
};

const VALID_PASS_KINDS = new Set<PassKind>(["stamp", "pack", "voucher", "account", "spin", "challenge"]);

function formatAccountSubtitle(acct: { type: string; tier: string; balance: number; currency?: string }): string {
  if (acct.type === "membership") return acct.tier;
  if (acct.type === "points") return `${acct.balance} pts`;
  if (acct.type === "rewards") return `${acct.balance} rewards`;
  return formatMoney(Number(acct.balance), acct.currency || "INR");
}

function savedPassBadgeLabel(p: SavedPassEntry): string {
  if (p.kind === "account" && p.cardType) {
    return ACCOUNT_TYPES.find((t) => t.id === p.cardType)?.label ?? PASS_KIND_LABEL.account;
  }
  return PASS_KIND_LABEL[p.kind];
}

export const Route = createFileRoute("/wallet")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { add?: string; kind?: PassKind; step?: "code" } => {
    const add = typeof s["add"] === "string" ? cardCodeFrom(s["add"]) : null;
    const rawKind = typeof s["kind"] === "string" ? s["kind"] : "";
    const kind = VALID_PASS_KINDS.has(rawKind as PassKind) ? (rawKind as PassKind) : undefined;
    const step = s["step"] === "code" ? "code" : undefined;
    return { ...(add ? { add } : {}), ...(kind ? { kind } : {}), ...(step ? { step } : {}) };
  },
  head: () => publicHead("My loyalty wallet", "All your stamp cards, passes and rewards in one place."),
  component: WalletPage,
});

function WalletPage() {
  const { user, loading } = useSession();
  const { add, kind, step } = Route.useSearch();
  if (loading) {
    return (
      <PublicShell title="My wallet">
        <div className="h-40 animate-pulse rounded-xl border border-border bg-card" />
      </PublicShell>
    );
  }
  return user ? (
    <WalletHome userId={user.id} email={user.email ?? ""} add={add} addKindHint={kind} />
  ) : (
    <WalletSignIn add={add} startWithCode={step === "code"} />
  );
}

function WalletAuthPanel({
  add,
  startWithCode = false,
  initialAccount,
  onSignedIn,
}: {
  add?: string | undefined;
  startWithCode?: boolean;
  initialAccount?: RecentWalletAccount | null;
  onSignedIn?: () => void;
}) {
  const signInMobile = useServerFn(walletSignInWithMobile);
  const signUpMobile = useServerFn(walletSignUpWithMobile);
  const updateProfileFn = useServerFn(walletUpdateProfile);
  const [recentAccounts, setRecentAccounts] = useState<RecentWalletAccount[]>(() =>
    readRecentWalletAccounts(),
  );
  const [method, setMethod] = useState<"mobile" | "email">(
    initialAccount?.type ?? (startWithCode ? "email" : "mobile"),
  );
  const [mobileMode, setMobileMode] = useState<"signin" | "signup">("signin");
  const [emailMode, setEmailMode] = useState<"signin" | "signup">("signin");
  const [countryIso, setCountryIso] = useState(initialAccount?.countryIso ?? "IN");
  const [mobile, setMobile] = useState(
    initialAccount?.type === "mobile" ? initialAccount.identifier : "",
  );
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState(
    initialAccount?.type === "email" ? initialAccount.identifier : "",
  );
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [codeOnly, setCodeOnly] = useState(startWithCode);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const selectedDial = ALL_COUNTRY_OPTIONS.find((c) => c.iso === countryIso)?.dialCode ?? "91";
  const maxDob = todayIsoDate();

  useEffect(() => {
    if (!initialAccount) return;
    setMethod(initialAccount.type);
    if (initialAccount.type === "mobile") {
      setCountryIso(initialAccount.countryIso ?? "IN");
      setMobile(initialAccount.identifier);
      setMobileMode("signin");
    } else {
      setEmail(initialAccount.identifier);
      setSent(false);
      setCodeOnly(false);
    }
    setPassword("");
  }, [initialAccount]);

  const back = () => {
    const u = new URL("/wallet", window.location.origin);
    if (add) u.searchParams.set("add", add);
    return u.toString();
  };

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  function applySavedAccount(acc: RecentWalletAccount) {
    setMethod(acc.type);
    setPassword("");
    if (acc.type === "mobile") {
      setCountryIso(acc.countryIso ?? "IN");
      setMobile(acc.identifier);
      setMobileMode("signin");
    } else {
      setEmail(acc.identifier);
      setSent(false);
      setCodeOnly(false);
    }
  }

  async function sendEmailOtp() {
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (emailMode === "signup") {
      if (mobile.trim()) {
        const normalized = normalizeMobileWithDialCode(mobile, selectedDial);
        if (!isValidWalletMobile(normalized)) {
          toast.error("Please enter a valid mobile number or leave it blank");
          return;
        }
      }
      if (!isValidOptionalDob(dob, maxDob)) {
        toast.error("Please enter a valid date of birth (not in the future) or leave it blank");
        return;
      }
    }
    const mobileNormalized =
      emailMode === "signup" && mobile.trim()
        ? normalizeMobileWithDialCode(mobile, selectedDial)
        : "";
    const meta =
      emailMode === "signup"
        ? buildWalletMetadata({
            name,
            mobileWithPlus: mobileNormalized ? `+${mobileNormalized}` : "",
            dob,
          })
        : {};
    if (emailMode === "signup" && (name.trim() || mobile.trim() || dob.trim())) {
      try {
        window.sessionStorage.setItem(
          PENDING_WALLET_PROFILE_KEY,
          JSON.stringify({
            email: cleanEmail.toLowerCase(),
            name: name.trim(),
            mobile: mobile.trim(),
            dialCode: selectedDial,
            dob: dob.trim(),
          }),
        );
      } catch {
        /* sessionStorage unavailable */
      }
    }
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        emailRedirectTo: back(),
        shouldCreateUser: true,
        ...(Object.keys(meta).length > 0 ? { data: meta } : {}),
      },
    });
    setBusy(false);
    if (error) {
      toast.error(
        /rate|seconds/i.test(error.message)
          ? "Please wait a minute before asking for another link."
          : "Couldn't send the sign-in link. Please try again.",
      );
    } else {
      setOtp("");
      setSent(true);
      setCodeOnly(false);
      setCooldown(60);
    }
  }

  async function submitEmail(e: FormEvent) {
    e.preventDefault();
    await sendEmailOtp();
  }

  async function verifyEmailOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error("Please enter the email address that received the code.");
      return;
    }
    const code = cleanOtpCode(otp);
    if (!isValidOtpCode(code)) {
      toast.error("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: code,
      type: "email",
    });
    setBusy(false);
    if (error) {
      toast.error("That code is invalid or expired. Check your latest email or resend it.");
      return;
    }
    if (emailMode === "signup" && (name.trim() || mobile.trim() || dob.trim())) {
      await updateProfileFn({
        data: {
          name: name.trim(),
          email: email.trim(),
          mobile: mobile.trim(),
          dialCode: selectedDial,
          dob: dob.trim(),
        },
      }).catch(() => undefined);
      try {
        window.sessionStorage.removeItem(PENDING_WALLET_PROFILE_KEY);
      } catch {
        /* ignore */
      }
    }
    setRecentAccounts(rememberWalletAccount({ type: "email", identifier: email.trim() }));
    toast.success("Switched wallet");
    onSignedIn?.();
  }

  async function submitMobile(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeMobileWithDialCode(mobile, selectedDial);
    if (!isValidWalletMobile(normalized)) {
      toast.error("Please enter a valid mobile number");
      return;
    }
    if (mobileMode === "signup") {
      if (!passwordStrongEnough(password)) {
        toast.error("Use at least 8 characters with a letter and a number");
        return;
      }
      if (!isValidOptionalEmail(email)) {
        toast.error("Please enter a valid email address or leave it blank");
        return;
      }
      if (!isValidOptionalDob(dob, maxDob)) {
        toast.error("Please enter a valid date of birth (not in the future) or leave it blank");
        return;
      }
    }
    if (!password) {
      toast.error("Enter your password");
      return;
    }
    setBusy(true);
    try {
      const tokens =
        mobileMode === "signup"
          ? await signUpMobile({
              data: {
                mobile,
                dialCode: selectedDial,
                password,
                name: name.trim(),
                email: email.trim(),
                dob: dob.trim(),
              },
            })
          : await signInMobile({ data: { mobile, dialCode: selectedDial, password } });
      const { error } = await supabase.auth.setSession(tokens);
      if (error) throw error;
      setRecentAccounts(
        rememberWalletAccount({
          type: "mobile",
          identifier: normalized,
          dialCode: selectedDial,
          countryIso,
        }),
      );
      toast.success(mobileMode === "signup" ? "Wallet created" : "Wallet opened");
      onSignedIn?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      {recentAccounts.length > 0 && (
        <div className="rounded-xl border border-border bg-surface-alt p-3.5">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Saved wallet accounts on this device
          </p>
          <div className="grid gap-1.5">
            {recentAccounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
              >
                <button
                  type="button"
                  onClick={() => applySavedAccount(acc)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-sm hover:text-primary"
                >
                  {acc.type === "mobile" ? (
                    <Phone className="size-3.5 shrink-0 text-primary" />
                  ) : (
                    <Mail className="size-3.5 shrink-0 text-primary" />
                  )}
                  <span className="truncate font-medium text-foreground">{acc.maskedLabel}</span>
                </button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7 text-muted-foreground hover:text-destructive"
                  aria-label={`Remove saved ${acc.maskedLabel}`}
                  onClick={() => setRecentAccounts(removeRecentWalletAccount(acc.id))}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div
        className="flex w-full gap-1 rounded-xl border border-border bg-surface-alt p-1"
        role="tablist"
        aria-label="Sign in method"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={method === "mobile"}
          variant={method === "mobile" ? "default" : "ghost"}
          className="h-auto min-h-9 min-w-0 flex-1 whitespace-normal px-2.5 py-1.5 text-center text-sm leading-tight"
          onClick={() => {
            setMethod("mobile");
            setSent(false);
          }}
        >
          <Phone className="size-4 shrink-0" /> Mobile number
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={method === "email"}
          variant={method === "email" ? "default" : "ghost"}
          className="h-auto min-h-9 min-w-0 flex-1 whitespace-normal px-2.5 py-1.5 text-center text-sm leading-tight"
          onClick={() => setMethod("email")}
        >
          <Mail className="size-4 shrink-0" /> Email link
        </Button>
      </div>

      {method === "mobile" ? (
        <form onSubmit={submitMobile} className="grid gap-3.5 rounded-xl border border-border bg-card p-4 text-left sm:p-5">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-alt p-1">
            <Button
              type="button"
              size="sm"
              className="h-8 whitespace-nowrap"
              variant={mobileMode === "signin" ? "secondary" : "ghost"}
              onClick={() => setMobileMode("signin")}
            >
              Sign in
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 whitespace-nowrap"
              variant={mobileMode === "signup" ? "secondary" : "ghost"}
              onClick={() => setMobileMode("signup")}
            >
              Create wallet
            </Button>
          </div>
          {mobileMode === "signup" && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="w-name">Your name (optional)</Label>
                <Input
                  id="w-name"
                  autoComplete="name"
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2 sm:gap-2.5">
                <div className="grid gap-1.5">
                  <Label htmlFor="w-signup-email">Email (optional)</Label>
                  <Input
                    id="w-signup-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    maxLength={255}
                    className="h-9 py-0 leading-normal"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="w-signup-dob">Date of birth (optional)</Label>
                  <Input
                    id="w-signup-dob"
                    type="date"
                    max={maxDob}
                    autoComplete="bday"
                    className="h-9 py-0 leading-normal"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                  />
                </div>
              </div>
            </>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="w-mobile">Mobile number</Label>
            <div className="grid grid-cols-1 items-center gap-2 min-[400px]:grid-cols-[minmax(0,8.25rem)_minmax(0,1fr)]">
              <div className="relative">
                <select
                  aria-label="Country dial code"
                  className="h-9 w-full appearance-none rounded-lg border border-input bg-card py-0 pl-2.5 pr-7 text-base leading-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 md:text-sm"
                  value={countryIso}
                  onChange={(e) => setCountryIso(e.target.value)}
                >
                  {ALL_COUNTRY_OPTIONS.map((c) => (
                    <option key={c.iso} value={c.iso}>
                      {c.iso} (+{c.dialCode})
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
              </div>
              <Input
                id="w-mobile"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                className="h-9 py-0 leading-normal"
                placeholder={countryIso === "IN" ? "98765 43210" : "Phone number"}
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </div>
            <p className="text-left text-xs leading-relaxed text-muted-foreground">
              Works for India and international numbers (you can also type +country code).
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="w-password">Password</Label>
            <Input
              id="w-password"
              type="password"
              className="h-9 py-0 leading-normal"
              autoComplete={mobileMode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mobileMode === "signup" ? (
              <p className="text-left text-xs leading-relaxed text-muted-foreground">
                At least 8 characters with a letter and a number.
              </p>
            ) : (
              <p className="text-left text-xs leading-relaxed text-muted-foreground">
                Forgot your password? Contact the business or platform support to reset it.
              </p>
            )}
          </div>
          <Button type="submit" className="h-10" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}{" "}
            {mobileMode === "signup" ? "Create wallet & continue" : "Sign in to this wallet"}
          </Button>
          <p className="text-left text-xs leading-relaxed text-muted-foreground">
            Cards are added strictly with your private card code so nobody can inspect your wallet just by knowing a number.
          </p>
        </form>
      ) : sent || codeOnly ? (
        <form
          onSubmit={verifyEmailOtp}
          className="grid gap-3 rounded-xl border border-border bg-card p-5 text-center"
        >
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
              <Input
                id="w-email-otp"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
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
                  <InputOTPSlot
                    key={idx}
                    index={idx}
                    className="h-11 w-10 text-base font-semibold tabular-nums"
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </div>
          <Button type="submit" disabled={busy || !isValidOtpCode(otp)}>
            {busy && <Loader2 className="animate-spin" />} Verify code &amp; open wallet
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
              onClick={() => {
                setSent(false);
                setCodeOnly(false);
                setOtp("");
              }}
            >
              Use another email
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={submitEmail} className="grid gap-3.5 rounded-xl border border-border bg-card p-4 text-left sm:p-5">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-alt p-1">
            <Button
              type="button"
              size="sm"
              className="h-8 whitespace-nowrap"
              variant={emailMode === "signin" ? "secondary" : "ghost"}
              onClick={() => setEmailMode("signin")}
            >
              Sign in
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 whitespace-nowrap"
              variant={emailMode === "signup" ? "secondary" : "ghost"}
              onClick={() => setEmailMode("signup")}
            >
              Create wallet
            </Button>
          </div>
          {emailMode === "signup" && (
            <div className="grid gap-1.5">
              <Label htmlFor="w-email-name">Your name (optional)</Label>
              <Input
                id="w-email-name"
                autoComplete="name"
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="w-email">Email</Label>
            <Input
              id="w-email"
              type="email"
              autoComplete="email"
              className="h-9 py-0 leading-normal"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {emailMode === "signup" && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="w-email-mobile">Mobile number (optional)</Label>
                <div className="grid grid-cols-1 items-center gap-2 min-[400px]:grid-cols-[minmax(0,8.25rem)_minmax(0,1fr)]">
                  <div className="relative">
                    <select
                      aria-label="Country dial code"
                      className="h-9 w-full appearance-none rounded-lg border border-input bg-card py-0 pl-2.5 pr-7 text-base leading-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 md:text-sm"
                      value={countryIso}
                      onChange={(e) => setCountryIso(e.target.value)}
                    >
                      {ALL_COUNTRY_OPTIONS.map((c) => (
                        <option key={c.iso} value={c.iso}>
                          {c.iso} (+{c.dialCode})
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden
                    />
                  </div>
                  <Input
                    id="w-email-mobile"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    className="h-9 py-0 leading-normal"
                    placeholder={countryIso === "IN" ? "98765 43210" : "Phone number"}
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="w-email-dob">Date of birth (optional — for birthday treats)</Label>
                <Input
                  id="w-email-dob"
                  type="date"
                  max={maxDob}
                  autoComplete="bday"
                  className="h-9 py-0 leading-normal"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </div>
            </>
          )}
          <Button type="submit" className="h-10" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Email me a sign-in link &amp; code
          </Button>
          <button
            type="button"
            className="text-center text-xs text-primary hover:underline"
            onClick={() => {
              setCodeOnly(true);
              setOtp("");
            }}
          >
            I already have a 6-digit code
          </button>
          <p className="text-left text-xs leading-relaxed text-muted-foreground">
            No password needed. You don&apos;t need an account to collect stamps; the wallet just keeps your cards together.
          </p>
        </form>
      )}
    </div>
  );
}

function WalletSignIn({ add, startWithCode = false }: { add?: string | undefined; startWithCode?: boolean }) {
  return (
    <PublicShell
      title="My loyalty wallet"
      subtitle="All your stamp cards, visit packs, vouchers and rewards on any phone or computer"
    >
      <InstallApp />
      <BrowserPermissionsCard compact profile="wallet" />
      {add && (
        <p className="rounded-xl border border-border bg-card p-4 text-center text-sm">
          Sign in to save card <span className="code-text">{add}</span> to your wallet.
        </p>
      )}
      <WalletAuthPanel add={add} startWithCode={startWithCode} />
    </PublicShell>
  );
}

function WalletHome({
  userId,
  email,
  add,
  addKindHint,
}: {
  userId: string;
  email: string;
  add?: string | undefined;
  addKindHint?: PassKind | undefined;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fetchPack = useServerFn(getVisitPack);
  const fetchVoucher = useServerFn(getCustomerVoucher);
  const fetchLoyaltyAcct = useServerFn(getLoyaltyAccount);
  const fetchSpinCard = useServerFn(getPublicSpinCard);
  const fetchChallengeCard = useServerFn(getPublicChallengeCard);
  const getProfileFn = useServerFn(walletGetProfile);
  const updateProfileFn = useServerFn(walletUpdateProfile);

  const { data: access } = usePlatformAccess(userId);
  const { data: portfolio = [] } = usePortfolio();
  const { data: workplaces = [] } = useWorkplaces();
  const { data: orgs = [] } = useQuery({
    queryKey: ["my-orgs"],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_organizations");
      if (error) throw error;
      return data ?? [];
    },
  });
  const showAdmin = !!access && hasAnyAdminAccess(access);
  const hasAppWorkspace = showAdmin || portfolio.length > 0 || workplaces.length > 0 || orgs.length > 0;

  const key = ["wallet-cards", userId];
  const { data, error, isLoading } = useQuery({
    queryKey: key,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await db.rpc("wallet_my_cards");
      if (error) throw error;
      return (data ?? []) as WalletCard[];
    },
  });

  const [savedPasses, setSavedPasses] = useState<SavedPassEntry[]>(() => readSavedPasses(userId));
  useEffect(() => {
    setSavedPasses(readSavedPasses(userId));
  }, [userId]);

  useEffect(() => {
    const mobile = formatMobileFromLoginEmail(email);
    if (mobile && isMobileLoginEmail(email)) {
      rememberWalletAccount({ type: "mobile", identifier: mobile.replace(/\D/g, "") });
    } else if (email) {
      rememberWalletAccount({ type: "email", identifier: email });
    }
  }, [email]);

  const [passFilter, setPassFilter] = useState<"all" | PassKind>("all");
  const [selectedBusiness, setSelectedBusiness] = useState("__all__");
  const [statusFilter, setStatusFilter] = useState<WalletStatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [addKind, setAddKind] = useState<PassKind>("stamp");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileCountryIso, setProfileCountryIso] = useState("IN");
  const [profileForm, setProfileForm] = useState({ name: "", email: "", mobile: "", dob: "", isMobileOnlyEmail: false });
  const tried = useRef<string | null>(null);
  const profileDial = ALL_COUNTRY_OPTIONS.find((c) => c.iso === profileCountryIso)?.dialCode ?? "91";

  const profileQuery = useQuery({
    queryKey: ["wallet-profile", userId],
    enabled: !!userId && profileOpen,
    queryFn: () => getProfileFn(),
  });

  useEffect(() => {
    if (!profileQuery.data) return;
    setProfileForm({
      name: profileQuery.data.name,
      email: profileQuery.data.email,
      mobile: profileQuery.data.mobile,
      dob: profileQuery.data.dob,
      isMobileOnlyEmail: profileQuery.data.isMobileOnlyEmail,
    });
  }, [profileQuery.data]);

  // Flush optional profile entered on Email "Create wallet" after magic-link return.
  useEffect(() => {
    if (!userId || !email) return;
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(PENDING_WALLET_PROFILE_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const pending = JSON.parse(raw) as {
        email?: string;
        name?: string;
        mobile?: string;
        dialCode?: string;
        dob?: string;
      };
      if (pending.email && pending.email.toLowerCase() === email.trim().toLowerCase()) {
        window.sessionStorage.removeItem(PENDING_WALLET_PROFILE_KEY);
        void updateProfileFn({
          data: {
            name: pending.name ?? "",
            email: pending.email,
            mobile: pending.mobile ?? "",
            dialCode: pending.dialCode ?? "91",
            dob: pending.dob ?? "",
          },
        }).catch(() => undefined);
      }
    } catch {
      try {
        window.sessionStorage.removeItem(PENDING_WALLET_PROFILE_KEY);
      } catch {
        /* ignore */
      }
    }
  }, [userId, email, updateProfileFn]);

  async function saveWalletProfile(e: FormEvent) {
    e.preventDefault();
    if (!isValidOptionalEmail(profileForm.email)) {
      toast.error("Please enter a valid email address or leave it blank.");
      return;
    }
    if (!isValidOptionalDob(profileForm.dob)) {
      toast.error("Please enter a valid date of birth (not in the future) or leave it blank.");
      return;
    }
    setProfileBusy(true);
    try {
      const res = await updateProfileFn({
        data: {
          name: profileForm.name,
          email: profileForm.email,
          mobile: profileForm.mobile,
          dialCode: profileDial,
          dob: profileForm.dob,
        },
      });
      setProfileForm({
        name: res.name,
        email: res.email,
        mobile: res.mobile,
        dob: res.dob,
        isMobileOnlyEmail: res.isMobileOnlyEmail,
      });
      await qc.invalidateQueries({ queryKey: ["wallet-profile", userId] });
      toast.success("Wallet profile saved");
      setProfileOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function link(raw: string, quiet = false, suppressError = false): Promise<boolean> {
    const c = cardCodeFrom(raw);
    if (!c) {
      if (!suppressError) toast.error("Enter the code shown under your card's QR");
      return false;
    }
    setBusy(true);
    const { error } = await db.rpc("wallet_link_card", { _code: c });
    setBusy(false);
    if (error) {
      if (!suppressError) toast.error(loyaltyErrorMessage(error));
      return false;
    }
    if (!quiet) toast.success("Stamp card added to your wallet");
    setCode("");
    await qc.invalidateQueries({ queryKey: key });
    emitLiveSync({ userId, domains: ["loyalty", "notifications"] });
    return true;
  }

  // Refresh live balances/titles for saved passes and prune passes confirmed deleted by the server.
  const refreshSavedPasses = useCallback(async (isCancelled?: () => boolean) => {
    const entries = readSavedPasses(userId);
    if (!userId || entries.length === 0) return;
    for (const entry of entries) {
      if (isCancelled?.()) return;
      try {
        if (entry.kind === "pack") {
          const pack = await fetchPack({ data: { code: entry.code } });
          if (isCancelled?.()) return;
          if (!pack) {
            setSavedPasses(removeSavedPassEntry(userId, entry.kind, entry.code));
            continue;
          }
          setSavedPasses(
            savePassEntry(userId, {
              kind: "pack",
              code: pack.code,
              title: pack.program_name,
              businessName: pack.business_name,
              subtitle: `${remainingVisits(pack)} of ${pack.visits_total} visits left`,
            }),
          );
        } else if (entry.kind === "voucher") {
          const v = await fetchVoucher({ data: { code: entry.code } });
          if (isCancelled?.()) return;
          if (!v) {
            setSavedPasses(removeSavedPassEntry(userId, entry.kind, entry.code));
            continue;
          }
          setSavedPasses(
            savePassEntry(userId, {
              kind: "voucher",
              code: v.code,
              title: v.title,
              businessName: v.business_name,
              subtitle:
                v.reward ||
                (v.value
                  ? v.discount_type === "percent"
                    ? `${v.value}% off`
                    : formatMoney(Number(v.value), v.currency || "INR")
                  : v.status),
            }),
          );
        } else if (entry.kind === "spin") {
          const spin = await fetchSpinCard({ data: { code: entry.code } });
          if (isCancelled?.()) return;
          if (!spin) {
            setSavedPasses(removeSavedPassEntry(userId, entry.kind, entry.code));
            continue;
          }
          setSavedPasses(
            savePassEntry(userId, {
              kind: "spin",
              code: spin.code,
              title: spin.program_name,
              businessName: spin.business_name,
              subtitle: `${spin.visits_balance}/${spin.visits_per_spin} visits`,
            }),
          );
        } else if (entry.kind === "challenge") {
          const chal = await fetchChallengeCard({ data: { code: entry.code } });
          if (isCancelled?.()) return;
          if (!chal) {
            setSavedPasses(removeSavedPassEntry(userId, entry.kind, entry.code));
            continue;
          }
          setSavedPasses(
            savePassEntry(userId, {
              kind: "challenge",
              code: chal.code,
              title: chal.program_name,
              businessName: chal.business_name,
              subtitle: `${chal.balance}/${chal.days} days`,
            }),
          );
        } else {
          const acct = await fetchLoyaltyAcct({ data: { code: entry.code } });
          if (isCancelled?.()) return;
          if (!acct) {
            setSavedPasses(removeSavedPassEntry(userId, entry.kind, entry.code));
            continue;
          }
          setSavedPasses(
            savePassEntry(userId, {
              kind: "account",
              code: acct.code,
              title: acct.program_name,
              businessName: acct.business_name,
              cardType: acct.type,
              subtitle: formatAccountSubtitle(acct),
            }),
          );
        }
      } catch {
        // Keep cached pass entry on transient network/server failure.
      }
    }
  }, [fetchChallengeCard, fetchLoyaltyAcct, fetchPack, fetchSpinCard, fetchVoucher, userId]);

  const refreshedPassbookRef = useRef<string | null>(null);
  useEffect(() => {
    if (!userId || refreshedPassbookRef.current === userId) return;
    refreshedPassbookRef.current = userId;
    let cancelled = false;
    void refreshSavedPasses(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [userId, refreshSavedPasses]);

  const lastWalletSyncAtRef = useRef(0);
  useEffect(() => {
    if (!userId || typeof window === "undefined") return;
    let cancelled = false;

    const triggerLiveWalletRefresh = (force = false) => {
      const now = Date.now();
      if (!force && now - lastWalletSyncAtRef.current < 2000) return;
      lastWalletSyncAtRef.current = now;
      void qc.invalidateQueries({ queryKey: ["wallet-cards", userId] });
      void refreshSavedPasses(() => cancelled);
    };

    const handleSyncPayload = (raw: unknown) => {
      const parsed = parseLiveSyncPayload(raw);
      if (!parsed) return;
      if (!parsed.domains.includes("loyalty") && !parsed.domains.includes("all")) return;
      triggerLiveWalletRefresh(true);
    };

    const onLocalSync = (event: Event) => {
      handleSyncPayload((event as CustomEvent).detail);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LIVE_SYNC_STORAGE_KEY || !event.newValue) return;
      handleSyncPayload(event.newValue);
    };
    const onFocus = () => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        triggerLiveWalletRefresh();
      }
    };
    const onPageShow = () => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        triggerLiveWalletRefresh();
      }
    };
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        triggerLiveWalletRefresh();
      }
    };
    const onOnline = () => {
      triggerLiveWalletRefresh(true);
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(LIVE_SYNC_CHANNEL_NAME);
        channel.onmessage = (event: MessageEvent) => handleSyncPayload(event.data);
      }
    } catch {
      channel = null;
    }

    window.addEventListener(LIVE_SYNC_LOCAL_EVENT, onLocalSync);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", onOnline);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }

    return () => {
      cancelled = true;
      if (channel) {
        try {
          channel.close();
        } catch {
          // Ignore close errors.
        }
      }
      window.removeEventListener(LIVE_SYNC_LOCAL_EVENT, onLocalSync);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", onOnline);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
  }, [qc, refreshSavedPasses, userId]);

  async function saveNonStampByCode(targetCode: string, order: PassKind[], silent = false): Promise<boolean> {
    for (const candidate of order) {
      if (candidate === "stamp") {
        const ok = await link(targetCode, silent, order.length > 1);
        if (ok) return true;
        if (order.length === 1) return false;
        continue;
      }
      if (candidate === "pack") {
        const pack = await fetchPack({ data: { code: targetCode } });
        if (pack) {
          setSavedPasses(
            savePassEntry(userId, {
              kind: "pack",
              code: pack.code,
              title: pack.program_name,
              businessName: pack.business_name,
              subtitle: `${remainingVisits(pack)} of ${pack.visits_total} visits left`,
            }),
          );
          setCode("");
          setPassFilter("pack");
          emitLiveSync({ userId, domains: ["loyalty", "notifications"] });
          if (!silent) toast.success(`Saved visit pack from ${pack.business_name}`);
          return true;
        }
      } else if (candidate === "voucher") {
        const v = await fetchVoucher({ data: { code: targetCode } });
        if (v) {
          setSavedPasses(
            savePassEntry(userId, {
              kind: "voucher",
              code: v.code,
              title: v.title,
              businessName: v.business_name,
              subtitle:
                v.reward ||
                (v.value
                  ? v.discount_type === "percent"
                    ? `${v.value}% off`
                    : formatMoney(Number(v.value), v.currency || "INR")
                  : v.status),
            }),
          );
          setCode("");
          setPassFilter("voucher");
          emitLiveSync({ userId, domains: ["loyalty", "notifications"] });
          if (!silent) toast.success(`Saved voucher from ${v.business_name}`);
          return true;
        }
      } else if (candidate === "spin") {
        const spin = await fetchSpinCard({ data: { code: targetCode } });
        if (spin) {
          setSavedPasses(
            savePassEntry(userId, {
              kind: "spin",
              code: spin.code,
              title: spin.program_name,
              businessName: spin.business_name,
              subtitle: `${spin.visits_balance}/${spin.visits_per_spin} visits`,
            }),
          );
          setCode("");
          setPassFilter("spin");
          emitLiveSync({ userId, domains: ["loyalty", "notifications"] });
          if (!silent) toast.success(`Saved Spin-to-Win card from ${spin.business_name}`);
          return true;
        }
      } else if (candidate === "challenge") {
        const chal = await fetchChallengeCard({ data: { code: targetCode } });
        if (chal) {
          setSavedPasses(
            savePassEntry(userId, {
              kind: "challenge",
              code: chal.code,
              title: chal.program_name,
              businessName: chal.business_name,
              subtitle: `${chal.balance}/${chal.days} days`,
            }),
          );
          setCode("");
          setPassFilter("challenge");
          emitLiveSync({ userId, domains: ["loyalty", "notifications"] });
          if (!silent) toast.success(`Saved challenge card from ${chal.business_name}`);
          return true;
        }
      } else {
        const acct = await fetchLoyaltyAcct({ data: { code: targetCode } });
        if (acct) {
          setSavedPasses(
            savePassEntry(userId, {
              kind: "account",
              code: acct.code,
              title: acct.program_name,
              businessName: acct.business_name,
              cardType: acct.type,
              subtitle: formatAccountSubtitle(acct),
            }),
          );
          setCode("");
          setPassFilter("account");
          emitLiveSync({ userId, domains: ["loyalty", "notifications"] });
          if (!silent) toast.success(`Saved ${ACCOUNT_TYPES.find((t) => t.id === acct.type)?.label ?? "loyalty card"} from ${acct.business_name}`);
          return true;
        }
      }
    }
    return false;
  }

  async function addPass(e: FormEvent) {
    e.preventDefault();
    const parsed = extractPassCodeAndKind(code);
    if (!parsed) {
      toast.error("Enter a 6–12 character pass code or paste the pass link.");
      return;
    }
    const order: PassKind[] = parsed.hintedKind
      ? [parsed.hintedKind]
      : [addKind, ...(["stamp", "pack", "voucher", "account", "spin", "challenge"] as PassKind[]).filter((k) => k !== addKind)];

    setBusy(true);
    try {
      const saved = await saveNonStampByCode(parsed.code, order);
      if (!saved && (!parsed.hintedKind || parsed.hintedKind !== "stamp")) {
        toast.error("No stamp card, visit pack, coupon, gift, points, prepaid, membership, rewards, spin, or challenge card found for that code.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not check that pass code");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!add || tried.current === add) return;
    tried.current = add;
    const targetOrder: PassKind[] = addKindHint && addKindHint !== "stamp" ? [addKindHint] : ["stamp"];
    void (async () => {
      const ok = targetOrder[0] === "stamp"
        ? await link(add)
        : await saveNonStampByCode(add, targetOrder);
      if (ok) void navigate({ to: "/wallet", search: {}, replace: true });
      else if (targetOrder[0] !== "stamp") toast.error("That pass couldn't be found.");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [add, addKindHint]);

  const cards = data ?? [];
  const businessesInWallet = useMemo(() => {
    const names = new Set<string>();
    for (const c of cards) if (c.business_name) names.add(c.business_name);
    for (const p of savedPasses) if (p.businessName) names.add(p.businessName);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [cards, savedPasses]);

  const filteredCards = useMemo(
    () =>
      passFilter === "all" || passFilter === "stamp"
        ? filterWalletCards(cards, {
            business: selectedBusiness,
            status: statusFilter,
            query: searchQuery,
          })
        : [],
    [cards, passFilter, selectedBusiness, statusFilter, searchQuery],
  );

  const filteredPasses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return savedPasses.filter((p) => {
      if (passFilter !== "all" && passFilter !== p.kind) return false;
      if (selectedBusiness !== "__all__" && p.businessName !== selectedBusiness) return false;
      if (q && !`${p.businessName} ${p.title} ${p.code} ${p.subtitle}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [savedPasses, passFilter, selectedBusiness, searchQuery]);

  const sum = (k: "stamps" | "rewards_available" | "rewards_redeemed") =>
    cards.reduce((a, c) => a + c[k], 0);
  const walletLabel = formatMobileFromLoginEmail(email) ?? email;
  const Heading = hasAppWorkspace ? "h1" : "h2";

  const content = (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-alt text-primary">
              <Wallet className="size-4.5" />
            </span>
            <div className="min-w-0">
              <Heading className="font-display text-2xl font-normal tracking-tight text-foreground">
                My loyalty wallet
              </Heading>
              <p className="min-w-0 break-all text-xs text-muted-foreground">
                Signed in as <span className="font-medium text-foreground">{walletLabel}</span>
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setProfileOpen(true)}>
            <UserRound className="size-4 text-primary" /> My profile
          </Button>
          <Button variant="outline" size="sm" onClick={() => setSwitchOpen(true)}>
            <ArrowLeftRight className="size-4 text-primary" /> Switch wallet account
          </Button>
          {showAdmin && (
            <Button asChild variant="outline" size="sm">
              <Link to="/admin" search={{ tab: "wallets" }}>
                <CreditCard className="size-4 text-primary" /> Manage all wallets
              </Link>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await supabase.auth.signOut({ scope: "local" });
              toast.success("Signed out");
            }}
          >
            <LogOut className="size-4" /> Sign out
          </Button>
        </div>
      </div>

      <InstallApp />
      <BrowserPermissionsCard compact profile="wallet" />

      {/* Stitch KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Stamp cards", value: cards.length },
          { label: "Rewards ready", value: sum("rewards_available") },
          { label: "Rewards used", value: sum("rewards_redeemed") },
          { label: "Saved passes", value: savedPasses.length },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">{item.label}</p>
            <p className="mt-1.5 font-display text-2xl font-normal tabular-nums text-foreground">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Wallet Type, Business & Search Switcher Bar */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Wallet pass type">
            {(
              [
                ["all", `All (${cards.length + savedPasses.length})`],
                ["stamp", `Stamp cards (${cards.length})`],
                ["pack", `Visit packs (${savedPasses.filter((p) => p.kind === "pack").length})`],
                ["voucher", `Vouchers (${savedPasses.filter((p) => p.kind === "voucher").length})`],
                ["account", `Balance & Memberships (${savedPasses.filter((p) => p.kind === "account").length})`],
                ["spin", `Spin-to-Win (${savedPasses.filter((p) => p.kind === "spin").length})`],
                ["challenge", `Challenges (${savedPasses.filter((p) => p.kind === "challenge").length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={passFilter === id}
                onClick={() => setPassFilter(id)}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  passFilter === id
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface-alt text-muted-foreground hover:bg-surface-container hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {(cards.length > 0 || savedPasses.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Filter cards and passes"
                placeholder="Search business, reward, or pass code..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 pl-8 text-base md:text-xs"
              />
            </div>
            {businessesInWallet.length > 1 && (
              <div className="relative min-w-0 max-w-full">
                <select
                  aria-label="Filter by business"
                  className="h-9 w-full min-w-0 max-w-full appearance-none rounded-lg border border-input bg-surface-alt py-0 pl-2.5 pr-7 text-base font-medium leading-normal md:text-xs"
                  value={selectedBusiness}
                  onChange={(e) => setSelectedBusiness(e.target.value)}
                >
                  <option value="__all__">All businesses ({businessesInWallet.length})</option>
                  {businessesInWallet.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
              </div>
            )}
            {cards.length > 1 && (passFilter === "all" || passFilter === "stamp") && (
              <div className="relative min-w-0 max-w-full">
                <select
                  aria-label="Filter card status"
                  className="h-9 w-full min-w-0 max-w-full appearance-none rounded-lg border border-input bg-surface-alt py-0 pl-2.5 pr-7 text-base font-medium leading-normal md:text-xs"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as WalletStatusFilter)}
                >
                  <option value="all">All statuses</option>
                  <option value="reward_ready">Rewards ready</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused / On hold</option>
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cards & Saved Passes */}
      {error ? (
        <p className="rounded-xl border border-destructive/30 bg-destructive-container p-4 text-sm text-destructive">
          Couldn&apos;t load your cards. Please refresh.
        </p>
      ) : isLoading ? (
        <div className="h-40 animate-pulse rounded-xl border border-border bg-card" />
      ) : filteredCards.length === 0 && filteredPasses.length === 0 ? (
        <div className="grid gap-2 rounded-xl border border-border bg-surface-alt p-8 text-center">
          <Wallet className="mx-auto h-8 w-8 text-primary" />
          <p className="font-medium text-foreground">
            {cards.length === 0 && savedPasses.length === 0
              ? "No cards or passes saved yet"
              : "No cards match these filters"}
          </p>
          <p className="text-sm text-muted-foreground">
            {cards.length === 0 && savedPasses.length === 0
              ? 'Open one of your cards and tap "Save to my wallet", or add its private code below.'
              : "Clear your search or switch pass category above to see everything."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {filteredCards.map((c) => (
            <WalletCardView
              key={c.code}
              card={c}
              onRemoved={() => {
                emitLiveSync({ userId, domains: ["loyalty", "notifications"] });
                void qc.invalidateQueries({ queryKey: key });
              }}
            />
          ))}
          {filteredPasses.map((p) => (
            <div
              key={`${p.kind}-${p.code}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-alt text-primary">
                  <Ticket className="size-4.5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-muted-foreground">
                      {p.businessName}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {savedPassBadgeLabel(p)}
                    </Badge>
                  </div>
                  <p className="truncate font-semibold text-foreground">{p.title}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {p.code} · {p.subtitle}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <a href={passRoutePath(p.kind, p.code)}>
                    Open pass <ExternalLink className="size-3.5" />
                  </a>
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-destructive"
                  aria-label={`Remove ${p.title} from saved passes`}
                  onClick={() => {
                    setSavedPasses(removeSavedPassEntry(userId, p.kind, p.code));
                    emitLiveSync({ userId, domains: ["loyalty", "notifications"] });
                    toast.success("Removed from saved passes");
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Card / Pass Form */}
      <form onSubmit={addPass} className="grid gap-3 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="w-add" className="text-sm font-semibold">
            Add a stamp card, visit pack, voucher or balance pass
          </Label>
          <select
            aria-label="Pass kind"
            className="h-9 rounded-lg border border-input bg-surface-alt px-2.5 text-xs font-medium"
            value={addKind}
            onChange={(e) => setAddKind(e.target.value as PassKind)}
          >
            <option value="stamp">Stamp card (sync to account)</option>
            <option value="pack">Visit pack (private code)</option>
            <option value="voucher">Personal voucher</option>
            <option value="account">Balance / Membership card</option>
            <option value="spin">Spin-to-Win card</option>
            <option value="challenge">Streak challenge card</option>
          </select>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input
            id="w-add"
            placeholder="Enter code (e.g. 7KQ2XWPA) or paste full pass link..."
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Plus className="size-4" />} Add pass
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          The code is printed under the QR on your card, pack, or voucher page.
        </p>
      </form>

      {/* Wallet Profile (Email, Cell, Optional DOB) Dialog */}
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
          <DialogHeader className="text-left">
            <DialogTitle className="font-display text-lg font-normal">
              Wallet profile
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              Add or update your optional email, mobile number, and date of birth (used for birthday treats on linked cards).
            </DialogDescription>
          </DialogHeader>
          {profileQuery.isLoading ? (
            <div className="grid place-items-center py-8">
              <Loader2 className="size-5 animate-spin text-primary" />
            </div>
          ) : (
            <form onSubmit={(e) => void saveWalletProfile(e)} className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="wp-name">Your name (optional)</Label>
                <Input
                  id="wp-name"
                  maxLength={120}
                  value={profileForm.name}
                  onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="wp-email">
                  {profileForm.isMobileOnlyEmail ? "Email address (optional)" : "Login email"}
                </Label>
                <Input
                  id="wp-email"
                  type="email"
                  maxLength={255}
                  disabled={!profileForm.isMobileOnlyEmail}
                  placeholder="you@example.com"
                  value={profileForm.email}
                  onChange={(e) => setProfileForm((p) => ({ ...p, email: e.target.value }))}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="wp-mobile">Mobile number (optional)</Label>
                <div className="grid grid-cols-1 items-center gap-2 min-[400px]:grid-cols-[minmax(0,8.25rem)_minmax(0,1fr)]">
                  <div className="relative">
                    <select
                      aria-label="Country dial code"
                      className="h-9 w-full appearance-none rounded-lg border border-input bg-card py-0 pl-2.5 pr-7 text-base leading-normal text-foreground md:text-sm"
                      value={profileCountryIso}
                      onChange={(e) => setProfileCountryIso(e.target.value)}
                    >
                      {ALL_COUNTRY_OPTIONS.map((c) => (
                        <option key={c.iso} value={c.iso}>
                          {c.iso} (+{c.dialCode})
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden
                    />
                  </div>
                  <Input
                    id="wp-mobile"
                    type="tel"
                    inputMode="tel"
                    placeholder={profileCountryIso === "IN" ? "98765 43210" : "Phone number"}
                    value={profileForm.mobile}
                    onChange={(e) => setProfileForm((p) => ({ ...p, mobile: e.target.value }))}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="wp-dob">Date of birth (optional)</Label>
                <Input
                  id="wp-dob"
                  type="date"
                  max={todayIsoDate()}
                  value={profileForm.dob}
                  onChange={(e) => setProfileForm((p) => ({ ...p, dob: e.target.value }))}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => setProfileOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={profileBusy}>
                  {profileBusy && <Loader2 className="animate-spin" />} Save profile
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Multi-Wallet Account Switcher Modal */}
      <Dialog open={switchOpen} onOpenChange={setSwitchOpen}>
        <DialogContent
          className="max-h-[90dvh] max-w-md overflow-y-auto"
          onOpenAutoFocus={(e) => {
            if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) {
              e.preventDefault();
            }
          }}
        >
          <DialogHeader className="text-left">
            <DialogTitle className="font-display text-lg font-normal">
              Switch wallet account
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              Currently signed in as <strong className="break-all">{walletLabel}</strong>. Sign in with another mobile
              number, email, or create a separate wallet.
            </DialogDescription>
          </DialogHeader>
          <WalletAuthPanel
            onSignedIn={() => {
              if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
                document.activeElement.blur();
              }
              setSwitchOpen(false);
              emitLiveSync({ domains: ["loyalty", "notifications"] });
              void qc.invalidateQueries({ queryKey: ["wallet-cards"] });
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );

  if (hasAppWorkspace) {
    return (
      <div className="min-h-dvh bg-background">
        <AppHeader />
        <main className="mx-auto max-w-4xl pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6">{content}</main>
      </div>
    );
  }

  return (
    <PublicShell title="Customer wallet hub" wide>
      {content}
    </PublicShell>
  );
}

function WalletCardView({ card, onRemoved }: { card: WalletCard; onRemoved: () => void }) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!open || qr) return;
    void QRCode.toDataURL(`${publicOrigin()}/stamp-card/${card.code}`, {
      width: 420,
      margin: 1,
      errorCorrectionLevel: "M",
    })
      .then(setQr)
      .catch(() => setQr(""));
  }, [open, qr, card.code]);
  async function remove() {
    if (!window.confirm("Remove this card from your wallet? The card and its stamps are kept.")) {
      return;
    }
    const { error } = await db.rpc("wallet_unlink_card", { _code: card.code });
    if (error) toast.error(loyaltyErrorMessage(error));
    else {
      toast.success("Removed from wallet");
      onRemoved();
    }
  }
  const accent = cardAccent(card.color);
  return (
    <article className="grid gap-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="rounded-xl border border-primary/35 bg-card p-5 text-left transition-colors hover:border-primary"
        style={accent?.frame}
      >
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
          {card.logo_url ? (
            <img
              src={card.logo_url}
              alt=""
              className="size-11 rounded-lg border border-border bg-surface-alt object-contain p-1"
            />
          ) : (
            <span className="grid size-11 place-items-center rounded-lg border border-border bg-surface-alt text-primary">
              <Stamp className="size-5" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold tracking-wide text-muted-foreground">
              {card.business_name}
            </p>
            <p className="truncate text-base font-semibold">{card.program_name}</p>
            <p className="truncate text-[13px] text-muted-foreground tabular-nums">
              {card.stamps} of {card.stamps_required} ·{" "}
              {Math.max(0, card.stamps_required - card.stamps)} to go for {card.reward}
            </p>
          </div>
          <ChevronDown
            className={`size-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          />
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-alt">
          <div
            className="h-full rounded-full bg-primary"
            style={{
              width: `${Math.min(100, Math.round((card.stamps / Math.max(1, card.stamps_required)) * 100))}%`,
              ...accent?.bar,
            }}
          />
        </div>
        {card.rewards_available > 0 && (
          <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-success tabular-nums">
            <Gift className="size-4" /> {card.rewards_available} reward
            {card.rewards_available > 1 ? "s" : ""} ready
          </p>
        )}
        {!card.active && (
          <p className="mt-2 text-xs text-muted-foreground">
            Paused by the business. Your stamps are kept.
          </p>
        )}
        {card.frozen && (
          <p className="mt-2 text-xs text-muted-foreground">
            On hold — stamps and rewards are paused for now. Your stamps are kept.
          </p>
        )}
      </button>
      {open && (
        <div className="grid gap-3">
          <CounterCode
            heading="Show this at the counter"
            qr={qr}
            alt="Card QR code"
            code={card.code}
            size="size-44"
            note={`Total stamps: ${card.total_stamps} · Rewards used: ${card.rewards_redeemed}`}
          >
            <div className="grid w-full justify-self-stretch gap-2">
              <AddToWallet code={card.code} />
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="ghost" asChild>
                  <Link to="/stamp-card/$code" params={{ code: card.code }}>
                    Open card page
                  </Link>
                </Button>
                <Button size="sm" variant="ghost" onClick={remove}>
                  Remove from wallet
                </Button>
              </div>
            </div>
          </CounterCode>
          {card.referral_enabled && card.active && (
            <ShareWithFriend
              programId={card.program_id}
              refCode={card.ref_code}
              businessName={card.business_name}
              programName={card.program_name}
              reward={card.reward}
              referrerBonus={card.referrer_bonus_stamps}
              friendBonus={card.friend_bonus_stamps}
              friendsRewarded={card.friends_rewarded}
            />
          )}
          <section className="rounded-xl border border-border bg-card p-4">
            <h3 className="mb-2 text-sm font-semibold">History</h3>
            {card.history.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing yet.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {card.history.map((h, i) => (
                  <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
                    <span className="min-w-0 truncate tabular-nums">
                      {KIND_LABEL[h.kind] ?? h.kind}
                      {h.amount !== 0 && h.kind !== "enroll"
                        ? ` · ${h.amount > 0 ? h.amount : `−${-h.amount}`}`
                        : ""}
                      {h.note ? ` · ${h.note}` : ""}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {new Date(h.at).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </article>
  );
}
