import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  EyeOff,
  Loader2,
  Minus,
  Plus,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Star,
  Trash2,
} from "lucide-react";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  getGuestTrackedOrders,
  getOrderStatus,
  getPublicMenu,
  placeOrder,
  requestTableAction,
} from "@/lib/operations-public.functions";
import {
  cartTotal,
  catalogueWord,
  cleanCart,
  ORDER_MODES,
  orderStatusLabel,
  type CartLine,
  type OrderMode,
} from "@/lib/operations";
import {
  displayStationLabel,
  TABLE_STATUS_META,
  TICKET_STATUS_META,
  ticketStatusLabelForBusiness,
  type TableStatus,
  type TicketStatus,
} from "@/lib/ops-suite-rules";
import {
  clearGuestSession,
  getOrCreateGuestSession,
  recordGuestOrder,
  removeGuestOrder,
  summarizeApplicableGuestBill,
  updateGuestProfile,
  type GuestVisitSession,
} from "@/lib/guest-session";
import { foodOrderNoteTarget, usesFoodDietaryCategory } from "@/lib/feature-registry";
import {
  makeOrderRequestId,
  normalizeOrderItemsSignature,
  ORDER_PUBLIC_MIN_INTERVAL_SEC,
  readClientOrderCooldownUntil,
  saveClientOrderCooldown,
} from "@/lib/order-dedup";
import { PHONE_RE } from "@/lib/review-rules";
import { NotAvailable, PublicShell, formatMoney } from "@/components/operations/PublicShell";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";

const DIET: Record<string, string> = { veg: "Veg", non_veg: "Non-veg", egg: "Egg", vegan: "Vegan" };

function orderStatusBadgeVariant(
  status: string,
): "default" | "secondary" | "success" | "destructive" | "info" {
  if (status === "placed") return "default";
  if (status === "ready" || status === "served" || status === "completed") return "success";
  if (status === "cancelled") return "destructive";
  if (status === "preparing" || status === "accepted") return "info";
  return "secondary";
}

function paymentStatusBadgeVariant(
  paymentStatus: string,
): "success" | "warning" | "destructive" | "outline" {
  if (paymentStatus === "paid") return "success";
  if (paymentStatus === "partial") return "warning";
  if (paymentStatus === "refunded" || paymentStatus === "voided") return "destructive";
  return "outline";
}

function formatOrderTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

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
    const n = loaderData?.business.name ?? "Online order";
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
  const fetchTrackedOrders = useServerFn(getGuestTrackedOrders);
  const [cart, setCart] = useState<CartLine[]>([]);
  const isFood = usesFoodDietaryCategory({
    businessType: data?.business.business_type,
    industryCategory: data?.business.industry_category,
  });
  const defaultMode: OrderMode = isFood && data?.table ? "dine_in" : isFood ? "takeaway" : "pickup";
  const [mode, setMode] = useState<OrderMode>(defaultMode);
  const [form, setForm] = useState({ name: "", phone: "", address: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [tableBusy, setTableBusy] = useState<"waiter_assistance" | "request_bill" | null>(null);
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const [activeTab, setActiveTab] = useState<"menu" | "orders">("menu");
  const [guestSession, setGuestSession] = useState<GuestVisitSession | null>(null);
  const [sessionCleared, setSessionCleared] = useState(false);
  const contextKey = `${businessId}:${table ?? ""}`;
  const prevContextRef = useRef(contextKey);
  const sessionReadyBizRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);
  const draftKeyRef = useRef<{ sig: string; key: string }>({
    sig: "",
    key: makeOrderRequestId("qr"),
  });
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    setCooldownUntil(readClientOrderCooldownUntil(`qr:${resolvedId}`));
    setNowTick(Date.now());
  }, [resolvedId]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  const cooldownSec = Math.max(0, Math.ceil((cooldownUntil - nowTick) / 1000));
  const cartSig = useMemo(
    () => `${mode}|${normalizeOrderItemsSignature(cart)}|${form.note.trim().toLowerCase()}`,
    [cart, mode, form.note],
  );
  useEffect(() => {
    if (draftKeyRef.current.sig !== cartSig) {
      draftKeyRef.current = { sig: cartSig, key: makeOrderRequestId("qr") };
    }
  }, [cartSig]);

  const activeTableToken = data?.table && table ? table : "";

  // Initialize / hydrate guest session from browser cache & HTTP cookie on mount and context switch.
  useEffect(() => {
    if (!data) return;
    const contextChanged = prevContextRef.current !== contextKey;
    if (contextChanged) {
      prevContextRef.current = contextKey;
      setCart([]);
      setMode(defaultMode);
      setActiveTab("menu");
      setSessionCleared(false);
    } else if (mode === "dine_in" && (!isFood || !data.table)) {
      setMode(defaultMode);
    }

    const sess = getOrCreateGuestSession(resolvedId, activeTableToken ? { tableToken: activeTableToken } : undefined);
    setGuestSession(sess);
    setSessionCleared(false);
    sessionReadyBizRef.current = resolvedId;

    setForm((prev) => {
      if (contextChanged) {
        return {
          name: sess.customerName,
          phone: sess.customerPhone,
          address: sess.customerAddress ?? "",
          note: "",
        };
      }
      return {
        ...prev,
        name: prev.name || sess.customerName,
        phone: prev.phone || sess.customerPhone,
        address: prev.address || sess.customerAddress || "",
      };
    });
  }, [contextKey, defaultMode, mode, isFood, data, resolvedId, activeTableToken]);

  // Persist guest profile edits to both cache and cookie (debounced to stay lightweight).
  useEffect(() => {
    if (!data || sessionCleared || sessionReadyBizRef.current !== resolvedId) return;
    const timer = window.setTimeout(() => {
      const updated = updateGuestProfile(resolvedId, {
        customerName: form.name,
        customerPhone: form.phone,
        customerAddress: form.address,
      });
      setGuestSession(updated);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [form.name, form.phone, form.address, resolvedId, data, sessionCleared]);

  const trackedRefs = useMemo(() => guestSession?.orders ?? [], [guestSession]);
  const trackedOrdersKey = useMemo(() => trackedRefs.map((o) => o.orderId).join(","), [trackedRefs]);

  const trackedOrdersQuery = useQuery({
    queryKey: ["guest-tracked-orders", resolvedId, trackedOrdersKey],
    enabled: Boolean(data && trackedRefs.length > 0),
    queryFn: () =>
      fetchTrackedOrders({
        data: {
          businessId: resolvedId,
          orders: trackedRefs.map((o) => ({ orderId: o.orderId, orderToken: o.orderToken })),
        },
      }),
    refetchInterval: (q) => {
      if (trackedRefs.length === 0) return false;
      const rows = q.state.data;
      if (!rows) return 8000;
      const hasUnsettled = rows.some(
        (o) =>
          o.status !== "cancelled" &&
          !["paid", "refunded", "voided"].includes((o.payment_status || "unpaid").toLowerCase()),
      );
      return hasUnsettled ? 8000 : false;
    },
  });

  const trackedOrders = useMemo(() => trackedOrdersQuery.data ?? [], [trackedOrdersQuery.data]);
  const billSummary = useMemo(() => summarizeApplicableGuestBill(trackedOrders), [trackedOrders]);
  const newestApplicableOrder = billSummary.applicableOrders[0] ?? null;

  const menu = useMemo(() => data?.items ?? [], [data?.items]);
  const groups = useMemo(() => {
    const m = new Map<string, typeof menu>();
    for (const i of menu)
      m.set(i.category || "Other", [...(m.get(i.category || "Other") ?? []), i]);
    return [...m.entries()];
  }, [menu]);

  if (!data) return <NotAvailable text="This business isn't taking orders here right now." />;
  const word = catalogueWord(data.business.business_type);

  if (order) {
    return (
      <OrderStatusView
        businessId={resolvedId}
        orderId={order}
        token={orderToken}
        tableToken={activeTableToken || null}
        guestId={guestSession?.guestId ?? null}
        business={data.business}
        onVerified={(verified) => {
          const alreadySaved = guestSession?.orders.some((o) => o.orderId === order);
          if (alreadySaved) return;
          const next = recordGuestOrder(
            resolvedId,
            {
              orderId: order,
              orderToken,
              placedAt: verified.createdAt || new Date().toISOString(),
              ...(verified.table ? { tableLabel: verified.table } : {}),
            },
            activeTableToken ? { tableToken: activeTableToken } : undefined,
          );
          setGuestSession(next);
          setSessionCleared(false);
        }}
        onNew={() => {
          setActiveTab("menu");
          navigate({ search: table ? { table } : {}, resetScroll: false });
        }}
        onViewAllOrders={() => {
          setActiveTab("orders");
          navigate({ search: table ? { table } : {}, resetScroll: false });
        }}
      />
    );
  }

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
  const isTableOrder = mode === "dine_in" || Boolean(table && data.table);
  const showRequestBillBtn =
    Boolean(data.table && table) &&
    (trackedRefs.length === 0 || (trackedOrdersQuery.data ? billSummary.applicableOrders.length > 0 : true));

  function handleClearGuestSession() {
    clearGuestSession(resolvedId);
    sessionReadyBizRef.current = null;
    setGuestSession(null);
    setSessionCleared(true);
    setForm({ name: "", phone: "", address: "", note: "" });
    setActiveTab("menu");
    toast.success("Guest session cleared from this device.");
  }

  function handleStartFreshGuestPass() {
    const fresh = getOrCreateGuestSession(
      resolvedId,
      activeTableToken ? { tableToken: activeTableToken } : undefined,
    );
    sessionReadyBizRef.current = resolvedId;
    setGuestSession(fresh);
    setSessionCleared(false);
    toast.success(`Guest Pass ${fresh.guestId} ready.`);
  }

  function handleHideOrder(orderIdToHide: string) {
    const updated = removeGuestOrder(resolvedId, orderIdToHide);
    setGuestSession(updated);
    toast.success("Order hidden from your guest list.");
  }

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
      if (action === "request_bill" && trackedRefs.length > 0) {
        void trackedOrdersQuery.refetch();
      }
      toast.success(
        action === "waiter_assistance"
          ? "Waiter notified — help is on the way!"
          : newestApplicableOrder
            ? `Bill requested for Order #${newestApplicableOrder.order_no} (Table ${data?.table?.label ?? ""})!`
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
    if (submitLockRef.current || busy) return;
    if (cooldownSec > 0) {
      toast.error(`Please wait ${cooldownSec}s before placing another order.`);
      return;
    }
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
    submitLockRef.current = true;
    setBusy(true);
    try {
      let latestCoords = coords;
      if (isTableOrder && !latestCoords) {
        latestCoords = await captureDeviceGps();
        setCoords(latestCoords);
      }
      const idempotencyKey = draftKeyRef.current.key;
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
          idempotencyKey,
          ...(guestSession?.guestId ? { guestId: guestSession.guestId } : {}),
        },
      });
      const resolvedLabel = r.tableLabel || data?.table?.label || "";
      const nextSession = recordGuestOrder(
        resolvedId,
        {
          orderId: r.orderId,
          orderToken: r.token,
          placedAt: r.placedAt ?? new Date().toISOString(),
          ...(resolvedLabel ? { tableLabel: resolvedLabel } : {}),
        },
        {
          customerName: trimmedName,
          customerPhone: trimmedPhone,
          customerAddress: trimmedAddr,
          tableToken: activeTableToken || null,
        },
      );
      sessionReadyBizRef.current = resolvedId;
      setGuestSession(nextSession);
      setSessionCleared(false);
      const nextCooldown = saveClientOrderCooldown(`qr:${resolvedId}`, ORDER_PUBLIC_MIN_INTERVAL_SEC);
      setCooldownUntil(nextCooldown);
      setNowTick(Date.now());
      draftKeyRef.current = { sig: "", key: makeOrderRequestId("qr") };
      try {
        if (typeof BroadcastChannel !== "undefined") {
          const ch = new BroadcastChannel("reviewgeniepro:live-sync");
          ch.postMessage({ businessId: resolvedId, domains: ["orders", "ops", "notifications"] });
          ch.close();
        }
      } catch {
        /* ignore */
      }
      if (r.duplicate) {
        toast.info(`Order #${r.orderNo} was already received.`);
      } else {
        toast.success(`Order #${r.orderNo} placed`);
      }
      setCart([]);
      setForm((prev) => ({ ...prev, note: "" }));
      navigate({
        search: { ...(table ? { table } : {}), order: r.orderId, t: r.token },
        resetScroll: false,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not place the order");
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  }

  return (
    <PublicShell
      business={data.business}
      title={data.table ? `Table ${data.table.label}` : word.title}
    >
      {/* Temporary Login-Free Guest Account Banner */}
      {guestSession ? (
        <section
          aria-label="Guest Pass"
          className="glass mb-4 rounded-2xl border border-border p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-foreground">
                  Guest Pass ({guestSession.guestId})
                </span>
                <span className="text-xs text-muted-foreground">
                  · Saved on this device (cache &amp; cookies)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {trackedRefs.length === 0 ? (
                  <Badge variant="outline" className="text-[11px]">
                    0 active
                  </Badge>
                ) : trackedOrdersQuery.isLoading && !trackedOrdersQuery.data ? (
                  <Badge variant="secondary" className="text-[11px]">
                    Checking {trackedRefs.length} order{trackedRefs.length > 1 ? "s" : ""}…
                  </Badge>
                ) : (
                  <>
                    {billSummary.activeInProgressCount > 0 ? (
                      <Badge variant="info" className="text-[11px] tabular-nums">
                        {billSummary.activeInProgressCount} active
                      </Badge>
                    ) : billSummary.applicableOrders.length > 0 ? (
                      <Badge variant="warning" className="text-[11px] tabular-nums">
                        {billSummary.applicableOrders.length} unpaid
                      </Badge>
                    ) : null}
                    {billSummary.applicableTotal > 0 ? (
                      <Badge variant="warning" className="text-[11px] tabular-nums">
                        Bill due: {money(billSummary.applicableTotal)}
                      </Badge>
                    ) : (
                      <Badge variant="success" className="text-[11px]">
                        All settled
                      </Badge>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={activeTab === "orders" ? "hero" : "outline"}
                onClick={() => setActiveTab((prev) => (prev === "orders" ? "menu" : "orders"))}
              >
                <Receipt className="size-3.5" />
                {activeTab === "orders"
                  ? `Back to ${word.title.toLowerCase()}`
                  : `My Orders & Applicable Bill${trackedRefs.length > 0 ? ` (${trackedRefs.length})` : ""}`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handleClearGuestSession}
                title="Clear temporary guest account, order list, and saved details from this browser"
              >
                <Trash2 className="size-3.5" /> End visit / Clear session
              </Button>
            </div>
          </div>
        </section>
      ) : sessionCleared ? (
        <section
          aria-label="Guest Pass cleared"
          className="glass mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border p-3 text-xs"
        >
          <span className="text-muted-foreground">
            Guest session cleared from this device. Start an order or create a new Guest Pass anytime.
          </span>
          <Button type="button" size="sm" variant="outline" onClick={handleStartFreshGuestPass}>
            Start new Guest Pass
          </Button>
        </section>
      ) : null}

      {activeTab === "orders" ? (
        <div className="space-y-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setActiveTab("menu")}
              >
                <ArrowLeft className="size-3.5" /> Order more
                {count > 0 ? ` (${count} in cart)` : ""}
              </Button>
              {trackedRefs.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={trackedOrdersQuery.isFetching}
                  onClick={() => void trackedOrdersQuery.refetch()}
                >
                  <RefreshCw
                    className={`size-3.5 ${trackedOrdersQuery.isFetching ? "animate-spin" : ""}`}
                  />
                  Refresh
                </Button>
              )}
            </div>
            {data.table && table && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={tableBusy !== null}
                  onClick={() => void sendTableAction("waiter_assistance")}
                >
                  {tableBusy === "waiter_assistance" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Bell className="size-3.5" />
                  )}
                  Call waiter
                </Button>
                {billSummary.applicableOrders.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={tableBusy !== null}
                    onClick={() => void sendTableAction("request_bill")}
                  >
                    {tableBusy === "request_bill" ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Receipt className="size-3.5" />
                    )}
                    Request bill
                    {newestApplicableOrder ? ` · #${newestApplicableOrder.order_no}` : ""}
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Applicable Bill Summary Card */}
          <section className="glass space-y-3 rounded-2xl border border-border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold">Applicable Bill Summary</h2>
                <p className="text-xs text-muted-foreground">
                  Settled / Cancelled orders excluded automatically
                </p>
              </div>
              {trackedOrders.length > 0 && (
                <Badge
                  variant={billSummary.applicableTotal > 0 ? "warning" : "success"}
                  className="tabular-nums"
                >
                  {billSummary.applicableTotal > 0
                    ? `Due: ${money(billSummary.applicableTotal)}`
                    : "All settled"}
                </Badge>
              )}
            </div>

            {trackedRefs.length === 0 ? (
              <div className="rounded-xl border border-border bg-background/50 p-4 text-center">
                <p className="text-sm text-muted-foreground">
                  You haven&apos;t placed any orders in this visit yet.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="hero"
                  className="mt-3"
                  onClick={() => setActiveTab("menu")}
                >
                  <CategoryIcon
                    id={data.business.industry_category || data.business.business_type}
                    className="size-3.5"
                  />{" "}
                  Browse {word.title.toLowerCase()}
                </Button>
              </div>
            ) : trackedOrdersQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading your orders and bill…</p>
            ) : trackedOrdersQuery.isError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <span>Couldn&apos;t load your tracked orders right now.</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void trackedOrdersQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            ) : billSummary.applicableOrders.length === 0 ? (
              <div className="space-y-1 rounded-xl border border-success/30 bg-success/10 p-3.5 text-sm">
                <div className="flex items-center gap-2 font-medium text-success">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>No applicable bill due</span>
                </div>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {billSummary.settledOrders.length > 0 &&
                    `${billSummary.settledOrders.length} settled (${money(billSummary.paidTotal)})`}
                  {billSummary.settledOrders.length > 0 &&
                    billSummary.cancelledOrders.length > 0 &&
                    " · "}
                  {billSummary.cancelledOrders.length > 0 &&
                    `${billSummary.cancelledOrders.length} cancelled`}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2.5 divide-y divide-border/60">
                  {billSummary.applicableOrders.map((o) => (
                    <div key={o.id} className="pt-2.5 first:pt-0">
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-xs">
                        <span className="font-semibold text-foreground tabular-nums">
                          Order #{o.order_no}
                          {o.table_label ? ` · Table ${o.table_label}` : ""}
                        </span>
                        <span className="text-muted-foreground">
                          {o.status === "completed"
                            ? "Completed — awaiting payment confirmation"
                            : orderStatusLabel(o.status, {
                                businessType: data.business.business_type,
                                industryCategory: data.business.industry_category,
                                isFood,
                              })}
                        </span>
                      </div>
                      <ul className="space-y-1 text-sm tabular-nums">
                        {o.items.map((it, idx) => (
                          <li key={idx} className="flex justify-between gap-2">
                            <span className="min-w-0">
                              {it.qty} × {it.name}
                            </span>
                            <span>{money(it.price * it.qty)}</span>
                          </li>
                        ))}
                      </ul>
                      {o.payment_status === "partial" && (o.paid_amount ?? 0) > 0 && (
                        <p className="mt-1 flex justify-between text-xs text-success tabular-nums">
                          <span>Already paid</span>
                          <span>-{money(o.paid_amount ?? 0)}</span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="space-y-1 border-t border-border pt-2.5 text-sm tabular-nums">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Subtotal</span>
                    <span>{money(billSummary.applicableSubtotal)}</span>
                  </div>
                  {billSummary.applicableDiscount > 0 && (
                    <div className="flex justify-between text-success">
                      <span>Discount</span>
                      <span>-{money(billSummary.applicableDiscount)}</span>
                    </div>
                  )}
                  {billSummary.applicableServiceCharge > 0 && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Service charge</span>
                      <span>{money(billSummary.applicableServiceCharge)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-muted-foreground">
                    <span>Tax</span>
                    <span>{money(billSummary.applicableTax)}</span>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-foreground">
                    <span>Total Applicable Due</span>
                    <span>{money(billSummary.applicableTotal)}</span>
                  </div>
                </div>

                {(billSummary.settledOrders.length > 0 || billSummary.cancelledOrders.length > 0) && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Excluded automatically:{" "}
                    {billSummary.settledOrders.length > 0 &&
                      `${billSummary.settledOrders.length} settled (${money(billSummary.paidTotal)})`}
                    {billSummary.settledOrders.length > 0 &&
                      billSummary.cancelledOrders.length > 0 &&
                      " · "}
                    {billSummary.cancelledOrders.length > 0 &&
                      `${billSummary.cancelledOrders.length} cancelled`}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Individual Tracked Orders */}
          {trackedOrders.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold">
                Your tracked orders ({trackedOrders.length})
              </h2>
              <div className="space-y-3">
                {trackedOrders.map((o) => {
                  const tableMeta =
                    o.table_status && TABLE_STATUS_META[o.table_status as TableStatus]
                      ? TABLE_STATUS_META[o.table_status as TableStatus]
                      : null;
                  const payStatus = o.payment_status || "unpaid";
                  const isExcluded =
                    o.status === "cancelled" ||
                    ["paid", "refunded", "voided"].includes(payStatus.toLowerCase());
                  return (
                    <article
                      key={o.id}
                      className={`glass space-y-2.5 rounded-2xl border p-4 ${
                        isExcluded ? "border-border/60 opacity-85" : "border-border"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-display text-lg font-bold tabular-nums">
                            Order #{o.order_no}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatOrderTime(o.created_at)}
                            {o.table_label ? ` · Table ${o.table_label}` : ""}
                            {" · "}
                            {ORDER_MODES[o.mode as OrderMode] ?? o.mode}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <Badge variant={orderStatusBadgeVariant(o.status)}>
                            {orderStatusLabel(o.status, {
                              businessType: data.business.business_type,
                              industryCategory: data.business.industry_category,
                              isFood,
                            })}
                          </Badge>
                          <Badge
                            variant={paymentStatusBadgeVariant(payStatus)}
                            className="capitalize"
                          >
                            {payStatus}
                          </Badge>
                          {tableMeta && (
                            <Badge variant="outline" className={tableMeta.badgeClass}>
                              {tableMeta.label}
                            </Badge>
                          )}
                        </div>
                      </div>

                      {o.kitchen_stages && o.kitchen_stages.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {o.kitchen_stages.map((st) => {
                            const meta =
                              TICKET_STATUS_META[st.status as TicketStatus] ??
                              TICKET_STATUS_META.new;
                            return (
                              <Badge
                                key={st.ticket_no}
                                variant="outline"
                                className={`text-[11px] ${meta.badgeClass}`}
                              >
                                {displayStationLabel(st.station_name, {
                                  businessType: data.business.business_type,
                                  industryCategory: data.business.industry_category,
                                  kind: st.ticket_kind as "kot" | "bot",
                                })}
                                :{" "}
                                {ticketStatusLabelForBusiness(st.status, {
                                  businessType: data.business.business_type,
                                  industryCategory: data.business.industry_category,
                                })}
                              </Badge>
                            );
                          })}
                        </div>
                      )}

                      <ul className="space-y-1 text-sm tabular-nums">
                        {o.items.map((it, idx) => (
                          <li key={idx} className="flex justify-between gap-2">
                            <span>
                              {it.qty} × {it.name}
                            </span>
                            <span className="text-muted-foreground">
                              {money(it.price * it.qty)}
                            </span>
                          </li>
                        ))}
                      </ul>

                      {o.notes && (
                        <p className="rounded-lg bg-accent/40 px-2.5 py-1.5 text-xs">
                          Note: {o.notes}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-sm tabular-nums">
                        <div>
                          <span className="font-semibold">
                            Total: {money(o.grand_total)}
                          </span>
                          {o.tax_total > 0 && (
                            <span className="ml-1.5 text-xs text-muted-foreground">
                              (incl. {money(o.tax_total)} tax)
                            </span>
                          )}
                          {payStatus === "partial" && typeof o.balance_due === "number" && (
                            <span className="ml-2 text-xs font-medium text-warning">
                              Due: {money(o.balance_due)}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleHideOrder(o.id)}
                          >
                            <EyeOff className="size-3.5" /> Hide from my list
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setActiveTab("menu")}
                          >
                            Order more
                          </Button>
                          {o.token && o.status !== "cancelled" && (
                            <Button asChild size="sm" variant="hero">
                              <Link
                                to="/r/$businessId"
                                params={{ businessId: resolvedId }}
                                search={{ order: o.id, t: o.token }}
                              >
                                <Star className="size-3.5" aria-hidden /> Review order
                              </Link>
                            </Button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      ) : (
        <>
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
              {showRequestBillBtn && (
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
              )}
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
                            <p className="mt-1 text-sm font-semibold tabular-nums">
                              {money(i.price)}
                            </p>
                          </div>
                        </div>
                        {!i.is_available ? (
                          <span className="text-sm text-muted-foreground">Sold out</span>
                        ) : qty(i.id) === 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="glass"
                            onClick={() => setQty(i.id, 1)}
                          >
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
                            <span className="w-6 text-center font-semibold tabular-nums">
                              {qty(i.id)}
                            </span>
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold">Your order</h2>
                    {guestSession && (
                      <span className="text-xs text-muted-foreground">
                        Guest Pass {guestSession.guestId}
                      </span>
                    )}
                  </div>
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
                      {foodOrderNoteTarget({
                        businessType: data.business.business_type,
                        industryCategory: data.business.industry_category,
                      })}{" "}
                      (optional)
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
            <div className="fixed inset-x-0 bottom-0 z-30 transform-gpu border-t border-border bg-background/95 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] shadow-[0_12px_0_0_var(--color-background)] backdrop-blur">
              <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
                <p className="font-semibold tabular-nums">
                  {count} item{count > 1 ? "s" : ""} · {money(total)}
                </p>
                <Button type="button" variant="hero" disabled={busy || cooldownSec > 0} onClick={submit}>
                  {busy ? <Loader2 className="animate-spin" /> : <ShoppingBag />}{" "}
                  {cooldownSec > 0 ? `Wait ${cooldownSec}s` : "Place order"}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </PublicShell>
  );
}

function OrderStatusView({
  businessId,
  orderId,
  token,
  tableToken,
  guestId,
  business,
  onVerified,
  onNew,
  onViewAllOrders,
}: {
  businessId: string;
  orderId: string;
  token: string;
  tableToken: string | null;
  guestId: string | null;
  business: {
    name: string;
    logo_url: string;
    location: string;
    currency?: string;
    business_type?: string | null;
    industry_category?: string | null;
  };
  onVerified: (info: { table: string; createdAt: string }) => void;
  onNew: () => void;
  onViewAllOrders: () => void;
}) {
  const money = (n: number) => formatMoney(n, business.currency || "INR");
  const fetchStatus = useServerFn(getOrderStatus);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["order-status", orderId, token],
    queryFn: () => fetchStatus({ data: { orderId, token } }),
    refetchInterval: 15000,
  });

  useEffect(() => {
    if (data) {
      onVerified({ table: data.table, createdAt: data.createdAt });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.orderNo, orderId, token]);

  const payStatus = data?.paymentStatus || "unpaid";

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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground tabular-nums">
                Order #{data.orderNo}
                {data.table ? ` · Table ${data.table}` : ""}
                {guestId ? ` · Guest ${guestId}` : ""}
              </p>
              <Badge variant={paymentStatusBadgeVariant(payStatus)} className="capitalize">
                {payStatus}
              </Badge>
            </div>
            <p className="font-display text-3xl font-bold">
              {orderStatusLabel(data.status, {
                businessType: business.business_type,
                industryCategory: business.industry_category,
              })}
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
            <div className="space-y-1 border-t border-border pt-2 text-sm tabular-nums">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>{money(data.subtotal)}</span>
              </div>
              {data.serviceCharge > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Service charge</span>
                  <span>{money(data.serviceCharge)}</span>
                </div>
              )}
              {data.taxTotal > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Tax</span>
                  <span>{money(data.taxTotal)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 font-semibold">
                <span>Total</span>
                <span>{money(data.grandTotal)}</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              This page updates by itself. Tracked under your temporary Guest Pass on this device
              {tableToken ? " for this table visit" : ""}. Pay at the counter unless the business tells you otherwise.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="hero" onClick={onViewAllOrders}>
                <Receipt className="size-3.5" /> My Orders &amp; Applicable Bill
              </Button>
              <Button type="button" variant="glass" onClick={onNew}>
                Order more
              </Button>
            </div>
          </div>
          <NextVisitLoopCard businessId={businessId} reviewSearch={{ order: orderId, t: token }} />
        </div>
      )}
    </PublicShell>
  );
}
