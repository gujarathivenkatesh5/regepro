import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { Gift, Loader2, RotateCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CARD,
  CardActivity,
  CardFace,
  CardFigure,
  CounterCode,
} from "@/components/loyalty/CustomerCardParts";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getPublicSpinCard, playPublicSpinWheel } from "@/lib/stamppass-public.functions";
import { prizeOddsPercent } from "@/lib/stamppass-rules";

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
  const [card, setCard] = useState(initial);
  const [qr, setQr] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<{ title: string; blank: boolean } | null>(null);

  useEffect(() => {
    setCard(initial);
    setResult(null);
    setSpinning(false);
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

  if (!card) return <Unavailable what="This spin card" />;

  const cost = Math.max(1, card.visits_per_spin);
  const ready = card.visits_balance >= cost;
  const canSpinNow = card.active && !card.frozen && card.allow_phone_spin && ready;
  const needed = Math.max(0, cost - card.visits_balance);
  const odds = prizeOddsPercent(card.prizes);
  const pendingGifts = card.gifts.filter((g) => !g.redeemed_at);

  async function onSpin() {
    if (!card || spinning || !canSpinNow) return;
    setSpinning(true);
    setResult(null);
    try {
      const r = await playFn({ data: { code: card.code } });
      setResult({ title: r.prize.title, blank: r.blank });
      setCard((prev) =>
        prev
          ? {
              ...prev,
              visits_balance: r.balance,
              total_spins: prev.total_spins + 1,
              ...(r.giftId
                ? {
                    gifts: [
                      {
                        id: r.giftId,
                        title: r.prize.title,
                        redeemed_at: null,
                        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
                      },
                      ...prev.gifts,
                    ],
                  }
                : {}),
              history: [
                {
                  title: r.prize.title,
                  tx_type: "spin",
                  amount: -cost,
                  at: new Date().toISOString(),
                },
                ...prev.history,
              ],
            }
          : prev,
      );
      if (r.blank) toast(r.prize.title);
      else toast.success(`You won: ${r.prize.title}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not spin right now.");
    } finally {
      setSpinning(false);
    }
  }

  return (
    <PublicShell
      title={card.business_name}
      subtitle={`Hi ${card.first_name}, here is your Spin-to-Win card`}
    >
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
        <Button
          type="button"
          variant={canSpinNow ? "hero" : "outline"}
          className="h-12 w-full rounded-lg font-semibold"
          disabled={!canSpinNow || spinning}
          onClick={() => void onSpin()}
        >
          {spinning ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <RotateCw className="size-4" aria-hidden />
          )}
          {spinning
            ? "Spinning…"
            : canSpinNow
              ? `Spin now (${cost} visit${cost > 1 ? "s" : ""})`
              : !card.allow_phone_spin
                ? "Ask at the counter to spin"
                : !card.active
                  ? "Programme paused"
                  : card.frozen
                    ? "Card on hold"
                    : `Need ${needed} more visit${needed > 1 ? "s" : ""} to spin`}
        </Button>
      </CardFace>

      {result && (
        <div
          role="status"
          className={`flex items-center gap-3 rounded-2xl border p-4 ${
            result.blank
              ? "border-border bg-card"
              : "border-success/40 bg-success/10"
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
                : "Show this card at the counter to claim your prize."}
            </p>
          </div>
        </div>
      )}

      {pendingGifts.length > 0 && (
        <section className={`${CARD} grid gap-2`} aria-label="Prizes ready to claim">
          <div className="flex items-center gap-2">
            <Gift className="size-4 text-success" aria-hidden />
            <h2 className="text-sm font-semibold">Prizes ready to claim</h2>
          </div>
          <ul className="divide-y divide-border text-sm">
            {pendingGifts.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate font-medium">{g.title}</span>
                <Badge variant="secondary" className="shrink-0 tabular-nums">
                  Until {new Date(g.expires_at).toLocaleDateString()}
                </Badge>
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
                <span className="min-w-0 truncate">{p.title}</span>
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
    </PublicShell>
  );
}
