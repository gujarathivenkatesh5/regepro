import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, MessageCircle } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { invitationOrigin } from "@/lib/public-origin";
import { recordPromotionShare } from "@/lib/promotion-sharing.functions";

export function PromotionShareActions({ offer }: { offer: { id: string; code: string; title: string } }) {
  const record = useServerFn(recordPromotionShare);
  const [busy, setBusy] = useState(false);
  async function share(source: "copy_link" | "copy_code" | "qr_download" | "whatsapp") {
    const url = `${invitationOrigin()}/offer/${encodeURIComponent(offer.code)}?src=${source}`;
    const popup = source === "whatsapp" ? window.open("about:blank", "_blank") : null;
    if (popup) popup.opener = null;
    setBusy(true);
    try {
      if (source === "whatsapp") {
        const target = `https://wa.me/?text=${encodeURIComponent(`${offer.title}\n${url}`)}`;
        if (popup) popup.location.href = target;
        else window.location.assign(target);
      } else if (source === "qr_download") {
        const image = await QRCode.toDataURL(url, { width: 800, margin: 2, errorCorrectionLevel: "M" });
        const a = document.createElement("a"); a.href = image; a.download = `${offer.code}-QR.png`; a.click();
      } else {
        await navigator.clipboard.writeText(source === "copy_code" ? offer.code : url);
        toast.success(source === "copy_code" ? "Code copied" : "Offer link copied");
      }
      await record({ data: { offerId: offer.id, source } });
    } catch (e) { popup?.close(); toast.error(e instanceof Error ? e.message : "Could not share this offer."); }
    finally { setBusy(false); }
  }
  return <div className="flex flex-wrap gap-1">
    <Button size="icon" variant="outline" disabled={busy} aria-label={`Copy offer link ${offer.code}`} title="Copy link" onClick={() => void share("copy_link")}><Copy /></Button>
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void share("copy_code")}>Copy code</Button>
    <Button size="icon" variant="outline" disabled={busy} aria-label={`Share ${offer.code} on WhatsApp`} title="WhatsApp" onClick={() => void share("whatsapp")}><MessageCircle /></Button>
    <Button size="icon" variant="outline" disabled={busy} aria-label={`Download QR ${offer.code}`} title="Download QR" onClick={() => void share("qr_download")}><Download /></Button>
  </div>;
}