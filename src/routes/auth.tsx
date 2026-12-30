import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { KeyRound, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { Brand } from "@/components/Brand";
import { OtpLoginPanel } from "@/components/auth/OtpLoginPanel";
import { NeedHelpLine } from "@/components/brand/BrandContact";
import { supabase } from "@/integrations/supabase/client";
import { signInWithIdentifier } from "@/lib/account.functions";
import { brandSocialImageMeta } from "@/lib/seo";
import { reportCloudFailure } from "@/lib/cloud-health-store";
import {
  cleanOtpCode,
  isEmailIdentifier,
  isValidMobile,
  isValidOtpCode,
} from "@/lib/account-rules";

const OTP_KINDS = ["recovery", "signup", "email", "invite", "email_change"] as const;
type OtpKind = (typeof OTP_KINDS)[number];

const OTP_KIND_LABELS: Record<OtpKind, { label: string; button: string; description: string }> = {
  recovery: {
    label: "Password reset",
    button: "Verify code & set new password",
    description: "Enter the email and 6-digit reset code from your password reset email.",
  },
  signup: {
    label: "Confirm signup",
    button: "Verify email & continue",
    description: "Enter the email and 6-digit code from your welcome confirmation email.",
  },
  email: {
    label: "Sign-in code",
    button: "Verify code & sign in",
    description: "Enter the email and 6-digit code from your sign-in link email.",
  },
  invite: {
    label: "Team invitation",
    button: "Verify invite & set password",
    description: "Enter your invited email and 6-digit invite code.",
  },
  email_change: {
    label: "Email change",
    button: "Confirm email change",
    description: "Enter the email that received the code and the 6-digit confirmation code.",
  },
};

const searchSchema = z.object({
  redirect: z.string().optional(),
  mode: z.enum(["signin", "signup", "forgot", "verify", "otp"]).optional(),
  type: z.enum(OTP_KINDS).optional(),
});

export const Route = createFileRoute("/auth")({
  staticData: { sitemap: false },
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Sign in — ReviewGeniePro" },
      { name: "description", content: "Sign in to manage your business's reviews and feedback." },
      { property: "og:title", content: "Sign in — ReviewGeniePro" },
      { property: "og:description", content: "Business owners and admins sign in here." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
  }),
  component: AuthPage,
});

function safeRedirect(r: string | undefined) {
  if (!r) return "/dashboard";
  try {
    const u = new URL(r, window.location.origin);
    if (u.origin !== window.location.origin) return "/dashboard";
    return u.pathname + u.search;
  } catch {
    return "/dashboard";
  }
}

