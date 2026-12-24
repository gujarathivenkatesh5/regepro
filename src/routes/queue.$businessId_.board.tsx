import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute } from "@tanstack/react-router";
import { publicHead } from "@/components/public/PublicShell";
import { getQueueBoard } from "@/lib/ops-public.functions";
import { queueRefreshInterval } from "@/lib/queue-refresh";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/queue/$businessId_/board")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return { name: "", counters: [], businessTheme: null, resolvedBusinessId: null };
    const [board, businessTheme] = await Promise.all([
      getQueueBoard({ data: { businessId: resolvedId } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    return { ...board, businessTheme, resolvedBusinessId: resolvedId };
  },
  head: ({ loaderData }) => ({
    ...publicHead(loaderData?.name ? `Now serving — ${loaderData.name}` : "Now serving", "Live queue token screen."),
    scripts: businessThemeHeadScripts(loaderData?.businessTheme),
  }),
  component: Board,
});

function Board() {
  const initialData = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = initialData.resolvedBusinessId;
  useBusinessPageTheme(resolvedId ?? businessId, initialData.businessTheme);
  const load = useServerFn(getQueueBoard);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["public-queue-board", resolvedId ?? businessId],
    queryFn: () => load({ data: { businessId: resolvedId! } }),
    enabled: !!resolvedId,
    initialData,
    staleTime: 5_000,
    retry: false,
    refetchInterval: (query) => queueRefreshInterval(query.state.data?.counters ?? [], query.state.status === "error"),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
  });
  return (
    <div className="min-h-screen bg-background p-8">
      <h1 className="mb-8 text-center font-display text-4xl font-bold">{data.name} — Now serving</h1>
      <div className="mb-6 text-center">
        <Button variant="outline" disabled={isFetching} onClick={() => void refetch({ cancelRefetch: false })}>
          {isFetching ? "Refreshing…" : "Refresh queue"}
        </Button>
        {isError && <p role="status" className="mt-2 text-sm text-destructive">Couldn't update the queue. Showing the last available numbers.</p>}
      </div>
      {data.counters.length === 0 ? <p className="text-center text-muted-foreground">The queue is closed.</p> : (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {data.counters.map((c) => (
            <div key={c.id} className="glass rounded-3xl p-8 text-center">
              <p className="text-2xl font-semibold">{c.name}</p>
              <p className="my-4 break-words font-mono text-8xl font-bold tabular-nums text-primary">{c.now ?? "—"}</p>
              <p className="text-lg text-muted-foreground tabular-nums">{c.waiting} waiting</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
