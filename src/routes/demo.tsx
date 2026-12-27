import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import QRCode from "qrcode";
import { toast } from "sonner";
import {
  ArrowRight,
  Calculator,
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Sparkles,
  Stamp,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SiteFooter, SiteHeader, WhatsAppLink } from "@/components/brand/BrandContact";
import {
  buildDemoDraftPreview,
  calculateEditableRoi,
  DEMO_INDUSTRY_PRESETS,
  sanitizeDemoBusinessName,
} from "@/lib/sales-growth-kit";
import { brandSocialImageMeta, canonical } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/demo")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Live QR Stand, Review Preview & ROI Estimator — ReviewGeniePro" },
      {
        name: "description",
        content:
          "Try a 30-second interactive preview: customize your branded QR review stand, test non-gated review drafts, and estimate repeat-visit potential — no login needed.",
      },
      { property: "og:title", content: "Live QR Stand & Review Preview — ReviewGeniePro" },
      {
        property: "og:description",
        content: "Build a live branded QR preview for your business in 30 seconds — free, no signup required.",
      },
      { property: "og:type", content: "website" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/demo")],
  }),
  component: InteractiveDemoPage,
});

function InteractiveDemoPage() {
  const [presetId, setPresetId] = useState<string>(DEMO_INDUSTRY_PRESETS[0]!.id);
  const preset = useMemo(
    () => DEMO_INDUSTRY_PRESETS.find((p) => p.id === presetId) ?? DEMO_INDUSTRY_PRESETS[0]!,
    [presetId],
  );
  const [bizName, setBizName] = useState("");
  const [location, setLocation] = useState("");
  const [rating, setRating] = useState(5);
  const [selectedTags, setSelectedTags] = useState<string[]>([
    preset.tags[0]!,
    preset.tags[1]!,
  ]);
  const [qrUrl, setQrUrl] = useState("");

  // Editable ROI inputs (seeded per industry, never a guarantee)
  const [walkIns, setWalkIns] = useState(String(preset.defaultWalkIns));
  const [avgBill, setAvgBill] = useState(String(preset.defaultAvgBill));
  const [repeatLift, setRepeatLift] = useState(String(preset.defaultRepeatLiftPct));
  const [reviewRate, setReviewRate] = useState(String(preset.defaultReviewRatePct));

  const displayName = sanitizeDemoBusinessName(bizName, preset.sampleName);
  const displayLocation = sanitizeDemoBusinessName(location, preset.sampleLocation);
  const sampleDraft = useMemo(
    () => buildDemoDraftPreview({ businessName: displayName, rating, selectedTags }),
    [displayName, rating, selectedTags],
  );
  const roi = useMemo(
    () =>
      calculateEditableRoi({
        monthlyWalkIns: Number(walkIns),
        avgBill: Number(avgBill),
        repeatLiftPct: Number(repeatLift),
        reviewRatePct: Number(reviewRate),
      }),
    [walkIns, avgBill, repeatLift, reviewRate],
  );

  const previewTargetUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/r/123456?preview=1`
      : "https://reviewgeniepro.in/r/123456";

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(previewTargetUrl, {
      width: 440,
      margin: 2,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        if (active) setQrUrl("");
      });
    return () => {
      active = false;
    };
  }, [previewTargetUrl]);

  function applyPreset(id: string) {
    const next = DEMO_INDUSTRY_PRESETS.find((p) => p.id === id);
    if (!next) return;
    setPresetId(next.id);
    setSelectedTags([next.tags[0]!, next.tags[1]!]);
    setWalkIns(String(next.defaultWalkIns));
    setAvgBill(String(next.defaultAvgBill));
    setRepeatLift(String(next.defaultRepeatLiftPct));
    setReviewRate(String(next.defaultReviewRatePct));
  }

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag].slice(0, 4),
    );
  }

  function downloadSampleStandPng() {
    if (!qrUrl) return;
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      const styles = getComputedStyle(document.documentElement);
      const primary = styles.getPropertyValue("--primary").trim();
      const fg = primary ? `hsl(${primary})` : "#2563eb";

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, canvas.width, 28);

      ctx.fillStyle = "#111827";
      ctx.font = "700 50px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(displayName.slice(0, 26), canvas.width / 2, 160);

      ctx.fillStyle = "#4b5563";
      ctx.font = "400 28px system-ui, -apple-system, sans-serif";
      ctx.fillText(displayLocation.slice(0, 34), canvas.width / 2, 212);

      ctx.fillStyle = "#111827";
      ctx.font = "600 34px system-ui, -apple-system, sans-serif";
      ctx.fillText("Scan to share your honest review", canvas.width / 2, 310);

      ctx.drawImage(img, 200, 360, 500, 500);

      ctx.fillStyle = "#f59e0b";
      ctx.font = "400 54px system-ui, -apple-system, sans-serif";
      ctx.fillText("★ ★ ★ ★ ★", canvas.width / 2, 935);

      ctx.fillStyle = "#4b5563";
      ctx.font = "500 24px system-ui, -apple-system, sans-serif";
      ctx.fillText("Sample preview · Google Reviews open at every rating", canvas.width / 2, 1020);

      ctx.fillStyle = "#6b7280";
      ctx.font = "500 22px system-ui, -apple-system, sans-serif";
      ctx.fillText("Powered by ReviewGeniePro · reviewgeniepro.in", canvas.width / 2, 1130);

      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `${displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "demo"}-qr-preview.png`;
      a.click();
      toast.success("Sample QR preview downloaded");
    };
    img.src = qrUrl;
  }

  async function copyDraft() {
    try {
      await navigator.clipboard?.writeText(sampleDraft);
      toast.success("Sample draft copied");
    } catch {
      toast.error("Couldn't copy automatically — select the text manually.");
    }
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />

      <main className="mx-auto max-w-6xl space-y-10 px-4 pb-24 pt-10 sm:pt-14">
        {/* Hero */}
        <section className="space-y-4 text-center">
          <Badge variant="outline" className="mx-auto gap-1.5 rounded-pill px-3 py-1 text-xs">
            <Sparkles className="size-3.5 text-primary" aria-hidden />
            Free 30-second interactive preview · No signup needed
          </Badge>
          <h1 className="mx-auto max-w-3xl text-3xl font-extrabold tracking-tight sm:text-5xl">
            See your branded <span className="text-gradient">QR stand &amp; review flow</span> live
          </h1>
          <p className="mx-auto max-w-2xl text-base text-muted-foreground sm:text-lg">
            Type your business name, pick your industry, test an honest review draft, and run your own repeat-visit estimate before you buy.
          </p>
        </section>

        {/* Controls */}
        <section className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="demo-biz-name">Your business name</Label>
              <Input
                id="demo-biz-name"
                maxLength={80}
                placeholder={preset.sampleName}
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="demo-biz-loc">Area or city (optional)</Label>
              <Input
                id="demo-biz-loc"
                maxLength={80}
                placeholder={preset.sampleLocation}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Choose industry template
            </p>
            <div className="flex flex-wrap gap-2">
              {DEMO_INDUSTRY_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={p.id === presetId}
                  onClick={() => applyPreset(p.id)}
                  className={cn(
                    "rounded-pill border px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm",
                    p.id === presetId
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Live QR Stand + Interactive Review Preview */}
        <section className="grid gap-6 lg:grid-cols-2">
          {/* QR Stand Preview */}
          <div className="flex flex-col items-center justify-between gap-5 rounded-2xl border border-border bg-card p-6 text-center">
            <div className="w-full space-y-1">
              <div className="mx-auto mb-2 h-1.5 w-24 rounded-full bg-primary" aria-hidden />
              <Badge variant="outline" className="mb-2 text-[11px]">
                <QrCode className="mr-1 size-3 text-primary" aria-hidden />
                Branded QR Counter Stand Preview
              </Badge>
              <h2 className="break-words text-2xl font-bold text-foreground">{displayName}</h2>
              <p className="text-sm text-muted-foreground">{displayLocation}</p>
            </div>

            <div className="rounded-2xl border border-border bg-background p-4 shadow-sm">
              {qrUrl ? (
                <img
                  src={qrUrl}
                  alt={`Preview QR code for ${displayName}`}
                  className="mx-auto size-48 rounded-lg sm:size-56"
                />
              ) : (
                <div className="grid size-48 place-items-center text-xs text-muted-foreground sm:size-56">
                  Generating preview…
                </div>
              )}
              <div className="mt-3 flex justify-center gap-1" aria-hidden>
                {[1, 2, 3, 4, 5].map((i) => (
                  <Star key={i} className="size-4 fill-star text-star" />
                ))}
              </div>
              <p className="mt-2 text-xs font-medium text-foreground">
                Scan to share your honest review
              </p>
            </div>

            <div className="w-full space-y-2 rounded-xl border border-border/80 bg-surface-alt/70 p-3 text-left text-xs">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <Stamp className="size-4 shrink-0 text-primary" aria-hidden />
                Bonus Loyalty Stamp Card Idea
              </div>
              <p className="text-muted-foreground">
                Example reward: <strong className="text-foreground">{preset.stampReward}</strong>
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={downloadSampleStandPng} disabled={!qrUrl}>
                <Download className="size-4" /> Download sample PNG
              </Button>
              <Button asChild size="sm" variant="hero">
                <Link to="/register">
                  Activate my live QR <ArrowRight className="size-4" />
                </Link>
              </Button>
            </div>
          </div>

          {/* Interactive Non-Gated Review Draft Preview */}
          <div className="flex flex-col justify-between gap-5 rounded-2xl border border-border bg-card p-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="outline" className="text-[11px]">
                  <Sparkles className="mr-1 size-3 text-primary" aria-hidden />
                  Interactive Review Flow (Illustrative)
                </Badge>
                <span className="flex items-center gap-1 text-[11px] font-medium text-success">
                  <ShieldCheck className="size-3.5" aria-hidden /> No review gating
                </span>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  1. Tap a rating (Google Reviews stays available at every star):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-label={`${s} star${s === 1 ? "" : "s"}`}
                      aria-pressed={rating === s}
                      onClick={() => setRating(s)}
                      className={cn(
                        "flex items-center gap-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                        rating === s
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Star className={cn("size-4", rating >= s && "fill-star text-star")} />
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  2. Customer taps what stood out:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {preset.tags.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleTag(tag)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-pill border px-3 py-1 text-xs font-medium transition-colors",
                          active
                            ? "border-primary/50 bg-primary/10 text-primary"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {active && <Check className="size-3" aria-hidden />}
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-surface-alt/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Sample draft preview
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyDraft()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Copy className="size-3" aria-hidden /> Copy
                  </button>
                </div>
                <p className="text-[15px] leading-7 text-foreground">{sampleDraft}</p>
                <p className="text-[11px] text-muted-foreground">
                  Illustrative template only. Inside your account, AI crafts unique wording strictly from details the customer picks.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <ExternalLink className="size-3.5 text-primary" aria-hidden />
                Google Reviews shown for all 1–5★ ratings
              </div>
              <Button asChild size="sm" variant="outline">
                <Link to="/r/$businessId" params={{ businessId: "123456" }}>
                  Open full sample page
                </Link>
              </Button>
            </div>
          </div>
        </section>

        {/* Editable ROI Estimator */}
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-xl font-bold text-foreground">
                <Calculator className="size-5 text-primary" aria-hidden />
                Editable repeat-visit &amp; review estimator
              </h2>
              <p className="text-xs text-muted-foreground sm:text-sm">
                Adjust every assumption to match your own business. Estimates only — actual outcomes depend on your team, service, and local market.
              </p>
            </div>
            <Badge variant="outline" className="text-[11px]">Editable estimate</Badge>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="grid gap-1.5">
              <Label htmlFor="roi-walkins">Monthly customers</Label>
              <Input id="roi-walkins" type="number" min={0} max={100000} value={walkIns} onChange={(e) => setWalkIns(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="roi-bill">Average bill (₹)</Label>
              <Input id="roi-bill" type="number" min={0} max={1000000} value={avgBill} onChange={(e) => setAvgBill(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="roi-review-rate">Est. review share (%)</Label>
              <Input id="roi-review-rate" type="number" min={0} max={60} value={reviewRate} onChange={(e) => setReviewRate(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="roi-repeat">Est. repeat lift (%)</Label>
              <Input id="roi-repeat" type="number" min={0} max={50} value={repeatLift} onChange={(e) => setRepeatLift(e.target.value)} />
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-surface-alt/70 p-4">
              <p className="text-xs text-muted-foreground">Est. reviews / month</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {roi.estimatedMonthlyReviews.toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-surface-alt/70 p-4">
              <p className="text-xs text-muted-foreground">Est. reviews / year</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {roi.estimatedAnnualReviews.toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-surface-alt/70 p-4">
              <p className="text-xs text-muted-foreground">Est. extra visits / month</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-primary">
                {roi.estimatedExtraVisits.toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-surface-alt/70 p-4">
              <p className="text-xs text-muted-foreground">Est. annual repeat revenue</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-success">
                ₹{roi.estimatedAnnualRevenue.toLocaleString("en-IN")}
              </p>
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="rounded-2xl border border-primary/25 bg-primary/5 p-6 text-center sm:p-10">
          <h2 className="text-2xl font-bold text-foreground sm:text-3xl">
            Ready to turn {displayName}&apos;s walk-ins into reviews &amp; repeat visits?
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground sm:text-base">
            Go live in minutes with your own Google review link, printable QR/NFC stand, Loyalty Stamp Card, and CRM AI Assistant.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button asChild variant="hero" size="lg">
              <Link to="/register">
                Create free account <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link to="/pricing">View plans &amp; pricing</Link>
            </Button>
            <WhatsAppLink variant="glass" size="lg">
              <MessageCircle className="size-4" /> Ask on WhatsApp
            </WhatsAppLink>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
