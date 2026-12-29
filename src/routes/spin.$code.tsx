import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { Gift, RotateCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { SpinWheel } from "@/components/loyalty/SpinWheel";
import { SwipeToUse } from "@/components/loyalty/SwipeToUse";
import { LiveUsedProof } from "@/components/loyalty/LiveUsedProof";
import {
  CARD,
  CardActivity,
  CardFace,
  CardFigure,
  CounterCode,
} from "@/components/loyalty/CustomerCardParts";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import {
  getPublicSpinCard,
  playPublicSpinWheel,
  redeemPublicGift,
} from "@/lib/stamppass-public.functions";
import { prizeOddsPercent } from "@/lib/stamppass-rules";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";
import { playNotificationSound, unlockNotificationAudio } from "@/lib/notification-sound";

export const Route = createFileRoute("/spin/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) =>
    /^[A-Za-z0-9]{6,12}$/.test(params.code)
      ? getPublicSpinCard({ data: { code: params.code } })
      : null,
  head: ({ loaderData }) =>
    publicHead(
      loaderData ? `${loaderData.program_name} — ${loaderData.business_name}` : "My spin card",
      "Your Spin-to-Win loyalty card.",
    ),
  errorComponent: () => <Unavailable what="This spin card" />,
  notFoundComponent: () => <Unavailable what="This spin card" />,
  component: SpinCardPage,
});

