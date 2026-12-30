import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Clock, Loader2, MessageCircle, Minus, Plus, Receipt, RefreshCw, Search, ShoppingBag, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import { ShopImage } from "@/components/shop/ShopImage";
import { ListingPrice } from "@/components/shop/ListingPrice";
import { getGuestShopOrders, getShopPage, placeShopOrder } from "@/lib/ops-public.functions";
import {
  clearGuestSession,
  clearGuestShopOrders,
  readGuestSession,
  readGuestShopOrders,
  recordGuestShopOrder,
  updateGuestProfile,
  type GuestTrackedOrderRef,
  type GuestVisitSession,
} from "@/lib/guest-session";
import { formatMoney } from "@/lib/crm-rules";
import { lineTotals } from "@/lib/ops-rules";
import {
  makeOrderRequestId,
  normalizeOrderItemsSignature,
  ORDER_PUBLIC_MIN_INTERVAL_SEC,
  readClientOrderCooldownUntil,
  saveClientOrderCooldown,
} from "@/lib/order-dedup";
import { effectivePrice, enquiryHref, filterListings, formatDuration, isOrderable, LISTING_TYPES, listingImages, listingKind, shopCategories, type ListingFilter } from "@/lib/digital-shop";

export const Route = createFileRoute("/shop/$businessId")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { add?: string } => (typeof s["add"] === "string" && s["add"] ? { add: s["add"].slice(0, 64) } : {}),
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return null;
    const [shop, businessTheme] = await Promise.all([
      getShopPage({ data: { businessId: resolvedId } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    return shop ? { ...shop, businessTheme, resolvedBusinessId: resolvedId } : null;
  },
  head: ({ loaderData }) => {
    const name = loaderData ? loaderData.shop_name || loaderData.name : "";
    return {
      ...publicHead(
        loaderData ? loaderData.seo_title || `Shop — ${name}` : "Shop",
        loaderData ? loaderData.seo_description || loaderData.description || `Products and services from ${name}.` : "Products and services.",
      ),
      scripts: businessThemeHeadScripts(loaderData?.businessTheme),
    };
  },
  component: ShopPage,
});

const SORTS: { value: NonNullable<ListingFilter["sort"]>; label: string }[] = [
  { value: "featured", label: "Featured" }, { value: "price_asc", label: "Price: low to high" }, { value: "price_desc", label: "Price: high to low" }, { value: "name", label: "Name" },
];

function ShopPage() {
  const shop = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = shop?.resolvedBusinessId ?? businessId;
  const { add } = Route.useSearch();
  useBusinessPageTheme(resolvedId, shop?.businessTheme);
  const place = useServerFn(placeShopOrder);
  const fetchShopOrders = useServerFn(getGuestShopOrders);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<ListingFilter>({ sort: "featured" });
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", notes: "", fulfilment: shop?.accept_cod ? "delivery" : "pickup" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{
    orderNumber: string;
    orderId: string | null;
    token: string | null;
  } | null>(null);
  const [guestSession, setGuestSession] = useState<GuestVisitSession | null>(null);
  const [shopOrders, setShopOrders] = useState<GuestTrackedOrderRef[]>([]);
  const [showOrders, setShowOrders] = useState(false);
  const submitLockRef = useRef(false);
  const draftKeyRef = useRef<{ sig: string; key: string }>({
    sig: "",
    key: makeOrderRequestId("shp"),
  });
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const allowOrders = shop?.allow_orders !== false;
  const prevBusinessIdRef = useRef(businessId);
  useEffect(() => {
    setCooldownUntil(readClientOrderCooldownUntil(`shop:${resolvedId}`));
    setNowTick(Date.now());
  }, [resolvedId]);
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);
  const cooldownSec = Math.max(0, Math.ceil((cooldownUntil - nowTick) / 1000));
  const cartSig = useMemo(
    () =>
      `${f.fulfilment}|${normalizeOrderItemsSignature(Object.entries(cart).map(([product_id, qty]) => ({ product_id, qty })))}|${f.notes.trim().toLowerCase()}`,
    [cart, f.fulfilment, f.notes],
  );
  useEffect(() => {
    if (draftKeyRef.current.sig !== cartSig) {
      draftKeyRef.current = { sig: cartSig, key: makeOrderRequestId("shp") };
    }
  }, [cartSig]);
  useEffect(() => {
    const sess = readGuestSession(resolvedId);
    const savedOrders = readGuestShopOrders(resolvedId);
    setGuestSession(sess);
    setShopOrders(savedOrders);
    if (prevBusinessIdRef.current !== businessId) {
      prevBusinessIdRef.current = businessId;
      setCart({});
      setFilter({ sort: "featured" });
      setF({
        name: sess?.customerName ?? "",
        phone: sess?.customerPhone ?? "",
        email: "",
        address: sess?.customerAddress ?? "",
        notes: "",
        fulfilment: shop?.accept_cod ? "delivery" : "pickup",
      });
      setBusy(false);
      setErr("");
      setDone(null);
      setShowOrders(false);
    } else {
      if (sess) {
        setF((prev) => ({
          ...prev,
          name: prev.name || sess.customerName,
          phone: prev.phone || sess.customerPhone,
          address: prev.address || sess.customerAddress || "",
        }));
      }
      if (shop) {
        setF((prev) => {
          if (prev.fulfilment === "delivery" && !shop.accept_cod && shop.allow_pickup) return { ...prev, fulfilment: "pickup" };
          if (prev.fulfilment === "pickup" && !shop.allow_pickup && shop.accept_cod) return { ...prev, fulfilment: "delivery" };
          return prev;
        });
      }
    }
  }, [businessId, resolvedId, shop]);
  useEffect(() => {
    const item = add ? shop?.products.find((p) => p.id === add) : undefined;
    if (item && isOrderable(item, allowOrders)) setCart((c) => (c[item.id] ? c : { ...c, [item.id]: 1 }));
  }, [add, shop, allowOrders]);
  const shopOrdersKey = useMemo(() => shopOrders.map((o) => o.orderId).join(","), [shopOrders]);
  const trackedShopQ = useQuery({
    queryKey: ["guest-shop-orders", resolvedId, shopOrdersKey],
    enabled: Boolean(shop && showOrders && shopOrders.length > 0),
    queryFn: () =>
      fetchShopOrders({
        data: {
          businessId: resolvedId,
          orders: shopOrders.map((o) => ({ orderId: o.orderId, orderToken: o.orderToken })),
        },
      }),
  });
  const lines = useMemo(() => (shop?.products ?? []).filter((p) => cart[p.id]).map((p) => ({ product_id: p.id, name: p.name, qty: cart[p.id] ?? 0, price: effectivePrice(p), tax: Number(p.tax) })), [cart, shop]);
  const shown = useMemo(() => filterListings(shop?.products ?? [], filter), [shop, filter]);
  if (!shop) return <Unavailable what="This shop" />;
  const name = shop.shop_name || shop.name;
  const categories = shopCategories(shop.products);
  const kinds = LISTING_TYPES.filter((t) => shop.products.some((p) => listingKind(p.kind) === t.value));
  const t = lineTotals(lines);
  const total = Math.round((t.subtotal + t.tax) * 100) / 100;
  const minOrder = Math.max(0, Number(shop.min_order) || 0);
  const hasFulfilment = Boolean(shop.accept_cod || shop.allow_pickup);
  const belowMinOrder = lines.length > 0 && minOrder > 0 && total < minOrder;
  const shopCurrency = shop.currency || "INR";
  const shopEnquiry = enquiryHref(shop.whatsapp, name);
  const add1 = (id: string, n: number) => setCart((c) => { const q = Math.max(0, (c[id] ?? 0) + n); const next = { ...c }; if (q) next[id] = q; else delete next[id]; return next; });
  function clearSavedGuest() {
    clearGuestSession(resolvedId);
    clearGuestShopOrders(resolvedId);
    setGuestSession(null);
    setShopOrders([]);
    setShowOrders(false);
    setF((prev) => ({ ...prev, name: "", phone: "", address: "" }));
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitLockRef.current || busy) return;
    if (cooldownSec > 0) {
      setErr(`Please wait ${cooldownSec}s before placing another order.`);
      return;
    }
    setErr("");
    if (!hasFulfilment) { setErr("Online delivery and pickup are currently unavailable for this shop."); return; }
    if (belowMinOrder) { setErr(`Add ${formatMoney(minOrder - total, shopCurrency)} more to meet the minimum order of ${formatMoney(minOrder, shopCurrency)}.`); return; }
    submitLockRef.current = true;
    setBusy(true);
    try {
      const orderRes = await place({
        data: {
          businessId: resolvedId,
          items: lines.map((l) => ({ product_id: l.product_id, qty: l.qty })),
          name: f.name,
          phone: f.phone,
          email: f.email,
          address: f.address,
          notes: f.notes,
          fulfilment: f.fulfilment as "delivery" | "pickup",
          idempotencyKey: draftKeyRef.current.key,
        },
      });
      const saved = updateGuestProfile(resolvedId, {
        customerName: f.name,
        customerPhone: f.phone,
        customerAddress: f.address,
      });
      setGuestSession(saved);
      if (orderRes.orderId && orderRes.token) {
        setShopOrders(
          recordGuestShopOrder(resolvedId, {
            orderId: orderRes.orderId,
            orderToken: orderRes.token,
            placedAt: new Date().toISOString(),
          }),
        );
      }
      const until = saveClientOrderCooldown(`shop:${resolvedId}`, ORDER_PUBLIC_MIN_INTERVAL_SEC);
      setCooldownUntil(until);
      setNowTick(Date.now());
      draftKeyRef.current = { sig: "", key: makeOrderRequestId("shp") };
      setDone(orderRes);
      setCart({});
    }
    catch (x) { setErr(x instanceof Error ? x.message : "Couldn't place the order"); }
    finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  }
  if (done) return <PublicShell title={name}><div className="grid gap-4"><div className="glass rounded-2xl p-6 text-center"><ShoppingBag className="mx-auto h-10 w-10 text-primary" /><p className="mt-2 font-semibold">Order {done.orderNumber} placed</p><p className="text-sm text-muted-foreground">The business will contact you to confirm. Pay on {f.fulfilment === "pickup" ? "pickup" : "delivery"}.</p>{guestSession && <p className="mt-2 text-xs text-muted-foreground">Details saved on this device ({guestSession.guestId}) for faster checkout. <button type="button" onClick={clearSavedGuest} className="underline hover:text-foreground">Clear saved details</button></p>}<div className="mt-4 flex flex-wrap justify-center gap-2"><Button type="button" variant="outline" size="sm" onClick={() => setDone(null)}>Back to shop</Button>{shopOrders.length > 0 && <Button type="button" variant="glass" size="sm" onClick={() => { setDone(null); setShowOrders(true); }}><Receipt className="size-3.5" /> View my orders ({shopOrders.length})</Button>}</div></div><NextVisitLoopCard businessId={resolvedId} {...(done.orderId && done.token ? { reviewSearch: { order: done.orderId, t: done.token } } : {})} /></div></PublicShell>;
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs ${on ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:border-primary/50"}`;
  return (
    <PublicShell title={name} subtitle={shop.description || (allowOrders ? "Order online" : "Our catalogue")} wide>
      {shop.cover ? <ShopImage src={shop.cover} alt={`${name} cover`} className="h-40 w-full rounded-2xl sm:h-56" /> : shop.logo ? <img src={shop.logo} alt="" className="mx-auto h-16 w-auto" /> : null}
      {(shopEnquiry || shopOrders.length > 0) && (
        <div className="flex flex-wrap justify-center gap-2">
          {shopEnquiry && <Button asChild variant="glass" size="sm"><a href={shopEnquiry} target="_blank" rel="noreferrer"><MessageCircle /> Chat on WhatsApp</a></Button>}
          {shopOrders.length > 0 && (
            <Button type="button" variant={showOrders ? "hero" : "outline"} size="sm" onClick={() => setShowOrders((v) => !v)}>
              <Receipt className="size-3.5" /> {showOrders ? "Hide my orders" : `My recent orders (${shopOrders.length})`}
            </Button>
          )}
        </div>
      )}
      {showOrders && shopOrders.length > 0 && (
        <section aria-label="Your recent shop orders" className="glass grid gap-3 rounded-2xl border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold">Your recent shop orders</h2>
              <p className="text-xs text-muted-foreground">Track live order progress or leave a review with your ordered items pre-selected.</p>
            </div>
            <Button type="button" size="sm" variant="ghost" disabled={trackedShopQ.isFetching} onClick={() => void trackedShopQ.refetch()}>
              <RefreshCw className={`size-3.5 ${trackedShopQ.isFetching ? "animate-spin" : ""}`} /> Refresh
            </Button>
          </div>
          {trackedShopQ.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading your orders…</p>
          ) : trackedShopQ.isError ? (
            <p className="text-sm text-destructive">Couldn&apos;t load recent orders right now.</p>
          ) : (trackedShopQ.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No verified orders found on this device.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {(trackedShopQ.data ?? []).map((o) => (
                <article key={o.id} className="grid gap-2 rounded-xl border border-border bg-background/60 p-3.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold tabular-nums">Order {o.number}</span>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="outline" className="capitalize">{o.fulfilment}</Badge>
                      <Badge variant={o.status === "cancelled" ? "destructive" : o.status === "delivered" ? "success" : "secondary"} className="capitalize">{o.status}</Badge>
                    </div>
                  </div>
                  <ul className="space-y-0.5 text-xs text-muted-foreground tabular-nums">
                    {o.items.map((it, idx) => (
                      <li key={idx} className="flex justify-between gap-2">
                        <span className="min-w-0 truncate">{it.qty} × {it.name}</span>
                        <span>{formatMoney(it.price * it.qty, shopCurrency)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                    <span className="font-semibold tabular-nums">{formatMoney(o.total, shopCurrency)}</span>
                    {o.token && o.status !== "cancelled" && (
                      <Button asChild size="sm" variant="hero">
                        <Link to="/r/$businessId" params={{ businessId: resolvedId }} search={{ order: o.id, t: o.token }}>
                          <Star className="size-3.5" aria-hidden /> Review order
                        </Link>
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      <div className={`grid gap-5 ${allowOrders ? "lg:grid-cols-[1fr_360px]" : ""}`}>
        <section className="grid content-start gap-3">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input aria-label="Search the shop" className="pl-8" placeholder="Search products and services" value={filter.q ?? ""} onChange={(e) => setFilter({ ...filter, q: e.target.value })} /></div>
            <select aria-label="Sort" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={filter.sort} onChange={(e) => setFilter({ ...filter, sort: e.target.value as ListingFilter["sort"] & string })}>
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          {(categories.length > 1 || kinds.length > 1) && (
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={!filter.category && !filter.kind} className={chip(!filter.category && !filter.kind)} onClick={() => { const { category: _c, kind: _k, ...rest } = filter; setFilter(rest); }}>All</button>
              {kinds.length > 1 && kinds.map((k) => <button key={k.value} type="button" aria-pressed={filter.kind === k.value} className={chip(filter.kind === k.value)} onClick={() => setFilter({ ...filter, kind: k.value })}>{k.label}s</button>)}
              {categories.length > 1 && categories.map((c) => <button key={c} type="button" aria-pressed={filter.category === c} className={chip(filter.category === c)} onClick={() => setFilter({ ...filter, category: c })}>{c}</button>)}
            </div>
          )}
          {shop.products.length === 0 && <p className="text-sm text-muted-foreground">Nothing listed yet.</p>}
          {shop.products.length > 0 && shown.length === 0 && <p className="text-sm text-muted-foreground">No matches. Try another search.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {shown.map((p) => {
              const kind = listingKind(p.kind);
              const orderable = isOrderable(p, allowOrders);
              const wa = enquiryHref(shop.whatsapp, name, p.name);
              return (
                <article key={p.id} className="glass flex flex-col gap-2 rounded-2xl p-4">
                  <Link to="/shop/$businessId/$itemId" params={{ businessId, itemId: p.id }} className="grid gap-2">
                    <ShopImage src={listingImages(p)[0]} alt={p.name} kind={kind} className="h-40 w-full rounded-xl" />
                    <p className="flex items-center gap-1.5 font-medium">{p.featured && <Star className="size-3.5 shrink-0 fill-primary text-primary" aria-label="Featured" />}<span className="min-w-0 truncate">{p.name}</span></p>
                  </Link>
                  <p className="text-xs text-muted-foreground">{LISTING_TYPES.find((x) => x.value === kind)?.label}{p.category ? ` · ${p.category}` : ""}{kind === "service" && formatDuration(p.duration) ? <><Clock className="mx-1 inline size-3 align-[-0.125em]" aria-hidden />{formatDuration(p.duration)}</> : null}</p>
                  {p.description && <p className="line-clamp-3 text-xs text-muted-foreground">{p.description}</p>}
                  <div className="mt-auto grid gap-2">
                    <ListingPrice item={p} currency={shopCurrency} />
                    <div className="flex flex-wrap items-center gap-2">
                      {!p.in_stock ? <span className="text-xs text-destructive">Out of stock</span> : orderable ? (cart[p.id] ? (
                        <div className="flex items-center gap-1"><Button size="icon" variant="outline" className="size-8" aria-label="Less" onClick={() => add1(p.id, -1)}><Minus /></Button><span className="w-6 text-center text-sm tabular-nums">{cart[p.id]}</span><Button size="icon" variant="outline" className="size-8" aria-label="More" onClick={() => add1(p.id, 1)}><Plus /></Button></div>
                      ) : <Button size="sm" variant="outline" onClick={() => add1(p.id, 1)}><Plus /> Add</Button>) : null}
                      {wa && <Button asChild size="sm" variant="ghost"><a href={wa} target="_blank" rel="noreferrer"><MessageCircle /> Enquire</a></Button>}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        {allowOrders && (
          <form onSubmit={submit} className="glass grid content-start gap-3 rounded-2xl p-5 lg:sticky lg:top-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Your order</h2>
              {(guestSession || f.name || f.phone || f.address) && (
                <button
                  type="button"
                  onClick={clearSavedGuest}
                  className="text-xs text-muted-foreground underline hover:text-foreground"
                >
                  Clear saved details
                </button>
              )}
            </div>
            {guestSession && (
              <p className="text-xs text-muted-foreground">
                Guest Pass {guestSession.guestId} · Pre-filled from device cache &amp; cookies
              </p>
            )}
            {lines.length === 0 ? <p className="text-sm text-muted-foreground">Add items to start.</p> : (
              <ul className="grid gap-1 text-sm tabular-nums">{lines.map((l) => <li key={l.product_id} className="flex justify-between gap-2"><span className="min-w-0">{l.qty} × {l.name}</span><span>{formatMoney(l.qty * l.price, shopCurrency)}</span></li>)}
                <li className="flex justify-between text-muted-foreground"><span>GST</span><span>{formatMoney(t.tax, shopCurrency)}</span></li><li className="flex justify-between font-semibold"><span>Total</span><span>{formatMoney(total, shopCurrency)}</span></li></ul>
            )}
            {Number(shop.min_order) > 0 && <p className="text-xs text-muted-foreground tabular-nums">Minimum order {formatMoney(Number(shop.min_order), shopCurrency)}</p>}
            <div className="flex flex-wrap gap-2">
              {shop.accept_cod && <button type="button" aria-pressed={f.fulfilment === "delivery"} onClick={() => setF({ ...f, fulfilment: "delivery" })} className={`min-w-[8.5rem] flex-1 rounded-lg border px-3 py-2 text-sm ${f.fulfilment === "delivery" ? "border-primary bg-primary/10" : "border-border"}`}>Delivery (cash)</button>}
              {shop.allow_pickup && <button type="button" aria-pressed={f.fulfilment === "pickup"} onClick={() => setF({ ...f, fulfilment: "pickup" })} className={`min-w-[6.5rem] flex-1 rounded-lg border px-3 py-2 text-sm ${f.fulfilment === "pickup" ? "border-primary bg-primary/10" : "border-border"}`}>Pickup</button>}
            </div>
            <div className="grid gap-1.5"><Label htmlFor="sh-name">Name</Label><Input id="sh-name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sh-phone">Mobile</Label><Input id="sh-phone" required inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sh-email">Email (optional)</Label><Input id="sh-email" type="email" maxLength={200} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
            {f.fulfilment === "delivery" && <div className="grid gap-1.5"><Label htmlFor="sh-addr">Delivery address</Label><Textarea id="sh-addr" rows={2} required maxLength={500} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>}
            <div className="grid gap-1.5"><Label htmlFor="sh-notes">Notes</Label><Input id="sh-notes" maxLength={1000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
            {shop.delivery_note && <p className="text-xs text-muted-foreground">{shop.delivery_note}</p>}
            {!hasFulfilment && <p role="status" className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">Neither delivery nor pickup is currently enabled. Please contact the business to order.</p>}
            {belowMinOrder && <p role="status" className="text-xs text-destructive tabular-nums">Minimum order is {formatMoney(minOrder, shopCurrency)}. Add {formatMoney(minOrder - total, shopCurrency)} more to continue.</p>}
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <Button type="submit" variant="hero" disabled={busy || cooldownSec > 0 || !lines.length || !hasFulfilment || belowMinOrder}>{busy ? <Loader2 className="animate-spin" /> : <ShoppingBag />} {cooldownSec > 0 ? `Wait ${cooldownSec}s` : "Place order"}</Button>
          </form>
        )}
      </div>
    </PublicShell>
  );
}
