import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, CreditCard, Loader2, Printer, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  nextOrderStatus,
  ORDER_MODES,
  orderStatusLabel,
  type OrderMode,
  type OrderStatus,
} from "@/lib/operations";
import {
  getKotStatusesForOrders,
  listOrdersForBoard,
  makeOpsKey,
  recordPosPayment,
  updateOrderDispatchStatus,
} from "@/lib/ops-suite.functions";
import {
  displayStationLabel,
  TICKET_STATUS_META,
  ticketStatusLabelForBusiness,
} from "@/lib/ops-suite-rules";
import { emitLiveSync } from "@/lib/live-sync";
import { errMsg } from "./ShareLink";
import { useBusinessCategoryMeta, useBusinessLocale } from "@/components/ops/common";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import { ThermalPrinterSettingsDialog } from "@/components/ops/ThermalPrinterSettingsDialog";
import { printThermalOrder } from "@/lib/thermal-printer-client";
import { loadSoundPrefs, playNotificationSound, saveSoundPrefs, unlockNotificationAudio } from "@/lib/notification-sound";

function orderTypeLabel(orderType: string | null | undefined, mode: string | null | undefined): string {
  const key = (orderType || mode || "dine_in").trim();
  return ORDER_MODES[key as OrderMode] ?? key.replace(/_/g, " ");
}

function paymentBadgeVariant(
  paymentStatus: string | null | undefined,
): "success" | "warning" | "destructive" | "outline" {
  if (paymentStatus === "paid") return "success";
  if (paymentStatus === "partial") return "warning";
  if (paymentStatus === "refunded" || paymentStatus === "voided") return "destructive";
  return "outline";
}

function orderBadgeVariant(
  status: string,
): "default" | "secondary" | "success" | "destructive" {
  if (status === "placed") return "default";
  if (status === "ready" || status === "completed") return "success";
  if (status === "cancelled") return "destructive";
  return "secondary";
}

