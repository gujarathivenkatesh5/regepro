import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { KeyRound, LogOut, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppHeader } from "@/components/AppHeader";
import { AppearanceSettings } from "@/components/theme/AppearanceSettings";
import { supabase } from "@/integrations/supabase/client";
import { useOwnerAccount, useSession } from "@/hooks/use-auth";
import { useWorkplaces } from "@/hooks/use-workplaces";
import { changeMyPassword } from "@/lib/account.functions";
import { isMobileLoginEmail, passwordStrongEnough } from "@/lib/account-rules";

export const Route = createFileRoute("/_authenticated/account")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Account, security & appearance — Business Growth OS" },
      { name: "description", content: "Your login details, password, sessions and how the app looks." },
      { property: "og:title", content: "Account, security & appearance — Business Growth OS" },
      { property: "og:description", content: "Your login details, password, sessions and how the app looks." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountPage,
});

function AccountPage() {
  const { user } = useSession();
  const { data: account } = useOwnerAccount(user?.id);
  const qc = useQueryClient();
  const changePw = useServerFn(changeMyPassword);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [next2, setNext2] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: workplaces = [] } = useWorkplaces();
  const forced = !!account?.must_change_password || workplaces.some((w) => w.must_change_password);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!passwordStrongEnough(next)) { toast.error("Use at least 8 characters with a letter and a number."); return; }
    if (next !== next2) { toast.error("The two new passwords don't match."); return; }
    setBusy(true);
    try {
      await changePw({ data: { currentPassword: current, newPassword: next } });
      // Changing the password ends existing sessions; sign straight back in with the new one.
      if (user?.email) await supabase.auth.signInWithPassword({ email: user.email, password: next });
      toast.success("Password changed");
      setCurrent("");
      setNext("");
      setNext2("");
      await qc.invalidateQueries({ queryKey: ["owner-account"] });
      await qc.invalidateQueries({ queryKey: ["workplaces"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't change the password");
    } finally {
      setBusy(false);
    }
  }

  async function signOutEverywhere() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut({ scope: "global" });
    window.location.replace("/auth");
  }

  const loginEmail = account?.login_email ?? user?.email ?? "";

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto grid max-w-2xl gap-6 px-4 py-8">
        <div>
          <h1 className="text-3xl font-bold">Account & security</h1>
          <p className="text-muted-foreground">Your login details, password and how the app looks.</p>
        </div>

        {forced && (
          <div className="flex gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
            <ShieldAlert className="size-5 shrink-0 text-warning" />
            <p>You were given a temporary password. Please choose your own password to continue.</p>
          </div>
        )}

        <section className="glass grid gap-3 rounded-2xl p-5 text-sm">
          <h2 className="text-lg font-semibold">Login details</h2>
          {account?.full_name && <p><span className="text-muted-foreground">Name:</span> {account.full_name}</p>}
          {!isMobileLoginEmail(loginEmail) && <p><span className="text-muted-foreground">Login email:</span> {loginEmail}</p>}
          {account?.mobile && <p><span className="text-muted-foreground">Login mobile:</span> +{account.mobile}</p>}
          {account && (
            <p className="text-xs text-muted-foreground">
              To change your login email or mobile number, ask your Business Growth OS admin — this keeps your account safe.
            </p>
          )}
          {account?.business_id && !forced && (
            <Button asChild variant="glass" className="justify-self-start">
              <Link to="/manage/$businessId" params={{ businessId: account.business_id }}>Open my business</Link>
            </Button>
          )}
        </section>

        <form onSubmit={submit} className="glass grid gap-4 rounded-2xl p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><KeyRound className="size-5" /> Change password</h2>
          <div className="grid gap-2">
            <Label htmlFor="cur">{forced ? "Temporary password" : "Current password"}</Label>
            <Input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="new">New password</Label>
              <Input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="new2">Repeat new password</Label>
              <Input id="new2" type="password" autoComplete="new-password" value={next2} onChange={(e) => setNext2(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">At least 8 characters, with a letter and a number.</p>
          <Button type="submit" variant="hero" disabled={busy || !current} className="justify-self-start">
            {busy ? "Saving…" : "Save new password"}
          </Button>
        </form>

        {!forced && <AppearanceSettings />}

        <section className="glass grid gap-3 rounded-2xl p-5">
          <h2 className="text-lg font-semibold">Sessions</h2>
          <p className="text-sm text-muted-foreground">Signed in on a shared or lost phone? Sign out on every device.</p>
          <Button variant="outline" className="justify-self-start" onClick={signOutEverywhere}>
            <LogOut /> Sign out everywhere
          </Button>
        </section>
      </main>
    </div>
  );
}
