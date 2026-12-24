import { useState } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getQueueBoard, takeQueueToken } from "@/lib/ops-public.functions";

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
  const data = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = data.resolvedBusinessId ?? businessId;
  useBusinessPageTheme(resolvedId, data.businessTheme);
  const take = useServerFn(takeQueueToken);
  const [f, setF] = useState({ name: "", phone: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [tok, setTok] = useState<{ token: string; ahead: number; counter: string } | null>(null);
  if (!data.counters.length) return <Unavailable what="The queue" />;
  async function get(counter: string) {
    setBusy(counter); setErr("");
    try { setTok(await take({ data: { businessId: resolvedId, counter, name: f.name, phone: f.phone } })); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't take a token"); }
    setBusy(null);
  }
  if (tok) return (
    <PublicShell title={data.name}>
      <div className="glass rounded-2xl p-8 text-center"><p className="text-sm text-muted-foreground">{tok.counter}</p><p className="my-2 font-mono text-6xl font-bold tabular-nums">{tok.token}</p><p className="text-sm tabular-nums">{tok.ahead === 0 ? "You're next." : `${tok.ahead} ahead of you.`}</p><p className="mt-3 text-xs text-muted-foreground">Keep this screen open and watch the token screen for your number.</p></div>
    </PublicShell>
  );
  return (
    <PublicShell title={data.name} subtitle="Take a queue token">
      <div className="glass grid gap-4 rounded-2xl p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="q-name">Name (optional)</Label><Input id="q-name" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="q-phone">Mobile (optional)</Label><Input id="q-phone" inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        </div>
        {data.counters.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 rounded-xl border border-border p-3">
            <div><p className="font-medium">{c.name}</p><p className="text-xs text-muted-foreground tabular-nums">Now serving {c.now ?? "—"} · {c.waiting} waiting</p></div>
            <Button variant="hero" disabled={!!busy} onClick={() => get(String(c.id))}>{busy === String(c.id) ? <Loader2 className="animate-spin" /> : <Ticket />} Get token</Button>
          </div>
        ))}
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      </div>
    </PublicShell>
  );
}
