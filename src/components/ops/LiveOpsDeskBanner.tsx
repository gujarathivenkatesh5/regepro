import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { type NavIconComponent } from "@/lib/nav-icons";
import {
  AlertTriangle,
  ArrowRight,
  BedDouble,
  BellRing,
  Boxes,
  Camera,
  ChefHat,
  Clock,
  FolderKanban,
  GitBranch,
  Headphones,
  Package,
  RefreshCw,
  Sparkles,
  Truck,
  Volume2,
  VolumeX,
  Wine,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBusinessCategoryMeta } from "@/components/ops/common";
import { getCategorySpecialisation } from "@/lib/business-category-specialisation";
import { getStaffOpsPulse } from "@/lib/ops-suite.functions";
import { playNotificationSound, unlockNotificationAudio } from "@/lib/notification-sound";

interface LiveOpsDeskBannerProps {
  businessId: string;
  onJump: (view: string) => void;
  allowed?: (target: string) => boolean;
  title?: string;
  description?: string;
}

const AUDIO_STORAGE_KEY = "rgp:live-ops-audio-alert";

function readAudioPref(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(AUDIO_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeAudioPref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUDIO_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Private browsing / quota exceeded
  }
}

function formatAgo(seconds: number): string {
  if (seconds < 60) return `Updated ${Math.max(0, seconds)}s ago`;
  const mins = Math.floor(seconds / 60);
  return `Updated ${mins}m ago`;
}

/**
 * Real-time role-aware operational status strip for staff (/work/$staffId) and owner dashboards.
 * Shows only counters the signed-in person is permitted to view (enforced server-side).
 */