function AuthPage() {
  const { redirect, mode: initialMode, type: initialType } = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot" | "verify" | "otp">(
    initialMode ?? "signin",
  );
  const signInFn = useServerFn(signInWithIdentifier);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [otpKind, setOtpKind] = useState<OtpKind>(initialType ?? "recovery");
  const [otpSentEmail, setOtpSentEmail] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const recoveringRef = useRef(false);

  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialType) setOtpKind(initialType);
  }, [initialType]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active || recoveringRef.current) return;
        // Allow signed-in users who open /auth?mode=verify&type=email_change to confirm their change.
        if (initialMode === "verify" && initialType === "email_change") return;
        if (data.session) void navigate({ to: safeRedirect(redirect), replace: true });
      })
      .catch(() => {});
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === "PASSWORD_RECOVERY" && s) {
        recoveringRef.current = true;
        void navigate({ to: "/reset-password", replace: true });
        return;
      }
      if (e === "SIGNED_IN" && s && !recoveringRef.current) {
        if (initialMode === "verify" && initialType === "email_change") return;
        void navigate({ to: safeRedirect(redirect), replace: true });
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [navigate, redirect, initialMode, initialType]);

  function signupRedirectUrl() {
    return redirect
      ? `${window.location.origin}/auth?redirect=${encodeURIComponent(safeRedirect(redirect))}`
      : `${window.location.origin}/auth`;
  }

  function openVerify(kind: OtpKind, prefillEmail?: string) {
    if (prefillEmail !== undefined) setEmail(prefillEmail);
    setOtpKind(kind);
    setOtp("");
    setOtpSentEmail(null);
    setMode("verify");
  }

  async function sendRecovery(em: string) {
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(em, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (error) {
      toast.error(
        /rate|seconds/i.test(error.message)
          ? "Please wait a minute before asking for another reset email."
          : "Couldn't send the reset email right now. If you already received a code, tap 'I already have a 6-digit reset code', or contact hello@reviewgeniepro.in.",
      );
      return false;
    }
    setEmail(em);
    setOtpKind("recovery");
    setOtp("");
    setOtpSentEmail(em);
    setCooldown(60);
    setMode("verify");
    toast.success("If this email has an account, a reset link and 6-digit code are on their way.");
    return true;
  }

  async function resendOtp() {
    const em = (otpSentEmail ?? email).trim();
    if (!z.string().email().safeParse(em).success) {
      toast.error("Enter your email address first so we can resend the email.");
      return;
    }
    if (cooldown > 0 || busy) return;
    if (otpKind === "recovery") {
      await sendRecovery(em);
      return;
    }
    if (otpKind === "email") {
      setBusy(true);
      const { error } = await supabase.auth.signInWithOtp({
        email: em,
        options: { emailRedirectTo: signupRedirectUrl(), shouldCreateUser: false },
      });
      setBusy(false);
      if (error) {
        toast.error(
          /rate|seconds/i.test(error.message)
            ? "Please wait a minute before requesting another code."
            : "Couldn't resend the sign-in code. Please try again.",
        );
        return;
      }
      setCooldown(60);
      setOtpSentEmail(em);
      toast.success("Sign-in link and code sent again.");
      return;
    }
    if (otpKind === "signup") {
      setBusy(true);
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: em,
        options: { emailRedirectTo: signupRedirectUrl() },
      });
      setBusy(false);
      if (error) {
        toast.error(
          /rate|seconds/i.test(error.message)
            ? "Please wait a minute before requesting another code."
            : "Couldn't resend the confirmation email. Please try again.",
        );
        return;
      }
      setCooldown(60);
      setOtpSentEmail(em);
      toast.success("Confirmation email sent again.");
      return;
    }
    toast.error("Ask your admin or retry from Account settings to get a fresh code.");
  }

  async function verifyOtpCode(e: FormEvent) {
    e.preventDefault();
    const em = (otpSentEmail ?? email).trim();
    if (!z.string().email().safeParse(em).success) {
      toast.error("Enter the email address that received the 6-digit code.");
      return;
    }
    const code = cleanOtpCode(otp);
    if (!isValidOtpCode(code)) {
      toast.error("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true);
    const goesToReset = otpKind === "recovery" || otpKind === "invite";
    if (goesToReset) recoveringRef.current = true;
    const { error } = await supabase.auth.verifyOtp({
      email: em,
      token: code,
      type: otpKind,
    });
    setBusy(false);
    if (error) {
      if (goesToReset) recoveringRef.current = false;
      toast.error("That code is invalid or expired. Check the latest email or resend it.");
      return;
    }
    if (goesToReset) {
      toast.success("Code verified — choose a new password.");
      void navigate({ to: "/reset-password", replace: true });
      return;
    }
    if (otpKind === "email_change") {
      toast.success("Email change confirmed.");
      void navigate({ to: "/dashboard", replace: true });
      return;
    }
    toast.success("Email confirmed — signing you in.");
    void navigate({ to: safeRedirect(redirect), replace: true });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === "forgot") {
      const em = email.trim();
      if (!z.string().email().safeParse(em).success) {
        toast.error(
          "Enter the email address of your login. Mobile-only logins: ask your admin to reset the password.",
        );
        return;
      }
      await sendRecovery(em);
      return;
    }
    if (mode === "signin") {
      const id = email.trim();
      if (!(isEmailIdentifier(id) ? z.string().email().safeParse(id).success : isValidMobile(id))) {
        toast.error("Enter a valid email address or mobile number");
        return;
      }
      if (!password) {
        toast.error("Enter your password");
        return;
      }
      setBusy(true);
      try {
        const tokens = await signInFn({ data: { identifier: id, password } });
        const { error } = await supabase.auth.setSession(tokens);
        if (error) throw error;
      } catch (err) {
        reportCloudFailure(err);
        toast.error(err instanceof Error ? err.message : "Couldn't sign in");
      } finally {
        setBusy(false);
      }
      return;
    }
    const parsed = z
      .object({
        email: z.string().trim().email("Enter a valid email"),
        password: z.string().min(8, "Password must be at least 8 characters"),
      })
      .safeParse({ email, password });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check your details");
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        ...parsed.data,
        options: { emailRedirectTo: signupRedirectUrl() },
      });
      if (error) throw error;
      if (!data.session) {
        setEmail(parsed.data.email);
        setOtpKind("signup");
        setOtp("");
        setOtpSentEmail(parsed.data.email);
        setCooldown(60);
        setMode("verify");
        toast.success("Check your email for your confirmation link or 6-digit code.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const kindMeta = OTP_KIND_LABELS[otpKind];
  const canResend = otpKind === "recovery" || otpKind === "signup" || otpKind === "email";

  return (
    <div className="grid min-h-dvh place-items-center pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(2rem,env(safe-area-inset-top))] pb-[max(7rem,env(safe-area-inset-bottom))] md:pb-12">
      <div className="w-full max-w-sm animate-rise">
        <div className="mb-8 flex justify-center">
          <Brand />
        </div>
        <div className="glass rounded-2xl p-6">
          {mode === "otp" ? (
            <>
              <h1 className="text-2xl font-bold">Sign in with OTP</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                One-time passwordless login via Email, SMS, or WhatsApp.
              </p>
              <OtpLoginPanel
                initialIdentifier={email}
                onSuccess={() => void navigate({ to: safeRedirect(redirect), replace: true })}
                onBackToPassword={() => setMode("signin")}
              />
            </>
          ) : mode === "verify" ? (
            <>
              <div className="mb-3 inline-flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                {otpSentEmail ? (
                  <MailCheck className="size-5" aria-hidden />
                ) : (
                  <KeyRound className="size-5" aria-hidden />
                )}
              </div>
              <h1 className="text-2xl font-bold">Enter email code</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {otpSentEmail ? (
                  <>
                    We sent a link and 6-digit code to{" "}
                    <span className="font-medium text-foreground">{otpSentEmail}</span>. Click the
                    link in your email, or enter the code below.
                  </>
                ) : (
                  kindMeta.description
                )}
              </p>
              <form onSubmit={verifyOtpCode} className="mt-5 grid gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="otp-kind">Code type</Label>
                  <select
                    id="otp-kind"
                    value={otpKind}
                    onChange={(e) => {
                      setOtpKind(e.target.value as OtpKind);
                      setOtpSentEmail(null);
                    }}
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {OTP_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {OTP_KIND_LABELS[k].label}
                      </option>
                    ))}
                  </select>
                </div>
                {!otpSentEmail && (
                  <div className="grid gap-1.5">
                    <Label htmlFor="otp-email">Email</Label>
                    <Input
                      id="otp-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@business.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                )}
                <div className="grid justify-items-center gap-2">
                  <Label htmlFor="auth-otp" className="self-start">
                    6-digit code
                  </Label>
                  <InputOTP
                    id="auth-otp"
                    maxLength={6}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={otp}
                    onChange={(v) => setOtp(cleanOtpCode(v))}
                    autoFocus={Boolean(otpSentEmail)}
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
                <Button
                  type="submit"
                  variant="hero"
                  className="min-h-10"
                  disabled={busy || !isValidOtpCode(otp)}
                >
                  {busy ? "Verifying…" : kindMeta.button}
                </Button>
              </form>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                {canResend ? (
                  <button
                    type="button"
                    className="inline-flex min-h-8 items-center px-1 text-primary hover:underline disabled:opacity-50 tabular-nums"
                    disabled={busy || cooldown > 0}
                    onClick={() => void resendOtp()}
                  >
                    {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend email"}
                  </button>
                ) : (
                  <span />
                )}
                {otpSentEmail && (
                  <button
                    type="button"
                    className="inline-flex min-h-8 items-center px-1 hover:text-foreground hover:underline"
                    onClick={() => {
                      setOtpSentEmail(null);
                      setOtp("");
                    }}
                  >
                    Change email
                  </button>
                )}
              </div>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                <button
                  type="button"
                  className="inline-flex min-h-8 items-center px-2 text-primary hover:underline"
                  onClick={() => {
                    setOtpSentEmail(null);
                    setOtp("");
                    setMode("signin");
                  }}
                >
                  Back to sign in
                </button>
              </p>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold">
                {mode === "signin"
                  ? "Welcome back"
                  : mode === "forgot"
                    ? "Reset your password"
                    : "Create your account"}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {mode === "signin"
                  ? "Business owners: use the email or mobile number your admin gave you."
                  : mode === "forgot"
                    ? "We'll email you a reset link and a 6-digit code to set a new password."
                    : "Use the email your admin registered for your business."}
              </p>
              <form onSubmit={submit} className="mt-6 grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="email">
                    {mode === "signin" ? "Email or mobile number" : "Email"}
                  </Label>
                  <Input
                    id="email"
                    type={mode === "signin" ? "text" : "email"}
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                {mode !== "forgot" && (
                  <div className="grid gap-2">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      id="password"
                      type="password"
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    {mode === "signin" && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          className="inline-flex min-h-8 items-center px-1 font-medium text-primary hover:underline"
                          onClick={() => setMode("otp")}
                        >
                          Sign in with OTP
                        </button>
                        <button
                          type="button"
                          className="inline-flex min-h-8 items-center px-1 text-muted-foreground hover:text-primary hover:underline"
                          onClick={() => openVerify("recovery", isEmailIdentifier(email) ? email.trim() : "")}
                        >
                          Have a code?
                        </button>
                        <button
                          type="button"
                          className="inline-flex min-h-8 items-center px-1 text-primary hover:underline"
                          onClick={() => setMode("forgot")}
                        >
                          Forgot password?
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <Button type="submit" variant="hero" className="min-h-10" disabled={busy}>
                  {busy
                    ? "Please wait…"
                    : mode === "signin"
                      ? "Sign in"
                      : mode === "forgot"
                        ? "Send reset link & code"
                        : "Create account"}
                </Button>
                {mode === "forgot" && (
                  <button
                    type="button"
                    className="text-center text-xs text-primary hover:underline"
                    onClick={() => openVerify("recovery", email.trim())}
                  >
                    I already have a 6-digit reset code
                  </button>
                )}
                {mode === "signup" && (
                  <button
                    type="button"
                    className="text-center text-xs text-primary hover:underline"
                    onClick={() => openVerify("signup", email.trim())}
                  >
                    I already have a 6-digit confirmation code
                  </button>
                )}
              </form>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                {mode === "signin" ? "Admin or new here?" : "Already have an account?"}{" "}
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
                >
                  {mode === "signin" ? "Create an account" : "Sign in"}
                </button>
              </p>
            </>
          )}
          <NeedHelpLine className="mt-3 text-center" />
        </div>
      </div>
    </div>
  );
}
