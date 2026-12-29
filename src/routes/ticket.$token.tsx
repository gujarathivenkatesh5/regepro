import { useState } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Send, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getTicket, rateTicket, replyTicket } from "@/lib/ops-public.functions";

export const Route = createFileRoute("/ticket/$token")({
  staticData: { sitemap: false },
  loader: ({ params }) => getTicket({ data: { token: params.token } }).catch(() => null),
  head: () => publicHead("Your support ticket", "Follow and reply to your support request."),
  component: TicketPage,
});

function TicketPage() {
  const t = Route.useLoaderData();
  const { token } = Route.useParams();
  const router = useRouter();
  const reply = useServerFn(replyTicket);
  const rate = useServerFn(rateTicket);
  const [body, setBody] = useState("");
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!t) return <Unavailable what="This ticket" />;
  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setErr("");
    try { await fn(); setBody(""); await router.invalidate(); } catch (x) { setErr(x instanceof Error ? x.message : "Something went wrong"); }
    setBusy(false);
  }
  return (
    <PublicShell title={t.business} subtitle={`Ticket ${t.number}`}>
      <section className="glass grid gap-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{t.subject}</h2><Badge variant="secondary">{t.status}</Badge></div>
        {t.description && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{t.description}</p>}
        <ul className="grid gap-2">
          {t.messages.map((m, i) => <li key={i} className={`rounded-xl p-3 text-sm ${m.author === "staff" ? "bg-primary/10" : "bg-secondary/50"}`}><p className="text-xs text-muted-foreground tabular-nums">{m.name} · {new Date(m.at).toLocaleString()}</p><p className="whitespace-pre-wrap">{m.body}</p></li>)}
        </ul>
        {t.status !== "closed" && (
          <div className="grid gap-2"><Textarea aria-label="Your reply" rows={3} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a reply…" />
            <Button variant="hero" className="justify-self-end" disabled={busy || !body.trim()} onClick={() => run(() => reply({ data: { token, body } }))}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Send</Button></div>
        )}
        {["resolved", "closed"].includes(t.status) && !t.csat && (
          <div className="grid gap-2 rounded-xl border border-border p-3"><p id="ticket-rate-label" className="text-sm font-medium">How did we do?</p>
            <div role="radiogroup" aria-labelledby="ticket-rate-label" className="flex max-w-full flex-wrap items-center gap-1">{[1, 2, 3, 4, 5].map((n) => <button type="button" role="radio" aria-checked={n === stars} key={n} aria-label={`${n} star${n > 1 ? "s" : ""}`} className="rounded-md p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setStars(n)}><Star className={`size-6 shrink-0 sm:size-7 ${n <= stars ? "fill-star text-star" : "text-muted-foreground"}`} /></button>)}</div>
            <Textarea aria-label="Comment" rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
            <Button variant="glass" className="justify-self-start" disabled={busy || !stars} onClick={() => run(() => rate({ data: { token, csat: stars, comment } }))}>Send rating</Button></div>
        )}
        {t.csat && <p className="text-sm text-muted-foreground tabular-nums">Thanks for rating us {t.csat}/5.</p>}
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      </section>
    </PublicShell>
  );
}
