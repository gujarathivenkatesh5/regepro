import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/invite/$token")({
  head: () => ({
    meta: [
      { title: "Join your team — ReviewGeniePro" },
      { name: "description", content: "Accept your invitation to join a business team." },
      { property: "og:title", content: "Join your team — ReviewGeniePro" },
      { property: "og:description", content: "Accept your invitation to join a business team." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  staticData: { sitemap: false },
  component: InvitePage,
});

type Info = { business_name: string; full_name: string; email: string; role_name: string; status: string; expired: boolean };

function InvitePage() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setInfo(undefined);
    setLoadError(null);
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("invitation_info", { _token: token });
        if (!active) return;
        if (error) {
          setLoadError(error.message);
          setInfo(null);
          return;
        }
        setInfo(((data as Info[] | null) ?? [])[0] ?? null);
      } catch (e) {
        if (!active) return;
        setLoadError(e instanceof Error ? e.message : "Could not load invitation");
        setInfo(null);
      }
    })();
    void supabase.auth
      .getUser()
      .then(({ data }) => {
        if (active) setEmail(data.user?.email ?? null);
      })
      .catch(() => {
        if (active) setEmail(null);
      });
    return () => {
      active = false;
    };
  }, [token]);
  async function accept() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc("accept_staff_invitation", { _token: token });
      if (error) { toast.error(error.message); return; }
      toast.success("You've joined the team");
      void navigate({ to: "/work" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not accept invitation");
    } finally {
      setBusy(false);
    }
  }
  const back = `/invite/${token}`;
  return (
    <main className="mx-auto grid min-h-screen max-w-md place-items-center p-6">
      <div className="glass w-full rounded-2xl p-6">
        {info === undefined ? <Loader2 className="mx-auto animate-spin" /> : loadError ? <p className="text-destructive">Couldn't load this invitation: {loadError}</p> : !info ? <p>This invitation link isn't valid.</p> : (
          <div className="grid gap-3">
            <h1 className="font-display text-2xl">Join {info.business_name}</h1>
            <p className="text-sm text-muted-foreground">{info.full_name}, you've been invited as <b>{info.role_name}</b> using {info.email}.</p>
            {info.status !== "pending" ? <p className="text-sm">This invitation has already been used or cancelled.</p>
              : info.expired ? <p className="text-sm">This invitation has expired. Ask for a new one.</p>
              : !email ? <Button asChild variant="hero"><Link to="/auth" search={{ redirect: back }}>Sign in or create an account</Link></Button>
              : email.toLowerCase() !== info.email.toLowerCase() ? (
                <div className="grid gap-2">
                  <p className="text-sm">You&apos;re signed in as {email}. Sign out and sign in with {info.email} to accept.</p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      void supabase.auth.signOut({ scope: "local" }).then(() => setEmail(null));
                    }}
                  >
                    Sign out
                  </Button>
                </div>
              )
              : <Button variant="hero" disabled={busy} onClick={accept}>{busy && <Loader2 className="animate-spin" />} Accept invitation</Button>}
          </div>
        )}
      </div>
    </main>
  );
}
