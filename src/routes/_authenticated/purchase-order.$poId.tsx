import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DocPrint } from "@/components/ops/DocPrint";
import { db, errorMessage } from "@/lib/db";

export const Route = createFileRoute("/_authenticated/purchase-order/$poId")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Purchase order — ReviewGeniePro" },
      { name: "description", content: "Printable purchase order." },
      { property: "og:title", content: "Purchase order — ReviewGeniePro" },
      { property: "og:description", content: "Printable purchase order." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PoPrint,
});

function PoPrint() {
  const { poId } = Route.useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["po-print", poId],
    queryFn: async () => {
      const { data: p, error: pErr } = await db.from("purchase_orders").select("*").eq("id", poId).maybeSingle();
      if (pErr) throw pErr;
      if (!p) return null;
      const [b, s, c] = await Promise.all([
        db.from("businesses").select("name, address, city, state, phone, business_email, logo_url, gstin").eq("id", p.business_id).maybeSingle(),
        p.supplier_id ? db.from("suppliers").select("name, address, phone, gstin").eq("id", p.supplier_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        db.from("crm_settings").select("currency").eq("business_id", p.business_id).maybeSingle(),
      ]);
      if (b.error) throw b.error;
      if (s.error) throw s.error;
      if (c.error) throw c.error;
      return { p, b: b.data, s: s.data, currency: c.data?.currency ?? "INR" };
    },
  });
  if (isLoading) return <div className="p-10 text-center text-muted-foreground">Loading…</div>;
  if (error) return (
    <div className="space-y-3 p-10 text-center">
      <p className="text-sm text-destructive">{errorMessage(error)}</p>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  if (!data) return <div className="p-10 text-center">This purchase order isn't available to you.</div>;
  const { p, b, s, currency } = data;
  return (
    <DocPrint doc={{
      title: "Purchase order", number: p.number, date: String(p.created_at).slice(0, 10), due: p.expected_date, currency,
      seller: { name: b?.name ?? "", lines: [[b?.address, b?.city, b?.state].filter(Boolean).join(", "), [b?.phone, b?.business_email].filter(Boolean).join(" · ")], gstin: b?.gstin || undefined, logo: b?.logo_url || undefined },
      party: s ? { label: "Supplier", name: s.name, lines: [s.address, s.phone], gstin: s.gstin || undefined } : null,
      items: p.items ?? [], totals: [["Subtotal", Number(p.subtotal)], ["GST", Number(p.tax_total)], ["Total", Number(p.total), true]], notes: p.notes,
    }} />
  );
}
