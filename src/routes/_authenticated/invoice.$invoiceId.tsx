import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DocPrint } from "@/components/ops/DocPrint";
import { db, errorMessage } from "@/lib/db";

export const Route = createFileRoute("/_authenticated/invoice/$invoiceId")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Tax invoice — ReviewGeniePro" },
      { name: "description", content: "Printable GST tax invoice." },
      { property: "og:title", content: "Tax invoice — ReviewGeniePro" },
      { property: "og:description", content: "Printable GST tax invoice." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: InvoicePrint,
});

function InvoicePrint() {
  const { invoiceId } = Route.useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["invoice-print", invoiceId],
    queryFn: async () => {
      const { data: i, error: iErr } = await db.from("invoices").select("*").eq("id", invoiceId).maybeSingle();
      if (iErr) throw iErr;
      if (!i) return null;
      const { data: b, error: bErr } = await db.from("businesses").select("name, address, city, state, postal_code, phone, business_email, logo_url, gstin").eq("id", i.business_id).maybeSingle();
      if (bErr) throw bErr;
      return { i, b };
    },
  });
  if (isLoading) return <div className="p-10 text-center text-muted-foreground">Loading…</div>;
  if (error) return (
    <div className="space-y-3 p-10 text-center">
      <p className="text-sm text-destructive">{errorMessage(error)}</p>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  if (!data) return <div className="p-10 text-center">This invoice isn't available to you.</div>;
  const { i, b } = data;
  const n = (k: string) => Number(i[k]);
  return (
    <DocPrint doc={{
      title: i.kind === "credit_note" ? "Credit note" : "Tax invoice", number: i.number, date: i.issue_date, due: i.kind === "invoice" ? i.due_date : null, currency: i.currency,
      seller: { name: b?.name ?? "", lines: [[b?.address, b?.city, b?.state, b?.postal_code].filter(Boolean).join(", "), [b?.phone, b?.business_email].filter(Boolean).join(" · ")], gstin: b?.gstin || undefined, logo: b?.logo_url || undefined },
      party: { label: "Bill to", name: i.customer_name || "Customer", lines: [i.billing_address], gstin: i.customer_gstin || undefined },
      items: i.items ?? [],
      totals: [
        ["Subtotal", n("subtotal")], ...(n("discount") > 0 ? [["Discount", -n("discount")] as [string, number]] : []),
        ...(i.interstate ? [["IGST", n("igst")] as [string, number]] : [["CGST", n("cgst")] as [string, number], ["SGST", n("sgst")] as [string, number]]),
        ["Total", n("total"), true], ...(n("amount_paid") > 0 ? [["Paid", n("amount_paid")] as [string, number], ["Balance due", n("balance"), true] as [string, number, boolean]] : []),
      ],
      notes: i.notes, terms: i.terms, footer: i.status === "void" ? "VOID — this document was cancelled." : "This is a computer-generated document.",
    }} />
  );
}
