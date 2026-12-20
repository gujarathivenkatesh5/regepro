import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Brand } from "@/components/Brand";
import { NeedHelpLine } from "@/components/brand/BrandContact";
import { supabase } from "@/integrations/supabase/client";
import { signInWithIdentifier } from "@/lib/account.functions";
import { reportCloudFailure } from "@/lib/cloud-health-store";
import { isEmailIdentifier, isValidMobile } from "@/lib/account-rules";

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

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) void navigate({ to: safeRedirect(redirect), replace: true });
    }).catch(() => {});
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
                <button type="button" className="justify-self-end text-xs text-primary hover:underline" onClick={() => setMode("forgot")}>
                  Forgot password?
                </button>
              )}
            </div>
            )}
            <Button type="submit" variant="hero" className="h-10" disabled={busy}>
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
