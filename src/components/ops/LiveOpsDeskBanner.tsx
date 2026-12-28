import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  BedDouble,
  BellRing,
  Boxes,
  ChefHat,
  Clock,
  Headphones,
  RefreshCw,
  Sparkles,
  Truck,
  Wine,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getStaffOpsPulse } from "@/lib/ops-suite.functions";

interface LiveOpsDeskBannerProps {
  businessId: string;
  onJump: (view: string) => void;
  allowed?: (target: string) => boolean;
  title?: string;
  description?: string;
}

/**
 * Real-time role-aware operational status strip for staff (/work/$staffId) and owner dashboards.
 * Shows only counters the signed-in person is permitted to view (enforced server-side).
 */
export function LiveOpsDeskBanner({
  businessId,
  onJump,
  allowed,
  title = "Live operations desk",
  description = "Auto-refreshes every 15 seconds. Shows only the boards available to your role.",
}: LiveOpsDeskBannerProps) {
  const pulseFn = useServerFn(getStaffOpsPulse);
  const q = useQuery({
    queryKey: ["staff-ops-pulse", businessId],
    queryFn: () => pulseFn({ data: { businessId } }),
    refetchInterval: 15_000,
  });

  if (q.isError && !q.data) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs text-destructive">
        <span>Couldn&apos;t load live operations desk counters.</span>
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void q.refetch()}>
          <RefreshCw className="size-3" /> Retry
        </Button>
      </div>
    );
  }
  const p = q.data;
  if (!p) return null;

  const cards: {
    id: string;
    label: string;
    value: number;
    hint: string;
    target: string;
    alert?: boolean;
    icon: typeof ChefHat;
  }[] = [];

  if (p.kot) {
    const activeKot = p.kot.newCount + p.kot.accepted + p.kot.preparing + p.kot.ready;
    cards.push({
      id: "kot",
      label: "Kitchen (KOT)",
      value: activeKot,
      hint: `${p.kot.newCount} new · ${p.kot.preparing} cooking · ${p.kot.ready} ready`,
      target: "kds_kot",
      alert: p.kot.delayed > 0 || p.kot.newCount > 0,
      icon: ChefHat,
    });
  }
  if (p.bot) {
    cards.push({
      id: "bot",
      label: "Bar (BOT)",
      value: p.bot.active,
      hint: `${p.bot.ready} ready to serve`,
      target: "kds_bot",
      alert: p.bot.ready > 0,
      icon: Wine,
    });
  }
  if (p.waiterCalls !== null) {
    cards.push({
      id: "waiter",
      label: "Waiter & bill calls",
      value: p.waiterCalls,
      hint: p.waiterCalls > 0 ? "Needs attention" : "All clear",
      target: "runner_pass",
      alert: p.waiterCalls > 0,
      icon: BellRing,
    });
  }
  if (p.dispatch) {
    cards.push({
      id: "dispatch",
      label: "Pickup & delivery",
      value: p.dispatch.active,
      hint: `${p.dispatch.ready} ready for handoff`,
      target: "dispatch_board",
      alert: p.dispatch.ready > 0,
      icon: Truck,
    });
  }
  if (p.rooms) {
    cards.push({
      id: "rooms",
      label: "Front desk stays",
      value: p.rooms.arrivalsToday + p.rooms.departuresToday,
      hint: `${p.rooms.arrivalsToday} in · ${p.rooms.departuresToday} out · ${p.rooms.enquiries} enquiries`,
      target: "rooms",
      alert: p.rooms.enquiries > 0,
      icon: BedDouble,
    });
  }
  if (p.housekeepingOpen !== null) {
    cards.push({
      id: "housekeeping",
      label: "Housekeeping queue",
      value: p.housekeepingOpen,
      hint: p.housekeepingOpen > 0 ? "Pending turnovers" : "All clean",
      target: "housekeeping",
      icon: Sparkles,
    });
  }
  if (p.queueWaiting !== null) {
    cards.push({
      id: "queue",
      label: "Queue waiting",
      value: p.queueWaiting,
      hint: p.queueWaiting > 0 ? "Tokens in line" : "No line",
      target: "queue",
      icon: Clock,
    });
  }
  if (p.serviceJobsOpen !== null) {
    cards.push({
      id: "jobs",
      label: "Service job cards",
      value: p.serviceJobsOpen,
      hint: "Open work orders",
      target: "service_jobs",
      icon: Wrench,
    });
  }
  if (p.ticketsOpen !== null) {
    cards.push({
      id: "tickets",
      label: "Support tickets",
      value: p.ticketsOpen,
      hint: "Open / waiting",
      target: "tickets",
      icon: Headphones,
    });
  }
  if (p.lowStockCount !== null) {
    cards.push({
      id: "stock",
      label: "Low stock items",
      value: p.lowStockCount,
      hint: p.lowStockCount > 0 ? "Reorder soon" : "Stock healthy",
      target: "stock",
      alert: p.lowStockCount > 0,
      icon: Boxes,
    });
  }

  const visibleCards = allowed ? cards.filter((c) => allowed(c.target)) : cards;
  if (visibleCards.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-normal text-foreground">{title}</h2>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>{description}</span>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs font-medium"
            disabled={q.isFetching}
            onClick={() => void q.refetch({ cancelRefetch: false })}
          >
            <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {visibleCards.map((c) => {
          const Icon = c.icon;
          const highlighted = c.alert && c.value > 0;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onJump(c.target)}
              className={`group flex h-full cursor-pointer flex-col justify-between rounded-xl border p-5 text-left transition-colors duration-150 hover:border-primary ${
                highlighted
                  ? "border-warning/40 bg-warning-container"
                  : "border-border bg-card"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-alt text-primary">
                  <Icon className="size-4" aria-hidden />
                </span>
                <ArrowRight
                  className="size-4 shrink-0 text-primary transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden
                />
              </div>
              <div className="mt-4">
                <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
                <p className="mt-1 font-display text-2xl font-normal tabular-nums text-foreground">
                  {c.value}
                </p>
                <p className="mt-1 truncate text-xs text-muted-foreground">{c.hint}</p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
