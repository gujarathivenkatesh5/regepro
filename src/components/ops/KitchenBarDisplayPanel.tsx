import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Clock,
  Columns3,
  LayoutGrid,
  Package,
  Printer,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
  Wine,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/manage/shared";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import { useBusinessCategoryMeta, useBusinessLocale } from "./common";
import { ThermalPrinterSettingsDialog } from "./ThermalPrinterSettingsDialog";
import { printThermalKot } from "@/lib/thermal-printer-client";
import { emitLiveSync } from "@/lib/live-sync";
import { loadSoundPrefs, playNotificationSound, saveSoundPrefs, unlockNotificationAudio } from "@/lib/notification-sound";
import {
  acknowledgeTableCall,
  advanceKotTicketStatus,
  dismissTableCall,
  getOpsWorkspace,
  rejectKotItem,
  reprintKotTicket,
  type KotTicketRow,
} from "@/lib/ops-suite.functions";
import {
  displayStationLabel,
  isTicketDelayed,
  TICKET_NEXT_STATUS,
  TICKET_STATUS_META,
  ticketStatusLabelForBusiness,
  type TicketStatus,
} from "@/lib/ops-suite-rules";
import type { ModuleScreenProps } from "./registry";

const BOARD_LANES: { id: TicketStatus; label: string }[] = [
  { id: "new", label: "New" },
  { id: "accepted", label: "Accepted" },
  { id: "preparing", label: "Preparing" },
  { id: "ready", label: "Ready (Pass)" },
];

function playChime() {
  void playNotificationSound("kitchen", { force: true });
}

