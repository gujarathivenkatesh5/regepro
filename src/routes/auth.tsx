import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Brand } from "@/components/Brand";
import { NeedHelpLine } from "@/components/brand/BrandContact";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { signInWithIdentifier } from "@/lib/account.functions";
import { reportCloudFailure } from "@/lib/cloud-health-store";
import { isEmailIdentifier, isValidMobile } from "@/lib/account-rules";
import { oauthCallbackMessage, oauthErrorMessage, type OAuthProvider } from "@/lib/auth-errors";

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

const GoogleLogo = () => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
  </svg>
);

function AuthPage() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const signInFn = useServerFn(signInWithIdentifier);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<OAuthProvider | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const callbackError = oauthCallbackMessage(window.location.search, window.location.hash);
    if (callbackError) setOauthError(callbackError);
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setOauthError(oauthErrorMessage(error, null));
        return;
      }
      if (data.session) void navigate({ to: safeRedirect(redirect), replace: true });
    }).catch((error: unknown) => {
      if (active) setOauthError(oauthErrorMessage(error, null));
    });
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === "SIGNED_IN" && s) void navigate({ to: safeRedirect(redirect), replace: true });
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [navigate, redirect]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === "forgot") {
      const em = email.trim();
      if (!z.string().email().safeParse(em).success) {
        toast.error("Enter the email address of your login. Mobile-only logins: ask your admin to reset the password.");
        return;
      }
      setBusy(true);
      const { error } = await supabase.auth.resetPasswordForEmail(em, { redirectTo: `${window.location.origin}/reset-password` });
      setBusy(false);
      if (error) toast.error("Couldn't send the reset email. Please try again.");
      else toast.success("If this email has an account, a reset link is on its way.");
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
      .object({ email: z.string().trim().email("Enter a valid email"), password: z.string().min(8, "Password must be at least 8 characters") })
      .safeParse({ email, password });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check your details");
      return;
    }
    setBusy(true);
    try {
      {
        const { data, error } = await supabase.auth.signUp({
          ...parsed.data,
          options: { emailRedirectTo: redirect ? `${window.location.origin}/auth?redirect=${encodeURIComponent(safeRedirect(redirect))}` : `${window.location.origin}/auth` },
        });
        if (error) throw error;
        if (!data.session) toast.success("Check your email to confirm your account, then sign in.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function oauth(provider: OAuthProvider) {
    if (oauthBusy || busy) return;
    setOauthBusy(provider);
    setOauthError(null);
    try {
      const returnUrl = new URL("/auth", window.location.origin);
      if (redirect) returnUrl.searchParams.set("redirect", safeRedirect(redirect));
      const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: returnUrl.toString() });
      if (result.redirected) return;
      if (result.error) {
        setOauthError(oauthErrorMessage(result.error, provider));
        return;
      }
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) throw new Error("Sign-in session was not saved");
      await navigate({ to: safeRedirect(redirect), replace: true });
    } catch (error) {
      setOauthError(oauthErrorMessage(error, provider));
    } finally {
      setOauthBusy(null);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-4 pb-28 pt-12 md:pb-12">
      <div className="w-full max-w-sm animate-rise">
        <div className="mb-8 flex justify-center">
          <Brand />
        </div>
        <div className="glass rounded-2xl p-6">
          <h1 className="text-2xl font-bold">
            {mode === "signin" ? "Welcome back" : mode === "forgot" ? "Reset your password" : "Create your account"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "signin"
              ? "Business owners: use the email or mobile number your admin gave you."
              : mode === "forgot"
                ? "We'll email you a link to set a new password."
                : "Use the email your admin registered for your business."}
          </p>
          <div className="mt-6 grid gap-2">
            <Button type="button" variant="outline" className="h-10" disabled={busy || oauthBusy !== null} onClick={() => oauth("google")}>
              <GoogleLogo /> {oauthBusy === "google" ? "Opening Google…" : "Continue with Google"}
            </Button>
            <Button type="button" variant="outline" className="h-10" disabled={busy || oauthBusy !== null} onClick={() => oauth("lovable")}>
              <LovableMark className="size-[18px]" /> {oauthBusy === "lovable" ? "Opening Lovable…" : "Continue with Lovable"}
            </Button>
          </div>
          {oauthError && <p role="alert" className="mt-3 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{oauthError}</p>}
          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>
          <form onSubmit={submit} className="grid gap-4">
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
                <button type="button" className="justify-self-end text-xs text-primary hover:underline" onClick={() => setMode("forgot")}>
                  Forgot password?
                </button>
              )}
            </div>
            )}
            <Button type="submit" variant="hero" className="h-10" disabled={busy || oauthBusy !== null}>
              {busy ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "forgot" ? "Send reset link" : "Create account"}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            {mode === "signin" ? "Admin or new here?" : "Already have an account?"}{" "}
            <button type="button" className="text-primary hover:underline" onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>
              {mode === "signin" ? "Create an account" : "Sign in"}
            </button>
          </p>
          <NeedHelpLine className="mt-3 text-center" />
        </div>
      </div>
    </div>
  );
}
