import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, ChefHat, Clock, Printer, RefreshCw, Wine, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/manage/shared";
import {
  advanceKotTicketStatus,
  getOpsWorkspace,
  rejectKotItem,
  reprintKotTicket,
} from "@/lib/ops-suite.functions";
import { isTicketDelayed, TICKET_NEXT_STATUS } from "@/lib/ops-suite-rules";
import type { ModuleScreenProps } from "./registry";

export function KitchenBarDisplayPanel({
  businessId,
  defaultKind = "kot",
}: {
  businessId: string;
  defaultKind?: "kot" | "bot";
}) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<"kot" | "bot" | "all">(defaultKind);
  const [showClosed, setShowClosed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const loadFn = useServerFn(getOpsWorkspace);
  const advanceFn = useServerFn(advanceKotTicketStatus);
  const rejectItemFn = useServerFn(rejectKotItem);
  const reprintFn = useServerFn(reprintKotTicket);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
    refetchInterval: 5000,
  });

  const tickets = (q.data?.tickets ?? []).filter((t) => {
    if (kind !== "all" && t.ticket_kind !== kind) return false;
    if (!showClosed && (t.status === "served" || t.status === "cancelled")) return false;
    return true;
  });

  async function act(key: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(okMsg);
      await qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update ticket");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={kind === "kot" ? "hero" : "outline"}
            onClick={() => setKind("kot")}
          >
            <ChefHat className="size-4" /> Kitchen (KOT)
          </Button>
          <Button
            size="sm"
            variant={kind === "bot" ? "hero" : "outline"}
            onClick={() => setKind("bot")}
          >
            <Wine className="size-4" /> Bar &amp; Drinks (BOT)
          </Button>
          <Button
            size="sm"
            variant={kind === "all" ? "hero" : "outline"}
            onClick={() => setKind("all")}
          >
            All Stations
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={showClosed}
              onChange={(e) => setShowClosed(e.target.checked)}
            />
            Show served / cancelled
          </label>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Active KOTs</p>
          <p className="text-2xl font-bold tabular-nums">{q.data?.analytics.activeKotCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Active BOTs</p>
          <p className="text-2xl font-bold tabular-nums">{q.data?.analytics.activeBotCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Avg Prep Time</p>
          <p className="text-2xl font-bold tabular-nums">
            {q.data?.analytics.avgPrepMin ?? 0} <span className="text-sm font-normal">min</span>
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Delayed Now</p>
          <p className="text-2xl font-bold text-destructive tabular-nums">
            {
              tickets.filter((t) => isTicketDelayed(t.created_at, t.target_prep_min, t.status))
                .length
            }
          </p>
        </div>
      </div>

      <SectionCard
        title={kind === "bot" ? "Bar Display System (BOT)" : "Live Kitchen Display System (KOT)"}
        description="Touch-ready station tickets auto-refresh every 5 seconds. Every accept, delay, rejection, and reprint is logged."
      >
        {tickets.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            No {showClosed ? "" : "active "}tickets in this queue. Place a POS or QR table order to
            route items here automatically.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {tickets.map((t) => {
              const delayed = isTicketDelayed(t.created_at, t.target_prep_min, t.status);
              const elapsed = Math.max(
                0,
                Math.floor((Date.now() - new Date(t.created_at).getTime()) / 60_000),
              );
              const next = TICKET_NEXT_STATUS[t.status];
              return (
                <article
                  key={t.id}
                  className={`flex flex-col gap-3 rounded-2xl border p-4 ${
                    delayed
                      ? "border-destructive bg-destructive/5"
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
                          {t.station_name}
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
                      <Badge variant={delayed ? "destructive" : "default"} className="capitalize">
                        {t.status}
                      </Badge>
                      <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground tabular-nums">
                        {delayed && <AlertTriangle className="size-3 text-destructive" />}
                        <Clock className="size-3" /> {elapsed}m / {t.target_prep_min}m
                      </p>
                    </div>
                  </div>

                  <ul className="divide-y divide-border text-sm">
                    {t.items.map((it) => (
                      <li key={it.id} className="flex items-start justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p
                            className={`font-medium ${
                              it.status === "rejected" || it.status === "cancelled"
                                ? "line-through opacity-50"
                                : ""
                            }`}
                          >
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
                        {t.status !== "served" &&
                          t.status !== "cancelled" &&
                          it.status !== "ready" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs text-destructive"
                              title="Reject item"
                              onClick={() => {
                                const reason = window.prompt(
                                  `Reason for rejecting ${it.item_name}?`,
                                );
                                if (reason) {
                                  void act(
                                    it.id,
                                    () =>
                                      rejectItemFn({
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
                      </li>
                    ))}
                  </ul>

                  {t.note && (
                    <p className="rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs">
                      Note: {t.note}
                    </p>
                  )}

                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    {next && (
                      <Button
                        size="sm"
                        variant="hero"
                        className="flex-1 capitalize"
                        disabled={busy === t.id}
                        onClick={() =>
                          void act(
                            t.id,
                            () => advanceFn({ data: { businessId, ticketId: t.id, status: next } }),
                            `Ticket marked ${next}`,
                          )
                        }
                      >
                        Mark {next}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === t.id}
                      onClick={() =>
                        void act(
                          t.id,
                          () =>
                            reprintFn({ data: { businessId, ticketId: t.id } }).then(() => {
                              window.print();
                            }),
                          `Reprint logged (${t.reprint_count + 1})`,
                        )
                      }
                    >
                      <Printer className="size-3.5" />
                      {t.reprint_count > 0 ? ` (${t.reprint_count})` : ""}
                    </Button>
                    {t.status !== "served" && t.status !== "cancelled" && (
                      <Button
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
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

export function KotScreen(props: ModuleScreenProps) {
  return <KitchenBarDisplayPanel businessId={props.businessId} defaultKind="kot" />;
}

export function BotScreen(props: ModuleScreenProps) {
  return <KitchenBarDisplayPanel businessId={props.businessId} defaultKind="bot" />;
}
