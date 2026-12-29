import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { Check, ExternalLink, Flame, Pause, Stamp, Trophy, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SwipeToUse } from "@/components/loyalty/SwipeToUse";
import { LiveUsedProof } from "@/components/loyalty/LiveUsedProof";
import {
  CardActivity,
  CardFace,
  CardFigure,
  CounterCode,
  cardAccent,
} from "@/components/loyalty/CustomerCardParts";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import {
  getPublicChallengeCard,
  redeemPublicChallengeReward,
} from "@/lib/stamppass-public.functions";
import { buildChallengeCells, type ChallengeCellKind } from "@/lib/stamppass-rules";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";
import { playNotificationSound } from "@/lib/notification-sound";

export const Route = createFileRoute("/challenge/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) =>
    /^[A-Za-z0-9]{6,12}$/.test(params.code)
      ? getPublicChallengeCard({ data: { code: params.code } })
      : null,
  head: ({ loaderData }) =>
    publicHead(
      loaderData
        ? `${loaderData.program_name} — ${loaderData.business_name}`
        : "My challenge card",
      "Your challenge streak progress card.",
    ),
  errorComponent: () => <Unavailable what="This challenge card" />,
  notFoundComponent: () => <Unavailable what="This challenge card" />,
  component: ChallengeCardPage,
});

function cellLabel(kind: ChallengeCellKind): string {
  if (kind === "c") return "Checked in";
  if (kind === "r") return "Rest day";
  if (kind === "w") return "Pending";
  if (kind === "x") return "Closed";
  if (kind === "t") return "Today";
  return "Upcoming";
}

