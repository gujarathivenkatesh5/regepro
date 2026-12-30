import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Copy, Mail, MessageCircle, MessageSquare, Share2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/components/review/copy-text";
import { recordLoyaltyShareEvent } from "@/lib/loyalty-public.functions";
import { invitationOrigin } from "@/lib/public-origin";
import { referralJoinUrl, referralMessage } from "@/lib/loyalty-stamps";

/** "Share with a friend" for one stamp card: link, QR, WhatsApp, SMS, email, copy and the phone's own share menu. */
export function ShareWithFriend({ programId, refCode, businessName, programName, reward, referrerBonus, friendBonus, friendsRewarded }: {
  programId: string; refCode: string; businessName: string; programName: string; reward: string; referrerBonus: number; friendBonus: number; friendsRewarded?: number;
}) {
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState("");
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    const u = referralJoinUrl(invitationOrigin(), programId, refCode);
    setUrl(u);
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    void QRCode.toDataURL(u, { width: 360, margin: 1, errorCorrectionLevel: "M" }).then(setQr);
  }, [programId, refCode]);
  const text = referralMessage({ businessName, programName, reward, friendBonus, url });
  const enc = encodeURIComponent(text);
  const track = (channel: string) => {
    void recordLoyaltyShareEvent({ data: { programId, event: "share_click", channel, source: "friend_referral" } }).catch(() => undefined);
  };
  const copyLink = async () => { track("copy"); if (await copyText(url)) toast.success("Link copied"); else toast.error("Could not copy the link"); };
  return (
    <section className="grid gap-3 rounded-2xl border border-border bg-card p-4" aria-labelledby={`share-${refCode}`}>
      <div className="flex items-start gap-2">
        <Users className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0">
          <h2 id={`share-${refCode}`} className="text-sm font-semibold">Share with a friend</h2>
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            {referrerBonus > 0 ? `You get ${referrerBonus} bonus stamp${referrerBonus > 1 ? "s" : ""}` : "Your friend joins"}
            {friendBonus > 0 ? ` and your friend gets ${friendBonus}` : ""} when your friend collects their first stamp at {businessName}.
            {typeof friendsRewarded === "number" && friendsRewarded > 0 ? ` Friends rewarded so far: ${friendsRewarded}.` : ""}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="tile" className="min-h-11 rounded-lg" asChild><a href={`https://wa.me/?text=${enc}`} target="_blank" rel="noreferrer" onClick={() => track("whatsapp")}><MessageCircle className="text-success" /> WhatsApp</a></Button>
        <Button variant="tile" className="min-h-11 rounded-lg" asChild><a href={`sms:?&body=${enc}`} onClick={() => track("sms")}><MessageSquare className="text-primary" /> SMS</a></Button>
        <Button variant="tile" className="min-h-11 rounded-lg" asChild><a href={`mailto:?subject=${encodeURIComponent(`Join ${businessName}'s ${programName}`)}&body=${enc}`} onClick={() => track("email")}><Mail className="text-brand-2" /> Email</a></Button>
        <Button variant="tile" className="min-h-11 rounded-lg" onClick={copyLink}><Copy className="text-muted-foreground" /> Copy link</Button>
      </div>
      <Button className="h-12 rounded-lg font-semibold" onClick={() => { track("web_share"); if (canShare) void navigator.share({ title: programName, text, url }).catch(() => undefined); else void copyLink(); }}><Share2 /> Share referral link</Button>
      <div className="grid justify-items-center gap-1 text-center">
        {qr ? <img src={qr} alt="Share QR code for a friend to scan" className="h-36 w-36 rounded-lg bg-white p-2" /> : <div className="h-36 w-36 animate-pulse rounded-lg bg-muted" />}
        <p className="text-xs text-muted-foreground">Your share code: <span className="code-text text-foreground">{refCode}</span></p>
      </div>
    </section>
  );
}
