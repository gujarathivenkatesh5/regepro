import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Brand } from "@/components/Brand";
import { NeedHelpLine } from "@/components/brand/BrandContact";
import { supabase } from "@/integrations/supabase/client";
import { passwordStrongEnough } from "@/lib/account-rules";
import { clearMyTemporaryPassword } from "@/lib/account.functions";

export const Route = createFileRoute("/reset-password")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Set a new password — Business Growth OS" },
      { name: "description", content: "Choose a new password for your Business Growth OS login." },
      { property: "og:title", content: "Set a new password — Business Growth OS" },
      { property: "og:description", content: "Choose a new password for your Business Growth OS login." },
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
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setReady(!!data.session));
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if ((e === "PASSWORD_RECOVERY" || e === "SIGNED_IN") && s) setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!passwordStrongEnough(pw)) { toast.error("Use at least 8 characters with a letter and a number."); return; }
    if (pw !== pw2) { toast.error("The two passwords don't match."); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) {
      setBusy(false);
      { toast.error("Couldn't save the new password. Open the link from your email again."); return; }
    }
    await clearFlag().catch(() => undefined);
    toast.success("Password changed");
    navigate({ to: "/dashboard", replace: true });
  }

  return (
    <div className="grid min-h-screen place-items-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center"><Brand /></div>
        <div className="glass rounded-2xl p-6">
          <h1 className="text-2xl font-bold">Set a new password</h1>
          {!ready ? (
            <p className="mt-2 text-sm text-muted-foreground">Open this page from the reset link in your email.</p>
          ) : (
            <form onSubmit={submit} className="mt-5 grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="np">New password</Label>
                <Input id="np" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="np2">Repeat new password</Label>
                <Input id="np2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
              </div>
              <Button type="submit" variant="hero" disabled={busy}>{busy ? "Saving…" : "Save password"}</Button>
            </form>
          )}
        </div>
        <NeedHelpLine className="mt-4 text-center" />
      </div>
    </div>
  );
}
