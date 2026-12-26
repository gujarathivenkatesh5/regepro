import { useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildQrSvg, drawQrPng, type QrDesign } from "@/lib/qr-art";
import { displayPhone, type BrandSettings } from "@/lib/brand-contact";

// QR artwork needs fixed print colours (not theme tokens): official ReviewGeniePro mark & brand indigo for reliable scanning.
export const BRAND_QR_COLOUR = "#1C2AC8";
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 25 250 250"><rect x="18" y="25" width="250" height="250" rx="64" fill="#1C2AC8"/><rect x="57" y="65" width="172" height="139" rx="35" fill="#FFFFFF"/><path d="M91 180v49l58-49H91z" fill="#FFFFFF"/><path d="M143 88l14 28 31 5-22 22 5 31-28-15-28 15 5-31-22-22 31-5z" fill="#1C2AC8"/><path d="M111 181l34-32 24 21 44-51" fill="none" stroke="#FFFFFF" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/><path d="M194 119l20-7-3 21" fill="none" stroke="#FFFFFF" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/><path d="M111 181l34-32 24 21 44-51" fill="none" stroke="#1C2AC8" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/><path d="M194 119l20-7-3 21" fill="none" stroke="#1C2AC8" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const BRAND_LOGO_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(LOGO_SVG)}`;

export function brandQrDesign(url: string, cta: string, s: BrandSettings, phone: string | null): QrDesign {
  return {
    url, colour: BRAND_QR_COLOUR, message: cta, businessName: s.brand_name,
    bid: phone ? `Call / WhatsApp ${displayPhone(phone)}` : "", logoUrl: BRAND_LOGO_DATA_URL, showLogo: true,
  };
}

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function BrandQrCard({ design, fileName, title, downloads = true }: { design: QrDesign; fileName: string; title: string; downloads?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let cancelled = false;
    const tmp = document.createElement("canvas");
    void drawQrPng(tmp, design, 600)
      .then(() => {
        if (cancelled || !ref.current) return;
        const target = ref.current;
        target.width = tmp.width;
        target.height = tmp.height;
        target.getContext("2d")?.drawImage(tmp, 0, 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [design]);

  async function png(width: number, suffix: string) {
    setBusy(true);
    try {
      const c = document.createElement("canvas");
      await drawQrPng(c, design, width);
      await new Promise<void>((res) => c.toBlob((b) => { if (b) save(b, `${fileName}${suffix}.png`); res(); }, "image/png"));
    } catch {
      /* canvas/QR error ignored */
    } finally { setBusy(false); }
  }
  return (
    <div className="glass rounded-2xl p-4">
      <p className="mb-3 text-sm font-semibold">{title}</p>
      <canvas ref={ref} className="mx-auto w-full max-w-56 rounded-lg" aria-label={`${title} QR code`} />
      {downloads && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void png(1200, "")}>{busy ? <Loader2 className="animate-spin" /> : <Download />} PNG</Button>
          <Button size="sm" variant="outline" onClick={() => save(new Blob([buildQrSvg(design)], { type: "image/svg+xml" }), `${fileName}.svg`)}><Download /> SVG</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void png(4000, "-print")}><Download /> Print (4000px)</Button>
        </div>
      )}
    </div>
  );
}
