import { createFileRoute, Link } from "@tanstack/react-router";
import { Briefcase, ChevronRight } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useWorkplaces } from "@/hooks/use-workplaces";

export const Route = createFileRoute("/_authenticated/work/")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "My work — Business Growth OS" },
      { name: "description", content: "Check in, see your shift and request leave for the businesses you work for." },
      { property: "og:title", content: "My work — Business Growth OS" },
      { property: "og:description", content: "Check in, see your shift and request leave for the businesses you work for." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WorkList,
});

function WorkList() {
  const { data = [], isLoading } = useWorkplaces();
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-3xl px-4 py-8">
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
