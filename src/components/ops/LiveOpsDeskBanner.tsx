import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowUpRight,
  BedDouble,
  BellRing,
  Boxes,
  ChefHat,
  Clock,
  Headphones,
  Sparkles,
  Truck,
  Wine,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/manage/shared";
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
    <SectionCard title={title} description={description}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {visibleCards.map((c) => {
          const Icon = c.icon;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onJump(c.target)}
              className={`group flex h-full cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition-all duration-150 hover:border-primary/50 hover:bg-surface-alt/80 ${
                c.alert ? "border-warning/50 bg-warning-container/40" : "border-border/80 bg-card shadow-[var(--shadow-card)]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-3.5" aria-hidden />
                  </span>
                  {c.label}
                </span>
                {c.alert && c.value > 0 && (
                  <Badge variant="warning" className="text-[10px]">
                    <AlertTriangle className="mr-0.5 size-2.5" /> Live
                  </Badge>
                )}
              </div>
              <p className="mt-3 font-display text-2xl font-bold tabular-nums">{c.value}</p>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="truncate text-xs text-muted-foreground">{c.hint}</span>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-primary opacity-80 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100">
                  Open <ArrowUpRight className="size-3" aria-hidden />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </SectionCard>
  );
}
