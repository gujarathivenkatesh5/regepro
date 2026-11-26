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
import { openStaffCardPrint, STAFF_CARD_CALL } from "@/lib/staff-qr-card";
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
export function EmployeeQrDialog({ staff, business, onClose }: { staff: QrStaff; business: QrBusiness; onClose: () => void }) {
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
  }), [url, staff.name, staff.designation, business.name, business.logo_url, platformLine]);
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
      [{ name: staff.name, role: staff.designation, photo: staff.photo ?? "", businessName: business.name, logoUrl: business.logo_url, design }],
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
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
