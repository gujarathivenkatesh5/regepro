import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import QRCode from "qrcode";
import { Gift, Stamp, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShareWithFriend } from "@/components/loyalty/ShareWithFriend";
import { AddToWallet } from "@/components/loyalty/AddToWallet";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { getStampCard } from "@/lib/loyalty-public.functions";

export const Route = createFileRoute("/stamp-card/$code")({
  staticData: { sitemap: false },
  loader: ({ params }) => (/^[A-Za-z0-9]{6,12}$/.test(params.code) ? getStampCard({ data: { code: params.code } }) : null),
  head: ({ loaderData }) => publicHead(loaderData ? `${loaderData.program_name} — ${loaderData.business_name}` : "My stamp card", "Your digital stamp card."),
  errorComponent: () => <Unavailable what="This card" />,
  notFoundComponent: () => <Unavailable what="This card" />,
  component: CardPage,
});

function CardPage() {
  const card = Route.useLoaderData();
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!card) return;
    void QRCode.toDataURL(window.location.href.split("?")[0] ?? window.location.href, { width: 480, margin: 1, errorCorrectionLevel: "M" }).then(setQr);
  }, [card]);
  if (!card) return <Unavailable what="This card" />;
  return (
    <PublicShell title={card.business_name} subtitle={`Hi ${card.first_name}, here is your card`}>
      <div className="rounded-2xl p-5 text-white shadow-lg" style={{ background: card.color }}>
        <div className="flex items-center gap-3">
          {card.logo_url && <img src={card.logo_url} alt="" className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain p-1" />}
          <div className="min-w-0"><p className="truncate font-display text-lg font-bold">{card.program_name}</p><p className="text-sm opacity-90">{card.stamps} of {card.stamps_required} stamps · {card.reward}</p></div>
        </div>
        <div className="mt-4 grid grid-cols-5 gap-2">
          {Array.from({ length: card.stamps_required }, (_, i) => (
            <span key={i} className={`grid aspect-square place-items-center rounded-full border-2 ${i < card.stamps ? "border-white bg-white text-foreground" : "border-white/60"}`} aria-label={i < card.stamps ? "Stamped" : "Empty"}>
              <Stamp className={`h-4 w-4 ${i < card.stamps ? "" : "opacity-40"}`} style={i < card.stamps ? { color: card.color } : undefined} />
            </span>
          ))}
        </div>
      </div>
      {card.rewards_available > 0 && (
        <div className="glass flex items-center gap-3 rounded-2xl p-4"><Gift className="h-6 w-6 shrink-0 text-primary" /><p className="text-sm font-medium">{card.rewards_available} reward{card.rewards_available > 1 ? "s" : ""} ready: {card.reward}. Show this card at the counter.</p></div>
      )}
      {!card.active && <p className="glass rounded-2xl p-4 text-center text-sm text-muted-foreground">This programme is paused. Your stamps are kept.</p>}
      {card.frozen && <p className="glass rounded-2xl p-4 text-center text-sm text-muted-foreground">This card is on hold, so stamps and rewards are paused for now. Your stamps are kept.</p>}
      <div className="glass grid justify-items-center gap-2 rounded-2xl p-5 text-center">
        <p className="text-sm font-medium">Show this at the counter to collect a stamp</p>
        {qr ? <img src={qr} alt="Card QR code" className="h-48 w-48 rounded-lg bg-white p-2" /> : <div className="h-48 w-48 animate-pulse rounded-lg bg-muted" />}
        <p className="font-mono text-lg tracking-widest">{card.code}</p>
        <p className="text-xs text-muted-foreground">Bookmark this page or add it to your home screen to keep your card. Rewards used so far: {card.rewards_redeemed}.</p>
      </div>
      <AddToWallet code={card.code} />
      <div className="glass grid gap-2 rounded-2xl p-4 text-center">
        <p className="text-sm">{card.in_wallet ? "This card is saved in a customer wallet. Sign in to see all your cards." : "Keep all your cards in one place and open them on any device."}</p>
        <Button variant="glass" asChild><Link to="/wallet" search={{ add: card.code }}><Wallet /> {card.in_wallet ? "Open my wallet" : "Save to my wallet"}</Link></Button>
      </div>
      {card.referral_enabled && card.active && card.ref_code && (
        <ShareWithFriend programId={card.program_id} refCode={card.ref_code} businessName={card.business_name} programName={card.program_name} reward={card.reward}
          referrerBonus={card.referrer_bonus_stamps} friendBonus={card.friend_bonus_stamps} friendsRewarded={card.friends_rewarded} />
      )}
    </PublicShell>
  );
}
