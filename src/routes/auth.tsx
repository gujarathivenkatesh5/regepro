import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { Brand } from "@/components/Brand";
import { NeedHelpLine } from "@/components/brand/BrandContact";
import { supabase } from "@/integrations/supabase/client";
import { signInWithIdentifier } from "@/lib/account.functions";
import { reportCloudFailure } from "@/lib/cloud-health-store";
import {
  cleanOtpCode,
  isEmailIdentifier,
  isValidMobile,
  isValidOtpCode,
} from "@/lib/account-rules";

const searchSchema = z.object({ redirect: z.string().optional() });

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
      { name: "twitter:card", content: "summary" },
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
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const signInFn = useServerFn(signInWithIdentifier);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [otpStep, setOtpStep] = useState<{ kind: "recovery" | "signup"; email: string } | null>(
    null,
  );
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const recoveringRef = useRef(false);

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
        void navigate({ to: safeRedirect(redirect), replace: true });
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [navigate, redirect]);

  function signupRedirectUrl() {
    return redirect
      ? `${window.location.origin}/auth?redirect=${encodeURIComponent(safeRedirect(redirect))}`
      : `${window.location.origin}/auth`;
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
          : "Couldn't send the reset email. Please try again.",
      );
      return false;
    }
    setOtp("");
    setOtpStep({ kind: "recovery", email: em });
    setCooldown(60);
    toast.success("If this email has an account, a reset link and code are on their way.");
    return true;
  }

  async function resendOtp() {
    if (!otpStep || cooldown > 0 || busy) return;
    if (otpStep.kind === "recovery") {
      await sendRecovery(otpStep.email);
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: otpStep.email,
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
    toast.success("Confirmation email sent again.");
  }

  async function verifyOtpCode(e: FormEvent) {
    e.preventDefault();
    if (!otpStep) return;
    const code = cleanOtpCode(otp);
    if (!isValidOtpCode(code)) {
      toast.error("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true);
    if (otpStep.kind === "recovery") recoveringRef.current = true;
    const { error } = await supabase.auth.verifyOtp({
      email: otpStep.email,
      token: code,
      type: otpStep.kind === "recovery" ? "recovery" : "signup",
    });
    setBusy(false);
    if (error) {
      if (otpStep.kind === "recovery") recoveringRef.current = false;
      toast.error("That code is invalid or expired. Check the latest email or resend it.");
      return;
    }
    if (otpStep.kind === "recovery") {
      toast.success("Code verified — choose a new password.");
      void navigate({ to: "/reset-password", replace: true });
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
        setOtp("");
        setOtpStep({ kind: "signup", email: parsed.data.email });
        setCooldown(60);
        toast.success("Check your email for your confirmation link or 6-digit code.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-4 pb-28 pt-12 md:pb-12">
      <div className="w-full max-w-sm animate-rise">
        <div className="mb-8 flex justify-center">
          <Brand />
        </div>
        <div className="glass rounded-2xl p-6">
          {otpStep ? (
            <>
              <div className="mb-3 inline-flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <MailCheck className="size-5" aria-hidden />
              </div>
              <h1 className="text-2xl font-bold">
                {otpStep.kind === "recovery" ? "Enter reset code" : "Confirm your email"}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                We sent a {otpStep.kind === "recovery" ? "reset link and " : "confirmation link and "}
                6-digit code to <span className="font-medium text-foreground">{otpStep.email}</span>.
                Click the link in your email, or enter the code below.
              </p>
              <form onSubmit={verifyOtpCode} className="mt-5 grid gap-4">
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
                    autoFocus
                  >
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((idx) => (
                        <InputOTPSlot
                          key={idx}
                          index={idx}
                          className="h-11 w-10 text-base font-semibold"
                        />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                </div>
                <Button type="submit" variant="hero" className="h-10" disabled={busy || !isValidOtpCode(otp)}>
                  {busy
                    ? "Verifying…"
                    : otpStep.kind === "recovery"
                      ? "Verify code & set new password"
                      : "Verify email"}
                </Button>
              </form>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <button
                  type="button"
                  className="text-primary hover:underline disabled:opacity-50"
                  disabled={busy || cooldown > 0}
                  onClick={() => void resendOtp()}
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend email"}
                </button>
                <button
                  type="button"
                  className="hover:text-foreground hover:underline"
                  onClick={() => {
                    setOtpStep(null);
                    setOtp("");
                  }}
                >
                  Use another email
                </button>
              </div>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => {
                    setOtpStep(null);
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
                  <Label htmlFor="email">{mode === "signin" ? "Email or mobile number" : "Email"}</Label>
                  <Input
                    id="email"
                    type={mode === "signin" ? "text" : "email"}
                    inputMode={mode === "signin" ? "email" : undefined}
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
                      <button
                        type="button"
                        className="justify-self-end text-xs text-primary hover:underline"
                        onClick={() => setMode("forgot")}
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                )}
                <Button type="submit" variant="hero" className="h-10" disabled={busy}>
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
                    onClick={() => {
                      const em = email.trim();
                      if (!z.string().email().safeParse(em).success) {
                        toast.error("Enter your email address first, then enter the 6-digit code.");
                        return;
                      }
                      setOtp("");
                      setOtpStep({ kind: "recovery", email: em });
                    }}
                  >
                    I already have a 6-digit reset code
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
