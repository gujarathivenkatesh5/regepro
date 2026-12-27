import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Loader2, Printer, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PublicShell, publicHead } from "@/components/public/PublicShell";
import { answerQuote, getPublicQuote } from "@/lib/ops-public.functions";
import { formatMoney, localDateYmd, roundMoney } from "@/lib/crm-rules";
import { canCustomerDecide } from "@/lib/quote-rules";
import { localeForCurrency } from "@/lib/world-locale";

export const Route = createFileRoute("/q/$token")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    try {
      const quote = await getPublicQuote({ data: { token: params.token } });
      return { quote, error: null as string | null };
    } catch (x) {
      return {
        quote: null,
        error: x instanceof Error ? x.message : "Couldn't load this quotation right now.",
      };
    }
  },
  head: ({ loaderData }) =>
    publicHead(
      loaderData?.quote
        ? `Quotation ${loaderData.quote.number} — ${loaderData.quote.business.name}`
        : "Quotation",
      "View and answer your quotation online.",
    ),
  component: QuotePage,
});

const STATUS: Record<string, string> = { sent: "Waiting for your answer", accepted: "Accepted", rejected: "Declined", expired: "Expired" };

function QuotePage() {
  const { quote: q, error: loadError } = Route.useLoaderData();
  const { token } = Route.useParams();
  const router = useRouter();
  const answer = useServerFn(answerQuote);
  const [status, setStatus] = useState(q?.status ?? "");
  const [f, setF] = useState({ name: "", comment: "" });
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    setStatus(q?.status ?? "");
    setF({ name: "", comment: "" });
    setBusy(null);
    setErr("");
  }, [q, token]);

  if (loadError) {
    return (
      <PublicShell title="Couldn't load quotation">
        <div role="alert" className="glass grid justify-items-center gap-3 rounded-2xl p-6 text-center text-sm">
          <p className="text-destructive">{loadError}</p>
          <Button
            size="sm"
            variant="outline"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              try {
                await router.invalidate();
              } finally {
                setRetrying(false);
              }
            }}
          >
            {retrying && <Loader2 className="animate-spin" />}
            Retry
          </Button>
        </div>
      </PublicShell>
    );
  }
  if (!q) return <PublicShell title="Quotation not found"><p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">This link doesn't match a quotation, or it isn't shared yet.</p></PublicShell>;
  const cur = q.currency || "INR";
  const locale = localeForCurrency(cur);
  const expiredNow = status === "expired" || (status === "sent" && !!q.valid_until && q.valid_until < localDateYmd());
  async function decide(e: FormEvent, accept: boolean) {
    e.preventDefault(); setErr("");
    if (!f.name.trim()) { setErr("Please enter your name"); return; }
    setBusy(accept ? "yes" : "no");
    try { setStatus(await answer({ data: { token, accept, name: f.name, comment: f.comment } })); } catch (x) { setErr(x instanceof Error ? x.message : "Couldn't send your answer"); }
    setBusy(null);
  }
  return (
    <PublicShell title={q.business.name} subtitle={`Quotation ${q.number}${q.title ? ` · ${q.title}` : ""}`} wide>
      <article className="glass grid gap-4 rounded-2xl p-6 text-sm print:shadow-none">
        <div className="flex flex-wrap justify-between gap-2">
          <div>{q.business.logo_url && <img src={q.business.logo_url} alt={`${q.business.name} logo`} className="mb-2 h-12 w-auto" />}
            <p className="text-muted-foreground">{[q.business.address, q.business.phone, q.business.email].filter(Boolean).join(" · ")}</p></div>
          <div className="text-right tabular-nums"><p>Date: {new Date(q.created_at).toLocaleDateString(locale)}</p>{q.valid_until && <p>Valid until: {q.valid_until}</p>}<p className="font-medium">{STATUS[status] ?? status}</p></div>
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[520px]">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="px-2 py-1">Item</th><th className="px-2 py-1">Qty</th><th className="px-2 py-1">Price</th><th className="px-2 py-1">Tax</th><th className="px-2 py-1 text-right">Amount</th></tr></thead>
          <tbody>{q.items.map((i, n) => (
            <tr key={n} className="border-t border-border align-top"><td className="px-2 py-1.5"><p className="font-medium">{i.name}</p>{i.description && <p className="text-xs text-muted-foreground">{i.description}</p>}</td>
              <td className="px-2 py-1.5 tabular-nums">{i.qty}{i.unit ? ` ${i.unit}` : ""}</td><td className="px-2 py-1.5 tabular-nums">{formatMoney(i.price, cur)}</td><td className="px-2 py-1.5 tabular-nums">{i.tax}%</td><td className="px-2 py-1.5 text-right tabular-nums">{formatMoney(roundMoney(i.qty * i.price), cur)}</td></tr>))}</tbody>
        </table></div>
        <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-1 tabular-nums">
          <dt>Subtotal</dt><dd className="text-right">{formatMoney(q.subtotal, cur)}</dd>
          {q.discount > 0 && <><dt>Discount</dt><dd className="text-right">− {formatMoney(q.discount, cur)}</dd></>}
          <dt>Tax</dt><dd className="text-right">{formatMoney(q.tax_total, cur)}</dd>
          <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{formatMoney(q.total, cur)}</dd>
        </dl>
        {q.notes && <p className="whitespace-pre-wrap">{q.notes}</p>}
        {q.terms && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{q.terms}</p>}
        <Button variant="glass" className="justify-self-start print:hidden" onClick={() => window.print()}><Printer /> Print / save as PDF</Button>
      </article>
      {canCustomerDecide({ status, valid_until: q.valid_until }) ? (
        <form className="glass grid gap-3 rounded-2xl p-5 print:hidden" onSubmit={(e) => decide(e, true)}>
          <p className="font-semibold">Your answer</p>
          <div className="grid gap-1.5"><Label htmlFor="qa-name">Your name</Label><Input id="qa-name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="qa-c">Comment (optional)</Label><Textarea id="qa-c" rows={2} maxLength={1000} value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} /></div>
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="hero" disabled={!!busy}>{busy === "yes" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Accept quotation</Button>
            <Button type="button" variant="ghost" disabled={!!busy} onClick={(e) => void decide(e as unknown as FormEvent, false)}>{busy === "no" ? <Loader2 className="animate-spin" /> : <XCircle />} Decline</Button>
          </div>
        </form>
      ) : status === "accepted" ? (
        <p className="glass flex items-center justify-center gap-2 rounded-2xl p-4 text-center text-sm">
          <CheckCircle2 className="size-4 text-primary" /> Thank you — the business has your acceptance.
        </p>
      ) : status === "rejected" ? (
        <p className="glass flex items-center justify-center gap-2 rounded-2xl p-4 text-center text-sm text-muted-foreground">
          <XCircle className="size-4" /> You declined this quotation. The business has been notified.
        </p>
      ) : expiredNow ? (
        <p className="glass rounded-2xl p-4 text-center text-sm text-muted-foreground">
          This quotation has expired. Please contact {q.business.name} for an updated quote.
        </p>
      ) : null}
    </PublicShell>
  );
}
