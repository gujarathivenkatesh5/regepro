import { useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildQrSvg, drawQrPng, type QrDesign } from "@/lib/qr-art";
import { displayPhone, type BrandSettings } from "@/lib/brand-contact";

// QR artwork needs fixed print colours (not theme tokens): brand teal on white for reliable scanning.
export const BRAND_QR_COLOUR = "#0e7490";
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0891b2"/><path d="M32 12l4.5 11.5L48 28l-11.5 4.5L32 44l-4.5-11.5L16 28l11.5-4.5z" fill="#ffffff"/><circle cx="47" cy="46" r="4" fill="#ffffff"/></svg>`;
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