function SpinCardPage() {
  const initial = Route.useLoaderData();
  const playFn = useServerFn(playPublicSpinWheel);
  const claimGiftFn = useServerFn(redeemPublicGift);
  const [card, setCard] = useState(initial);
  const [qr, setQr] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);
  const [spinSeq, setSpinSeq] = useState(0);
  const [pendingOutcome, setPendingOutcome] = useState<{
    title: string;
    blank: boolean;
    balance: number;
    giftId: string | null;
    cost: number;
  } | null>(null);
  const [result, setResult] = useState<{ title: string; blank: boolean } | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const [proof, setProof] = useState<string | null>(null);
  useBusinessPageTheme(card?.business_id ?? null);

  useEffect(() => {
    setCard(initial);
    setResult(null);
    setSpinning(false);
    setTargetIndex(null);
    setPendingOutcome(null);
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

  const finishSpin = useCallback(() => {
    setSpinning(false);
    if (!pendingOutcome) return;
    const o = pendingOutcome;
    setPendingOutcome(null);
    setResult({ title: o.title, blank: o.blank });
    setCard((prev) =>
      prev
        ? {
            ...prev,
            visits_balance: o.balance,
            total_spins: prev.total_spins + 1,
            ...(o.giftId
              ? {
                  gifts: [
                    {
                      id: o.giftId,
                      title: o.title,
                      redeemed_at: null,
                      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
                    },
                    ...prev.gifts,
                  ],
                }
              : {}),
            history: [
              { title: o.title, tx_type: "spin", amount: -o.cost, at: new Date().toISOString() },
              ...prev.history,
            ],
          }
        : prev,
    );
    if (o.blank) toast(o.title);
    else {
      void playNotificationSound("loyalty");
      toast.success(`You won: ${o.title}`);
    }
  }, [pendingOutcome]);

  if (!card) return <Unavailable what="This spin card" />;

  const cost = Math.max(1, card.visits_per_spin);
  const ready = card.visits_balance >= cost;
  const canSpinNow = card.active && !card.frozen && card.allow_phone_spin && ready;
  const needed = Math.max(0, cost - card.visits_balance);
  const odds = prizeOddsPercent(card.prizes);
  const pendingGifts = card.gifts.filter((g) => !g.redeemed_at);
  const canPhoneAction =
    card.active && !card.frozen && card.allow_phone_spin && (ready || pendingGifts.length > 0);
  const isDoubleToday = Array.isArray(card.double_days) && card.double_days.includes(new Date().getDay());

  async function captureFreshCoords(): Promise<CapturedGps> {
    try {
      const fresh = await captureDeviceGps({ enableHighAccuracy: true, maximumAgeMs: 5_000, timeoutMs: 10_000 });
      setCoords(fresh);
      return fresh;
    } catch (gpsErr) {
      if (coords && !(gpsErr instanceof Error && gpsErr.message.toLowerCase().includes("blocked"))) {
        return coords;
      }
      throw gpsErr;
    }
  }

  async function onSpin() {
    if (!card || spinning || !canSpinNow) return;
    void unlockNotificationAudio();
    setSpinning(true);
    setResult(null);
    try {
      const latestCoords = await captureFreshCoords();
      const r = await playFn({ data: { code: card.code, coords: latestCoords } });
      setPendingOutcome({
        title: r.prize.title,
        blank: r.blank,
        balance: r.balance,
        giftId: r.giftId,
        cost,
      });
      setTargetIndex(r.prizeIndex);
      setSpinSeq((n) => n + 1);
    } catch (e) {
      setSpinning(false);
      toast.error(e instanceof Error ? e.message : "Could not spin right now.");
    }
  }

  async function onClaimGift(giftId: string) {
    if (!card || claimingId) return;
    setClaimingId(giftId);
    try {
      const latestCoords = await captureFreshCoords();
      const r = await claimGiftFn({ data: { code: card.code, giftId, coords: latestCoords } });
      setCard((prev) =>
        prev
          ? {
              ...prev,
              gifts: prev.gifts.map((g) =>
                g.id === giftId ? { ...g, redeemed_at: r.redeemedAt } : g,
              ),
            }
          : prev,
      );
      setProof(r.title);
      void playNotificationSound("loyalty");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not claim gift.");
    } finally {
      setClaimingId(null);
    }
  }

  return (
    <PublicShell
      title={card.business_name}
      subtitle={`Hi ${card.first_name}, here is your Spin-to-Win card`}
    >
      {isDoubleToday && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-warning/35 bg-warning-container px-3 py-2 text-xs font-semibold text-warning">
          <Sparkles className="size-4" aria-hidden /> Today is a 2× Double Visits day!
        </div>
      )}
      {canPhoneAction && (
        <PremisesLocationGate
          compact
          title="Verify store premises to spin or claim"
          description="GPS confirms you are inside the business premises before spinning or claiming a prize."
          coords={coords}
          onCaptured={setCoords}
        />
      )}
      <CardFace
        label="Spin-to-Win card"
        eyebrow="Spin-to-Win"
        title={card.program_name}
        subtitle={`${cost} visit${cost > 1 ? "s" : ""} per spin`}
        color={card.color}
        logoUrl={card.logo_url}
        pill={card.frozen ? "On hold" : !card.active ? "Paused" : ready ? "Ready to spin" : `${needed} to go`}
      >
        <CardFigure
          value={card.visits_balance}
          unit={`visit${card.visits_balance === 1 ? "" : "s"}`}
          note={
            card.total_spins > 0
              ? `${card.total_spins} spin${card.total_spins === 1 ? "" : "s"} played so far.`
              : card.description || "Collect visits to unlock a spin."
          }
        />

        {card.prizes.length > 0 && (
          <div className="py-2">
            <SpinWheel
              prizes={card.prizes}
              accentColor={card.color}
              spinning={spinning}
              targetIndex={targetIndex}
              spinSeq={spinSeq}
              disabled={!canSpinNow}
              onSpinClick={() => void onSpin()}
              onSpinEnd={finishSpin}
            />
            <p className="mt-2 text-center text-xs text-muted-foreground">
              {spinning
                ? "Drawing your prize on the server…"
                : canSpinNow
                  ? `Tap SPIN to play (${cost} visit${cost > 1 ? "s" : ""})`
                  : !card.allow_phone_spin
                    ? "Ask counter staff to spin this wheel for you."
                    : !card.active
                      ? "This programme is paused."
                      : card.frozen
                        ? "This card is on hold."
                        : `Need ${needed} more visit${needed > 1 ? "s" : ""} to unlock a spin.`}
            </p>
          </div>
        )}
      </CardFace>

      {result && (
        <div
          role="status"
          className={`flex items-center gap-3 rounded-2xl border p-4 ${
            result.blank ? "border-border bg-card" : "border-success/40 bg-success-container/60"
          }`}
        >
          {result.blank ? (
            <RotateCw className="size-6 shrink-0 text-muted-foreground" aria-hidden />
          ) : (
            <Sparkles className="size-6 shrink-0 text-success" aria-hidden />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {result.blank ? result.title : `You won: ${result.title}`}
            </p>
            <p className="text-xs text-muted-foreground">
              {result.blank
                ? "Collect more visits for your next spin."
                : "Swipe below when you're at the counter to collect your prize."}
            </p>
          </div>
        </div>
      )}

      {pendingGifts.length > 0 && (
        <section className={`${CARD} grid gap-3`} aria-label="Prizes ready to claim">
          <div className="flex items-center gap-2">
            <Gift className="size-4 text-success" aria-hidden />
            <h2 className="text-sm font-semibold">Prizes ready to claim</h2>
          </div>
          <ul className="grid gap-3 text-sm">
            {pendingGifts.map((g) => (
              <li key={g.id} className="grid gap-2 rounded-xl border border-border bg-surface-alt/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-medium">{g.title}</span>
                  <Badge variant="secondary" className="shrink-0 tabular-nums">
                    Until {new Date(g.expires_at).toLocaleDateString()}
                  </Badge>
                </div>
                {card.allow_phone_spin && card.active && !card.frozen && (
                  <SwipeToUse
                    label={`Swipe to collect ${g.title}`}
                    busy={claimingId === g.id}
                    onConfirm={() => onClaimGift(g.id)}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {card.prizes.length > 0 && (
        <section className={`${CARD} grid gap-2`} aria-label="Wheel prizes">
          <h2 className="text-sm font-semibold">Prizes on this wheel</h2>
          <ul className="divide-y divide-border text-sm">
            {card.prizes.map((p, i) => (
              <li key={`${p.title}-${i}`} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0 truncate">
                  {p.title}
                  {p.blank && <span className="ml-1.5 text-[11px] text-muted-foreground">(no prize)</span>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {odds[i] ?? 0}%
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <CounterCode
        heading="Show this at the counter to earn visits or claim prizes"
        qr={qr}
        alt="Spin card QR code"
        code={card.code}
        note="Bookmark this page or add it to your home screen to keep your spin card."
      />

      {card.history.length > 0 && (
        <CardActivity
          title="Recent activity"
          items={card.history.map((h) => ({
            text: `${h.title}${h.amount > 0 ? ` (+${h.amount})` : h.amount < 0 ? ` (${h.amount})` : ""}`,
            at: h.at,
          }))}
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