function ChallengeCardPage() {
  const initial = Route.useLoaderData();
  const redeemFn = useServerFn(redeemPublicChallengeReward);
  const [card, setCard] = useState(initial);
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const [proof, setProof] = useState<string | null>(null);
  useBusinessPageTheme(card?.business_id ?? null);

  useEffect(() => {
    setCard(initial);
  }, [initial]);

  useEffect(() => {
    if (!card) {
      setQr("");
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(window.location.href.split("?")[0] ?? window.location.href, {
      width: 480,
      margin: 1,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch(() => {
        if (!cancelled) setQr("");
      });
    return () => {
      cancelled = true;
    };
  }, [card?.code]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!card) return <Unavailable what="This challenge card" />;

  const done = card.balance >= card.days;
  const pct = Math.min(100, Math.round((card.balance / Math.max(1, card.days)) * 100));
  const checkedToday = card.progress.log?.[card.today_str] === "c";
  const accent = cardAccent(card.color);
  const canPhoneRedeem = done && card.active && !card.frozen && card.allow_phone_redeem === true;
  const cells = buildChallengeCells({
    rules: {
      days: card.days,
      restPer: card.rest_per,
      restDays: card.rest_days,
      closedDays: card.closed_days,
    },
    progress: card.progress,
    todayStr: card.today_str,
  });

  const ringRadius = 56;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - pct / 100);

  async function onClaim() {
    if (!card || busy || !canPhoneRedeem) return;
    setBusy(true);
    try {
      let latestCoords: CapturedGps;
      try {
        latestCoords = await captureDeviceGps({ enableHighAccuracy: true, maximumAgeMs: 5_000, timeoutMs: 10_000 });
        setCoords(latestCoords);
      } catch (gpsErr) {
        if (coords && !(gpsErr instanceof Error && gpsErr.message.toLowerCase().includes("blocked"))) {
          latestCoords = coords;
        } else {
          throw gpsErr;
        }
      }
      const r = await redeemFn({ data: { code: card.code, coords: latestCoords } });
      setCard((prev) =>
        prev
          ? {
              ...prev,
              balance: 0,
              completed_count: r.completedCount,
              progress: { finished: true },
            }
          : prev,
      );
      setProof(r.reward);
      void playNotificationSound("loyalty");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not claim challenge reward.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicShell
      title={card.business_name}
      subtitle={`Hi ${card.first_name}, here is your challenge streak`}
    >
      <CardFace
        label="Challenge streak card"
        eyebrow="Challenge streak"
        title={card.program_name}
        subtitle={`Reward: ${card.reward}`}
        color={card.color}
        logoUrl={card.logo_url}
        pill={card.frozen ? "On hold" : !card.active ? "Paused" : done ? "Complete" : `${pct}%`}
      >
        {/* Layout 1: Progress Ring */}
        {card.layout === "ring" ? (
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="relative grid size-36 place-items-center">
              <svg viewBox="0 0 132 132" className="size-full -rotate-90" aria-hidden>
                <circle cx="66" cy="66" r={ringRadius} fill="none" className="stroke-surface-alt" strokeWidth="10" />
                <circle
                  cx="66"
                  cy="66"
                  r={ringRadius}
                  fill="none"
                  stroke={card.color || "var(--primary)"}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-500"
                />
              </svg>
              <div className="absolute text-center tabular-nums">
                <p className="font-display text-3xl font-bold leading-none">{card.balance}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">of {card.days} days</p>
              </div>
            </div>
            <p className="text-center text-xs text-muted-foreground">
              {done ? "Complete! Claim your reward below." : `${Math.max(0, card.days - card.balance)} day(s) to go · ${card.rest_remaining} rest left`}
            </p>
          </div>
        ) : card.layout === "count" ? (
          /* Layout 2: Dramatic Day Counter */
          <div className="rounded-xl border border-border bg-surface-alt/60 p-5 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">Current streak</p>
            <p className="mt-1 font-display text-5xl font-bold tabular-nums text-foreground">
              {card.balance}
              <span className="text-xl font-normal text-muted-foreground"> / {card.days}</span>
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {cells.slice(0, 21).map((kind, i) => (
                <span
                  key={`${kind}-${i}`}
                  title={cellLabel(kind)}
                  className={`size-3 rounded-full ${kind === "c" ? "bg-primary" : kind === "t" ? "ring-2 ring-primary bg-primary/20" : kind === "r" ? "bg-warning/60" : "bg-border"}`}
                  style={kind === "c" ? accent?.bar : undefined}
                />
              ))}
            </div>
          </div>
        ) : (
          <>
            <CardFigure
              value={`${card.balance} / ${card.days}`}
              unit="days"
              note={
                done
                  ? "Challenge complete! Claim your reward below."
                  : checkedToday
                    ? "Today is checked in. Come back tomorrow to keep going."
                    : `${card.rest_remaining} rest day${card.rest_remaining === 1 ? "" : "s"} remaining (${card.rest_per === "week" ? "this week" : "total"}).`
              }
            />
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-surface-alt"
              role="progressbar"
              aria-valuenow={card.balance}
              aria-valuemin={0}
              aria-valuemax={card.days}
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${pct}%`, ...(accent?.bar ?? {}) }}
              />
            </div>

            {/* Layout 3: Calendar (with weekday headers) */}
            {card.layout === "calendar" && (
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </div>
            )}

            {/* Layout 3/4/5: Calendar, Stamps, and Weeks grids */}
            <div className="grid grid-cols-7 gap-1.5" aria-label="Streak progress">
              {cells.map((kind, i) => (
                <div
                  key={`${kind}-${i}`}
                  title={cellLabel(kind)}
                  className={`grid aspect-square place-items-center border text-xs font-medium tabular-nums ${
                    card.layout === "stamps" ? "rounded-full" : "rounded-lg"
                  } ${
                    kind === "c"
                      ? "border-primary/40 bg-primary text-primary-foreground"
                      : kind === "t"
                        ? "border-primary bg-primary/10 text-primary"
                        : kind === "r"
                          ? "border-border bg-muted text-muted-foreground"
                          : kind === "x"
                            ? "border-dashed border-border bg-transparent text-muted-foreground/60"
                            : "border-border bg-surface-alt text-muted-foreground/50"
                  }`}
                  style={kind === "c" ? accent?.fill : undefined}
                >
                  {kind === "c" ? (
                    card.layout === "stamps" ? (
                      <Stamp className="size-3.5" aria-hidden />
                    ) : (
                      <Check className="size-3.5" aria-hidden />
                    )
                  ) : kind === "r" ? (
                    <Pause className="size-3" aria-hidden />
                  ) : kind === "x" ? (
                    <X className="size-3" aria-hidden />
                  ) : (
                    <span>{i + 1}</span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary" className="gap-1">
            <Flame className="size-3" aria-hidden /> {checkedToday ? "Checked in today" : "Check in today"}
          </Badge>
          {card.completed_count > 0 && (
            <Badge variant="outline" className="gap-1 tabular-nums">
              <Trophy className="size-3" aria-hidden /> Completed {card.completed_count}×
            </Badge>
          )}
        </div>
      </CardFace>

      {done && (
        <div className="grid gap-3 rounded-2xl border border-success/40 bg-success-container/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Trophy className="size-6 shrink-0 text-success" aria-hidden />
              <p className="text-sm font-semibold">
                Reward ready: {card.reward}.
              </p>
            </div>
            {card.finish_url && (
              <Button asChild size="sm" variant="outline">
                <a href={card.finish_url} target="_blank" rel="noopener noreferrer">
                  {card.finish_label || "Open reward"} <ExternalLink className="size-3.5" />
                </a>
              </Button>
            )}
          </div>
          {canPhoneRedeem && (
            <>
              <PremisesLocationGate
                compact
                title="Verify store premises to claim"
                description="GPS confirms you are inside the business premises before claiming your reward."
                coords={coords}
                onCaptured={setCoords}
              />
              <SwipeToUse
                label={`Swipe to claim ${card.reward}`}
                busy={busy}
                onConfirm={onClaim}
              />
            </>
          )}
        </div>
      )}

      <CounterCode
        heading="Show this at the counter to check in today"
        qr={qr}
        alt="Challenge card QR code"
        code={card.code}
        note="Bookmark this page or add it to your home screen to keep your challenge streak."
      />

      {card.history.length > 0 && (
        <CardActivity
          title="Recent activity"
          items={card.history.map((h) => ({ text: h.title, at: h.at }))}
        />
      )}

      {proof && (
        <LiveUsedProof
          businessName={card.business_name}
          customerName={card.first_name}
          rewardTitle={proof}
          onClose={() => setProof(null)}
        />
      )}
    </PublicShell>
  );
}
