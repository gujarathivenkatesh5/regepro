import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Gift, MessageCircle, QrCode, Share2, Wallet } from "lucide-react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { myGrowth, redeemBenefitCode } from "@/lib/growth-owner.functions";
import { invitationOrigin, publicOrigin } from "@/lib/public-origin";

/** Owner view: wallet credit, loyalty tier, refer & earn link and benefit codes. */
export function OffersCard({ businessId, onCheckoutCode }: { businessId: string; onCheckoutCode?: (code: string) => void }) {
  const qc = useQueryClient();
  const load = useServerFn(myGrowth); const redeem = useServerFn(redeemBenefitCode);
  const { data, error, refetch } = useQuery({ queryKey: ["my-growth", businessId], queryFn: () => load({ data: { businessId } }) });
  const [code, setCode] = useState(""); const [busy, setBusy] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [qrSrc, setQrSrc] = useState("");
  const qrLink = data?.code && typeof window !== "undefined" ? `${publicOrigin()}/?ref=${data.code}` : "";
  useEffect(() => {
    setQrSrc("");
    if (!showQr || !qrLink) return;
    let cancelled = false;
    void QRCode.toDataURL(qrLink, { margin: 1, width: 320, errorCorrectionLevel: "M" })
      .then((url) => { if (!cancelled) setQrSrc(url); })
      .catch(() => { if (!cancelled) toast.error("Could not generate referral QR code."); });
    return () => { cancelled = true; };
  }, [showQr, qrLink]);
  if (error) {
    return (
      <section role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4 text-sm">
        <span>{errorMessage(error)}</span>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
      </section>
    );
  }
  if (!data) return null;
  const s = data.summary;
  const link = data.code && typeof window !== "undefined" ? `${invitationOrigin()}/?ref=${data.code}` : "";
  const waShare = link ? `https://wa.me/?text=${encodeURIComponent(`Try ReviewGeniePro to get more Google reviews with QR + AI${s.referee_discount_paise ? ` (get ${formatInr(s.referee_discount_paise)} off)` : ""}: ${link}`)}` : "";
  async function submit() {
    setBusy(true);
    try {
      const r = await redeem({ data: { businessId, code } });
      if (r.benefit === "checkout_discount" && r.checkoutCode) {
        onCheckoutCode?.(r.checkoutCode);
        toast.success(`Voucher ${r.checkoutCode} applied to checkout below (${r.label ?? "discount deducted before payment"}).`);
        setCode("");
        return;
      }
      const what: Record<string, string> = { trial_days: `${r.value} extra trial days`, free_months: `${r.value} free month(s)`, wallet_credit: `₹${r.value} wallet credit`, ai_credits: `${r.value} extra AI requests this month` };
      toast.success(`Code applied: ${what[r.benefit] ?? "benefit added"}`); setCode("");
      await qc.invalidateQueries({ queryKey: ["my-growth", businessId] }); await qc.invalidateQueries({ queryKey: ["billing", businessId] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <section className="glass grid gap-4 rounded-2xl p-5 md:grid-cols-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Wallet className="size-5 text-primary" /> Wallet</h2>
        <p className="mt-1 text-2xl font-bold tabular-nums">{formatInr(s.wallet_paise)}</p>
        <p className="text-xs text-muted-foreground">Credit you can use towards your next plan payment. Not cash.</p>
        {s.tier && <p className="mt-2 text-sm">Loyalty tier: <Badge variant="secondary">{s.tier.name}</Badge>{s.tier.discount_percent > 0 ? ` · ${s.tier.discount_percent}% loyalty benefit` : ""}</p>}
      </div>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Share2 className="size-5 text-primary" /> Refer & earn</h2>
        {s.referral_enabled && data.code ? <>
          <p className="mt-1 text-sm text-muted-foreground">Share your link. When a new business pays for a plan, you get {formatInr(s.referrer_reward_paise)} wallet credit{s.referee_discount_paise ? ` and they get ${formatInr(s.referee_discount_paise)} off` : ""}.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Input readOnly aria-label="Your referral link" value={link} className="min-w-[140px] flex-1 text-xs" />
            <Button size="icon" variant="glass" aria-label="Copy link" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Could not copy link"))}><Copy /></Button>
            {waShare && (
              <Button size="icon" variant="hero" aria-label="Share on WhatsApp" asChild>
                <a href={waShare} target="_blank" rel="noreferrer"><MessageCircle /></a>
              </Button>
            )}
            <Button size="icon" variant="outline" aria-label="Toggle referral QR code" onClick={() => setShowQr((v) => !v)}><QrCode /></Button>
          </div>
          {showQr && qrSrc && (
            <div className="mt-2 flex items-center gap-3 rounded-xl border border-border bg-card p-2">
              <img src={qrSrc} alt="Referral QR code" width={88} height={88} className="rounded bg-white p-1" />
              <div className="text-xs text-muted-foreground">
                <p className="font-medium text-foreground">Scan to try ReviewGeniePro</p>
                <p>Code: <span className="font-mono">{data.code}</span></p>
              </div>
            </div>
          )}
          {s.referrals && <p className="mt-2 text-xs text-muted-foreground">{s.referrals.total} signed up · {s.referrals.rewarded} rewarded · {s.referrals.pending} waiting for payment</p>}
        </> : <p className="mt-1 text-sm text-muted-foreground">Refer & earn isn't available for this business right now.</p>}
      </div>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Gift className="size-5 text-primary" /> Have a gift or voucher code?</h2>
        <p className="mt-1 text-xs text-muted-foreground">Trial days, free months, wallet credit and AI requests redeem right away. Discount vouchers apply straight to your checkout total below.</p>
        <div className="mt-2 flex flex-wrap gap-2"><Input aria-label="Gift or voucher code" placeholder="CODE" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="min-w-[140px] flex-1" /><Button variant="glass" disabled={busy || code.trim().length < 4} onClick={() => void submit()}>Redeem</Button></div>
      </div>
    </section>
  );
}
