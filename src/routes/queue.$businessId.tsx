import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Printer, RefreshCw, RotateCcw, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getQueueBoard, takeQueueToken } from "@/lib/ops-public.functions";
import { queueRefreshInterval } from "@/lib/queue-refresh";

export const Route = createFileRoute("/queue/$businessId")({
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
    ...publicHead(loaderData?.name ? `Take a token — ${loaderData.name}` : "Take a token", "Join the queue and see how many people are ahead of you."),
    scripts: businessThemeHeadScripts(loaderData?.businessTheme),
  }),
  component: QueuePage,
});

function QueuePage() {
  const initialData = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = initialData.resolvedBusinessId ?? businessId;
  useBusinessPageTheme(resolvedId, initialData.businessTheme);
  const loadBoard = useServerFn(getQueueBoard);
  const take = useServerFn(takeQueueToken);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["public-queue-board", resolvedId],
    queryFn: () => loadBoard({ data: { businessId: resolvedId } }),
    enabled: Boolean(initialData.resolvedBusinessId),
    initialData: { name: initialData.name, counters: initialData.counters },
    staleTime: 5_000,
    retry: false,
    refetchInterval: (query) => queueRefreshInterval(query.state.data?.counters ?? [], query.state.status === "error"),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
  });
  const [f, setF] = useState({ name: "", phone: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [tok, setTok] = useState<{ token: string; ahead: number; counter: string; counterId: string } | null>(null);
  if (!data.counters.length) return <Unavailable what="The queue" />;
  async function get(counter: string) {
    setBusy(counter); setErr("");
    try {
      const issued = await take({ data: { businessId: resolvedId, counter, name: f.name, phone: f.phone } });
      setTok({ ...issued, counterId: counter });
      void refetch({ cancelRefetch: false });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't take a token");
    }
    setBusy(null);
  }
  if (tok) {
    const liveCounter = data.counters.find((c) => String(c.id) === tok.counterId);
    return (
      <PublicShell title={data.name}>
        <div className="glass grid gap-4 rounded-2xl p-6 text-center">
          <div>
            <p className="text-sm text-muted-foreground">{tok.counter}</p>
            <p className="my-2 font-mono text-6xl font-bold tabular-nums">{tok.token}</p>
            <p className="text-sm tabular-nums">{tok.ahead === 0 ? "You're next." : `${tok.ahead} ahead of you when issued.`}</p>
            {liveCounter && (
              <p className="mt-2 rounded-lg border border-border bg-surface-alt/70 px-3 py-1.5 text-xs text-foreground tabular-nums">
                Now serving <span className="font-mono font-semibold">{liveCounter.now ?? "—"}</span> · {liveCounter.waiting} waiting
              </p>
            )}
            <p className="mt-3 text-xs text-muted-foreground">Keep this screen open — live serving updates automatically.</p>
          </div>
          {isError && (
            <p role="status" className="text-xs text-destructive">Couldn&apos;t refresh live queue numbers right now.</p>
          )}
          <div className="print:hidden flex flex-wrap justify-center gap-2">
            <Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch({ cancelRefetch: false })}>
              <RefreshCw className={isFetching ? "animate-spin" : undefined} /> {isFetching ? "Refreshing…" : "Refresh status"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
              <Printer /> Save / Print token
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setTok(null)}>
              <RotateCcw /> Take another token
            </Button>
          </div>
        </div>
      </PublicShell>
    );
  }
  return (
    <PublicShell title={data.name} subtitle="Take a queue token">
      <div className="glass grid gap-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Live counter status auto-updates while open.</span>
          <Button type="button" size="sm" variant="outline" className="h-8 text-xs" disabled={isFetching} onClick={() => void refetch({ cancelRefetch: false })}>
            <RefreshCw className={isFetching ? "animate-spin" : undefined} /> {isFetching ? "Refreshing…" : "Refresh"}
          </Button>
        </div>
        {isError && (
          <p role="status" className="text-xs text-destructive">Couldn&apos;t update queue counts. Showing the latest available numbers.</p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="q-name">Name (optional)</Label><Input id="q-name" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="q-phone">Mobile (optional)</Label><Input id="q-phone" inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        </div>
        {data.counters.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 rounded-xl border border-border p-3">
            <div><p className="font-medium">{c.name}</p><p className="text-xs text-muted-foreground tabular-nums">Now serving {c.now ?? "—"} · {c.waiting} waiting</p></div>
            <Button type="button" variant="hero" disabled={!!busy} onClick={() => get(String(c.id))}>{busy === String(c.id) ? <Loader2 className="animate-spin" /> : <Ticket />} Get token</Button>
          </div>
        ))}
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      </div>
    </PublicShell>
  );
}
