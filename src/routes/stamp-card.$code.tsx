import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { Gift, Sparkles, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ShareWithFriend } from "@/components/loyalty/ShareWithFriend";
import { AddToWallet } from "@/components/loyalty/AddToWallet";
import { StampCardFace } from "@/components/loyalty/StampCardFace";
import { SwipeToUse } from "@/components/loyalty/SwipeToUse";
import { LiveUsedProof } from "@/components/loyalty/LiveUsedProof";
import { CARD, CounterCode } from "@/components/loyalty/CustomerCardParts";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getStampCard, recordLoyaltyShareEvent } from "@/lib/loyalty-public.functions";
import { redeemPublicStampReward } from "@/lib/stamppass-public.functions";

export const Route = createFileRoute("/stamp-card/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) => (/^[A-Za-z0-9]{6,12}$/.test(params.code) ? getStampCard({ data: { code: params.code } }) : null),
  head: ({ loaderData }) => publicHead(loaderData ? `${loaderData.program_name} — ${loaderData.business_name}` : "My stamp card", "Your digital stamp card."),
  errorComponent: () => <Unavailable what="This card" />,
  notFoundComponent: () => <Unavailable what="This card" />,
  component: CardPage,
});

function CardPage() {
  const initial = Route.useLoaderData();
  const redeemFn = useServerFn(redeemPublicStampReward);
  const [card, setCard] = useState(initial);
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState<string | null>(null);

  useEffect(() => {
    setCard(initial);
    if (initial?.program_id) {
      void recordLoyaltyShareEvent({
        data: { programId: initial.program_id, event: "card_view", channel: "direct", source: "stamp_card" },
      }).catch(() => undefined);
    }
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

  if (!card) return <Unavailable what="This card" />;
  const percent = Math.min(100, Math.round((card.stamps / Math.max(1, card.stamps_required)) * 100));
  const isDoubleToday = Array.isArray(card.double_days) && card.double_days.includes(new Date().getDay());
  const nextTreatLeft =
    card.treat_at && card.treat && card.stamps < card.treat_at ? card.treat_at - card.stamps : 0;
  const canPhoneRedeem = card.rewards_available > 0 && card.active && !card.frozen && card.allow_phone_redeem !== false;

  async function onRedeemOnPhone() {
    if (!card || busy || !canPhoneRedeem) return;
    setBusy(true);
    try {
      const r = await redeemFn({ data: { code: card.code } });
      setCard((prev) =>
        prev
          ? {
              ...prev,
              rewards_available: r.rewardsAvailable,
              rewards_redeemed: r.rewardsRedeemed,
            }
          : prev,
      );
      setProof(r.reward);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not redeem reward.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicShell title={card.business_name} subtitle={`Hi ${card.first_name}, here is your loyalty card`}>
      {isDoubleToday && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-warning/35 bg-warning-container px-3 py-2 text-xs font-semibold text-warning">
          <Sparkles className="size-4" aria-hidden /> Today is a 2× Double Stamps day!
        </div>
      )}
      <StampCardFace
        title={card.program_name}
        subtitle={`${card.stamps} of ${card.stamps_required} stamps · ${card.reward}`}
        pill={`${percent}%`}
        stamps={card.stamps}
        required={card.stamps_required}
        color={card.color}
        logoUrl={card.logo_url}
        stampStyle={card.stamp_style ?? "ink_seal"}
        bgPattern={card.bg_pattern ?? "none"}
        watermarkText={card.business_name}
        treatAt={card.treat_at ?? null}
        treat={card.treat ?? null}
      />
      {nextTreatLeft > 0 && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-primary/25 bg-info-container px-4 py-3 text-xs text-foreground">
          <Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
          <span>
            Small gift on the way: <strong>{card.treat}</strong> at stamp #{card.treat_at} ({nextTreatLeft} more stamp{nextTreatLeft === 1 ? "" : "s"}).
          </span>
        </div>
      )}
      {card.rewards_available > 0 && (
        <div className="grid gap-3 rounded-2xl border border-success/40 bg-success-container/60 p-4">
          <div className="flex items-center gap-3">
            <Gift className="size-6 shrink-0 text-success" aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-semibold">
                {card.rewards_available} reward{card.rewards_available > 1 ? "s" : ""} ready: {card.reward}
              </p>
              <p className="text-xs text-muted-foreground">
                {canPhoneRedeem ? "Swipe below in front of staff to redeem right now." : "Show this card at the counter to claim."}
              </p>
            </div>
          </div>
          {canPhoneRedeem && (
            <SwipeToUse
              label={`Swipe to use ${card.reward}`}
              busy={busy}
              onConfirm={onRedeemOnPhone}
            />
          )}
        </div>
      )}
      {!card.active && <p className={`${CARD} text-center text-sm text-muted-foreground`}>This programme is paused. Your stamps are kept.</p>}
      {card.frozen && <p className={`${CARD} text-center text-sm text-muted-foreground`}>This card is on hold, so stamps and rewards are paused for now. Your stamps are kept.</p>}
      <CounterCode heading="Show this at the counter to collect a stamp" qr={qr} alt="Card QR code" code={card.code}
        note={`Bookmark this page or add it to your home screen to keep your card. Rewards used so far: ${card.rewards_redeemed}.`} />
      <section aria-label="Save card to wallet" className={`${CARD} grid gap-2.5 p-5`}>
        <p className="text-center text-[13px] leading-[18px] text-muted-foreground">{card.in_wallet ? "This card is saved in a customer wallet. Sign in to see all your cards." : "Keep all your loyalty cards in one place on any device."}</p>
        <div className="grid gap-2">
          <AddToWallet code={card.code} />
          <Button variant="tile" className="h-12 w-full rounded-lg border-border font-semibold text-foreground" asChild>
            <Link to="/wallet" search={{ add: card.code }}><Wallet className="size-4 text-primary" /> {card.in_wallet ? "Open my wallet" : "Save to my wallet"}</Link>
          </Button>
        </div>
      </section>
      {card.referral_enabled && card.active && card.ref_code && (
        <ShareWithFriend programId={card.program_id} refCode={card.ref_code} businessName={card.business_name} programName={card.program_name} reward={card.reward}
          referrerBonus={card.referrer_bonus_stamps} friendBonus={card.friend_bonus_stamps} friendsRewarded={card.friends_rewarded} />
      )}
      {proof && (
        <LiveUsedProof
          businessName={card.business_name}
          customerName={card.first_name}
          rewardTitle={proof}
          onClose={() => setProof(null)}
        />
      )}
      {card.treat_at && card.stamps === card.treat_at && (
        <div className="flex items-center justify-center">
          <Badge variant="warning">Milestone reached: ask staff for {card.treat}</Badge>
        </div>
      )}
    </PublicShell>
  );
}
