import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Printer, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { invitationOrigin } from "@/lib/public-origin";
import { resolveCardTheme, type CardPalette } from "@/lib/stamppass-themes";

export type PrintStyleId = "classic" | "bold" | "frame" | "minimal" | "table_tent";

const PRINT_STYLES: { id: PrintStyleId; label: string; hint: string }[] = [
  { id: "classic", label: "Classic poster", hint: "Balanced header + clean white QR body" },
  { id: "bold", label: "Bold poster", hint: "Full-bleed card color, maximum counter visibility" },
  { id: "frame", label: "Framed poster", hint: "Clean border frame matching your stamp card" },
  { id: "minimal", label: "Minimal poster", hint: "White paper, low ink, fast office printing" },
  { id: "table_tent", label: "Table tent (foldable A4)", hint: "Two-sided triangle tent with fold lines" },
];

function escHtml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

/**
 * Full StampPass 1.4.2 Print Kit (4 A4 poster styles + foldable A4 triangle table tent).
 * Opens a crisp print-ready A4 window using the exact card theme palette, logo & tracked QR link.
 */
export function CardPrintKit({
  businessName,
  programId,
  programName,
  reward,
  color,
  palette,
  logoUrl,
  placeholderHeadline,
}: {
  businessName: string;
  programId: string;
  programName: string;
  reward: string;
  color?: string | null;
  palette?: Partial<CardPalette>;
  logoUrl?: string | null;
  placeholderHeadline?: string | undefined;
}) {
  const [style, setStyle] = useState<PrintStyleId>("bold");
  const [headline, setHeadline] = useState(reward ? `Collect stamps & get ${reward}` : `Join ${programName}`);
  const [qr, setQr] = useState("");
  const pal = resolveCardTheme(color, palette);
  const srcTag = style === "table_tent" ? "tent" : `poster_${style}`;
  const joinUrl = `${invitationOrigin()}/join/${programId}?src=${srcTag}`;

  useEffect(() => {
    setHeadline(reward ? `Collect stamps & get ${reward}` : `Join ${programName}`);
  }, [programId, programName, reward]);

  useEffect(() => {
    let cancel = false;
    void QRCode.toDataURL(joinUrl, { width: 640, margin: 2, errorCorrectionLevel: "M" })
      .then((u) => { if (!cancel) setQr(u); })
      .catch(() => { if (!cancel) setQr(""); });
    return () => { cancel = true; };
  }, [joinUrl]);

  function openPrint() {
    if (!qr) { toast.error("QR code is still preparing — try again in a second."); return; }
    const w = window.open("", "_blank");
    if (!w) { toast.error("Allow pop-ups to open the printable A4 sheet."); return; }
    w.opener = null;
    const safeBiz = escHtml(businessName);
    const safeHead = escHtml(headline.trim() || programName);
    const headSize = headline.length > 45 ? "32pt" : "42pt";
    const logoTag = logoUrl ? `<img src="${escHtml(logoUrl)}" alt="" style="max-height:16mm;max-width:72mm;object-fit:contain;" />` : safeBiz;

    let bodyHtml = "";
    if (style === "table_tent") {
      bodyHtml = `
        <style>
          .face{position:absolute;left:0;width:210mm;height:99mm;background:${pal.background_color};color:${pal.text_color};box-sizing:border-box;padding:12mm 14mm;display:flex;justify-content:space-between;align-items:center;gap:10mm;}
          .flipped{transform:rotate(180deg);transform-origin:50% 50%;}
          .left{flex:1;min-width:0;}
          .biz{font-size:13pt;opacity:.88;margin-bottom:4mm;}
          .hl{font-size:${headline.length > 45 ? "19pt" : "25pt"};font-weight:700;line-height:1.08;margin-bottom:4mm;}
          .hint{font-size:11pt;color:${pal.label_color};}
          .code{width:62mm;height:62mm;padding:3.5mm;background:#fff;border-radius:3mm;flex-shrink:0;}
          .code img{width:100%;height:100%;display:block;}
          .fold{position:absolute;left:0;width:210mm;border-top:.35mm dashed #94a3b8;}
          .base{position:absolute;top:198mm;left:0;width:210mm;height:99mm;display:flex;align-items:center;justify-content:center;color:#64748b;font-size:11pt;text-align:center;padding:0 28mm;box-sizing:border-box;}
        </style>
        <div class="face flipped" style="top:0"><div class="left"><div class="biz">${logoTag}</div><div class="hl">${safeHead}</div><div class="hint">Scan with your phone camera — no app required.</div></div><div class="code"><img src="${qr}" alt="QR" /></div></div>
        <div class="face" style="top:99mm"><div class="left"><div class="biz">${logoTag}</div><div class="hl">${safeHead}</div><div class="hint">Scan with your phone camera — no app required.</div></div><div class="code"><img src="${qr}" alt="QR" /></div></div>
        <div class="fold" style="top:99mm"></div>
        <div class="fold" style="top:198mm"></div>
        <div class="base">Fold along both dashed lines to make a sturdy triangle stand with this panel underneath. Tape the loose edge to the back side.</div>
      `;
    } else if (style === "bold") {
      bodyHtml = `
        <div style="position:absolute;inset:0;background:${pal.background_color};color:${pal.text_color};display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:20mm 18mm;text-align:center;box-sizing:border-box;">
          <div style="font-size:20pt;font-weight:600;">${logoTag}</div>
          <div style="font-size:${headSize};font-weight:700;line-height:1.06;max-width:170mm;">${safeHead}</div>
          <div style="width:98mm;height:98mm;padding:6mm;background:#fff;border-radius:8mm;box-shadow:0 8px 24px rgba(0,0,0,.18);"><img src="${qr}" alt="QR" style="width:100%;height:100%;display:block;" /></div>
          <div>
            <div style="font-size:22pt;font-weight:700;margin-bottom:4mm;">Scan to get your card</div>
            <div style="font-size:12pt;color:${pal.label_color};">Apple Wallet, Google Wallet or your browser. No app to install.</div>
          </div>
        </div>
      `;
    } else if (style === "frame") {
      bodyHtml = `
        <div style="position:absolute;inset:0;background:${pal.strip_color};padding:14mm;box-sizing:border-box;">
          <div style="width:100%;height:100%;background:#fff;border:3mm solid ${pal.background_color};border-radius:6mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:18mm 14mm;text-align:center;box-sizing:border-box;color:#171717;">
            <div style="font-size:18pt;font-weight:600;color:${pal.background_color};">${logoTag}</div>
            <div style="font-size:${headSize};font-weight:700;line-height:1.08;max-width:155mm;">${safeHead}</div>
            <div style="width:90mm;height:90mm;padding:4mm;border:1mm solid ${pal.empty_color};border-radius:5mm;"><img src="${qr}" alt="QR" style="width:100%;height:100%;display:block;" /></div>
            <div>
              <div style="display:inline-block;padding:3mm 10mm;border-radius:99px;background:${pal.stamp_color};color:#fff;font-size:15pt;font-weight:700;margin-bottom:4mm;">Scan to join free</div>
              <div style="font-size:11pt;color:#555;">Works on any phone camera — zero app install.</div>
            </div>
          </div>
        </div>
      `;
    } else if (style === "minimal") {
      bodyHtml = `
        <div style="position:absolute;inset:0;background:#fff;color:#171717;padding:22mm;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="font-size:18pt;font-weight:600;margin-bottom:8mm;">${logoTag}</div>
            <div style="width:26mm;height:2.5mm;background:${pal.stamp_color};margin-bottom:8mm;"></div>
            <div style="font-size:${headline.length > 45 ? "34pt" : "46pt"};font-weight:700;line-height:1.05;max-width:160mm;">${safeHead}</div>
          </div>
          <div style="display:flex;align-items:flex-end;gap:12mm;">
            <img src="${qr}" alt="QR" style="width:92mm;height:92mm;display:block;" />
            <div style="padding-bottom:4mm;">
              <div style="font-size:18pt;font-weight:700;margin-bottom:3mm;">Scan to get your card</div>
              <div style="font-size:11pt;color:#555;line-height:1.4;">Point your phone camera at the code. Your card saves to Apple Wallet, Google Wallet or your browser.</div>
            </div>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div style="position:absolute;inset:0;background:#fff;color:#171717;display:flex;flex-direction:column;box-sizing:border-box;">
          <div style="background:${pal.background_color};color:${pal.text_color};padding:18mm 18mm 14mm;text-align:center;">
            <div style="font-size:18pt;font-weight:600;margin-bottom:4mm;">${logoTag}</div>
            <div style="font-size:${headSize};font-weight:700;line-height:1.08;">${safeHead}</div>
          </div>
          <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10mm;background:${pal.strip_color};padding:12mm;">
            <div style="width:100mm;height:100mm;padding:5mm;background:#fff;border-radius:6mm;box-shadow:0 6px 20px rgba(0,0,0,.08);"><img src="${qr}" alt="QR" style="width:100%;height:100%;display:block;" /></div>
            <div style="text-align:center;">
              <div style="font-size:20pt;font-weight:700;color:#171717;margin-bottom:2mm;">Scan to get your card</div>
              <div style="font-size:11.5pt;color:#475569;">No app required · tracked link: ${escHtml(joinUrl)}</div>
            </div>
          </div>
        </div>
      `;
    }

    w.document.open();
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${safeBiz} — ${escHtml(style)}</title><style>@page{size:A4;margin:0}body{margin:0;font-family:'Instrument Sans',system-ui,sans-serif;}</style></head><body>${bodyHtml}</body></html>`);
    w.document.close();
    w.setTimeout(() => { if (!w.closed) w.print(); }, 280);
  }

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="grid content-start gap-3 min-w-0">
        <div className="grid gap-1.5">
          <Label htmlFor="sp-print-headline">Poster / tent headline</Label>
          <Input
            id="sp-print-headline"
            maxLength={90}
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            placeholder={placeholderHeadline ?? "Collect 10 stamps & get 1 free reward"}
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PRINT_STYLES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStyle(st.id)}
              className={`rounded-xl border p-3 text-left transition-colors ${
                style === st.id
                  ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                  : "border-border bg-card hover:border-primary/40"
              }`}
            >
              <p className="text-xs font-semibold text-foreground">{st.label}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{st.hint}</p>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="hero" onClick={openPrint} disabled={!qr}>
            <Printer className="size-4" /> Print A4 / Save PDF
          </Button>
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Sparkles className="size-3.5 text-primary" /> Tracked QR source: <code>?src={srcTag}</code>
          </span>
        </div>
      </div>

      {/* Live miniature A4 preview */}
      <div className="flex items-center justify-center rounded-2xl border border-border bg-muted/35 p-4">
        <div
          className="relative flex aspect-[210/297] w-full max-w-[200px] flex-col items-center justify-between overflow-hidden rounded-lg p-3 text-center shadow-md"
          style={{
            backgroundColor:
              style === "bold" || style === "table_tent"
                ? pal.background_color
                : style === "frame"
                  ? pal.strip_color
                  : "#ffffff",
            color:
              style === "bold" || style === "table_tent" ? pal.text_color : "#171717",
            border:
              style === "frame" ? `5px solid ${pal.background_color}` : "1px solid rgba(0,0,0,0.08)",
          }}
        >
          <p className="max-w-full truncate text-[9px] font-semibold opacity-90">{businessName}</p>
          <p className="line-clamp-3 text-[11px] font-bold leading-tight">{headline || programName}</p>
          <div className="w-[62%] rounded-md bg-white p-1.5 shadow-xs">
            {qr ? (
              <img src={qr} alt="Poster QR preview" className="aspect-square w-full" />
            ) : (
              <div className="aspect-square w-full animate-pulse bg-muted" />
            )}
          </div>
          <p className="text-[8px] font-semibold opacity-80">
            {style === "table_tent" ? "Foldable A4 Triangle Tent" : "Scan to get your card"}
          </p>
        </div>
      </div>
    </div>
  );
}
