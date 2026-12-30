import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BellRing,
  CheckCircle2,
  ChefHat,
  Clock,
  MessageCircle,
  Package,
  Phone,
  Printer,
  RefreshCw,
  Trash2,
  Truck,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wine,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/manage/shared";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import { ThermalPrinterSettingsDialog } from "./ThermalPrinterSettingsDialog";
import { printThermalKot, printThermalOrder } from "@/lib/thermal-printer-client";
import { emitLiveSync } from "@/lib/live-sync";
import { loadSoundPrefs, playNotificationSound, saveSoundPrefs, unlockNotificationAudio } from "@/lib/notification-sound";
import {
  acknowledgeTableCall,
  advanceKotTicketStatus,
  dismissTableCall,
  getKotStatusesForOrders,
  getOpsWorkspace,
  updateOrderDispatchStatus,
  updateTableStatus,
} from "@/lib/ops-suite.functions";
import { customerWordForContext } from "@/lib/feature-registry";
import {
  displayStationLabel,
  TABLE_STATUS_META,
  TICKET_STATUS_META,
  ticketStatusLabelForBusiness,
  type TableStatus,
} from "@/lib/ops-suite-rules";
import { ORDER_MODES, orderStatusLabel, type OrderMode } from "@/lib/operations";
import { formatPhoneForWhatsApp } from "@/lib/world-locale";
import { useBusinessCategoryMeta, useBusinessLocale } from "./common";
import type { ModuleScreenProps } from "./registry";

const DISPATCH_MODES = new Set(["takeaway", "pickup", "delivery", "online"]);

/**
 * Waiter / Runner Pass Board: shows every Ready KOT/BOT ticket, active Waiter & Bill Calls,
 * and tables needing service with one-tap Serve / Clear actions.
 */
