import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import QRCode from "qrcode";
import { Check, ExternalLink, Flame, Pause, Trophy, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CARD,
  CardActivity,
  CardFace,
  CardFigure,
  CounterCode,
  cardAccent,
} from "@/components/loyalty/CustomerCardParts";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getPublicChallengeCard } from "@/lib/stamppass-public.functions";
import { buildChallengeCells, type ChallengeCellKind } from "@/lib/stamppass-rules";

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
  const card = Route.useLoaderData();
  const [qr, setQr] = useState("");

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
        <CardFigure
          value={`${card.balance} / ${card.days}`}
          unit="days"
          note={
            done
              ? "Challenge complete! Show this card at the counter to claim your reward."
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

        <div className="grid grid-cols-7 gap-1.5" aria-label="Streak progress">
          {cells.map((kind, i) => (
            <div
              key={`${kind}-${i}`}
              title={cellLabel(kind)}
              className={`grid aspect-square place-items-center rounded-lg border text-xs font-medium tabular-nums ${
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
                <Check className="size-3.5" aria-hidden />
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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/40 bg-success/10 p-4">
          <div className="flex items-center gap-3">
            <Trophy className="size-6 shrink-0 text-success" aria-hidden />
            <p className="text-sm font-medium">
              Reward ready: {card.reward}. Show this card at the counter.
            </p>
          </div>
          {card.finish_url && (
            <Button asChild size="sm" variant="outline">
              <a href={card.finish_url} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" aria-hidden />{" "}
                {card.finish_label || "Open reward"}
              </a>
            </Button>
          )}
        </div>
      )}

      {!done && card.lost_streak > 0 && (
        <p className={`${CARD} text-center text-sm text-muted-foreground`}>
          Your previous {card.lost_streak}-day streak reset after missed open days. Check in at the
          counter to start a fresh streak.
        </p>
      )}
      {!card.active && (
        <p className={`${CARD} text-center text-sm text-muted-foreground`}>
          This challenge is paused. Your progress is kept.
        </p>
      )}
      {card.frozen && (
        <p className={`${CARD} text-center text-sm text-muted-foreground`}>
          This card is on hold, so check-ins are paused for now.
        </p>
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
    </PublicShell>
  );
}
