import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Copy, Download, ExternalLink, Printer, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { buildQrSvg, drawQrPng, type QrDesign } from "@/lib/qr-art";
import { appreciationLink } from "@/lib/appreciation-rules";
import { staffReviewShortLink } from "@/lib/staff-review-link";
import { openStaffCardPrint, STAFF_CARD_CALL, STAFF_CARD_CSS, STAFF_CARD_TEXTS, staffArtTextColors, staffCardHtml, staffCardTextColor, type StaffCardColors } from "@/lib/staff-qr-card";
import { FixedTextColors } from "@/components/print-cards/TextColors";
import { publicOrigin } from "@/lib/public-origin";

export type QrStaff = { name: string; designation: string; code: string; photo?: string };
export type QrBusiness = { name: string; bid: string; logo_url: string };

function saveBlob(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Personal appreciation QR for one employee. The code holds only the public link — never the private employee ID. */
export function EmployeeQrDialog({ staff, business, onClose, colors: shared, onColorsChange }: {
  staff: QrStaff;
  business: QrBusiness;
  onClose: () => void;
  /** Text colours shared with the "Print all" sheet; without them the dialog keeps its own for this session. */
  colors?: StaffCardColors;
  onColorsChange?: (c: StaffCardColors) => void;
}) {
  const [own, setOwn] = useState<StaffCardColors>({});
  const colors = shared ?? own;
  const setColors = onColorsChange ?? setOwn;
  const [origin, setOrigin] = useState("");
  const preview = useRef<HTMLCanvasElement>(null);
  const platformLine = platformQrLine(useBrand().settings);
  useEffect(() => setOrigin(publicOrigin()), []);
  const url = origin ? appreciationLink(origin, staff.code) : "";
  // Google review page with this person already chosen (verified again by the server on every visit).
  const reviewUrl = origin && business.bid ? staffReviewShortLink(origin, business.bid, staff.code) : "";
  const design: QrDesign = useMemo(() => ({
    url,
    colour: "#111827",
    message: STAFF_CARD_CALL,
    bid: business.name.slice(0, 40),
    businessName: staff.name,
    logoUrl: business.logo_url,
    showLogo: !!business.logo_url,
    platformLine,
    textColors: staffArtTextColors(colors),
  }), [url, staff.name, staff.designation, business.name, business.logo_url, platformLine, colors]);
  const card = { name: staff.name, role: staff.designation, photo: staff.photo ?? "", businessName: business.name, logoUrl: business.logo_url, design, colors };
  const file = `${staff.name.replace(/[^\w]+/g, "_")}_appreciation_QR`;

  useEffect(() => {
    if (!url) return;
    const t = setTimeout(() => { if (preview.current) drawQrPng(preview.current, design, 500).catch(() => undefined); }, 50);
    return () => clearTimeout(t);
  }, [design, url]);

  async function png() {
    const c = document.createElement("canvas");
    await drawQrPng(c, design, 1600);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
    if (blob) saveBlob(blob, `${file}.png`); else toast.error("Couldn't create the image");
  }
  function print(pdfHint = false) {
    const ok = openStaffCardPrint(
      [card],
      { title: `${staff.name} review QR`, columns: 1, pdfHint },
    );
    if (!ok) toast.error("Allow pop-ups to print");
  }
  async function share() {
    if (navigator.share) { try { await navigator.share({ title: `Appreciate ${staff.name}`, url }); } catch { /* closed */ } }
    else navigator.clipboard?.writeText(url).then(() => toast.success("Link copied"));
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{staff.name}'s appreciation QR</DialogTitle>
          <DialogDescription>Customers scan it to thank {staff.name.split(" ")[0]} personally. Reviews are linked to them automatically.</DialogDescription>
        </DialogHeader>
        <canvas ref={preview} className="mx-auto w-64 rounded-xl border border-border" aria-label="QR code preview" />
        <div className="flex gap-2">
          <Input readOnly value={url} aria-label="Appreciation link" />
          <Button variant="glass" size="icon" aria-label="Copy link" onClick={() => navigator.clipboard?.writeText(url).then(() => toast.success("Link copied"))}><Copy /></Button>
          <Button asChild variant="glass" size="icon" aria-label="Open page"><a href={url} target="_blank" rel="noreferrer"><ExternalLink /></a></Button>
        </div>
        {reviewUrl && (
          <div className="grid gap-1">
            <p className="text-xs text-muted-foreground">Google review link with {staff.name.split(" ")[0]} already chosen</p>
            <div className="flex gap-2">
              <Input readOnly value={reviewUrl} aria-label="Staff review link" />
              <Button variant="glass" size="icon" aria-label="Copy review link" onClick={() => navigator.clipboard?.writeText(reviewUrl).then(() => toast.success("Link copied"))}><Copy /></Button>
              <Button asChild variant="glass" size="icon" aria-label="Open review page"><a href={reviewUrl} target="_blank" rel="noreferrer"><ExternalLink /></a></Button>
            </div>
          </div>
        )}
        <details className="rounded-xl border border-border p-3" data-testid="staff-card-colours">
          <summary className="cursor-pointer text-sm font-medium">Text colours</summary>
          <div className="mt-3 space-y-3">
            {url && (
              <iframe
                title="Printed card preview"
                sandbox=""
                className="h-[26rem] w-full rounded-lg border border-border bg-white"
                srcDoc={`<!doctype html><style>${STAFF_CARD_CSS}body{padding:8px}</style>${staffCardHtml(card)}`}
              />
            )}
            <FixedTextColors
              idPrefix="staff-card"
              texts={STAFF_CARD_TEXTS}
              colors={colors}
              resolve={(k) => staffCardTextColor(colors, k)}
              onChange={setColors}
              note="Each text has its own colour. The QR code, background and border stay as they are."
            />
          </div>
        </details>
        <div className="flex flex-wrap gap-2">
          <Button variant="hero" onClick={png} disabled={!url}><Download /> PNG</Button>
          <Button variant="glass" onClick={() => saveBlob(new Blob([buildQrSvg(design)], { type: "image/svg+xml" }), `${file}.svg`)} disabled={!url}><Download /> SVG</Button>
          <Button variant="glass" onClick={() => print()} disabled={!url}><Printer /> Print</Button>
          <Button variant="glass" onClick={() => print(true)} disabled={!url}><Download /> PDF</Button>
          <Button variant="glass" onClick={share} disabled={!url}><Share2 /> Share</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
