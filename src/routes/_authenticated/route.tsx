import { createFileRoute, Outlet, redirect, useRouter } from "@tanstack/react-router";
import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { decideAuthGate, hasPersistedSupabaseSession, isRetryableAuthError } from "@/lib/auth-guard";

function AuthRetryCard({ reason }: { reason: string }) {
  const router = useRouter();
  return (
    <main className="grid min-h-screen place-items-center bg-background px-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 inline-flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <WifiOff className="size-5" aria-hidden />
        </div>
        <h1 className="text-lg font-semibold text-foreground">Connection interrupted</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{reason}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button type="button" variant="hero" onClick={() => void router.invalidate()}>
            Retry
          </Button>
          <Button type="button" variant="outline" onClick={() => window.location.assign("/auth")}>
            Sign in
          </Button>
        </div>
      </div>
    </main>
  );
}

function AuthenticatedLayout() {
  const ctx = Route.useRouteContext();
  if (ctx.authRetryReason) return <AuthRetryCard reason={ctx.authRetryReason} />;
  return <Outlet />;
}

export const Route = createFileRoute("/_authenticated")({
  staticData: { sitemap: "exclude-subtree" },
  ssr: false,
  beforeLoad: async ({ location }) => {
    // Use the local/auto-refreshed session instead of forcing a /auth/v1/user round-trip on every click.
    // Every server function and RLS query still verifies the JWT cryptographically on the backend.
    let res = await supabase.auth.getSession().catch((err: unknown) => ({ data: { session: null }, error: err }));
    if (!res.data.session && isRetryableAuthError(res.error)) {
      await new Promise((r) => setTimeout(r, 350));
      res = await supabase.auth.getSession().catch((err: unknown) => ({ data: { session: null }, error: err }));
    }
    const stored = typeof window !== "undefined" ? hasPersistedSupabaseSession(window.localStorage) : false;
    const online = typeof navigator !== "undefined" ? navigator.onLine : true;
    const decision = decideAuthGate({
      session: res.data.session,
      error: res.error,
      hasStoredSession: stored,
      online,
    });
    if (decision.kind === "redirect") {
      throw redirect({ to: "/auth", search: { redirect: location.href } });
    }
    if (decision.kind === "retry") {
      return { user: null, authRetryReason: decision.reason };
    }
    return { user: decision.user, authRetryReason: null as string | null };
  },
  component: AuthenticatedLayout,
});
