import { useEffect } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { publicHead } from "@/components/public/PublicShell";
import { getQueueBoard } from "@/lib/ops-public.functions";

export const Route = createFileRoute("/queue/$businessId_/board")({
  staticData: { sitemap: false },
  loader: ({ params }) => getQueueBoard({ data: { businessId: params.businessId } }),
  head: ({ loaderData }) => publicHead(loaderData?.name ? `Now serving — ${loaderData.name}` : "Now serving", "Live queue token screen."),
  component: Board,
});

function Board() {
  const data = Route.useLoaderData();
  useBusinessPageTheme(Route.useParams().businessId);
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => void router.invalidate(), 5000); return () => clearInterval(t); }, [router]);
  return (
    <div className="min-h-screen bg-background p-8">
      <h1 className="mb-8 text-center font-display text-4xl font-bold">{data.name} — Now serving</h1>
      {data.counters.length === 0 ? <p className="text-center text-muted-foreground">The queue is closed.</p> : (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {data.counters.map((c) => (
            <div key={c.id} className="glass rounded-3xl p-8 text-center">
              <p className="text-2xl font-semibold">{c.name}</p>
              <p className="my-4 font-mono text-8xl font-bold text-primary">{c.now ?? "—"}</p>
              <p className="text-lg text-muted-foreground">{c.waiting} waiting</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