export function RunnerPassScreen({ businessId }: ModuleScreenProps) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const isFood = catMeta.isFood;
  const [busy, setBusy] = useState<string | null>(null);
  const [printerOpen, setPrinterOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() => loadSoundPrefs().enabled);
  const prevAlertCountRef = useRef<number | null>(null);

  const loadFn = useServerFn(getOpsWorkspace);
  const advanceFn = useServerFn(advanceKotTicketStatus);
  const ackFn = useServerFn(acknowledgeTableCall);
  const dismissFn = useServerFn(dismissTableCall);
  const tableStatusFn = useServerFn(updateTableStatus);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
    refetchInterval: 5000,
  });

  const readyTickets = (q.data?.tickets ?? []).filter((t) => t.status === "ready");
  const cookingTickets = (q.data?.tickets ?? []).filter((t) =>
    ["new", "accepted", "preparing"].includes(t.status),
  );
  const waiterCalls = q.data?.waiterCalls ?? [];
  const activeTables = (q.data?.tables ?? []).filter((t) => t.status !== "available");
  const alertCount = readyTickets.length + waiterCalls.length;
  useEffect(() => {
    if (soundOn && prevAlertCountRef.current !== null && alertCount > prevAlertCountRef.current) {
      void playNotificationSound(waiterCalls.length > 0 ? "waiter_call" : "kitchen", { force: true });
    }
    prevAlertCountRef.current = alertCount;
  }, [alertCount, soundOn, waiterCalls.length]);

  async function act(key: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(okMsg);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "orders", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "tables", businessId] }),
        qc.invalidateQueries({ queryKey: ["order-kot-badges", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      ]);
      emitLiveSync({ businessId, domains: ["orders", "ops", "notifications"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {q.error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
          <span>{q.error instanceof Error ? q.error.message : "Could not load runner pass workspace."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">
            {isFood ? "Ready to serve" : "Ready for handoff"}
          </p>
          <p className="text-2xl font-bold text-success tabular-nums">{readyTickets.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">
            {isFood ? "Waiter / bill calls" : "Staff & bill calls"}
          </p>
          <p className="text-2xl font-bold text-warning tabular-nums">{waiterCalls.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">
            {isFood ? "Still preparing" : "In progress"}
          </p>
          <p className="text-2xl font-bold tabular-nums">{cookingTickets.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">
            {isFood ? "Active tables" : "Active desks"}
          </p>
          <p className="text-2xl font-bold tabular-nums">{activeTables.length}</p>
        </div>
      </div>

      {waiterCalls.length > 0 && (
        <SectionCard
          title="Live waiter & bill requests"
          description="Requests sent by guests scanning their table QR code."
        >
          <div className="grid gap-2 md:grid-cols-2">
            {waiterCalls.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/50 bg-warning/5 p-3 text-sm"
              >
                <div className="flex items-start gap-2">
                  <BellRing className="mt-0.5 size-4 shrink-0 text-warning" />
                  <div>
                    <p className="font-semibold">
                      {c.table_label ? `Table ${c.table_label}` : "Table"} ·{" "}
                      {c.kind === "bill_requested" ? "Bill requested" : "Waiter call"}
                    </p>
                    <p className="text-xs text-muted-foreground">{c.detail}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    disabled={busy === c.id}
                    onClick={() =>
                      void act(
                        c.id,
                        () =>
                          ackFn({
                            data: {
                              businessId,
                              orderId: c.order_id,
                              tableId: c.table_id,
                              kind: c.kind,
                            },
                          }),
                        "Call acknowledged",
                      )
                    }
                  >
                    <CheckCircle2 className="size-3.5" /> Acknowledge
                  </Button>
                  {c.kind === "bill_requested" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy === c.id}
                      onClick={() =>
                        void act(
                          c.id,
                          () =>
                            dismissFn({
                              data: {
                                businessId,
                                orderId: c.order_id,
                                tableId: c.table_id,
                                kind: "bill_requested",
                                clearTableStatus: true,
                                nextTableStatus: "available",
                              },
                            }),
                          "Bill cleared & table marked available",
                        )
                      }
                    >
                      <CheckCircle2 className="size-3.5" /> Clear &amp; mark available
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    aria-label={`Delete call for ${c.table_label ? `Table ${c.table_label}` : "order"}`}
                    title="Delete / Clear"
                    disabled={busy === c.id}
                    onClick={() =>
                      void act(
                        c.id,
                        () =>
                          dismissFn({
                            data: {
                              businessId,
                              orderId: c.order_id,
                              tableId: c.table_id,
                              kind: c.kind,
                              clearTableStatus: c.kind === "bill_requested",
                              nextTableStatus: "available",
                            },
                          }),
                        "Call notification deleted",
                      )
                    }
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <SectionCard
        title={isFood ? "Ready to serve (Pass)" : "Ready for handoff"}
        description={
          isFood
            ? "Tickets marked Ready by Kitchen (KOT) or Bar (BOT). Tap Served after delivering to the table."
            : "Orders marked Ready for customer pickup or delivery. Tap Mark handed over after completion."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={soundOn ? "secondary" : "outline"}
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                saveSoundPrefs({ enabled: next });
                if (next) void unlockNotificationAudio().then(() => playNotificationSound("waiter_call", { force: true }));
              }}
              title="Toggle waiter call & ready ticket alert sound"
            >
              {soundOn ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setPrinterOpen(true)}>
              <Printer className="size-3.5" /> 58mm / Setup
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </div>
        }
      >
        {readyTickets.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            No ready tickets waiting for pickup right now.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {readyTickets.map((t) => (
              <article
                key={t.id}
                className="flex flex-col gap-3 rounded-2xl border border-success/50 bg-success/5 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      {!isFood ? (
                        <Package className="size-4 text-primary" />
                      ) : t.ticket_kind === "bot" ? (
                        <Wine className="size-4 text-secondary" />
                      ) : (
                        <ChefHat className="size-4 text-primary" />
                      )}
                      <span className="font-mono text-sm font-bold">{t.ticket_no}</span>
                      <Badge variant="outline">
                        {displayStationLabel(t.station_name, { ...catMeta, kind: t.ticket_kind })}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm font-semibold">
                      {t.table_label ? `Table ${t.table_label}` : t.order_type.replace("_", " ")}
                    </p>
                  </div>
                  <Badge className="bg-success text-success-foreground">Ready</Badge>
                </div>
                <ul className="divide-y divide-border/60 text-sm">
                  {t.items
                    .filter((i) => i.status !== "rejected" && i.status !== "cancelled")
                    .map((i) => (
                      <li key={i.id} className="py-1 font-medium">
                        {i.qty}× {i.item_name}
                      </li>
                    ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    className="min-w-[8.5rem] flex-1"
                    disabled={busy === t.id}
                    onClick={() =>
                      void act(
                        t.id,
                        () => advanceFn({ data: { businessId, ticketId: t.id, status: "served" } }),
                        `${t.ticket_no} marked ${isFood ? "served" : "handed over"}`,
                      )
                    }
                  >
                    {isFood ? (
                      <UtensilsCrossed className="size-3.5" />
                    ) : (
                      <CheckCircle2 className="size-3.5" />
                    )}{" "}
                    {isFood ? "Mark served" : "Mark handed over"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Print ${t.ticket_no}`}
                    onClick={() =>
                      void printThermalKot(businessId, {
                        ticketNo: t.ticket_no,
                        ticketKind: t.ticket_kind,
                        stationName: t.station_name,
                        businessName: bizLocale.businessName,
                        tableLabel: t.table_label,
                        orderType: t.order_type,
                        waiterName: t.waiter_name,
                        priority: t.priority,
                        createdAt: t.created_at,
                        note: t.note,
                        items: t.items.map((i) => ({
                          name: i.item_name,
                          qty: i.qty,
                          customizations: i.customizations,
                          specialNote: i.special_note,
                          status: i.status,
                        })),
                        currency: bizLocale.currency,
                        locale: bizLocale.locale,
                      })
                    }
                  >
                    <Printer className="size-3.5" />
                  </Button>
                  {t.status !== "cancelled" && (
                    <CopyOrderReviewLinkButton
                      businessId={businessId}
                      orderId={t.order_id}
                      source="customer_orders"
                      orderLabel={t.ticket_no}
                      compact
                    />
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Floor table status"
        description="Quick status updates for occupied, ready, payment pending, and cleaning tables."
      >
        {activeTables.length === 0 ? (
          <p className="text-sm text-muted-foreground">All tables are currently available.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {activeTables.map((tbl) => {
              const meta = TABLE_STATUS_META[tbl.status as TableStatus] ?? TABLE_STATUS_META.occupied;
              return (
                <div key={tbl.id} className="rounded-xl border border-border bg-card p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">Table {tbl.label}</span>
                    <Badge variant="outline" className={meta.badgeClass}>
                      {meta.label}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {(tbl.status === "bill_requested" || tbl.status === "payment_pending") && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-7 text-xs"
                          disabled={busy === tbl.id}
                          onClick={() =>
                            void act(
                              tbl.id,
                              () =>
                                dismissFn({
                                  data: {
                                    businessId,
                                    orderId: null,
                                    tableId: tbl.id,
                                    kind:
                                      tbl.status === "bill_requested"
                                        ? "bill_requested"
                                        : "payment_pending",
                                    clearTableStatus: true,
                                    nextTableStatus: "available",
                                  },
                                }),
                              "Table cleared & available",
                            )
                          }
                        >
                          <Trash2 className="size-3" /> Clear &amp; mark available
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-7 text-xs"
                          disabled={busy === tbl.id}
                          onClick={() =>
                            void act(
                              tbl.id,
                              () =>
                                dismissFn({
                                  data: {
                                    businessId,
                                    orderId: null,
                                    tableId: tbl.id,
                                    kind:
                                      tbl.status === "bill_requested"
                                        ? "bill_requested"
                                        : "payment_pending",
                                    clearTableStatus: true,
                                    nextTableStatus: "cleaning",
                                  },
                                }),
                              "Marked cleaning",
                            )
                          }
                        >
                          Mark cleaning
                        </Button>
                      </>
                    )}
                    {tbl.status === "paid" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-7 text-xs"
                        disabled={busy === tbl.id}
                        onClick={() =>
                          void act(
                            tbl.id,
                            () =>
                              tableStatusFn({
                                data: { businessId, tableId: tbl.id, status: "cleaning" },
                              }),
                            "Marked cleaning",
                          )
                        }
                      >
                        Cleaning
                      </Button>
                    )}
                    {!["bill_requested", "payment_pending", "paid", "cleaning"].includes(tbl.status) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-7 text-xs"
                        disabled={busy === tbl.id}
                        onClick={() =>
                          void act(
                            tbl.id,
                            () =>
                              tableStatusFn({
                                data: { businessId, tableId: tbl.id, status: "cleaning" },
                              }),
                            "Marked cleaning",
                          )
                        }
                      >
                        Mark cleaning
                      </Button>
                    )}
                    {!["bill_requested", "payment_pending"].includes(tbl.status) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-7 text-xs"
                        disabled={busy === tbl.id}
                        onClick={() =>
                          void act(
                            tbl.id,
                            () =>
                              tableStatusFn({
                                data: { businessId, tableId: tbl.id, status: "available" },
                              }),
                            "Table cleared & available",
                          )
                        }
                      >
                        Mark available
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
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

/**
 * Delivery, Takeaway & Pickup Dispatch Board: tracks off-premise orders with live KOT status
 * badges, click-to-call, and one-tap WhatsApp customer status updates.
 */
export function DispatchBoardScreen({ businessId }: ModuleScreenProps) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const isFood = catMeta.isFood;
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<"active" | "ready" | "completed">("active");
  const [printerOpen, setPrinterOpen] = useState(false);

  const loadFn = useServerFn(getOpsWorkspace);
  const statusFn = useServerFn(updateOrderDispatchStatus);
  const kotFn = useServerFn(getKotStatusesForOrders);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
    refetchInterval: 8000,
  });

  const dispatchOrders = (q.data?.orders ?? []).filter((o) => {
    const mode = o.mode || o.order_type;
    if (!DISPATCH_MODES.has(mode)) return false;
    if (filter === "completed") return o.status === "completed" || o.status === "cancelled";
    if (filter === "ready") return o.status === "ready";
    return !["completed", "cancelled"].includes(o.status);
  });

  const orderIds = dispatchOrders.map((o) => o.id);
  const kotQ = useQuery({
    queryKey: ["order-kot-badges", businessId, orderIds.join(",")],
    enabled: orderIds.length > 0,
    queryFn: () => kotFn({ data: { businessId, orderIds } }),
    refetchInterval: 8000,
  });

  async function setStatus(id: string, status: "accepted" | "preparing" | "ready" | "completed" | "cancelled") {
    setBusy(id);
    try {
      await statusFn({ data: { businessId, orderId: id, status } });
      toast.success(`Order marked ${status}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "orders", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "tables", businessId] }),
        qc.invalidateQueries({ queryKey: ["order-kot-badges", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
      ]);
      emitLiveSync({ businessId, domains: ["orders", "ops", "notifications"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update order");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {kotQ.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span>
            {isFood ? "Couldn't load KOT status badges." : "Couldn't load order status badges."}
          </span>
          <Button type="button" size="sm" variant="outline" className="min-h-7 text-xs" onClick={() => void kotQ.refetch()}>
            Retry
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "active", label: "Active orders" },
              { id: "ready", label: "Ready for handoff" },
              { id: "completed", label: "Completed / cancelled" },
            ] as const
          ).map((f) => (
            <Button
              type="button"
              key={f.id}
              size="sm"
              variant={filter === f.id ? "hero" : "outline"}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setPrinterOpen(true)}>
            <Printer className="size-3.5" /> 58mm / Setup
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        </div>
      </div>

      <SectionCard
        title={isFood ? "Pickup, takeaway & delivery dispatch" : "Pickup & delivery dispatch"}
        description={
          isFood
            ? "Track kitchen completion, hand off packages, and notify customers with one tap."
            : "Track packed orders, hand off pickup & delivery items, and notify customers with one tap."
        }
      >
        {q.error && (
          <div role="alert" className="alert-clear-error border mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
            <span>{q.error instanceof Error ? q.error.message : "Could not load dispatch orders."}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
          </div>
        )}
        {dispatchOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            No {filter} {isFood ? "takeaway or delivery" : "pickup or delivery"} orders right now.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {dispatchOrders.map((o) => {
              const badges = kotQ.data?.[o.id] ?? [];
              const modeLabel = ORDER_MODES[o.mode as OrderMode] ?? o.order_type.replace("_", " ");
              const nextMap: Record<string, "accepted" | "preparing" | "ready" | "completed" | null> = {
                placed: "accepted",
                accepted: "preparing",
                preparing: "ready",
                ready: "completed",
                served: "completed",
              };
              const next = nextMap[o.status] ?? null;
              const digits = o.customer_phone
                ? formatPhoneForWhatsApp(o.customer_phone, bizLocale.country)
                : "";
              const waMsg = encodeURIComponent(
                `Hi ${o.customer_name || "there"}, your order #${o.order_no} (${modeLabel}) is now ${o.status.toUpperCase()}.`,
              );
              return (
                <article
                  key={o.id}
                  className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-base font-bold">#{o.order_no}</p>
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Truck className="size-3" /> {modeLabel} ·{" "}
                        <Clock className="size-3" />{" "}
                        {new Date(o.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <Badge variant={o.status === "ready" ? "default" : "secondary"}>
                      {orderStatusLabel(o.status, catMeta)}
                    </Badge>
                  </div>

                  {badges.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {badges.map((b) => {
                        const meta = TICKET_STATUS_META[b.status] ?? TICKET_STATUS_META.new;
                        return (
                          <Badge
                            key={b.ticket_no}
                            variant="outline"
                            className={`text-[10px] ${meta.badgeClass}`}
                          >
                            {b.ticket_no}
                            {!isFood && ` · ${displayStationLabel(b.station_name, { ...catMeta, kind: b.ticket_kind })}`}:{" "}
                            {ticketStatusLabelForBusiness(b.status, catMeta)}
                          </Badge>
                        );
                      })}
                    </div>
                  )}

                  <ul className="space-y-0.5 text-xs text-muted-foreground">
                    {(o.items ?? []).map((it, idx) => (
                      <li key={idx}>
                        {it.qty}× {it.name}
                      </li>
                    ))}
                  </ul>

                  <div className="space-y-1 rounded-lg bg-muted/40 p-2 text-xs">
                    <p className="font-medium text-foreground">
                      {o.customer_name || `Walk-in ${customerWordForContext(catMeta).one.toLowerCase()}`} · {bizLocale.format(Number(o.grand_total || o.subtotal || 0))}{" "}
                      <Badge variant="outline" className="ml-1 text-[10px] capitalize">
                        {o.payment_status}
                      </Badge>
                    </p>
                    {digits && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href={`tel:${o.customer_phone}`}
                          className="inline-flex items-center gap-1 underline"
                        >
                          <Phone className="size-3" /> Call
                        </a>
                        <a
                          href={`https://wa.me/${digits}?text=${waMsg}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-primary underline"
                        >
                          <MessageCircle className="size-3" /> WhatsApp status
                        </a>
                      </div>
                    )}
                  </div>

                  <div className="mt-auto flex flex-wrap gap-2">
                    {next && (
                      <Button
                        type="button"
                        size="sm"
                        variant="hero"
                        className="min-w-[8.5rem] flex-1"
                        disabled={busy === o.id}
                        onClick={() => void setStatus(o.id, next)}
                      >
                        Mark {next === "completed" ? "handed over / delivered" : next}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Print slip #${o.order_no}`}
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
                          grandTotal: Number(o.grand_total || o.subtotal || 0),
                          taxLabel: bizLocale.taxLabel,
                          note: o.note,
                          currency: bizLocale.currency,
                          locale: bizLocale.locale,
                        })
                      }
                    >
                      <Printer className="size-3.5" /> Print Slip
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
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </SectionCard>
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
