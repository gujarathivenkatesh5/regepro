import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import QRCode from "qrcode";
import { Copy, Download, Loader2, Mail, MessageCircle, QrCode, Share2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  buildOfferMailtoUrl,
  buildOfferShareLink,
  buildOfferShareMessage,
  buildOfferWhatsAppUrl,
  offerKindLabel,
  type OfferShareDetails,
} from "@/lib/offer-share";
import { recordOfferShareEvent, sendOfferShareEmail } from "@/lib/offer-share.functions";
import { invitationOrigin } from "@/lib/public-origin";
import { errorMessage } from "@/lib/db";

/** Reusable Master Admin dialog to preview a downloadable Gift Card / Voucher / Coupon image + QR and share via WhatsApp, Email, or Link. */
export function ShareOfferDialog({
  offer,
  open,
  onOpenChange,
}: {
  offer: OfferShareDetails | null;
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const sendEmailFn = useServerFn(sendOfferShareEmail);
  const [recipientName, setRecipientName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [sending, setSending] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const origin = typeof window !== "undefined" ? invitationOrigin() : "https://reviewgeniepro.in";
  const shareLink = offer ? buildOfferShareLink(origin, offer.code) : "";
  const message = offer
    ? buildOfferShareMessage(
        {
          ...offer,
          ...(recipientName.trim() ? { recipientName: recipientName.trim() } : {}),
        },
        shareLink,
      )
    : "";
  const kindLabel = offer ? offerKindLabel(offer.kind) : "Offer";

  useEffect(() => {
    if (!open || !shareLink) return;
    let active = true;
    void QRCode.toDataURL(shareLink, { margin: 1, width: 320, errorCorrectionLevel: "M" })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, shareLink]);

  useEffect(() => {
    if (!open || !offer || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = 900;
    const H = 480;
    canvas.width = W;
    canvas.height = H;

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#0f172a");
    grad.addColorStop(0.55, "#1e293b");
    grad.addColorStop(1, "#312e81");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle decorative accent border
    ctx.strokeStyle = "rgba(147, 197, 253, 0.35)";
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    // Brand & badge
    ctx.fillStyle = "#93c5fd";
    ctx.font = "700 18px Inter, Arial, sans-serif";
    ctx.fillText(`REVIEWGENIEPRO  ·  ${kindLabel.toUpperCase()}`, 56, 78);

    if (recipientName.trim()) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "500 20px Inter, Arial, sans-serif";
      ctx.fillText(`Prepared for ${recipientName.trim()}`, 56, 122);
    }

    // Main value
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 54px Inter, Arial, sans-serif";
    ctx.fillText(offer.valueLabel.slice(0, 28), 56, 200);

    if (offer.title?.trim()) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "500 24px Inter, Arial, sans-serif";
      ctx.fillText(offer.title.trim().slice(0, 38), 56, 246);
    }

    // Code pill
    ctx.fillStyle = "rgba(15, 23, 42, 0.7)";
    ctx.strokeStyle = "#60a5fa";
    ctx.lineWidth = 2;
    ctx.fillRect(56, 290, 480, 74);
    ctx.strokeRect(56, 290, 480, 74);
    ctx.fillStyle = "#bfdbfe";
    ctx.font = "700 32px monospace";
    ctx.fillText(offer.code.toUpperCase(), 82, 338);

    // Footer info
    ctx.fillStyle = "#94a3b8";
    ctx.font = "400 17px Inter, Arial, sans-serif";
    const expiryText = offer.expiresAt
      ? `Valid until ${new Date(offer.expiresAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}`
      : "Redeem at reviewgeniepro.in/register or Billing";
    ctx.fillText(expiryText, 56, 412);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 16px Inter, Arial, sans-serif";
    ctx.fillText("Works alongside free trial · Deducted before Razorpay checkout", 56, 440);

    // QR Code on right
    if (qrUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(624, 128, 212, 212);
        ctx.drawImage(img, 636, 140, 188, 188);
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "500 15px Inter, Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("Scan to claim", 730, 368);
        ctx.textAlign = "start";
      };
      img.src = qrUrl;
    }
  }, [open, offer, qrUrl, recipientName, kindLabel]);

  if (!offer) return null;

  const trackShare = (event: "shared" | "copied" | "downloaded", channel: string) => {
    if (!offer) return;
    void recordOfferShareEvent({
      data: {
        entityType: offer.kind === "coupon" ? "coupon" : "voucher",
        code: offer.code,
        event,
        channel,
        source: "admin_share_dialog",
      },
    }).catch(() => undefined);
  };

  const copyText = (text: string, label: string, channel = "link") => {
    trackShare("copied", channel);
    void navigator.clipboard
      .writeText(text)
      .then(() => toast.success(`${label} copied`))
      .catch(() => toast.error(`Couldn't copy ${label.toLowerCase()}`));
  };

  const downloadCard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    trackShare("downloaded", "card_png");
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `reviewgeniepro-${offer.kind}-${offer.code.toLowerCase()}.png`;
    a.click();
  };

  const downloadQr = () => {
    if (!qrUrl) return;
    trackShare("downloaded", "qr_png");
    const a = document.createElement("a");
    a.href = qrUrl;
    a.download = `reviewgeniepro-qr-${offer.code.toLowerCase()}.png`;
    a.click();
  };

  async function sendEmailNow() {
    if (!offer || !email.trim()) return;
    setSending(true);
    try {
      const res = await sendEmailFn({
        data: {
          toEmail: email.trim(),
          ...(recipientName.trim() ? { recipientName: recipientName.trim() } : {}),
          code: offer.code,
          ...(offer.title ? { title: offer.title } : {}),
          valueLabel: offer.valueLabel,
          kind: offer.kind,
          expiresAt: offer.expiresAt ?? null,
        },
      });
      toast.success(`${kindLabel} emailed via ${res.provider}`);
      setEmail("");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="size-5 text-primary" />
            Share {kindLabel}: <span className="font-mono">{offer.code}</span>
          </DialogTitle>
          <DialogDescription>
            Download a ready-to-share {kindLabel.toLowerCase()} image, QR code, or send directly by WhatsApp or Email.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-border bg-muted/20">
            <canvas ref={canvasRef} className="block h-auto w-full" aria-label={`${kindLabel} card preview`} />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="hero" onClick={downloadCard}>
              <Download /> Download {kindLabel} PNG
            </Button>
            <Button size="sm" variant="outline" disabled={!qrUrl} onClick={downloadQr}>
              <QrCode /> Download QR PNG
            </Button>
            <Button size="sm" variant="glass" onClick={() => copyText(offer.code, "Code", "code")}>
              <Copy /> Copy code
            </Button>
            <Button size="sm" variant="glass" onClick={() => copyText(shareLink, "Signup link", "link")}>
              <Copy /> Copy link
            </Button>
            <Button size="sm" variant="outline" onClick={() => copyText(message, "Message", "message")}>
              <Copy /> Copy message
            </Button>
          </div>

          <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-3">
            <div className="grid gap-1">
              <Label htmlFor="so-name" className="text-xs">Recipient name (optional)</Label>
              <Input id="so-name" placeholder="e.g. Rajesh" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="so-phone" className="text-xs">WhatsApp number (optional)</Label>
              <Input id="so-phone" placeholder="e.g. 9876543210" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="so-email" className="text-xs">Recipient email</Label>
              <Input id="so-email" type="email" placeholder="owner@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2 sm:col-span-3">
              <Button size="sm" variant="hero" asChild>
                <a href={buildOfferWhatsAppUrl(message, phone)} target="_blank" rel="noreferrer" onClick={() => trackShare("shared", "whatsapp")}>
                  <MessageCircle /> Share on WhatsApp
                </a>
              </Button>
              <Button size="sm" variant="default" disabled={sending || !email.includes("@")} onClick={() => void sendEmailNow()}>
                {sending ? <Loader2 className="animate-spin" /> : <Mail />} Send Email Now
              </Button>
              {email.includes("@") && (
                <Button size="sm" variant="ghost" asChild>
                  <a href={buildOfferMailtoUrl(email, `ReviewGeniePro ${kindLabel}: ${offer.valueLabel}`, message)} onClick={() => trackShare("shared", "mailto")}>
                    Open mail app
                  </a>
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-1">
            <Label htmlFor="so-link" className="text-xs text-muted-foreground">Auto-apply signup &amp; trial link</Label>
            <Input id="so-link" readOnly value={shareLink} className="font-mono text-xs" />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
