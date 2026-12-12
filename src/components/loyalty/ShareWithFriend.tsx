import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Copy, Mail, MessageCircle, MessageSquare, Share2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/components/review/copy-text";
import { publicOrigin } from "@/lib/public-origin";
import { referralJoinUrl, referralMessage } from "@/lib/loyalty-stamps";

/** "Share with a friend" for one stamp card: link, QR, WhatsApp, SMS, email, copy and the phone's own share menu. */
export function ShareWithFriend({ programId, refCode, businessName, programName, reward, referrerBonus, friendBonus, friendsRewarded }: {
  programId: string; refCode: string; businessName: string; programName: string; reward: string; referrerBonus: number; friendBonus: number; friendsRewarded?: number;
}) {
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState("");
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    const u = referralJoinUrl(publicOrigin(), programId, refCode);
    setUrl(u);
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    void QRCode.toDataURL(u, { width: 360, margin: 1, errorCorrectionLevel: "M" }).then(setQr);
  }, [programId, refCode]);
  const text = referralMessage({ businessName, programName, reward, friendBonus, url });
  const enc = encodeURIComponent(text);
  return (
    <section className="glass grid gap-3 rounded-2xl p-5" aria-labelledby={`share-${refCode}`}>
      <div className="flex items-center gap-2"><Users className="h-5 w-5 shrink-0 text-primary" /><h2 id={`share-${refCode}`} className="font-display text-lg font-semibold">Share with a friend</h2></div>
      <p className="text-sm text-muted-foreground">
        {referrerBonus > 0 ? `You get ${referrerBonus} bonus stamp${referrerBonus > 1 ? "s" : ""}` : "Your friend joins"}
        {friendBonus > 0 ? ` and your friend gets ${friendBonus}` : ""} when your friend collects their first stamp at {businessName}.
        {typeof friendsRewarded === "number" && friendsRewarded > 0 ? ` Friends rewarded so far: ${friendsRewarded}.` : ""}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Button variant="glass" asChild><a href={`https://wa.me/?text=${enc}`} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></Button>
        <Button variant="glass" asChild><a href={`sms:?&body=${enc}`}><MessageSquare /> SMS</a></Button>
        <Button variant="glass" asChild><a href={`mailto:?subject=${encodeURIComponent(`Join ${businessName}'s ${programName}`)}&body=${enc}`}><Mail /> Email</a></Button>
        <Button variant="glass" onClick={async () => { if (await copyText(url)) toast.success("Link copied"); else toast.error("Could not copy the link"); }}><Copy /> Copy link</Button>
      </div>
      {canShare && <Button variant="hero" onClick={() => { void navigator.share({ title: programName, text, url }).catch(() => undefined); }}><Share2 /> Share</Button>}
      <div className="grid justify-items-center gap-1 text-center">
        {qr ? <img src={qr} alt="Share QR code for a friend to scan" className="h-36 w-36 rounded-lg bg-white p-2" /> : <div className="h-36 w-36 animate-pulse rounded-lg bg-muted" />}
        <p className="text-xs text-muted-foreground">Your share code: <span className="font-mono tracking-widest">{refCode}</span></p>
      </div>
    </section>
  );
}
