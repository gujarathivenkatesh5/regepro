import { useEffect, useMemo, useRef, useState } from "react";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { toast } from "sonner";
import { AlertTriangle, Copy, Download, ExternalLink, Fingerprint, Image as ImageIcon, MessageCircle, Printer, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Tables } from "@/integrations/supabase/types";
import { businessLink, reviewLink } from "@/lib/bid";
import { qrColourScannable } from "@/lib/plan-limits";
import { buildQrSvg, drawQrPng, type QrDesign } from "@/lib/qr-art";
import { LogoAdjustButton } from "@/components/media/LogoAdjustDialog";
import type { LogoFit, LogoShape } from "@/lib/logo-adjust";
import { invitationOrigin } from "@/lib/public-origin";
import { buildWhatsAppShareUrl, copyCanvasImage, downloadCanvasImage, shareQrAsset } from "@/lib/qr-share";

function fileBase(name: string, bid: string) {
  return `${(name || "business").replace(/[^\w]+/g, "_")}_${bid}`;
}

function saveBlob(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function PublicLinksTab({ business }: { business: Tables<"businesses"> }) {
  const [origin, setOrigin] = useState("");
  const [colour, setColour] = useState("#111827");
  const [message, setMessage] = useState(business.qr_message || "Scan to leave a review!");
  const [showLogo, setShowLogo] = useState(!!business.logo_url);
  const [logoShape, setLogoShape] = useState<LogoShape>("rounded");
  const [logoFit, setLogoFit] = useState<LogoFit>("contain");
  const [logoScale, setLogoScale] = useState(0.22);
  const preview = useRef<HTMLCanvasElement>(null);

  useEffect(() => setOrigin(invitationOrigin()), []);
  useEffect(() => {
    setMessage(business.qr_message || "Scan to leave a review!");
    setShowLogo(!!business.logo_url);
  }, [business.id, business.qr_message, business.logo_url]);
  const reviewUrl = origin ? reviewLink(origin, business.bid) : "";
  const qrUrl = origin ? reviewLink(origin, business.bid, "qr") : "";
  const profileUrl = origin ? businessLink(origin, business.bid) : "";
  const scannable = qrColourScannable(colour);
  const platformLine = platformQrLine(useBrand().settings);

  const design: QrDesign = useMemo(
    () => ({ url: qrUrl, colour, message, bid: business.bid, businessName: business.name, logoUrl: business.logo_url, showLogo, logoShape, logoFit, logoScale, platformLine }),
    [qrUrl, colour, message, business.bid, business.name, business.logo_url, showLogo, logoShape, logoFit, logoScale, platformLine],
  );

  useEffect(() => {
    if (!qrUrl || !preview.current) return;
    const t = setTimeout(() => drawQrPng(preview.current!, design, 600).catch(() => undefined), 120);
    return () => clearTimeout(t);
  }, [design, qrUrl]);

  const copy = (text: string, what: string) =>
    navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error("Couldn't copy"));

  async function downloadPng() {
    try {
      const c = document.createElement("canvas");
      await drawQrPng(c, design, 1600);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
      if (!blob) throw new Error("Couldn't create the image");
      saveBlob(blob, `${fileBase(business.name, business.bid)}_QR.png`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the image");
    }
  }

  function downloadSvg() {
    saveBlob(new Blob([buildQrSvg(design)], { type: "image/svg+xml" }), `${fileBase(business.name, business.bid)}_QR.svg`);
  }

  async function downloadJpg() {
    if (!preview.current) return;
    const ok = await downloadCanvasImage(preview.current, `${fileBase(business.name, business.bid)}_QR`, "jpg");
    if (!ok) toast.error("Couldn't create JPG image");
  }

  async function copyImage() {
    if (!preview.current) return;
    const ok = await copyCanvasImage(preview.current);
    if (ok) toast.success("QR image copied");
    else toast.error("Image copy isn't supported in this browser — download or share instead.");
  }

  function print() {
    const w = window.open("", "_blank", "width=700,height=900");
    if (!w) { toast.error("Allow pop-ups to print"); return; }
    w.opener = null;
    w.document.write(
      `<!doctype html><title>${business.bid} QR</title><style>@page{margin:12mm}body{margin:0;display:grid;place-items:center;min-height:100vh}svg{width:150mm;height:auto}</style>${buildQrSvg(design)}<script>window.onload=()=>{window.print()}</script>`,
    );
    w.document.close();
  }

  async function share() {
    const res = await shareQrAsset({
      canvas: preview.current,
      url: reviewUrl,
      title: business.name || "Review us",
      text: message || `Scan this QR code to review ${business.name}`,
      fileName: `${fileBase(business.name, business.bid)}_QR`,
    });
    if (!res.shared) {
      copy(reviewUrl, "Review link");
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-5">
        <section className="glass rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <Fingerprint className="size-5 text-primary" />
            <h3 className="text-lg font-semibold">Business ID</h3>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Your one official Business ID. It is printed on your QR codes and links, never changes and always opens this business.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="rounded-lg border border-border bg-muted px-3 py-2 font-mono text-lg tracking-wider" data-testid="bid">{business.bid}</code>
            <Button variant="glass" onClick={() => copy(business.bid, "Business ID")}><Copy /> Copy code</Button>
          </div>
        </section>

        <section className="glass space-y-4 rounded-2xl p-5">
          <h3 className="text-lg font-semibold">Public links</h3>
          {[
            { label: "Review page", url: reviewUrl, what: "Review link" },
            { label: "Business profile", url: profileUrl, what: "Profile link" },
          ].map((l) => (
            <div key={l.label} className="grid gap-1.5">
              <Label>{l.label}</Label>
              <div className="flex gap-2">
                <Input readOnly value={l.url} aria-label={l.label} />
                <Button variant="glass" onClick={() => copy(l.url, l.what)} aria-label={`Copy ${l.label}`}><Copy /> Copy</Button>
                <Button asChild variant="glass" aria-label={`Open ${l.label}`}><a href={l.url} target="_blank" rel="noreferrer"><ExternalLink /></a></Button>
              </div>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Older links and QR codes you already printed keep working.</p>
        </section>

        <section className="glass grid gap-4 rounded-2xl p-5 sm:grid-cols-2">
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold">Simple review QR code</h3>
              <p className="text-xs text-muted-foreground">For multi-size printable posters, stands &amp; NFC cards, use QR &amp; Design Studio.</p>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="qr-colour">QR colour</Label>
            <Input id="qr-colour" type="color" className="h-10 p-1" value={colour} onChange={(e) => setColour(e.target.value)} />
          </div>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
            Logo in the middle
            <Switch className="shrink-0" checked={showLogo} onCheckedChange={setShowLogo} disabled={!business.logo_url} />
          </label>
          {showLogo && business.logo_url && (
            <div className="grid gap-3 rounded-xl border border-border p-3 sm:col-span-2 sm:grid-cols-3">
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-3">
                <span className="text-sm font-medium">Logo adjustments inside QR</span>
                <LogoAdjustButton logoUrl={business.logo_url} businessId={business.id} label="Crop / rotate logo" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="pl-logo-shape" className="text-xs">Shape</Label>
                <select id="pl-logo-shape" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={logoShape} onChange={(e) => setLogoShape(e.target.value as LogoShape)}>
                  <option value="rounded">Rounded</option>
                  <option value="circle">Circle</option>
                  <option value="square">Square</option>
                </select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="pl-logo-fit" className="text-xs">Fit</Label>
                <select id="pl-logo-fit" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={logoFit} onChange={(e) => setLogoFit(e.target.value as LogoFit)}>
                  <option value="contain">Fit full logo</option>
                  <option value="cover">Fill frame</option>
                </select>
              </div>
              <div className="grid gap-1">
                <div className="flex justify-between text-xs"><Label htmlFor="pl-logo-size">Size</Label><span className="font-mono text-muted-foreground">{Math.round(logoScale * 100)}%</span></div>
                <input id="pl-logo-size" type="range" min={0.14} max={0.26} step={0.01} value={logoScale} onChange={(e) => setLogoScale(Number(e.target.value))} className="accent-primary" />
              </div>
            </div>
          )}
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="qr-msg">Message under the code (max 50)</Label>
            <Input id="qr-msg" maxLength={50} value={message} onChange={(e) => setMessage(e.target.value)} />
          </div>
          {!scannable && (
            <p className="flex items-center gap-2 text-sm text-destructive sm:col-span-2">
              <AlertTriangle className="size-4" /> This colour is too light — phones may not scan it. Pick a darker one.
            </p>
          )}
          <p className="text-xs text-muted-foreground sm:col-span-2">Changing the design never changes the link inside the code.</p>
        </section>

        <section className="glass rounded-2xl p-5">
          <h3 className="text-lg font-semibold">Download &amp; share</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="hero" onClick={downloadPng} disabled={!qrUrl}><Download /> PNG</Button>
            <Button variant="glass" onClick={downloadJpg} disabled={!qrUrl}><Download /> JPG</Button>
            <Button variant="glass" onClick={downloadSvg} disabled={!qrUrl}><Download /> SVG</Button>
            <Button variant="glass" onClick={print} disabled={!qrUrl}><Printer /> Print</Button>
            <Button variant="glass" onClick={share} disabled={!reviewUrl}><Share2 /> Share QR</Button>
            <Button variant="glass" asChild disabled={!reviewUrl}>
              <a href={buildWhatsAppShareUrl(reviewUrl, business.name)} target="_blank" rel="noopener noreferrer"><MessageCircle /> WhatsApp</a>
            </Button>
            <Button variant="glass" onClick={copyImage} disabled={!qrUrl}><ImageIcon /> Copy image</Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Scans of this code are counted in your Growth dashboard (no personal data is kept).</p>
        </section>
      </div>
      <div>
        <p className="mb-2 text-sm text-muted-foreground">Preview</p>
        <canvas ref={preview} className="w-full rounded-2xl border border-border shadow-glow" aria-label="QR code preview" />
      </div>
    </div>
  );
}