export function KitchenBarDisplayPanel({
  businessId,
  defaultKind = "kot",
  hubManaged = false,
}: {
  businessId: string;
  defaultKind?: "kot" | "bot";
  hubManaged?: boolean;
}) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const isFood = catMeta.isFood;
  const [printerOpen, setPrinterOpen] = useState(false);
  const [kind, setKind] = useState<"kot" | "bot" | "all">(defaultKind);
  const [stationFilter, setStationFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<TicketStatus | "active">("active");
  const [viewMode, setViewMode] = useState<"board" | "grid">("board");
  const [showClosed, setShowClosed] = useState(false);
  const [soundOn, setSoundOn] = useState(() => loadSoundPrefs().enabled);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const prevNewCountRef = useRef<number | null>(null);

  useEffect(() => {
    prevNewCountRef.current = null;
    setKind(defaultKind);
    setStationFilter("all");
  }, [defaultKind]);

  const loadFn = useServerFn(getOpsWorkspace);
  const advanceFn = useServerFn(advanceKotTicketStatus);
  const itemFn = useServerFn(rejectKotItem);
  const reprintFn = useServerFn(reprintKotTicket);
  const ackFn = useServerFn(acknowledgeTableCall);
  const dismissFn = useServerFn(dismissTableCall);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
    refetchInterval: 5000,
  });

  // Live 15s elapsed timer
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const allTickets = useMemo(() => q.data?.tickets ?? [], [q.data?.tickets]);
  const stations = useMemo(() => {
    const names = new Set<string>();
    for (const t of allTickets) {
      if (kind !== "all" && t.ticket_kind !== kind) continue;
      names.add(t.station_name);
    }
    return [...names].sort();
  }, [allTickets, kind]);

  const newTicketCount = useMemo(
    () =>
      allTickets.filter(
        (t) => t.status === "new" && (kind === "all" || t.ticket_kind === kind),
      ).length,
    [allTickets, kind],
  );

  useEffect(() => {
    if (
      soundOn &&
      prevNewCountRef.current !== null &&
      newTicketCount > prevNewCountRef.current
    ) {
      playChime();
    }
    prevNewCountRef.current = newTicketCount;
  }, [newTicketCount, soundOn]);

  const tickets = useMemo(
    () =>
      allTickets.filter((t) => {
        if (kind !== "all" && t.ticket_kind !== kind) return false;
        if (stationFilter !== "all" && t.station_name !== stationFilter) return false;
        if (viewMode === "grid" && statusFilter !== "active" && t.status !== statusFilter) {
          return false;
        }
        if (!showClosed && (t.status === "served" || t.status === "cancelled")) return false;
        return true;
      }),
    [allTickets, kind, stationFilter, viewMode, statusFilter, showClosed],
  );

  const waiterCalls = q.data?.waiterCalls ?? [];
  const counts = useMemo(() => {
    const relevant = allTickets.filter((t) => kind === "all" || t.ticket_kind === kind);
    return {
      new: relevant.filter((t) => t.status === "new").length,
      accepted: relevant.filter((t) => t.status === "accepted").length,
      preparing: relevant.filter((t) => t.status === "preparing").length,
      ready: relevant.filter((t) => t.status === "ready").length,
      delayed: relevant.filter((t) =>
        isTicketDelayed(t.created_at, t.target_prep_min, t.status, nowMs),
      ).length,
    };
  }, [allTickets, kind, nowMs]);

  async function act(key: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(okMsg);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "orders", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "tables", businessId] }),
        qc.invalidateQueries({ queryKey: ["order-kot-badges", businessId] }),
      ]);
      emitLiveSync({ businessId, domains: ["orders", "ops", "notifications"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update ticket");
    } finally {
      setBusy(null);
    }
  }

  function renderTicketCard(t: KotTicketRow) {
    const delayed = isTicketDelayed(t.created_at, t.target_prep_min, t.status, nowMs);
    const elapsed = Math.max(
      0,
      Math.floor((nowMs - new Date(t.created_at).getTime()) / 60_000),
    );
    const next = TICKET_NEXT_STATUS[t.status];
    const meta = TICKET_STATUS_META[t.status] ?? TICKET_STATUS_META.new;
    const stationTitle = displayStationLabel(t.station_name, { ...catMeta, kind: t.ticket_kind });
    const statusLabel = ticketStatusLabelForBusiness(t.status, catMeta);
    const nextLabel = next ? ticketStatusLabelForBusiness(next, catMeta) : null;
    return (
      <article
        key={t.id}
        className={`flex flex-col gap-3 rounded-2xl border p-4 ${
          delayed
            ? "border-destructive bg-destructive/5"
            : t.status === "ready"
              ? "border-success/50 bg-success/5"
              : t.ticket_kind === "bot"
                ? "border-secondary/40 bg-card"
                : "border-border bg-card"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-sm font-bold">{t.ticket_no}</span>
              <Badge variant={t.ticket_kind === "bot" ? "secondary" : "outline"}>
                {stationTitle}
              </Badge>
              {t.priority !== "normal" && (
                <Badge variant="destructive" className="uppercase">
                  {t.priority}
                </Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t.table_label ? `Table ${t.table_label}` : t.order_type.replace("_", " ")}
              {t.waiter_name ? ` · ${t.waiter_name}` : ""}
            </p>
          </div>
          <div className="text-right">
            <Badge
              variant={delayed ? "destructive" : "outline"}
              className={delayed ? "" : meta.badgeClass}
            >
              {statusLabel}
            </Badge>
            <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground tabular-nums">
              {delayed && <AlertTriangle className="size-3 text-destructive" />}
              <Clock className="size-3" /> {elapsed}m / {t.target_prep_min}m
            </p>
          </div>
        </div>

        <ul className="divide-y divide-border text-sm">
          {t.items.map((it) => {
            const done = it.status === "ready" || it.status === "served";
            const bad = it.status === "rejected" || it.status === "cancelled";
            const itemNext =
              it.status === "new" ? "preparing" : it.status === "preparing" ? "ready" : null;
            return (
              <li key={it.id} className="flex items-start justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className={`font-medium ${bad ? "line-through opacity-50" : done ? "text-success" : ""}`}>
                    {it.qty}× {it.item_name}
                  </p>
                  {(it.customizations || it.special_note) && (
                    <p className="text-xs text-muted-foreground">
                      {[it.customizations, it.special_note].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {it.reject_reason && (
                    <p className="text-xs text-destructive">Rejected: {it.reject_reason}</p>
                  )}
                </div>
                {t.status !== "served" && t.status !== "cancelled" && !bad && (
                  <div className="flex shrink-0 items-center gap-1">
                    {itemNext && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-9 px-2.5 text-xs capitalize"
                        disabled={busy === it.id}
                        onClick={() =>
                          void act(
                            it.id,
                            () =>
                              itemFn({
                                data: {
                                  businessId,
                                  itemId: it.id,
                                  status: itemNext,
                                },
                              }),
                            `${it.item_name} → ${itemNext}`,
                          )
                        }
                      >
                        {itemNext === "ready" ? <CheckCircle2 className="size-3" /> : null}
                        {itemNext}
                      </Button>
                    )}
                    {!done && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="size-9 text-destructive"
                        aria-label={`Reject ${it.item_name}`}
                        title="Reject item"
                        onClick={() => {
                          const reason = window.prompt(`Reason for rejecting ${it.item_name}?`);
                          if (reason) {
                            void act(
                              it.id,
                              () =>
                                itemFn({
                                  data: {
                                    businessId,
                                    itemId: it.id,
                                    status: "rejected",
                                    reason,
                                  },
                                }),
                              "Item rejected & logged",
                            );
                          }
                        }}
                      >
                        <XCircle className="size-3.5" />
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {t.note && (
          <p className="rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs">
            Note: {t.note}
          </p>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          {next && nextLabel && (
            <Button
              type="button"
              size="sm"
              variant="hero"
              className="min-w-[8.5rem] flex-1"
              disabled={busy === t.id}
              onClick={() =>
                void act(
                  t.id,
                  () => advanceFn({ data: { businessId, ticketId: t.id, status: next } }),
                  `Ticket marked ${nextLabel.toLowerCase()}`,
                )
              }
            >
              Mark {nextLabel.toLowerCase()}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy === t.id}
            onClick={() =>
              void act(
                t.id,
                () =>
                  reprintFn({ data: { businessId, ticketId: t.id } }).then(() =>
                    printThermalKot(businessId, {
                      ticketNo: t.ticket_no,
                      ticketKind: t.ticket_kind,
                      stationName: t.station_name,
                      businessName: bizLocale.businessName,
                      tableLabel: t.table_label,
                      orderType: t.order_type,
                      waiterName: t.waiter_name,
                      priority: t.priority,
                      isModification: t.is_modification,
                      isCancellation: t.is_cancellation,
                      reprintCount: t.reprint_count + 1,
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
                    }),
                  ),
                `Printed (${t.reprint_count + 1})`,
              )
            }
          >
            <Printer className="size-3.5" />
            {t.reprint_count > 0 ? ` (${t.reprint_count})` : ""}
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
          {t.status !== "served" && t.status !== "cancelled" && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-destructive"
              onClick={() => {
                const reason = window.prompt(`Cancel ${t.ticket_no}? Enter reason:`);
                if (reason) {
                  void act(
                    t.id,
                    () =>
                      advanceFn({
                        data: {
                          businessId,
                          ticketId: t.id,
                          status: "cancelled",
                          reason,
                        },
                      }),
                    "Cancellation ticket recorded",
                  );
                }
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {hubManaged ? (
            <Button
              type="button"
              size="sm"
              variant={kind === "all" ? "hero" : "outline"}
              onClick={() => {
                setKind((prev) => (prev === "all" ? defaultKind : "all"));
                setStationFilter("all");
              }}
            >
              {kind === "all"
                ? isFood
                  ? "Showing all stations (KOT + BOT)"
                  : "Showing all desks"
                : isFood
                  ? "View all stations (KOT + BOT)"
                  : "View all desks"}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                variant={kind === "kot" ? "hero" : "outline"}
                onClick={() => {
                  setKind("kot");
                  setStationFilter("all");
                }}
              >
                {isFood ? <ChefHat className="size-4" /> : <ClipboardList className="size-4" />}{" "}
                {isFood ? "Kitchen (KOT)" : "Prep Queue"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={kind === "bot" ? "hero" : "outline"}
                onClick={() => {
                  setKind("bot");
                  setStationFilter("all");
                }}
              >
                {isFood ? <Wine className="size-4" /> : <Package className="size-4" />}{" "}
                {isFood ? "Bar & Drinks (BOT)" : "Counter Desk"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={kind === "all" ? "hero" : "outline"}
                onClick={() => {
                  setKind("all");
                  setStationFilter("all");
                }}
              >
                {isFood ? "All Stations" : "All Desks"}
              </Button>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={viewMode === "board" ? "secondary" : "outline"}
            onClick={() => setViewMode("board")}
            title="Kanban status columns"
          >
            <Columns3 className="size-3.5" /> Board
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === "grid" ? "secondary" : "outline"}
            onClick={() => setViewMode("grid")}
            title="Card grid"
          >
            <LayoutGrid className="size-3.5" /> Grid
          </Button>
          <Button
            type="button"
            size="sm"
            variant={soundOn ? "secondary" : "outline"}
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              saveSoundPrefs({ enabled: next });
              if (next) void unlockNotificationAudio().then(() => playNotificationSound("kitchen", { force: true }));
            }}
            title="Chime when a new ticket arrives"
          >
            {soundOn ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setPrinterOpen(true)}
            title="Configure 58mm pocket thermal, custom width, Bluetooth/USB or custom extra text"
          >
            <Printer className="size-3.5" /> 58mm / Setup
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {q.error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
          <span>{q.error instanceof Error ? q.error.message : "Could not load kitchen/bar tickets."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      )}

      {waiterCalls.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-warning/60 bg-warning/10 p-3 text-sm">
          <div className="flex items-center gap-2">
            <BellRing className="size-4 text-warning" />
            <span className="font-medium">
              {waiterCalls.length} active guest call{waiterCalls.length > 1 ? "s" : ""}
            </span>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {waiterCalls.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-card/80 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    {c.table_label ? `Table ${c.table_label}` : "Table"} ·{" "}
                    {c.kind === "bill_requested" ? "Bill requested" : "Waiter help"}
                  </p>
                  <p className="truncate text-muted-foreground">{c.detail}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-8 text-xs"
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
                    Acknowledge
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-8 px-2 text-xs text-destructive hover:text-destructive"
                    aria-label={`Dismiss call for ${c.table_label ? `Table ${c.table_label}` : "order"}`}
                    title="Dismiss / Clear"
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
                        "Call dismissed",
                      )
                    }
                  >
                    <Trash2 className="size-3.5" /> Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">New</p>
          <p className="text-2xl font-bold text-primary tabular-nums">{counts.new}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Accepted</p>
          <p className="text-2xl font-bold tabular-nums">{counts.accepted}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">{ticketStatusLabelForBusiness("preparing", catMeta)}</p>
          <p className="text-2xl font-bold text-warning tabular-nums">{counts.preparing}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">{isFood ? "Ready (Pass)" : "Ready"}</p>
          <p className="text-2xl font-bold text-success tabular-nums">{counts.ready}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Delayed now</p>
          <p className="text-2xl font-bold text-destructive tabular-nums">{counts.delayed}</p>
        </div>
      </div>

      {stations.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={stationFilter === "all" ? "secondary" : "ghost"}
            className="h-9 text-xs"
            onClick={() => setStationFilter("all")}
          >
            All stations
          </Button>
          {stations.map((s) => (
            <Button
              key={s}
              type="button"
              size="sm"
              variant={stationFilter === s ? "secondary" : "ghost"}
              className="h-9 text-xs"
              onClick={() => setStationFilter(s)}
            >
              {s}
            </Button>
          ))}
        </div>
      )}

      <SectionCard
        title={
          isFood
            ? kind === "all"
              ? "Live Kitchen & Bar Display (KOT + BOT)"
              : kind === "bot"
                ? "Bar Display System (BOT)"
                : "Live Kitchen Display System (KOT)"
            : kind === "all"
              ? "Live Prep & Counter Queue"
              : kind === "bot"
                ? "Counter Handoff Queue"
                : "Live Preparation Queue"
        }
        description={
          isFood
            ? "Auto-refreshes every 5 seconds. Item and ticket status sync across kitchen, bar, waiter pass, and customer orders."
            : "Auto-refreshes every 5 seconds. Statuses sync live across your service desk and customer tracking."
        }
        actions={
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={showClosed}
              onChange={(e) => setShowClosed(e.target.checked)}
            />
            {isFood ? "Show served / cancelled" : "Show handed over / cancelled"}
          </label>
        }
      >
        {viewMode === "grid" && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(["active", "new", "accepted", "preparing", "ready"] as const).map((st) => (
              <Button
                key={st}
                type="button"
                size="sm"
                variant={statusFilter === st ? "secondary" : "ghost"}
                className="h-9 text-xs capitalize"
                onClick={() => setStatusFilter(st)}
              >
                {st === "active" ? "All active" : ticketStatusLabelForBusiness(st, catMeta)}
              </Button>
            ))}
          </div>
        )}

        {tickets.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            No {showClosed ? "" : "active "}tickets in this queue. Place a POS or online order to
            route items here automatically.
          </p>
        ) : viewMode === "board" ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {BOARD_LANES.map((lane) => {
              const laneTickets = tickets.filter((t) => t.status === lane.id);
              const laneLabel =
                lane.id === "ready"
                  ? isFood
                    ? "Ready (Pass)"
                    : "Ready"
                  : ticketStatusLabelForBusiness(lane.id, catMeta);
              return (
                <div
                  key={lane.id}
                  className="space-y-3 rounded-2xl border border-border bg-muted/20 p-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {laneLabel}
                    </p>
                    <Badge variant="outline" className="tabular-nums">
                      {laneTickets.length}
                    </Badge>
                  </div>
                  {laneTickets.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">Clear</p>
                  ) : (
                    <div className="space-y-3">{laneTickets.map(renderTicketCard)}</div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {tickets.map(renderTicketCard)}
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

export function KotScreen(props: ModuleScreenProps) {
  return (
    <KitchenBarDisplayPanel
      businessId={props.businessId}
      defaultKind="kot"
      hubManaged={props.hubManaged ?? true}
    />
  );
}

export function BotScreen(props: ModuleScreenProps) {
  return (
    <KitchenBarDisplayPanel
      businessId={props.businessId}
      defaultKind="bot"
      hubManaged={props.hubManaged ?? true}
    />
  );
}
