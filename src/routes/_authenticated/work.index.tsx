import { createFileRoute, Link } from "@tanstack/react-router";
import { Briefcase, ChevronRight, Shield, Store } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { useLiveAppSync } from "@/hooks/use-live-sync";
import { useWorkplaces } from "@/hooks/use-workplaces";
import { hasAnyAdminAccess } from "@/lib/platform-admin";

export const Route = createFileRoute("/_authenticated/work/")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "My work — ReviewGeniePro" },
      { name: "description", content: "Check in, see your shift and request leave for the businesses you work for." },
      { property: "og:title", content: "My work — ReviewGeniePro" },
      { property: "og:description", content: "Check in, see your shift and request leave for the businesses you work for." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WorkList,
});

function WorkList() {
  const { user } = useSession();
  useLiveAppSync({ userId: user?.id ?? null });
  const { data: access } = usePlatformAccess(user?.id);
  const showAdmin = !!access && hasAnyAdminAccess(access);
  const { data = [], isLoading } = useWorkplaces();
  return (
    <div className="min-h-dvh bg-background">
      <AppHeader />
      <main className="mx-auto max-w-3xl pt-8 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]">
        {showAdmin && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/25 bg-primary/[0.06] px-4 py-2.5 text-sm">
            <span className="font-medium text-foreground">
              Viewing staff workspace{access?.role ? ` (${access.role})` : ""}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="hero">
                <Link to="/admin"><Shield className="size-3.5" /> Admin Control Tower</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/dashboard"><Store className="size-3.5" /> Businesses</Link>
              </Button>
            </div>
          </div>
        )}
        <h1 className="text-3xl font-bold">My work</h1>
        <p className="mt-1 text-muted-foreground">Businesses where you are part of the team.</p>
        {isLoading ? <div className="glass mt-6 h-32 animate-pulse rounded-2xl" /> : data.length === 0 ? (
          <div className="glass mt-6 rounded-2xl p-8 text-center text-sm text-muted-foreground">
            You are not on any team yet. Ask your manager to add you with the email you signed in with.
          </div>
        ) : (
          <ul className="mt-6 grid gap-3">
            {data.map((w) => (
              <li key={w.staff_id}>
                <Link to="/work/$staffId" params={{ staffId: w.staff_id }} className="glass flex items-center gap-4 rounded-2xl p-4 transition-colors hover:bg-accent/40">
                  <Briefcase className="size-5 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{w.business_name || "Business"}</p>
                    <p className="truncate text-sm text-muted-foreground">{[w.job_title, w.role_name, w.branch_name].filter(Boolean).join(" · ")}</p>
                  </div>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
