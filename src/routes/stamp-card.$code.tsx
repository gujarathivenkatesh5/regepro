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
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { businessThemeHeadScripts } from "@/lib/theme";
import { getStampCard, recordLoyaltyShareEvent } from "@/lib/loyalty-public.functions";
import { redeemPublicStampReward } from "@/lib/stamppass-public.functions";
import type { CardPalette, StampPassIconId, StampPassShape, WalletPlatform } from "@/lib/stamppass-themes";
import { PremisesLocationGate } from "@/components/shared/PremisesLocationGate";
import { captureDeviceGps, type CapturedGps } from "@/lib/device-location";
import { playNotificationSound } from "@/lib/notification-sound";

function weekdayInTimeZone(now: Date, timeZone?: string | null): number {
  const tz = timeZone?.trim() || "Asia/Kolkata";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const ymd = `${get("year")}-${get("month")}-${get("day")}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return new Date(`${ymd}T00:00:00.000Z`).getUTCDay();
  } catch {
    // Fallback to UTC when timezone identifier is invalid.
  }
  return now.getUTCDay();
}

export const Route = createFileRoute("/stamp-card/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) => (/^[A-Za-z0-9]{6,12}$/.test(params.code) ? getStampCard({ data: { code: params.code } }) : null),
  head: ({ loaderData }) => ({
    ...publicHead(loaderData ? `${loaderData.program_name} — ${loaderData.business_name}` : "My stamp card", "Your digital stamp card."),
    scripts: businessThemeHeadScripts(loaderData?.business_theme),
  }),
  errorComponent: () => <Unavailable what="This card" />,
  notFoundComponent: () => <Unavailable what="This card" />,
  component: CardPage,
});

function CardPage() {
  const initial = Route.useLoaderData();
  useBusinessPageTheme(null, initial?.business_theme ?? null);
  const redeemFn = useServerFn(redeemPublicStampReward);
  const [card, setCard] = useState(initial);
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [coords, setCoords] = useState<CapturedGps | null>(null);
  const [proof, setProof] = useState<string | null>(null);
  const [platform, setPlatform] = useState<WalletPlatform>("apple");
  const [showBack, setShowBack] = useState(false);
  const mergedPalette = (card?.palette_json && Object.keys(card.palette_json).length > 0
    ? card.palette_json
    : undefined) as Partial<CardPalette> | undefined;
  const resolvedIcon = card?.icon as StampPassIconId | undefined;
  const resolvedShape = card?.shape as StampPassShape | undefined;
  const resolvedWatermark = card?.watermark !== false;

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
  const isDoubleToday = Array.isArray(card.double_days) && card.double_days.includes(weekdayInTimeZone(new Date(), card.business_timezone));
  const nextTreatLeft =
    card.treat_at && card.treat && card.stamps < card.treat_at ? card.treat_at - card.stamps : 0;
  const canPhoneRedeem = card.rewards_available > 0 && card.active && !card.frozen && card.allow_phone_redeem === true;

  async function onRedeemOnPhone() {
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
              rewards_available: r.rewardsAvailable,
              rewards_redeemed: r.rewardsRedeemed,
            }
          : prev,
      );
      setProof(r.reward);
      void playNotificationSound("loyalty");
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
      <div className="flex justify-center">
        <div className="inline-flex rounded-full border border-border bg-card p-0.5 text-[11px] shadow-xs">
          {(["apple", "google"] as const).map((plat) => (
            <button
              key={plat}
              type="button"
              onClick={() => setPlatform(plat)}
              className={`rounded-full px-3 py-1 font-medium transition-colors ${platform === plat ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {plat === "apple" ? "Apple Wallet view" : "Google Wallet view"}
            </button>
          ))}
        </div>
      </div>
      <StampCardFace
        title={card.program_name}
        eyebrow={card.business_name}
        reward={card.reward}
        subtitle={`${card.stamps} of ${card.stamps_required} stamps · ${card.reward}`}
        stamps={card.stamps}
        required={card.stamps_required}
        color={card.color}
        {...(mergedPalette ? { palette: mergedPalette } : {})}
        logoUrl={card.logo_url}
        stampStyle={card.stamp_style ?? "ink_seal"}
        bgPattern={card.bg_pattern ?? "none"}
        {...(resolvedIcon ? { icon: resolvedIcon } : {})}
        {...(resolvedShape ? { shape: resolvedShape } : {})}
        platform={platform}
        watermarkText={card.business_name}
        showWatermark={resolvedWatermark}
        {...(card.cover_image_url ? { coverImageUrl: card.cover_image_url } : {})}
        treatAt={card.treat_at ?? null}
        treat={card.treat ?? null}
      />
      {(card.terms_text || (card.expire_after_days ?? 0) > 0) && (
        <div className={`${CARD} grid gap-2`}>
          <button
            type="button"
            onClick={() => setShowBack((v) => !v)}
            className="flex w-full items-center justify-between text-left text-xs font-semibold text-foreground"
          >
            <span>Card details &amp; terms</span>
            <span className="text-primary">{showBack ? "Hide" : "Show"}</span>
          </button>
          {showBack && (
            <div className="space-y-2 border-t border-border pt-2 text-xs leading-relaxed text-muted-foreground">
              {card.terms_text && <p className="whitespace-pre-line break-words">{card.terms_text}</p>}
              {(card.expire_after_days ?? 0) > 0 && (
                <p>Unused stamps expire after {card.expire_after_days} days without a visit.</p>
              )}
            </div>
          )}
        </div>
      )}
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
            <>
              <PremisesLocationGate
                compact
                title="Verify store premises to redeem"
                description="GPS confirms you are inside the business premises before redeeming."
                coords={coords}
                onCaptured={setCoords}
              />
              <SwipeToUse
                label={`Swipe to use ${card.reward}`}
                busy={busy}
                onConfirm={onRedeemOnPhone}
              />
            </>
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