export function LiveOpsDeskBanner({
  businessId,
  onJump,
  allowed,
  title,
  description = "Auto-refreshes every 15 seconds. Shows only the boards available to your role.",
}: LiveOpsDeskBannerProps) {
  const catMeta = useBusinessCategoryMeta(businessId);
  const spec = getCategorySpecialisation(
    catMeta.businessType || null,
    catMeta.industryCategory || catMeta.customBusinessTypeName || null,
  );
  const resolvedTitle = title ?? `${spec.icon} ${spec.sectorBadge} · Live desk`;
  const pulseFn = useServerFn(getStaffOpsPulse);
  const q = useQuery({
    queryKey: ["staff-ops-pulse", businessId],
    queryFn: () => pulseFn({ data: { businessId } }),
    refetchInterval: 15_000,
  });

  const [audioEnabled, setAudioEnabled] = useState<boolean>(() => readAudioPref());
  const [alertsOnly, setAlertsOnly] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const prevPulseRef = useRef<{
    businessId: string;
    kotNew: number;
    waiterCalls: number;
    dispatchReady: number;
  } | null>(null);

  useEffect(() => {
    if (!q.dataUpdatedAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [q.dataUpdatedAt]);

  useEffect(() => {
    const p = q.data;
    if (!p) return;
    const kotNew = p.kot?.newCount ?? 0;
    const waiterCalls = p.waiterCalls ?? 0;
    const dispatchReady = p.dispatch?.ready ?? 0;
    const prev = prevPulseRef.current;

    if (prev && prev.businessId === businessId && audioEnabled) {
      if (waiterCalls > prev.waiterCalls) {
        void playNotificationSound("waiter_call", { force: true });
      } else if (kotNew > prev.kotNew) {
        void playNotificationSound("kitchen", { force: true });
      } else if (dispatchReady > prev.dispatchReady) {
        void playNotificationSound("order", { force: true });
      }
    }

    prevPulseRef.current = { businessId, kotNew, waiterCalls, dispatchReady };
  }, [q.data, businessId, audioEnabled]);

  function toggleAudio() {
    const next = !audioEnabled;
    setAudioEnabled(next);
    writeAudioPref(next);
    if (next) {
      void unlockNotificationAudio().then(() =>
        playNotificationSound("notification", { force: true }),
      );
    }
  }

  if (q.isError && !q.data) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs text-destructive"
      >
        <span>Couldn&apos;t load live operations desk counters.</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-7 text-xs"
          onClick={() => void q.refetch()}
        >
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
    icon: NavIconComponent;
  }[] = [];

  if (p.kot) {
    const activeKot = p.kot.newCount + p.kot.accepted + p.kot.preparing + p.kot.ready;
    cards.push({
      id: "kot",
      label: "Kitchen (KOT)",
      value: activeKot,
      hint: `${p.kot.newCount} new · ${p.kot.preparing} in prep · ${p.kot.ready} ready`,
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
    const jobLabel =
      spec.businessType === "automotive"
        ? "Workshop job cards"
        : spec.businessType === "beauty_personal_care"
          ? "Stylist jobs & packages"
          : spec.businessType === "healthcare_wellness"
            ? "Care work orders"
            : "Service & custom work";
    cards.push({
      id: "jobs",
      label: jobLabel,
      value: p.serviceJobsOpen,
      hint: `Open ${spec.sessionNoun.toLowerCase()}s`,
      target: "service_jobs",
      icon: Wrench,
    });
  }
  if (p.projectsActive !== null && p.projectsActive !== undefined) {
    cards.push({
      id: "projects",
      label: `Active ${spec.projectNoun.split("/")[0]?.trim() || "Project"}s`,
      value: p.projectsActive,
      hint: `${p.sessionsActive ?? 0} scheduled ${spec.sessionNoun.split("/")[0]?.trim().toLowerCase() || "session"}(s)`,
      target: "projects",
      alert: (p.sessionsActive ?? 0) > 0,
      icon: FolderKanban,
    });
  }
  if (p.shootsActive !== null && p.shootsActive !== undefined) {
    cards.push({
      id: "shoots",
      label:
        spec.businessType === "events_entertainment"
          ? "Active events & stages"
          : "Active shoots",
      value: p.shootsActive,
      hint: "Scheduled crew & delivery",
      target: "shoots",
      icon: Camera,
    });
  }
  if (p.workflowsOpen !== null && p.workflowsOpen !== undefined) {
    cards.push({
      id: "workflows",
      label: "Custom workflows",
      value: p.workflowsOpen,
      hint: "In progress items",
      target: "workflows",
      icon: GitBranch,
    });
  }
  if (p.assetsOut !== null && p.assetsOut !== undefined) {
    cards.push({
      id: "assets",
      label:
        spec.businessType === "automotive" || spec.businessType === "home_services_repairs"
          ? "Assigned tools & bays"
          : spec.businessType === "healthcare_wellness"
            ? "Allocated equipment"
            : "Reserved resources & kits",
      value: p.assetsOut,
      hint: "Reserved / checked out",
      target: "universal_workspace",
      icon: Package,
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

  const alertCount = visibleCards.filter((c) => Boolean(c.alert && c.value > 0)).length;
  const displayedCards = alertsOnly
    ? visibleCards.filter((c) => Boolean(c.alert && c.value > 0))
    : visibleCards;
  const updatedSec = q.dataUpdatedAt ? Math.floor((nowMs - q.dataUpdatedAt) / 1000) : 0;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-normal text-foreground">{resolvedTitle}</h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {q.dataUpdatedAt > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-alt px-2.5 py-1 text-[11px] font-medium tabular-nums">
              <Clock className="size-3" aria-hidden />
              {q.isFetching ? "Updating…" : formatAgo(updatedSec)}
            </span>
          )}
          <Button
            type="button"
            variant={alertsOnly ? "secondary" : "outline"}
            size="sm"
            className="min-h-8 text-xs font-medium"
            aria-pressed={alertsOnly}
            onClick={() => setAlertsOnly((prev) => !prev)}
          >
            <AlertTriangle className="size-3.5" aria-hidden />
            Alerts only{alertCount > 0 ? ` (${alertCount})` : ""}
          </Button>
          <Button
            type="button"
            variant={audioEnabled ? "secondary" : "outline"}
            size="sm"
            className="min-h-8 text-xs font-medium"
            aria-pressed={audioEnabled}
            onClick={toggleAudio}
          >
            {audioEnabled ? (
              <Volume2 className="size-3.5 text-primary" aria-hidden />
            ) : (
              <VolumeX className="size-3.5" aria-hidden />
            )}
            Audio {audioEnabled ? "on" : "off"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-8 text-xs font-medium"
            disabled={q.isFetching}
            onClick={() => void q.refetch({ cancelRefetch: false })}
          >
            <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} aria-hidden />{" "}
            Refresh
          </Button>
        </div>
      </div>
      {displayedCards.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
          <span>All clear — no active alerts across your visible boards.</span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-7 text-xs"
            onClick={() => setAlertsOnly(false)}
          >
            Show all boards
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {displayedCards.map((c) => {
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
      )}
    </section>
  );
}
