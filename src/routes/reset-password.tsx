import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { Brand } from "@/components/Brand";
import { NeedHelpLine } from "@/components/brand/BrandContact";
import { supabase } from "@/integrations/supabase/client";
import { cleanOtpCode, isValidOtpCode, passwordStrongEnough } from "@/lib/account-rules";
import { clearMyTemporaryPassword } from "@/lib/account.functions";

export const Route = createFileRoute("/reset-password")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Set a new password — ReviewGeniePro" },
      { name: "description", content: "Choose a new password for your ReviewGeniePro login." },
      { property: "og:title", content: "Set a new password — ReviewGeniePro" },
      { property: "og:description", content: "Choose a new password for your ReviewGeniePro login." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const clearFlag = useServerFn(clearMyTemporaryPassword);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const mountedRef = useRef(true);

  useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) setReady(!!data.session);
      })
      .catch(() => {
        if (active) setReady(false);
      });
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if ((e === "PASSWORD_RECOVERY" || e === "SIGNED_IN") && s && active) setReady(true);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  async function verifyCode(e: FormEvent) {
    e.preventDefault();
    const em = email.trim();
    const code = cleanOtpCode(otp);
    if (!z.string().email().safeParse(em).success) {
      toast.error("Enter the email address that received the reset code.");
      return;
    }
    if (!isValidOtpCode(code)) {
      toast.error("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.verifyOtp({ email: em, token: code, type: "recovery" });
      if (error) {
        toast.error("That code is invalid or expired. Check your latest email or request a new one.");
        return;
      }
      if (mountedRef.current) setReady(true);
      toast.success("Code verified — choose your new password.");
    } catch {
      toast.error("Could not verify the reset code. Please try again.");
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function resendReset() {
    const em = email.trim();
    if (!z.string().email().safeParse(em).success) {
      toast.error("Enter your email address first so we can send a new reset link and code.");
      return;
    }
    if (cooldown > 0 || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(em, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        toast.error(
          /rate|seconds/i.test(error.message)
            ? "Please wait a minute before requesting another email."
            : "Couldn't send the reset email. Please try again.",
        );
        return;
      }
      if (mountedRef.current) setCooldown(60);
      toast.success("If this email has an account, a new reset link and code are on their way.");
    } catch {
      toast.error("Couldn't send the reset email. Please try again.");
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!passwordStrongEnough(pw)) {
      toast.error("Use at least 8 characters with a letter and a number.");
      return;
    }
    if (pw !== pw2) {
      toast.error("The two passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) {
        toast.error("Couldn't save the new password. Open the link or verify a fresh code from your email.");
        return;
      }
      try {
        await clearFlag();
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Your password was saved, but clearing the temporary-password status failed. Please try again.",
        );
        return;
      }
      toast.success("Password changed");
      void navigate({ to: "/dashboard", replace: true });
    } catch {
      toast.error("Couldn't save the new password. Please try again.");
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Brand />
        </div>
        <div className="glass rounded-2xl p-6">
          <h1 className="text-2xl font-bold">Set a new password</h1>
          {!ready ? (
            <>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Open the reset link from your email, or enter your email and 6-digit reset code below.
              </p>
              <form onSubmit={verifyCode} className="mt-5 grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="rp-email">Email</Label>
                  <Input
                    id="rp-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="grid justify-items-center gap-2">
                  <Label htmlFor="rp-otp" className="self-start">
                    6-digit reset code
                  </Label>
                  <InputOTP
                    id="rp-otp"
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
                <Button type="submit" variant="hero" disabled={busy || !isValidOtpCode(otp)}>
                  {busy ? "Verifying…" : "Verify code & continue"}
                </Button>
              </form>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <button
                  type="button"
                  className="inline-flex min-h-8 items-center px-1 text-primary hover:underline disabled:opacity-50 tabular-nums"
                  disabled={busy || cooldown > 0}
                  onClick={() => void resendReset()}
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend reset email"}
                </button>
                <Link to="/auth" className="inline-flex min-h-8 items-center px-1 hover:text-foreground hover:underline">
                  Back to sign in
                </Link>
              </div>
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Have a signup, invite, or sign-in code instead?{" "}
                <Link
                  to="/auth"
                  search={{ mode: "verify" }}
                  className="text-primary hover:underline"
                >
                  Enter email code
                </Link>
              </p>
            </>
          ) : (
            <form onSubmit={submit} className="mt-5 grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="np">New password</Label>
                <Input
                  id="np"
                  type="password"
                  autoComplete="new-password"
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  At least 8 characters with a letter and a number.
                </p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="np2">Repeat new password</Label>
                <Input
                  id="np2"
                  type="password"
                  autoComplete="new-password"
                  value={pw2}
                  onChange={(e) => setPw2(e.target.value)}
                />
              </div>
              <Button type="submit" variant="hero" disabled={busy}>
                {busy ? "Saving…" : "Save password"}
              </Button>
            </form>
          )}
        </div>
        <NeedHelpLine className="mt-4 text-center" />
      </div>
    </div>
  );
}
