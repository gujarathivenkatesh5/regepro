import { z } from "zod";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isLowStock, SMART_STATUS_LABELS, type SmartStatus } from "@/lib/smart-connect";
import { useScBusinesses, useScProducts } from "./data";

/** Platform-wide numbers from recorded data only: NFC figures are visits to the stored link, not physical taps. */
export function OverviewPanel() {
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["sc", "overview"],
    queryFn: async () => {
      const result = await supabase.rpc("smart_connect_overview", { _since: since });
      if (result.error) throw result.error;
      return z.object({ byStatus: z.record(z.string(), z.number()), qrCodes: z.number(), removed: z.number(), archived: z.number(), deleted: z.number(), retired: z.number(), chips: z.number(), encoded: z.number(), failures: z.number(), sum: z.object({ qrVisits: z.number(), nfcVisits: z.number(), unresolved: z.number() }), openOrders: z.number(), sales: z.number(), top: z.array(z.object({ c: z.object({ id: z.string(), code: z.string(), business_id: z.string().nullable() }), n: z.number() })), perBusiness: z.array(z.object({ business_id: z.string(), count: z.number() })) }).parse(result.data);
    },
  });
  const productQuery = useScProducts();
  const businessQuery = useScBusinesses();
  const products = productQuery.data ?? [];
  const businesses = businessQuery.data ?? [];
  if (error || productQuery.error || businessQuery.error) return <div role="alert" className="space-y-2"><p className="text-destructive">Smart Connect totals could not be loaded.</p><Button variant="outline" onClick={() => { void refetch(); void productQuery.refetch(); void businessQuery.refetch(); }}>Retry</Button></div>;
  if (isLoading || productQuery.isLoading || businessQuery.isLoading || !data) return <p className="p-4 text-muted-foreground">Loading…</p>;
  const byStatus = (status: SmartStatus) => data.byStatus[status] ?? 0;
  const { sum, top, openOrders, sales } = data;
  const bizName = (id: string | null) => businesses.find((b) => b.id === id)?.name ?? (id ? `#${id}` : "Unassigned");
  const perBusiness = data.perBusiness;

  const stats = [
    { label: "QR codes in operation", value: data.qrCodes },
    { label: "Inactive codes", value: byStatus("inactive") },
    { label: "Active codes", value: byStatus("active") },
    { label: "Disabled / lost / damaged", value: byStatus("disabled") + byStatus("lost") + byStatus("damaged") + byStatus("replaced") },
    { label: "Archived QR codes", value: data.archived },
    { label: "Deleted QR codes", value: data.deleted },
    { label: "Retired", value: data.retired },
    { label: "NFC chips", value: data.chips },
    { label: "Encoded chips", value: data.encoded },
    { label: "Unencoded chips", value: data.chips - data.encoded },
    { label: "Encoding failures", value: data.failures },
    { label: "QR visits (30 days)", value: sum.qrVisits },
    { label: "NFC link visits (30 days)", value: sum.nfcVisits },
    { label: "Opens of inactive codes (30 days)", value: sum.unresolved },
    { label: "Open orders", value: openOrders },
  ];
  const low = products.filter((p) => p.is_active && isLowStock(p));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        {stats.map((s) => (
          <div key={s.label} className="glass rounded-2xl p-4">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1 font-display text-2xl font-bold">{s.value}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Visits are counted only when someone actually opens a code's link. An NFC tap is counted only if the phone opens the link stored on the chip — chips themselves don't report taps.
        Product sales recorded: ₹{sales.toLocaleString("en-IN")}.
      </p>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="glass rounded-2xl p-4">
          <p className="font-medium">Most visited codes (30 days)</p>
          {top.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No visits recorded yet.</p> : (
            <ul className="mt-2 space-y-1 text-sm">{top.map(({ c, n }) => <li key={c?.id} className="flex justify-between gap-2"><span className="truncate"><span className="font-mono">{c?.code}</span> · {bizName(c?.business_id ?? null)}</span><span>{n}</span></li>)}</ul>
          )}
        </div>
        <div className="glass rounded-2xl p-4">
          <p className="font-medium">Codes per business</p>
          {perBusiness.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nothing assigned yet.</p> : (
            <ul className="mt-2 space-y-1 text-sm">{perBusiness.map(({ business_id: id, count: n }) => <li key={id} className="flex justify-between gap-2"><span className="truncate">{bizName(id)}</span><span>{n}</span></li>)}</ul>
          )}
        </div>
        <div className="glass rounded-2xl p-4">
          <p className="font-medium">Low stock</p>
          {low.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">All products above their alert level.</p> : (
            <ul className="mt-2 space-y-1 text-sm">{low.map((p) => <li key={p.id} className="flex justify-between gap-2"><span className="truncate">{p.name}</span><span className="text-destructive">{p.stock_on_hand}</span></li>)}</ul>
          )}
        </div>
      </div>
      <div className="glass rounded-2xl p-4 text-sm">
        <p className="font-medium">Status breakdown</p>
        <div className="mt-2 flex flex-wrap gap-3 text-muted-foreground">
          {(Object.keys(SMART_STATUS_LABELS) as SmartStatus[]).map((s) => <span key={s}>{SMART_STATUS_LABELS[s]}: <b className="text-foreground">{byStatus(s)}</b></span>)}
        </div>
      </div>
    </div>
  );
}
