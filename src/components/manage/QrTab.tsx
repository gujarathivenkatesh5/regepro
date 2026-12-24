import { useEffect, useRef, useState, type ReactNode } from "react";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { qrPermanentLink } from "@/lib/review-qr";
import { toast } from "sonner";
import { Copy, CreditCard, Download, ExternalLink, Image as ImageIcon, Loader2, MessageCircle, Palette, QrCode, Save, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { reviewLink } from "@/lib/bid";
import { drawPoster, POSTER_SIZES, POSTER_TEXTS, posterTextColor, type PosterOptions, type PosterText } from "@/lib/poster";
import { LogoAdjustButton } from "@/components/media/LogoAdjustDialog";
import type { LogoFit, LogoShape } from "@/lib/logo-adjust";
import { contrastRatio } from "@/lib/print-card/model";
import type { TeamMember } from "@/lib/print-card/sources";
import { PrintCardsTab } from "@/components/print-cards/PrintCardsTab";
import { ColorField } from "@/components/print-cards/TextColors";
import { publicOrigin } from "@/lib/public-origin";
import { buildWhatsAppShareUrl, copyCanvasImage, downloadCanvasImage, shareQrAsset } from "@/lib/qr-share";

export function QrTab({
  business,
  team = [],
  canUseStudio = true,
  initialView,
  studioLockedNotice,
}: {
  business: Tables<"businesses">;
  team?: TeamMember[];
  canUseStudio?: boolean;
  initialView?: "studio" | "quick" | undefined;
  studioLockedNotice?: ReactNode;
}) {
  const qc = useQueryClient();
  const [view, setView] = useState<"studio" | "quick">(initialView ?? (canUseStudio ? "studio" : "quick"));
  useEffect(() => {
    if (initialView) setView(initialView);
    else if (!canUseStudio) setView("quick");
  }, [initialView, canUseStudio, business.id]);
  const [origin, setOrigin] = useState("");
  const [message, setMessage] = useState(business.qr_message);
  const [primary, setPrimary] = useState("#0891b2");
  const [secondary, setSecondary] = useState("#1e3a8a");
  const [showLogo, setShowLogo] = useState(true);
  const [logoShape, setLogoShape] = useState<LogoShape>("rounded");
  const [logoFit, setLogoFit] = useState<LogoFit>("contain");
  const [logoSize, setLogoSize] = useState(1);
  const [logoPadding, setLogoPadding] = useState(0);
  const [logoBg, setLogoBg] = useState("transparent");
  const [showGoogle, setShowGoogle] = useState(true);
  const [textColors, setTextColors] = useState<Partial<Record<PosterText, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);

  useEffect(() => setOrigin(publicOrigin()), []);
  useEffect(() => setMessage(business.qr_message), [business.id, business.qr_message]);
  // The poster carries the Main Business QR's permanent link once that QR exists; until then the short BID link
  // (?src=qr counts scans, attribution only). Posters printed earlier keep working either way.
  const mainQr = useQuery({
    queryKey: ["main-review-qr", business.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("review_qr_codes").select("public_id").eq("business_id", business.id).eq("kind", "main").eq("active", true).is("deleted_at", null).is("archived_at", null).is("replaced_at", null).maybeSingle();
      if (error) throw error;
      return data?.public_id ?? "";
    },
  });
  const url = !origin || mainQr.isPending ? "" : mainQr.data ? qrPermanentLink(origin, mainQr.data) : reviewLink(origin, business.bid, "qr");
  const link = origin ? reviewLink(origin, business.bid) : "";

  const platformLine = platformQrLine(useBrand().settings);
  const opts: PosterOptions = {
    url,
    name: business.name,
    location: business.location,
    logoUrl: business.logo_url,
    message,
    primary,
    secondary,
    showLogo,
    logoShape,
    logoFit,
    logoSize,
    logoPadding,
    logoBg,
    showGoogle,
    platformLine,
    textColors,
  };

  useEffect(() => {
    if (!url || !preview.current) return;
    const t = setTimeout(() => {
      drawPoster(preview.current!, 600, 900, opts).catch(() => undefined);
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, message, primary, secondary, showLogo, logoShape, logoFit, logoSize, logoPadding, logoBg, showGoogle, business.name, business.location, business.logo_url, platformLine, textColors]);

  async function download(label: string, w: number, h: number) {
    setBusy(label);
    try {
      const c = document.createElement("canvas");
      await drawPoster(c, w, h, opts);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
      if (!blob) throw new Error("This size is too large for your device. Try a smaller one.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(business.name || "business").replace(/[^\w]+/g, "_")}_QR_${label.replace(/[^\w]+/g, "_")}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the image");
    } finally {
      setBusy(null);
    }
  }

  async function saveMessage() {
    const { error } = await supabase.from("businesses").update({ qr_message: message.slice(0, 50) }).eq("id", business.id);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["manage", business.id] });
    toast.success("Message saved");
  }

  async function sharePoster() {
    if (!link) return;
    const res = await shareQrAsset({
      canvas: preview.current,
      url: link,
      title: `${business.name} — Review QR`,
      text: `Scan this QR code to review ${business.name}`,
      fileName: `${(business.name || "business").replace(/[^\w]+/g, "_")}_QR`,
    });
    if (!res.shared) {
      await navigator.clipboard?.writeText(link);
      toast.success("Review link copied");
    }
  }

  async function copyImage() {
    if (!preview.current) return;
    const ok = await copyCanvasImage(preview.current);
    if (ok) toast.success("QR image copied");
    else toast.error("Image copy isn't supported in this browser — download or share instead.");
  }

  async function downloadJpg() {
    if (!preview.current) return;
    const ok = await downloadCanvasImage(preview.current, `${(business.name || "business").replace(/[^\w]+/g, "_")}_QR`, "jpg");
    if (!ok) toast.error("Couldn't create JPG image");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">
            QR &amp; Design Studio
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Share your review link, create custom posters, QR stands &amp; NFC cards in Design Studio, or download an instant poster.
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your review link</p>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <Input readOnly aria-label="Your review link" className="min-w-0 bg-surface-alt font-mono text-xs sm:text-sm" value={link} />
              <Button variant="outline" onClick={() => navigator.clipboard?.writeText(link).then(() => toast.success("Link copied")).catch(() => toast.error("Could not copy link"))}><Copy /> Copy</Button>
              <Button asChild variant="outline"><a href={link} target="_blank" rel="noreferrer" aria-label="Open review link"><ExternalLink /></a></Button>
            </div>
          </div>
          <Button asChild variant="outline" className="shrink-0 self-start lg:self-end">
            <Link to="/card/$businessId" params={{ businessId: business.id }} target="_blank">
              <CreditCard /> Digital card (NFC)
            </Link>
          </Button>
        </div>
      </section>

      <Tabs value={view} onValueChange={(v) => setView(v as "studio" | "quick")} className="space-y-5">
        <TabsList>
          <TabsTrigger value="studio"><Palette className="size-4" /> Design Studio</TabsTrigger>
          <TabsTrigger value="quick"><QrCode className="size-4" /> Quick Poster</TabsTrigger>
        </TabsList>

        <TabsContent value="studio" className="mt-0">
          {canUseStudio ? (
            <PrintCardsTab business={business} team={team} />
          ) : (
            studioLockedNotice ?? (
              <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
                Design Studio is not enabled on this business&apos;s current plan. Use Quick Poster to customise and download your printable QR poster.
              </div>
            )
          )}
        </TabsContent>

        <TabsContent value="quick" className="mt-0">
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-7">
              <section className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
                <h3 className="text-[15px] font-semibold text-foreground sm:col-span-2">Customise instant poster</h3>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="qr-poster-msg">Message (max 50 characters)</Label>
                  <div className="flex gap-2">
                    <Input id="qr-poster-msg" maxLength={50} value={message} onChange={(e) => setMessage(e.target.value)} />
                    <Button variant="outline" onClick={saveMessage}><Save /> Save</Button>
                  </div>
                </div>
          <div className="grid gap-1.5">
            <Label htmlFor="c1">Main colour</Label>
            <Input id="c1" type="color" className="h-10 p-1" value={primary} onChange={(e) => setPrimary(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="c2">Second colour</Label>
            <Input id="c2" type="color" className="h-10 p-1" value={secondary} onChange={(e) => setSecondary(e.target.value)} />
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm"><span>Include logo</span> <Switch className="shrink-0" checked={showLogo} onCheckedChange={setShowLogo} /></label>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm"><span>Mention Google</span> <Switch className="shrink-0" checked={showGoogle} onCheckedChange={setShowGoogle} /></label>
          {showLogo && business.logo_url && (
            <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/40 p-3.5 sm:col-span-2 sm:grid-cols-2">
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                <span className="text-sm font-medium">Logo adjustments on poster</span>
                <LogoAdjustButton logoUrl={business.logo_url} businessId={business.id} label="Crop / rotate logo" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="poster-logo-shape" className="text-xs">Shape</Label>
                <select id="poster-logo-shape" className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm" value={logoShape} onChange={(e) => setLogoShape(e.target.value as LogoShape)}>
                  <option value="rounded">Rounded</option>
                  <option value="circle">Circle</option>
                  <option value="square">Square</option>
                </select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="poster-logo-fit" className="text-xs">Fit</Label>
                <select id="poster-logo-fit" className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm" value={logoFit} onChange={(e) => setLogoFit(e.target.value as LogoFit)}>
                  <option value="contain">Fit full logo</option>
                  <option value="cover">Fill frame</option>
                </select>
              </div>
              <div className="grid gap-1">
                <div className="flex justify-between text-xs"><Label htmlFor="poster-logo-size">Size</Label><span className="font-mono text-muted-foreground tabular-nums">{Math.round(logoSize * 100)}%</span></div>
                <input id="poster-logo-size" type="range" min={0.65} max={1.4} step={0.05} value={logoSize} onChange={(e) => setLogoSize(Number(e.target.value))} className="accent-primary" />
              </div>
              <div className="grid gap-1">
                <div className="flex justify-between text-xs"><Label htmlFor="poster-logo-pad">Padding</Label><span className="font-mono text-muted-foreground tabular-nums">{logoPadding}%</span></div>
                <input id="poster-logo-pad" type="range" min={0} max={28} step={1} value={logoPadding} onChange={(e) => setLogoPadding(Number(e.target.value))} className="accent-primary" />
              </div>
              <div className="grid gap-1 sm:col-span-2">
                <Label htmlFor="poster-logo-bg" className="text-xs">Background behind logo</Label>
                <select id="poster-logo-bg" className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm" value={logoBg} onChange={(e) => setLogoBg(e.target.value)}>
                  <option value="transparent">Transparent</option>
                  <option value="white">White</option>
                  <option value="dark">Dark</option>
                </select>
              </div>
            </div>
          )}
          <details className="rounded-xl border border-border p-3.5 sm:col-span-2" data-testid="poster-text-colours">
            <summary className="cursor-pointer text-sm font-medium">Text colours</summary>
            <p className="mt-2 text-xs text-muted-foreground">Each text has its own colour. The QR code and background colours stay as they are.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {POSTER_TEXTS.map((t) => {
                const value = posterTextColor(opts, t.key);
                const ratio = contrastRatio(value, "#ffffff");
                return (
                  <div key={t.key} className="space-y-1">
                    <ColorField id={`poster-${t.key}`} label={`${t.label} colour`} value={value} defaultValue={t.key === "message" ? primary : t.fallback} brand={[primary, secondary]} onChange={(c) => setTextColors((cur) => ({ ...cur, [t.key]: c }))} />
                    {ratio < 4.5 && <p className="text-xs text-warning">Hard to read on the white card ({Math.round(ratio * 10) / 10}:1, aim for 4.5:1).</p>}
                  </div>
                );
              })}
            </div>
          </details>
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-[15px] font-semibold text-foreground">Download for printing</h3>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {POSTER_SIZES.map((s) => (
              <Button key={s.label} variant="tile" className="h-auto justify-between rounded-lg py-2.5" disabled={!!busy || !url} onClick={() => download(s.label, s.w, s.h)}>
                <span className="font-medium">{s.label}</span>
                <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground tabular-nums">
                  {s.w}×{s.h} {busy === s.label ? <Loader2 className="animate-spin" /> : <Download />}
                </span>
              </Button>
            ))}
          </div>
          <p className="mt-2.5 text-xs text-muted-foreground">Very large sizes may fail on phones — use a computer for wall and outdoor signs.</p>
        </section>
      </div>
      <div className="space-y-3 lg:col-span-5 lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-xl border border-brand-2 bg-brand-2 p-5 text-white dark:border-border dark:bg-surface-alt dark:text-foreground">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-white/90 dark:text-muted-foreground">
            Live Poster Preview
          </p>
          <div className="overflow-hidden rounded-lg bg-white p-2">
            <canvas ref={preview} className="w-full rounded" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Button size="sm" disabled={!link} onClick={sharePoster}>
            <Share2 /> Share QR
          </Button>
          <Button size="sm" variant="outline" disabled={!link} asChild>
            <a href={buildWhatsAppShareUrl(link, business.name)} target="_blank" rel="noopener noreferrer"><MessageCircle /> WhatsApp</a>
          </Button>
          <Button size="sm" variant="outline" disabled={!link} onClick={copyImage}>
            <ImageIcon /> Copy image
          </Button>
          <Button size="sm" variant="outline" disabled={!link} onClick={downloadJpg}>
            <Download /> JPG
          </Button>
        </div>
      </div>
      </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
