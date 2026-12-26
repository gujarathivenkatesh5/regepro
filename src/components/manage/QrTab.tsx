import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Save,
  Share2,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { reviewLink } from "@/lib/bid";
import { qrPermanentLink } from "@/lib/review-qr";
import {
  drawPoster,
  POSTER_SIZES,
  POSTER_TEXTS,
  posterTextColor,
  type PosterOptions,
  type PosterText,
} from "@/lib/poster";
import { LogoAdjustButton } from "@/components/media/LogoAdjustDialog";
import type { LogoFit, LogoShape } from "@/lib/logo-adjust";
import { contrastRatio } from "@/lib/print-card/model";
import type { TeamMember } from "@/lib/print-card/sources";
import { PrintCardsTab } from "@/components/print-cards/PrintCardsTab";
import { ColorField } from "@/components/print-cards/TextColors";
import { publicOrigin } from "@/lib/public-origin";
import {
  buildWhatsAppShareUrl,
  copyCanvasImage,
  downloadCanvasImage,
  shareQrAsset,
} from "@/lib/qr-share";

export function QrTab({
  business,
  team = [],
  canUseStudio = true,
  studioLockedNotice,
}: {
  business: Tables<"businesses">;
  team?: TeamMember[];
  canUseStudio?: boolean;
  studioLockedNotice?: ReactNode;
}) {
  const qc = useQueryClient();
  const [origin, setOrigin] = useState("");
  const [message, setMessage] = useState(business.qr_message);
  const [primary, setPrimary] = useState("#0f172a");
  const [secondary, setSecondary] = useState("#1e3a8a");
  const [showLogo, setShowLogo] = useState(true);
  const [logoShape, setLogoShape] = useState<LogoShape>("rounded");
  const [logoFit, setLogoFit] = useState<LogoFit>("contain");
  const [logoSize, setLogoSize] = useState(1);
  const [logoPadding, setLogoPadding] = useState(0);
  const [logoBg, setLogoBg] = useState("transparent");
  const [showGoogle, setShowGoogle] = useState(true);
  const [textColors, setTextColors] = useState<Partial<Record<PosterText, string>>>({});
  const [savingMsg, setSavingMsg] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [qrReady, setQrReady] = useState(false);
  const preview = useRef<HTMLCanvasElement>(null);

  useEffect(() => setOrigin(publicOrigin()), []);
  useEffect(() => setMessage(business.qr_message), [business.id, business.qr_message]);

  // Use the Main Business QR's permanent link once it exists; otherwise fall back cleanly to the BID review link
  // so a scannable QR code is always shown immediately even if no saved Design Studio card exists yet.
  const mainQr = useQuery({
    queryKey: ["main-review-qr", business.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("review_qr_codes")
        .select("public_id")
        .eq("business_id", business.id)
        .eq("kind", "main")
        .eq("active", true)
        .is("deleted_at", null)
        .is("archived_at", null)
        .is("replaced_at", null)
        .maybeSingle();
      if (error) throw error;
      return data?.public_id ?? "";
    },
  });

  const fallbackUrl = origin ? reviewLink(origin, business.bid, "qr") : "";
  const url = !origin
    ? ""
    : mainQr.data
      ? qrPermanentLink(origin, mainQr.data)
      : mainQr.isPending
        ? ""
        : fallbackUrl;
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
    if (!url || !preview.current) {
      setQrReady(false);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      if (!preview.current) return;
      drawPoster(preview.current, 600, 900, opts)
        .then(() => {
          if (alive) setQrReady(true);
        })
        .catch(() => {
          if (alive) setQrReady(false);
        });
    }, 100);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    url,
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
    business.name,
    business.location,
    business.logo_url,
    platformLine,
    textColors,
  ]);

  async function saveMessage() {
    setSavingMsg(true);
    try {
      const { error } = await supabase
        .from("businesses")
        .update({ qr_message: message.slice(0, 50) })
        .eq("id", business.id);
      if (error) {
        toast.error(error.message);
        return;
      }
      qc.invalidateQueries({ queryKey: ["manage", business.id] });
      toast.success("QR caption saved");
    } finally {
      setSavingMsg(false);
    }
  }

  async function download(label: string, w: number, h: number) {
    if (!url) return;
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
    const ok = await downloadCanvasImage(
      preview.current,
      `${(business.name || "business").replace(/[^\w]+/g, "_")}_QR`,
      "jpg",
    );
    if (!ok) toast.error("Couldn't create JPG image");
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">
          QR &amp; Design Studio
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your live scannable review QR code uses the <strong>Premium Corporate Design</strong> by default — customize colours or logo anytime below, and use Design Studio beneath it for NFC cards, stands, banners, and bulk prints.
        </p>
      </div>

      {/* Live Review QR + Controls (always renders a working QR even with zero saved designs) */}
      <section className="grid gap-5 rounded-xl border border-border bg-card p-4 sm:p-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7 xl:col-span-8">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Your review link
            </p>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <Input
                readOnly
                aria-label="Your review link"
                className="min-w-0 bg-surface-alt font-mono text-xs sm:text-sm"
                value={link}
              />
              <Button
                variant="outline"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(link)
                    .then(() => toast.success("Link copied"))
                    .catch(() => toast.error("Could not copy link"))
                }
              >
                <Copy /> Copy
              </Button>
              <Button asChild variant="outline">
                <a href={link} target="_blank" rel="noreferrer" aria-label="Open review link">
                  <ExternalLink />
                </a>
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="qr-poster-msg"
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Default QR caption (max 50)
            </Label>
            <div className="flex gap-2">
              <Input
                id="qr-poster-msg"
                maxLength={50}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <Button variant="outline" disabled={savingMsg} onClick={() => void saveMessage()}>
                <Save /> Save
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={!url || !!busy}
              onClick={() => void download("A4", 1240, 1754)}
            >
              {busy === "A4" ? <Loader2 className="animate-spin" /> : <Download />} Download QR (PNG)
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!qrReady}
              onClick={() => void downloadJpg()}
            >
              <Download /> JPG
            </Button>
            <Button size="sm" variant="outline" disabled={!link} onClick={() => void sharePoster()}>
              <Share2 /> Share QR
            </Button>
            <Button size="sm" variant="outline" disabled={!link} asChild>
              <a
                href={buildWhatsAppShareUrl(link, business.name)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle /> WhatsApp
              </a>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!qrReady}
              onClick={() => void copyImage()}
            >
              <ImageIcon /> Copy image
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/card/$businessId" params={{ businessId: business.id }} target="_blank">
                <CreditCard /> Digital card (NFC)
              </Link>
            </Button>
          </div>

          <details className="rounded-xl border border-border bg-surface-alt/40 p-3.5">
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
              <SlidersHorizontal className="size-4 text-primary" />
              Poster colours, logo adjustments &amp; print sizes
            </summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="c1">Main colour</Label>
                <Input
                  id="c1"
                  type="color"
                  className="h-10 p-1"
                  value={primary}
                  onChange={(e) => setPrimary(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="c2">Second colour</Label>
                <Input
                  id="c2"
                  type="color"
                  className="h-10 p-1"
                  value={secondary}
                  onChange={(e) => setSecondary(e.target.value)}
                />
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 text-sm">
                <span>Include logo</span>
                <Switch className="shrink-0" checked={showLogo} onCheckedChange={setShowLogo} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 text-sm">
                <span>Mention Google</span>
                <Switch className="shrink-0" checked={showGoogle} onCheckedChange={setShowGoogle} />
              </label>
              {showLogo && business.logo_url && (
                <div className="grid gap-3 rounded-xl border border-border bg-card p-3.5 sm:col-span-2 sm:grid-cols-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                    <span className="text-sm font-medium">Logo adjustments on QR poster</span>
                    <LogoAdjustButton
                      logoUrl={business.logo_url}
                      businessId={business.id}
                      label="Crop / rotate logo"
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="poster-logo-shape" className="text-xs">
                      Shape
                    </Label>
                    <select
                      id="poster-logo-shape"
                      className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm"
                      value={logoShape}
                      onChange={(e) => setLogoShape(e.target.value as LogoShape)}
                    >
                      <option value="rounded">Rounded</option>
                      <option value="circle">Circle</option>
                      <option value="square">Square</option>
                    </select>
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="poster-logo-fit" className="text-xs">
                      Fit
                    </Label>
                    <select
                      id="poster-logo-fit"
                      className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm"
                      value={logoFit}
                      onChange={(e) => setLogoFit(e.target.value as LogoFit)}
                    >
                      <option value="contain">Fit full logo</option>
                      <option value="cover">Fill frame</option>
                    </select>
                  </div>
                  <div className="grid gap-1">
                    <div className="flex justify-between text-xs">
                      <Label htmlFor="poster-logo-size">Size</Label>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {Math.round(logoSize * 100)}%
                      </span>
                    </div>
                    <input
                      id="poster-logo-size"
                      type="range"
                      min={0.65}
                      max={1.4}
                      step={0.05}
                      value={logoSize}
                      onChange={(e) => setLogoSize(Number(e.target.value))}
                      className="accent-primary"
                    />
                  </div>
                  <div className="grid gap-1">
                    <div className="flex justify-between text-xs">
                      <Label htmlFor="poster-logo-pad">Padding</Label>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {logoPadding}%
                      </span>
                    </div>
                    <input
                      id="poster-logo-pad"
                      type="range"
                      min={0}
                      max={28}
                      step={1}
                      value={logoPadding}
                      onChange={(e) => setLogoPadding(Number(e.target.value))}
                      className="accent-primary"
                    />
                  </div>
                  <div className="grid gap-1 sm:col-span-2">
                    <Label htmlFor="poster-logo-bg" className="text-xs">
                      Background behind logo
                    </Label>
                    <select
                      id="poster-logo-bg"
                      className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm"
                      value={logoBg}
                      onChange={(e) => setLogoBg(e.target.value)}
                    >
                      <option value="transparent">Transparent</option>
                      <option value="white">White</option>
                      <option value="dark">Dark</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-2 sm:col-span-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Download print sizes
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {POSTER_SIZES.map((s) => (
                    <Button
                      key={s.label}
                      variant="tile"
                      size="sm"
                      className="h-auto justify-between rounded-lg py-2"
                      disabled={!!busy || !url}
                      onClick={() => void download(s.label, s.w, s.h)}
                    >
                      <span className="font-medium">{s.label}</span>
                      <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground tabular-nums">
                        {s.w}×{s.h} {busy === s.label ? <Loader2 className="animate-spin" /> : <Download />}
                      </span>
                    </Button>
                  ))}
                </div>
              </div>

              <details className="rounded-xl border border-border bg-card p-3 sm:col-span-2" data-testid="poster-text-colours">
                <summary className="cursor-pointer text-sm font-medium">Text colours</summary>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Each text has its own colour. The QR code stays high-contrast and scannable.
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {POSTER_TEXTS.map((t) => {
                    const value = posterTextColor(opts, t.key);
                    const ratio = contrastRatio(value, "#ffffff");
                    return (
                      <div key={t.key} className="space-y-1">
                        <ColorField
                          id={`poster-${t.key}`}
                          label={`${t.label} colour`}
                          value={value}
                          defaultValue={t.key === "message" ? primary : t.fallback}
                          brand={[primary, secondary]}
                          onChange={(c) => setTextColors((cur) => ({ ...cur, [t.key]: c }))}
                        />
                        {ratio < 4.5 && (
                          <p className="text-xs text-warning">
                            Low contrast ({Math.round(ratio * 10) / 10}:1, aim for 4.5:1).
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </details>
            </div>
          </details>
        </div>

        <div className="lg:col-span-5 xl:col-span-4">
          <div className="mx-auto max-w-[300px] rounded-xl border border-border bg-surface-alt p-3">
            <p className="mb-2 text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Live Review QR Preview
            </p>
            <div className="relative overflow-hidden rounded-lg bg-white p-1.5">
              {!url && (
                <div className="flex aspect-[2/3] items-center justify-center text-xs text-muted-foreground">
                  <Loader2 className="mr-2 size-4 animate-spin" /> Loading QR…
                </div>
              )}
              <canvas
                ref={preview}
                aria-label={`${business.name || "Business"} review QR code preview`}
                className={`w-full rounded ${!url ? "hidden" : "block"}`}
              />
            </div>
            {url && (
              <p className="mt-2 truncate text-center font-mono text-[11px] text-muted-foreground">
                {url}
              </p>
            )}
          </div>
        </div>
      </section>

      {canUseStudio ? (
        <PrintCardsTab business={business} team={team} embedded />
      ) : (
        studioLockedNotice ?? (
          <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
            Design Studio is not enabled on this business&apos;s current plan.
          </div>
        )
      )}
    </div>
  );
}