/** Kitchen / counter board: new orders appear automatically (checks every 10 seconds). */
export function OrdersTab({
  businessId,
  hideHeading = false,
}: {
  businessId: string;
  hideHeading?: boolean;
}) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const fmt = bizLocale.format;
  const [view, setView] = useState<"live" | "today" | "all">("live");
  const [printerOpen, setPrinterOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() => loadSoundPrefs().enabled);
  const prevPlacedRef = useRef<number | null>(null);
  const listOrdersFn = useServerFn(listOrdersForBoard);
  const updateStatusFn = useServerFn(updateOrderDispatchStatus);
  const payOrderFn = useServerFn(recordPosPayment);
  const { data: orders = [], error, isLoading, refetch, dataUpdatedAt } = useQuery({
    queryKey: ["ops", "orders", businessId, view],
    refetchInterval: view === "live" ? 10000 : false,
    queryFn: () => listOrdersFn({ data: { businessId, view } }),
  });
  const liveOrderCount = orders.filter((o) => !["completed", "cancelled"].includes(o.status)).length;
  useEffect(() => {
    if (soundOn && prevPlacedRef.current !== null && liveOrderCount > prevPlacedRef.current) {
      void playNotificationSound("order", { force: true });
    }
    prevPlacedRef.current = liveOrderCount;
  }, [liveOrderCount, soundOn]);
  const kotFn = useServerFn(getKotStatusesForOrders);
  const catMeta = useBusinessCategoryMeta(businessId);
  const orderIds = orders.map((o) => o.id);
  const kotQ = useQuery({
    queryKey: ["order-kot-badges", businessId, orderIds.join(",")],
    enabled: orderIds.length > 0,
    refetchInterval: view === "live" ? 10000 : false,
    queryFn: () => kotFn({ data: { businessId, orderIds } }),
  });
  const setStatus = useMutation({
    mutationFn: (p: { id: string; orderNo?: number; status: OrderStatus }) =>
      updateStatusFn({ data: { businessId, orderId: p.id, status: p.status } }),
    onSuccess: (_res, vars) => {
      toast.success(
        `${vars.orderNo ? `Order #${vars.orderNo}` : "Order"} marked ${orderStatusLabel(vars.status, catMeta).toLowerCase()}`,
      );
      void qc.invalidateQueries({ queryKey: ["ops", "orders", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
      void qc.invalidateQueries({ queryKey: ["order-kot-badges", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops", "tables", businessId] });
      emitLiveSync({ businessId, domains: ["orders", "ops", "calendar", "notifications"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const completeAndPay = useMutation({
    mutationFn: async (p: { id: string; orderNo: number; total: number }) => {
      if (p.total > 0) {
        return payOrderFn({
          data: {
            businessId,
            orderId: p.id,
            method: "cash",
            amount: p.total,
            idempotencyKey: makeOpsKey(`ord-pay-${p.id}`),
          },
        });
      }
      return updateStatusFn({ data: { businessId, orderId: p.id, status: "completed" } });
    },
    onSuccess: (_res, vars) => {
      toast.success(`Order #${vars.orderNo} completed & marked paid`);
      void qc.invalidateQueries({ queryKey: ["ops", "orders", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
      void qc.invalidateQueries({ queryKey: ["order-kot-badges", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops", "tables", businessId] });
      void qc.invalidateQueries({ queryKey: ["invoices", businessId] });
      void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
      emitLiveSync({ businessId, domains: ["orders", "ops", "calendar", "notifications"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const orderTotal = (o: (typeof orders)[number]) => Number(o.grand_total || o.subtotal || 0);
  const done = orders.filter((o) => o.status !== "cancelled");
  const takings = done.reduce((a, o) => a + orderTotal(o), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {!hideHeading && (
            <h2 className="text-2xl font-bold">
              {catMeta.isFood ? "Orders & kitchen" : "Orders & fulfilment"}
            </h2>
          )}
          <p className={hideHeading ? "text-sm text-muted-foreground" : "text-muted-foreground"}>
            {catMeta.isFood
              ? "Move each order along as it's prepared. Customers see the status on their phone."
              : "Update each order as it's packed and handed off. Customers see live status on their phone."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={soundOn ? "secondary" : "outline"}
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              saveSoundPrefs({ enabled: next });
              if (next) void unlockNotificationAudio().then(() => playNotificationSound("order", { force: true }));
            }}
            title="Toggle sound alerts for incoming orders"
          >
            {soundOn ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setPrinterOpen(true)}>
            <Printer className="size-3.5" /> 58mm / Setup
          </Button>
          <Select value={view} onValueChange={(v) => setView(v as typeof view)}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="live">Open orders (live)</SelectItem>
              <SelectItem value="today">Today</SelectItem>
              <SelectItem value="all">Recent (all)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {view !== "live" && (
        <p className="text-sm text-muted-foreground">
          {done.length} orders · {fmt(takings)} (cancelled orders not counted)
        </p>
      )}
      {view === "live" && (
        <p className="text-xs text-muted-foreground">
          Last checked {new Date(dataUpdatedAt || Date.now()).toLocaleTimeString()}
        </p>
      )}
      {error ? (
        <div
          role="alert"
          className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm"
        >
          <span>Could not load orders.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : isLoading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : orders.length === 0 ? (
        <p className="glass rounded-2xl p-4 text-sm text-muted-foreground">No orders here yet.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {orders.map((o) => {
            const items = o.items ?? [];
            const orderMode = (o.mode || o.order_type || "dine_in") as OrderMode;
            const next = nextOrderStatus(o.status as OrderStatus, orderMode);
            const address = (o as { address?: string | null }).address;
            const kotBadges = kotQ.data?.[o.id] ?? [];
            const isUpdating = setStatus.isPending && setStatus.variables?.id === o.id;
            const isSettling = completeAndPay.isPending && completeAndPay.variables?.id === o.id;
            const mutBusy = setStatus.isPending || completeAndPay.isPending;
            const payStatus = o.payment_status || "unpaid";
            return (
              <div key={o.id} className="glass space-y-2 rounded-2xl p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display text-xl font-bold">#{o.order_no}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(o.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {o.table_label ? ` · Table ${o.table_label}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                    <Badge variant="outline" className="text-[11px] capitalize">
                      {orderTypeLabel(o.order_type, o.mode)}
                    </Badge>
                    <Badge variant={paymentBadgeVariant(payStatus)} className="text-[11px] capitalize">
                      {payStatus}
                    </Badge>
                    <Badge variant={orderBadgeVariant(o.status)}>
                      {orderStatusLabel(o.status, catMeta)}
                    </Badge>
                  </div>
                </div>
                <ul className="text-sm">
                  {items.map((i, n) => (
                    <li key={n} className="flex justify-between gap-2">
                      <span>
                        {i.qty} × {i.name}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {fmt(Number(i.price) * Number(i.qty))}
                      </span>
                    </li>
                  ))}
                </ul>
                {kotBadges.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {kotBadges.map((b) => {
                      const meta = TICKET_STATUS_META[b.status] ?? TICKET_STATUS_META.new;
                      return (
                        <Badge key={b.ticket_no} variant="outline" className={`text-[10px] ${meta.badgeClass}`}>
                          {b.ticket_no} · {displayStationLabel(b.station_name, { ...catMeta, kind: b.ticket_kind })}:{" "}
                          {ticketStatusLabelForBusiness(b.status, catMeta)}
                        </Badge>
                      );
                    })}
                  </div>
                )}
                {o.note && <p className="rounded-lg bg-accent/40 p-2 text-sm">Note: {o.note}</p>}
                {(o.customer_name || o.customer_phone) && (
                  <p className="text-xs text-muted-foreground">
                    {o.customer_name}{" "}
                    {o.customer_phone && (
                      <a className="underline" href={`tel:${o.customer_phone}`}>
                        {o.customer_phone}
                      </a>
                    )}
                  </p>
                )}
                {address && <p className="text-xs text-muted-foreground">Deliver to: {address}</p>}
                <p className="flex justify-between border-t border-border/50 pt-2 font-semibold tabular-nums">
                  <span>Total</span>
                  <span>{fmt(orderTotal(o))}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {next && (
                    <Button
                      type="button"
                      size="sm"
                      variant="hero"
                      disabled={mutBusy}
                      onClick={() => setStatus.mutate({ id: o.id, orderNo: o.order_no, status: next })}
                    >
                      {isUpdating && <Loader2 className="animate-spin" />} Mark{" "}
                      {orderStatusLabel(next, catMeta).toLowerCase()}
                    </Button>
                  )}
                  {o.status !== "completed" && o.status !== "cancelled" && next !== "completed" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={mutBusy}
                      onClick={() =>
                        setStatus.mutate({ id: o.id, orderNo: o.order_no, status: "completed" })
                      }
                    >
                      <CheckCircle2 className="size-3.5" /> Complete order
                    </Button>
                  )}
                  {o.status !== "cancelled" && payStatus === "unpaid" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={mutBusy}
                      onClick={() =>
                        completeAndPay.mutate({
                          id: o.id,
                          orderNo: o.order_no,
                          total: orderTotal(o),
                        })
                      }
                    >
                      {isSettling ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <CreditCard className="size-3.5" />
                      )}{" "}
                      {o.status === "completed" ? "Mark paid" : "Complete & Paid"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Print order #${o.order_no}`}
                    onClick={() =>
                      void printThermalOrder(businessId, {
                        orderNo: o.order_no,
                        businessName: bizLocale.businessName,
                        tableLabel: o.table_label,
                        orderType: o.order_type || o.mode,
                        customerName: o.customer_name,
                        customerPhone: o.customer_phone,
                        createdAt: o.created_at,
                        status: o.status,
                        paymentStatus: o.payment_status,
                        items: (o.items ?? []).map((it) => ({
                          name: it.name,
                          qty: it.qty,
                          price: it.price,
                          customizations: it.customizations,
                          specialNote: it.specialNote,
                        })),
                        subtotal: o.subtotal,
                        discount: o.discount,
                        serviceCharge: o.service_charge,
                        taxTotal: o.tax_total,
                        grandTotal: orderTotal(o),
                        taxLabel: bizLocale.taxLabel,
                        note: o.note,
                        currency: bizLocale.currency,
                        locale: bizLocale.locale,
                      })
                    }
                  >
                    <Printer className="size-3.5" /> Print
                  </Button>
                  {o.status !== "cancelled" && (
                    <CopyOrderReviewLinkButton
                      businessId={businessId}
                      orderId={o.id}
                      source="customer_orders"
                      orderLabel={o.order_no}
                      className="min-h-8"
                    />
                  )}
                  {o.status !== "cancelled" && o.status !== "completed" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={mutBusy}
                      onClick={() =>
                        confirm(`Cancel order #${o.order_no}?`) &&
                        setStatus.mutate({ id: o.id, orderNo: o.order_no, status: "cancelled" })
                      }
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <ThermalPrinterSettingsDialog
        businessId={businessId}
        open={printerOpen}
        onOpenChange={setPrinterOpen}
        defaultBusinessName={bizLocale.businessName}
        currency={bizLocale.currency}
        locale={bizLocale.locale}
      />
    </div>
  );
}
