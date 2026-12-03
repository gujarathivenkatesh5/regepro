import { useMemo, useState, type FormEvent } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Minus, Plus, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getShopPage, placeShopOrder } from "@/lib/ops-public.functions";
import { formatMoney } from "@/lib/crm-rules";
import { lineTotals } from "@/lib/ops-rules";

export const Route = createFileRoute("/shop/$businessId")({
  staticData: { sitemap: false },
  loader: ({ params }) => getShopPage({ data: { businessId: params.businessId } }),
  head: ({ loaderData }) => publicHead(loaderData ? `Order online — ${loaderData.name}` : "Order online", "Order products for delivery or pickup."),
  component: ShopPage,
});

function ShopPage() {
  const shop = Route.useLoaderData();
  const { businessId } = Route.useParams();
  useBusinessPageTheme(businessId);
  const place = useServerFn(placeShopOrder);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", notes: "", fulfilment: shop?.accept_cod ? "delivery" : "pickup" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const lines = useMemo(() => (shop?.products ?? []).filter((p) => cart[p.id]).map((p) => ({ product_id: p.id, name: p.name, qty: cart[p.id] ?? 0, price: Number(p.price), tax: Number(p.tax) })), [cart, shop]);
  if (!shop) return <Unavailable what="This shop" />;
  const t = lineTotals(lines);
  const total = Math.round((t.subtotal + t.tax) * 100) / 100;
  const add = (id: string, n: number) => setCart((c) => { const q = Math.max(0, (c[id] ?? 0) + n); const next = { ...c }; if (q) next[id] = q; else delete next[id]; return next; });
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    try { setDone(await place({ data: { businessId, items: lines.map((l) => ({ product_id: l.product_id, qty: l.qty })), name: f.name, phone: f.phone, email: f.email, address: f.address, notes: f.notes, fulfilment: f.fulfilment as "delivery" | "pickup" } })); setCart({}); }
    catch (x) { setErr(x instanceof Error ? x.message : "Couldn't place the order"); }
    setBusy(false);
  }
  if (done) return <PublicShell title={shop.name}><div className="glass rounded-2xl p-6 text-center"><ShoppingBag className="mx-auto h-10 w-10 text-primary" /><p className="mt-2 font-semibold">Order {done} placed</p><p className="text-sm text-muted-foreground">The business will contact you to confirm. Pay on {f.fulfilment === "pickup" ? "pickup" : "delivery"}.</p></div></PublicShell>;
  return (
    <PublicShell title={shop.name} subtitle="Order online" wide>
      {shop.logo && <img src={shop.logo} alt="" className="mx-auto h-16 w-auto" />}
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <section className="grid gap-3 sm:grid-cols-2">
          {shop.products.length === 0 && <p className="text-sm text-muted-foreground">No products yet.</p>}
          {shop.products.map((p) => (
            <article key={p.id} className="glass flex flex-col gap-2 rounded-2xl p-4">
              {p.image && <img src={p.image} alt={p.name} loading="lazy" className="h-36 w-full rounded-xl object-cover" />}
              <p className="font-medium">{p.name}</p>
              {p.description && <p className="line-clamp-3 text-xs text-muted-foreground">{p.description}</p>}
              <div className="mt-auto flex items-center justify-between">
                <span className="font-semibold">{formatMoney(Number(p.price), "INR")}<span className="text-xs font-normal text-muted-foreground"> /{p.unit} + {p.tax}% GST</span></span>
                {!p.in_stock ? <span className="text-xs text-destructive">Out of stock</span> : cart[p.id] ? (
                  <span className="flex items-center gap-1"><Button size="icon" variant="ghost" aria-label={`Fewer ${p.name}`} onClick={() => add(p.id, -1)}><Minus /></Button>{cart[p.id]}<Button size="icon" variant="ghost" aria-label={`More ${p.name}`} onClick={() => add(p.id, 1)}><Plus /></Button></span>
                ) : <Button size="sm" variant="glass" onClick={() => add(p.id, 1)}><Plus /> Add</Button>}
              </div>
            </article>
          ))}
        </section>
        <form onSubmit={submit} className="glass grid content-start gap-3 rounded-2xl p-5 lg:sticky lg:top-4">
          <h2 className="font-semibold">Your order</h2>
          {lines.length === 0 ? <p className="text-sm text-muted-foreground">Add items to start.</p> : (
            <ul className="grid gap-1 text-sm">{lines.map((l) => <li key={l.product_id} className="flex justify-between"><span>{l.qty} × {l.name}</span><span>{formatMoney(l.qty * l.price, "INR")}</span></li>)}
              <li className="flex justify-between text-muted-foreground"><span>GST</span><span>{formatMoney(t.tax, "INR")}</span></li><li className="flex justify-between font-semibold"><span>Total</span><span>{formatMoney(total, "INR")}</span></li></ul>
          )}
          {Number(shop.min_order) > 0 && <p className="text-xs text-muted-foreground">Minimum order {formatMoney(Number(shop.min_order), "INR")}</p>}
          <div className="flex gap-2">
            {shop.accept_cod && <button type="button" onClick={() => setF({ ...f, fulfilment: "delivery" })} className={`flex-1 rounded-lg border px-3 py-2 text-sm ${f.fulfilment === "delivery" ? "border-primary bg-primary/10" : "border-border"}`}>Delivery (cash)</button>}
            {shop.allow_pickup && <button type="button" onClick={() => setF({ ...f, fulfilment: "pickup" })} className={`flex-1 rounded-lg border px-3 py-2 text-sm ${f.fulfilment === "pickup" ? "border-primary bg-primary/10" : "border-border"}`}>Pickup</button>}
          </div>
          <div className="grid gap-1.5"><Label htmlFor="sh-name">Name</Label><Input id="sh-name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="sh-phone">Mobile</Label><Input id="sh-phone" required inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="sh-email">Email (optional)</Label><Input id="sh-email" type="email" maxLength={200} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          {f.fulfilment === "delivery" && <div className="grid gap-1.5"><Label htmlFor="sh-addr">Delivery address</Label><Textarea id="sh-addr" rows={2} required maxLength={500} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>}
          <div className="grid gap-1.5"><Label htmlFor="sh-notes">Notes</Label><Input id="sh-notes" maxLength={1000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
          {shop.delivery_note && <p className="text-xs text-muted-foreground">{shop.delivery_note}</p>}
          {err && <p className="text-sm text-destructive">{err}</p>}
          <Button type="submit" variant="hero" disabled={busy || !lines.length}>{busy ? <Loader2 className="animate-spin" /> : <ShoppingBag />} Place order</Button>
        </form>
      </div>
    </PublicShell>
  );
}
