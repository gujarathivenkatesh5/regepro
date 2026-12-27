import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { formatMoney, roundMoney, type QuoteItem } from "@/lib/crm-rules";
import { localeForCurrency } from "@/lib/world-locale";

type SavedQuoteItem = QuoteItem & { unit?: string };

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  rejected: "Rejected",
  expired: "Expired",
};

export const Route = createFileRoute("/_authenticated/quote/$quoteId")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Quotation — ReviewGeniePro" },
      { name: "description", content: "Printable quotation for a customer." },
      { property: "og:title", content: "Quotation — ReviewGeniePro" },
      { property: "og:description", content: "Printable quotation for a customer." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: QuotePrint,
});

function QuotePrint() {
  const { quoteId } = Route.useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["quote-print", quoteId],
    queryFn: async () => {
      const { data: q, error: qErr } = await supabase.from("quotations").select("*").eq("id", quoteId).maybeSingle();
      if (qErr) throw qErr;
      if (!q) return null;
      const [b, c, l] = await Promise.all([
        supabase
          .from("businesses")
          .select("name, location, address, city, state, postal_code, gstin, phone, logo_url, business_email")
          .eq("id", q.business_id)
          .maybeSingle(),
        q.customer_id ? supabase.from("customers").select("name, phone, email, company, address").eq("id", q.customer_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        q.lead_id ? supabase.from("leads").select("name, phone, email").eq("id", q.lead_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ]);
      if (b.error) throw b.error;
      if (c.error) throw c.error;
      if (l.error) throw l.error;
      return { q, b: b.data, to: c.data ?? (l.data ? { ...l.data, company: "", address: "" } : null) };
    },
  });
  if (isLoading) return <div className="p-10 text-center text-muted-foreground">Loading…</div>;
  if (error) return (
    <div className="space-y-3 p-10 text-center">
      <p className="text-sm text-destructive">{errorMessage(error)}</p>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  if (!data) return <div className="p-10 text-center">This quotation isn't available to you.</div>;
  const { q, b, to } = data;
  const items = (q.items as SavedQuoteItem[]) ?? [];
  const locale = localeForCurrency(q.currency || "INR");
  const fullAddress = [b?.address, b?.city, b?.state, b?.postal_code].filter(Boolean).join(", ") || b?.location || "";
  return (
    <div className="min-h-screen bg-background py-8 print:bg-card print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl justify-end px-4 print:hidden">
        <Button variant="hero" onClick={() => window.print()}><Printer /> Print or save as PDF</Button>
      </div>
      <article className="mx-auto max-w-3xl rounded-2xl border border-border bg-card p-8 text-card-foreground print:rounded-none print:border-0">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {b?.logo_url && <img src={b.logo_url} alt="" className="mb-2 h-12 w-auto" />}
            <h1 className="text-xl font-bold">{b?.name}</h1>
            <p className="text-sm text-muted-foreground">{[fullAddress, b?.phone, b?.business_email].filter(Boolean).join(" · ")}</p>
            {b?.gstin && <p className="text-xs text-muted-foreground">GSTIN: {b.gstin}</p>}
          </div>
          <div className="text-right">
            <div className="flex items-center justify-end gap-2">
              <p className="text-2xl font-bold">Quotation</p>
              <Badge variant={q.status === "accepted" ? "default" : "secondary"}>
                {STATUS_LABEL[q.status] ?? q.status}
              </Badge>
            </div>
            <p className="font-mono">{q.number}</p>
            <p className="text-sm text-muted-foreground">Date {new Date(q.created_at).toLocaleDateString(locale)}</p>
            {q.valid_until && <p className="text-sm text-muted-foreground">Valid until {q.valid_until}</p>}
          </div>
        </header>
        {to && (
          <section className="mt-6 text-sm">
            <p className="text-xs uppercase text-muted-foreground">For</p>
            <p className="font-medium">{to.name}</p>
            <p className="text-muted-foreground">{[to.company, to.address, to.phone, to.email].filter(Boolean).join(" · ")}</p>
          </section>
        )}
        {q.title && <h2 className="mt-6 break-words font-semibold">{q.title}</h2>}
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[540px] tabular-nums text-sm">
          <thead className="border-b border-border text-left text-xs text-muted-foreground"><tr><th className="py-2">Item</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Price</th><th className="py-2 text-right">Tax</th><th className="py-2 text-right">Amount</th></tr></thead>
          <tbody>
            {items.map((i, n) => (
              <tr key={n} className="border-b border-border/60 align-top">
                <td className="py-2">{i.name}{i.description && <p className="text-xs text-muted-foreground">{i.description}</p>}</td>
                <td className="py-2 text-right">{i.qty}{i.unit ? ` ${i.unit}` : ""}</td>
                <td className="py-2 text-right">{formatMoney(i.price, q.currency)}</td>
                <td className="py-2 text-right">{i.tax}%</td>
                <td className="py-2 text-right">{formatMoney(roundMoney(i.qty * i.price), q.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <dl className="ml-auto mt-4 grid w-64 grid-cols-2 gap-1 tabular-nums text-sm">
          <dt>Subtotal</dt><dd className="text-right">{formatMoney(Number(q.subtotal), q.currency)}</dd>
          {Number(q.discount) > 0 && <><dt>Discount</dt><dd className="text-right">− {formatMoney(Number(q.discount), q.currency)}</dd></>}
          <dt>Tax</dt><dd className="text-right">{formatMoney(Number(q.tax_total), q.currency)}</dd>
          <dt className="font-bold">Total</dt><dd className="text-right font-bold">{formatMoney(Number(q.total), q.currency)}</dd>
        </dl>
        {q.notes && <p className="mt-6 whitespace-pre-wrap text-sm">{q.notes}</p>}
        {q.terms && <p className="mt-4 whitespace-pre-wrap text-xs text-muted-foreground">{q.terms}</p>}
      </article>
    </div>
  );
}
