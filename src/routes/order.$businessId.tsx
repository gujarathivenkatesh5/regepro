import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, Minus, Plus, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  getOrderStatus,
  getPublicMenu,
  placeOrder,
  requestTableAction,
} from "@/lib/operations-public.functions";
import {
  cartTotal,
  catalogueWord,
  cleanCart,
  ORDER_LABELS,
  ORDER_MODES,
  type CartLine,
  type OrderMode,
  type OrderStatus,
} from "@/lib/operations";
import { foodOrderNoteTarget, usesFoodDietaryCategory } from "@/lib/feature-registry";
import { PHONE_RE } from "@/lib/review-rules";
import { NotAvailable, PublicShell, formatMoney } from "@/components/operations/PublicShell";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";

const DIET: Record<string, string> = { veg: "Veg", non_veg: "Non-veg", egg: "Egg", vegan: "Vegan" };

// Customer menu + ordering page. Table QR codes open it with ?table=<code> so orders go straight to that table.
export const Route = createFileRoute("/order/$businessId")({
  staticData: { sitemap: false },
  validateSearch: z.object({
    table: z.string().max(40).optional(),
    order: z.string().uuid().optional(),
    t: z.string().max(64).optional(),
  }),
  loaderDeps: ({ search }) => ({ table: search.table }),
  loader: async ({ params, deps }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return null;
    const [menu, businessTheme] = await Promise.all([
      getPublicMenu({
        data: { businessId: resolvedId, ...(deps.table ? { table: deps.table } : {}) },
      }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    return menu ? { ...menu, businessTheme, resolvedBusinessId: resolvedId } : null;
  },
  head: ({ loaderData }) => {
    const n = loaderData?.business.name ?? "Menu";
    const t = `${n} — ${catalogueWord(loaderData?.business.business_type).title} & order`;
    const d = `See the ${catalogueWord(loaderData?.business.business_type).title.toLowerCase()} of ${n} and order online.`;
    return {
      meta: [
        { title: t },
        { name: "description", content: d },
        { property: "og:title", content: t },
        { property: "og:description", content: d },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
      scripts: businessThemeHeadScripts(loaderData?.businessTheme),
    };
  },
  component: OrderPage,
});

function OrderPage() {
  const data = Route.useLoaderData();
  const { businessId } = Route.useParams();
  const resolvedId = data?.resolvedBusinessId ?? businessId;
  const money = (n: number) => formatMoney(n, data?.business.currency || "INR");
  useBusinessPageTheme(resolvedId, data?.businessTheme);
  const { table, order, t: orderToken = "" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const place = useServerFn(placeOrder);
  const tableAction = useServerFn(requestTableAction);
  const [cart, setCart] = useState<CartLine[]>([]);
  const isFood = usesFoodDietaryCategory({ businessType: data?.business.business_type });
  const defaultMode: OrderMode = isFood && data?.table ? "dine_in" : isFood ? "takeaway" : "pickup";
  const [mode, setMode] = useState<OrderMode>(defaultMode);
  const [form, setForm] = useState({ name: "", phone: "", address: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [tableBusy, setTableBusy] = useState<"waiter_assistance" | "request_bill" | null>(null);
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const contextKey = `${businessId}:${table ?? ""}`;
  const prevContextRef = useRef(contextKey);
  useEffect(() => {
    if (prevContextRef.current !== contextKey) {
      prevContextRef.current = contextKey;
      setCart([]);
      setForm({ name: "", phone: "", address: "", note: "" });
      setMode(defaultMode);
      return;
    }
    if (mode === "dine_in" && (!isFood || !data?.table)) {
      setMode(defaultMode);
    }
  }, [contextKey, defaultMode, mode, isFood, data?.table]);

  const menu = useMemo(() => data?.items ?? [], [data?.items]);
  const groups = useMemo(() => {
    const m = new Map<string, typeof menu>();
    for (const i of menu)
      m.set(i.category || "Other", [...(m.get(i.category || "Other") ?? []), i]);
    return [...m.entries()];
  }, [menu]);

  if (!data) return <NotAvailable text="This business isn't taking orders here right now." />;
  const word = catalogueWord(data.business.business_type);
  if (order)
    return (
      <OrderStatusView
        businessId={resolvedId}
        orderId={order}
        token={orderToken}
        business={data.business}
        onNew={() => navigate({ search: table ? { table } : {}, resetScroll: false })}
      />
    );

  const qty = (id: string) => cart.find((c) => c.id === id)?.qty ?? 0;
  const setQty = (id: string, q: number) =>
    setCart(
      cleanCart(
        q <= 0
          ? cart.filter((c) => c.id !== id)
          : cart.some((c) => c.id === id)
            ? cart.map((c) => (c.id === id ? { ...c, qty: q } : c))
            : [...cart, { id, qty: q }],
        menu,
      ),
    );
  const total = cartTotal(cart, menu);
  const count = cart.reduce((a, c) => a + c.qty, 0);
  const activeTableToken = data.table && table ? table : "";
  const isTableOrder = mode === "dine_in" || Boolean(table && data.table);

  async function sendTableAction(action: "waiter_assistance" | "request_bill") {
    if (!table || tableBusy) return;
    setTableBusy(action);
    try {
      let latestCoords = coords;
      if (!latestCoords) {
        latestCoords = await captureDeviceGps();
        setCoords(latestCoords);
      }
      await tableAction({
        data: {
          businessId: resolvedId,
          tableToken: table,
          action,
          coords: latestCoords,
        },
      });
      toast.success(
        action === "waiter_assistance"
          ? "Waiter notified — help is on the way!"
          : "Bill requested for your table!",
      );
    } catch (e) {
      toast.error(
        e instanceof Error
          ? e.message
          : action === "waiter_assistance"
            ? "Could not send request"
            : "Could not request bill",
      );
    } finally {
      setTableBusy(null);
    }
  }

  async function submit() {
    const trimmedName = form.name.trim();
    const trimmedPhone = form.phone.trim();
    const trimmedAddr = form.address.trim();
    if (mode !== "dine_in") {
      if (!trimmedName) {
        toast.error("Please enter your name.");
        document.getElementById("o-name")?.focus();
        return;
      }
      if (!PHONE_RE.test(trimmedPhone)) {
        toast.error("Please enter a valid phone number.");
        document.getElementById("o-phone")?.focus();
        return;
      }
    }
    if (mode === "delivery" && !trimmedAddr) {
      toast.error("Please enter your delivery address.");
      document.getElementById("o-addr")?.focus();
      return;
    }
    setBusy(true);
    try {
      let latestCoords = coords;
      if (isTableOrder && !latestCoords) {
        latestCoords = await captureDeviceGps();
        setCoords(latestCoords);
      }
      const r = await place({
        data: {
          businessId: resolvedId,
          table: activeTableToken,
          mode,
          items: cart,
          name: trimmedName,
          phone: trimmedPhone,
          address: trimmedAddr,
          note: form.note.trim(),
          coords: isTableOrder ? latestCoords : null,
        },
      });
      toast.success(`Order #${r.orderNo} placed`);
      setCart([]);
      navigate({ search: { ...(table ? { table } : {}), order: r.orderId, t: r.token }, resetScroll: false });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not place the order");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicShell
      business={data.business}
      title={data.table ? `Table ${data.table.label}` : word.title}
    >
      {table && !data.table && (
        <p className="mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
          This table QR code isn't active. You can still order takeaway or pickup.
        </p>
      )}
      {isTableOrder && (
        <div className="mb-4 space-y-2">
          <PremisesLocationGate
            title="Table location verification required"
            description="Please confirm you are inside the business premises to place a table order or call a waiter."
            coords={coords}
            onCaptured={setCoords}
          />
          {!data.premisesConfigured && (
            <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              This business has not pinned its Business Setup location premises yet, so table orders are unavailable until setup is completed.
            </p>
          )}
        </div>
      )}
      {data.table && table && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={tableBusy !== null}
            onClick={() => void sendTableAction("waiter_assistance")}
          >
            {tableBusy === "waiter_assistance" && <Loader2 className="animate-spin" />}
            Call waiter
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={tableBusy !== null}
            onClick={() => void sendTableAction("request_bill")}
          >
            {tableBusy === "request_bill" && <Loader2 className="animate-spin" />}
            Request bill
          </Button>
        </div>
      )}
      {menu.length === 0 ? (
        <p className="text-muted-foreground">The {word.title.toLowerCase()} isn't ready yet.</p>
      ) : (
        <div className="space-y-6 pb-[calc(11rem+env(safe-area-inset-bottom,0px))]">
          {groups.map(([cat, items]) => (
            <section key={cat}>
              <h2 className="mb-2 font-display text-lg font-semibold">{cat}</h2>
              <ul className="space-y-2">
                {items.map((i) => (
                  <li
                    key={i.id}
                    className="glass flex items-start justify-between gap-3 rounded-2xl p-3"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      {i.image_url && (
                        <img
                          src={i.image_url}
                          alt={i.name}
                          loading="lazy"
                          className="size-16 shrink-0 rounded-xl border border-border object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium">
                          {i.name}{" "}
                          {i.diet && (
                            <Badge variant="secondary" className="ml-1">
                              {DIET[i.diet]}
                            </Badge>
                          )}
                        </div>
                        {i.description && (
                          <p className="text-sm text-muted-foreground">{i.description}</p>
                        )}
                        <p className="mt-1 text-sm font-semibold tabular-nums">{money(i.price)}</p>
                      </div>
                    </div>
                    {!i.is_available ? (
                      <span className="text-sm text-muted-foreground">Sold out</span>
                    ) : qty(i.id) === 0 ? (
                      <Button type="button" size="sm" variant="glass" onClick={() => setQty(i.id, 1)}>
                        <Plus /> Add
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="icon"
                          variant="glass"
                          aria-label={`Remove one ${i.name}`}
                          onClick={() => setQty(i.id, qty(i.id) - 1)}
                        >
                          <Minus />
                        </Button>
                        <span className="w-6 text-center font-semibold tabular-nums">{qty(i.id)}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="glass"
                          aria-label={`Add one ${i.name}`}
                          onClick={() => setQty(i.id, qty(i.id) + 1)}
                        >
                          <Plus />
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {count > 0 && (
            <section className="glass space-y-3 rounded-2xl p-4">
              <h2 className="font-display text-lg font-semibold">Your order</h2>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(ORDER_MODES) as OrderMode[])
                  .filter((m) =>
                    isFood ? m !== "dine_in" || data.table : m === "pickup" || m === "delivery",
                  )
                  .map((m) => (
                    <Button
                      key={m}
                      type="button"
                      size="sm"
                      variant={mode === m ? "hero" : "glass"}
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                    >
                      {ORDER_MODES[m]}
                    </Button>
                  ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="o-name">Name {mode === "dine_in" ? "(optional)" : "*"}</Label>
                  <Input
                    id="o-name"
                    required={mode !== "dine_in"}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    maxLength={80}
                  />
                </div>
                <div>
                  <Label htmlFor="o-phone">Phone {mode === "dine_in" ? "(optional)" : "*"}</Label>
                  <Input
                    id="o-phone"
                    type="tel"
                    required={mode !== "dine_in"}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    maxLength={20}
                  />
                </div>
              </div>
              {mode === "delivery" && (
                <div>
                  <Label htmlFor="o-addr">Delivery address *</Label>
                  <Textarea
                    id="o-addr"
                    required
                    rows={2}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    maxLength={300}
                  />
                </div>
              )}
              <div>
                <Label htmlFor="o-note">
                  Note for the{" "}
                  {foodOrderNoteTarget({ businessType: data.business.business_type })} (optional)
                </Label>
                <Input
                  id="o-note"
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  maxLength={300}
                />
              </div>
            </section>
          )}
        </div>
      )}
      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] px-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <p className="font-semibold tabular-nums">
              {count} item{count > 1 ? "s" : ""} · {money(total)}
            </p>
            <Button type="button" variant="hero" disabled={busy} onClick={submit}>
              {busy ? <Loader2 className="animate-spin" /> : <ShoppingBag />} Place order
            </Button>
          </div>
        </div>
      )}
    </PublicShell>
  );
}

function OrderStatusView({
  businessId,
  orderId,
  token,
  business,
  onNew,
}: {
  businessId: string;
  orderId: string;
  token: string;
  business: { name: string; logo_url: string; location: string; currency?: string };
  onNew: () => void;
}) {
  const money = (n: number) => formatMoney(n, business.currency || "INR");
  const fetchStatus = useServerFn(getOrderStatus);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["order-status", orderId, token],
    queryFn: () => fetchStatus({ data: { orderId, token } }),
    refetchInterval: 15000,
  });
  return (
    <PublicShell business={business} title="Your order">
      {isLoading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : isError ? (
        <div role="alert" className="glass space-y-3 rounded-2xl p-5">
          <p className="text-sm text-destructive">
            Couldn't load your order status right now. Please try again.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : !data ? (
        <p className="text-muted-foreground">Order not found.</p>
      ) : (
        <div className="space-y-4">
          <div className="glass space-y-3 rounded-2xl p-5">
            <p className="text-sm text-muted-foreground tabular-nums">
              Order #{data.orderNo}
              {data.table ? ` · Table ${data.table}` : ""}
            </p>
            <p className="font-display text-3xl font-bold">
              {ORDER_LABELS[data.status as OrderStatus] ?? data.status}
            </p>
            <ul className="text-sm tabular-nums">
              {data.items.map((i, n) => (
                <li key={n} className="flex justify-between">
                  <span>
                    {i.qty} × {i.name}
                  </span>
                  <span>{money(i.price * i.qty)}</span>
                </li>
              ))}
            </ul>
            <p className="flex justify-between border-t border-border pt-2 font-semibold tabular-nums">
              <span>Total</span>
              <span>{money(data.subtotal)}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              This page updates by itself. Pay at the counter unless the business tells you otherwise.
            </p>
            <Button type="button" variant="glass" onClick={onNew}>
              Order more
            </Button>
          </div>
          <NextVisitLoopCard businessId={businessId} />
        </div>
      )}
    </PublicShell>
  );
}
