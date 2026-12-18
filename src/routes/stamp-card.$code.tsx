import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import QRCode from "qrcode";
import { Copy, Gift, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ShareWithFriend } from "@/components/loyalty/ShareWithFriend";
import { AddToWallet } from "@/components/loyalty/AddToWallet";
import { StampCardFace } from "@/components/loyalty/StampCardFace";
import { copyText } from "@/components/review/copy-text";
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
  const percent = Math.min(100, Math.round((card.stamps / Math.max(1, card.stamps_required)) * 100));
  return (
    <PublicShell title={card.business_name} subtitle={`Hi ${card.first_name}, here is your loyalty card`}>
      <StampCardFace title={card.program_name} subtitle={`${card.stamps} of ${card.stamps_required} stamps · ${card.reward}`} pill={`${percent}%`}
        stamps={card.stamps} required={card.stamps_required} color={card.color} logoUrl={card.logo_url} />
      {card.rewards_available > 0 && (
        <div className="flex items-center gap-3 rounded-2xl border border-success/40 bg-success/10 p-4"><Gift className="size-6 shrink-0 text-success" aria-hidden /><p className="text-sm font-medium">{card.rewards_available} reward{card.rewards_available > 1 ? "s" : ""} ready: {card.reward}. Show this card at the counter.</p></div>
      )}
      {!card.active && <p className="rounded-2xl border border-border bg-card p-4 text-center text-sm text-muted-foreground">This programme is paused. Your stamps are kept.</p>}
      {card.frozen && <p className="rounded-2xl border border-border bg-card p-4 text-center text-sm text-muted-foreground">This card is on hold, so stamps and rewards are paused for now. Your stamps are kept.</p>}
      <section aria-label="Counter QR code" className="grid justify-items-center gap-3 rounded-2xl border border-border bg-card p-5 text-center">
        <p className="text-sm font-semibold">Show this at the counter to collect a stamp</p>
        {qr ? <img src={qr} alt="Card QR code" className="size-48 rounded-2xl bg-white p-3" /> : <div className="size-48 animate-pulse rounded-2xl bg-muted" />}
        <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-alt py-1 pl-3 pr-1">
          <span className="code-text text-sm font-medium">{card.code}</span>
          <button type="button" aria-label="Copy card code" className="grid size-11 place-items-center rounded-md text-primary transition-colors hover:bg-accent"
            onClick={async () => { if (await copyText(card.code)) toast.success("Card code copied"); else toast.error("Could not copy the code"); }}>
            <Copy className="size-4" aria-hidden />
          </button>
        </div>
        <p className="text-[11px] leading-4 text-muted-foreground">Bookmark this page or add it to your home screen to keep your card. Rewards used so far: {card.rewards_redeemed}.</p>
      </section>
      <section aria-label="Save card to wallet" className="grid gap-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-center text-[13px] leading-[18px] text-muted-foreground">{card.in_wallet ? "This card is saved in a customer wallet. Sign in to see all your cards." : "Keep all your loyalty cards in one place on any device."}</p>
        <AddToWallet code={card.code} />
        <Button variant="tile" className="h-11 rounded-lg text-muted-foreground hover:text-foreground" asChild><Link to="/wallet" search={{ add: card.code }}><Wallet /> {card.in_wallet ? "Open my wallet" : "Save to my wallet"}</Link></Button>
      </section>
      {card.referral_enabled && card.active && card.ref_code && (
        <ShareWithFriend programId={card.program_id} refCode={card.ref_code} businessName={card.business_name} programName={card.program_name} reward={card.reward}
          referrerBonus={card.referrer_bonus_stamps} friendBonus={card.friend_bonus_stamps} friendsRewarded={card.friends_rewarded} />
      )}
    </PublicShell>
  );
}
