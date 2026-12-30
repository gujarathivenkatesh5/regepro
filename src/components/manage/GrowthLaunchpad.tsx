import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Download,
  Rocket,
  Share2,
  Trophy,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import {
  buildWinCardData,
  computeLaunchSteps,
  type WinCardData,
} from "@/lib/sales-growth-kit";
import { cn } from "@/lib/utils";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderWinCardPngBlob(data: WinCardData): Promise<Blob | null> {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      resolve(null);
      return;
    }

    const styles = getComputedStyle(document.documentElement);
    const readHsl = (token: string, fallback: string) => {
      const raw = styles.getPropertyValue(token).trim();
      return raw ? `hsl(${raw})` : fallback;
    };
    const primary = readHsl("--primary", "#2563eb");
    const bgStart = readHsl("--card", "#0f172a");
    const fg = readHsl("--foreground", "#f8fafc");
    const muted = readHsl("--muted-foreground", "#94a3b8");

    const grad = ctx.createLinearGradient(0, 0, 1080, 1080);
    grad.addColorStop(0, primary);
    grad.addColorStop(1, bgStart);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1080);

    // Subtle decorative card surface
    drawRoundedRect(ctx, 64, 64, 952, 952, 48);
    ctx.fillStyle = bgStart;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 3;
    ctx.strokeStyle = primary;
    ctx.stroke();

    // Header badge
    ctx.textAlign = "center";
    ctx.fillStyle = primary;
    ctx.font = "700 28px system-ui, -apple-system, sans-serif";
    ctx.fillText(data.periodLabel.toUpperCase(), 540, 175);

    // Business name
    ctx.fillStyle = fg;
    ctx.font = "800 62px system-ui, -apple-system, sans-serif";
    ctx.fillText(data.businessName.slice(0, 26), 540, 275);

    // Headline
    ctx.fillStyle = muted;
    ctx.font = "500 34px system-ui, -apple-system, sans-serif";
    ctx.fillText(data.headline, 540, 340);

    // Metrics grid (2x2 for real verified numbers only)
    const count = data.metrics.length;
    if (count > 0) {
      const boxW = 390;
      const boxH = 200;
      const gap = 36;
      const totalW = count === 1 ? boxW : boxW * 2 + gap;
      const startX = (1080 - totalW) / 2;
      const startY = count <= 2 ? 465 : 415;

      data.metrics.forEach((m, idx) => {
        const col = count === 1 ? 0 : idx % 2;
        const row = count === 1 ? 0 : Math.floor(idx / 2);
        const bx = startX + col * (boxW + gap);
        const by = startY + row * (boxH + gap);

        drawRoundedRect(ctx, bx, by, boxW, boxH, 28);
        ctx.fillStyle = primary;
        ctx.globalAlpha = 0.12;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2;
        ctx.strokeStyle = primary;
        ctx.stroke();

        ctx.fillStyle = fg;
        ctx.font = "800 58px system-ui, -apple-system, sans-serif";
        const valueText = m.value.length > 12 ? `${m.value.slice(0, 11)}…` : m.value;
        ctx.fillText(valueText, bx + boxW / 2, by + 98);

        ctx.fillStyle = muted;
        ctx.font = "600 24px system-ui, -apple-system, sans-serif";
        ctx.fillText(m.label, bx + boxW / 2, by + 148);
      });
    } else {
      ctx.fillStyle = primary;
      ctx.font = "700 84px system-ui, -apple-system, sans-serif";
      ctx.fillText("★ ★ ★ ★ ★", 540, 585);
      ctx.fillStyle = muted;
      ctx.font = "500 32px system-ui, -apple-system, sans-serif";
      ctx.fillText("Scan our QR stand to share your honest feedback", 540, 665);
    }

    // Footer attribution
    ctx.fillStyle = muted;
    ctx.font = "600 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(data.footerNote.slice(0, 52), 540, 945);

    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

export function GrowthLaunchpad({
  businessName,
  hasGoogleLink,
  hasLogo,
  profilePercent,
  totalReviews,
  avgRating,
  monthDrafts,
  activeCards,
  totalPraises,
  topStaffName,
  onGo,
}: {
  businessName: string;
  hasGoogleLink: boolean;
  hasLogo: boolean;
  profilePercent: number;
  totalReviews: number;
  avgRating: number | null;
  monthDrafts: number;
  activeCards: number;
  totalPraises: number;
  topStaffName: string | null;
  onGo: (tab: string) => void;
}) {
  const [showBranding, setShowBranding] = useState(true);
  const [exporting, setExporting] = useState(false);

  const launch = useMemo(
    () =>
      computeLaunchSteps({
        hasGoogleLink,
        profilePercent,
        hasLogo,
        totalDraftsOrReviews: totalReviews + monthDrafts,
        activeCards,
      }),
    [hasGoogleLink, profilePercent, hasLogo, totalReviews, monthDrafts, activeCards],
  );

  const winCard = useMemo(
    () =>
      buildWinCardData({
        businessName,
        totalReviews,
        avgRating,
        monthDrafts,
        activeCards,
        totalPraises,
        topStaffName,
        showBranding,
      }),
    [businessName, totalReviews, avgRating, monthDrafts, activeCards, totalPraises, topStaffName, showBranding],
  );

  async function downloadOrShare(mode: "download" | "share") {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await renderWinCardPngBlob(winCard);
      if (!blob) {
        toast.error("Couldn't generate the Win Card image.");
        return;
      }
      const slug = winCard.businessName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "business";
      const fileName = `${slug}-win-card.png`;

      if (mode === "share" && typeof navigator !== "undefined" && navigator.share) {
        const file = new File([blob], fileName, { type: "image/png" });
        const canShareFile =
          typeof navigator.canShare === "function" ? navigator.canShare({ files: [file] }) : false;
        if (canShareFile) {
          await navigator.share({
            title: `${winCard.businessName} — ${winCard.periodLabel}`,
            text: winCard.headline,
            files: [file],
          });
          return;
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.success("Monthly Win Card PNG downloaded — ready for WhatsApp Status!");
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
      toast.error("Couldn't share Win Card. Try Download PNG instead.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Quick Launch: First Review in 10 Minutes */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Rocket className="size-4 text-primary" aria-hidden />
              <h3 className="font-semibold text-foreground">Quick launch checklist</h3>
            </div>
            <Badge
              variant="outline"
              className={cn(
                "tabular-nums",
                launch.doneCount === launch.steps.length
                  ? "border-success/40 bg-success/10 text-success"
                  : "text-muted-foreground",
              )}
            >
              {launch.doneCount}/{launch.steps.length} complete
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            First review in 10 minutes — finish these steps to turn walk-ins into reviews and repeat visits.
          </p>
          <Progress value={launch.percent} />
          <ul className="space-y-2 pt-1">
            {launch.steps.map((step) => (
              <li
                key={step.id}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm",
                  step.done
                    ? "border-success/30 bg-success/5"
                    : "border-border/80 bg-surface-alt/50",
                )}
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  {step.done ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  ) : (
                    <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <div className="min-w-0">
                    <p className={cn("font-medium", step.done && "text-muted-foreground line-through")}>
                      {step.title}
                    </p>
                    <p className="text-xs text-muted-foreground">{step.description}</p>
                  </div>
                </div>
                {!step.done && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-7 shrink-0 text-xs"
                    onClick={() => onGo(step.tab)}
                  >
                    {step.ctaLabel} <ArrowRight className="size-3" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Shareable Monthly Win Card */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="size-4 text-primary" aria-hidden />
              <h3 className="font-semibold text-foreground">Shareable Monthly Win Card</h3>
            </div>
            <Badge variant="outline" className="text-[11px]">
              1080 × 1080 PNG
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Generated strictly from your real workspace stats — share on WhatsApp Status or Instagram to build local trust.
          </p>

          {/* Live visual preview */}
          <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              {winCard.periodLabel}
            </p>
            <p className="mt-1 truncate text-lg font-bold text-foreground">
              {winCard.businessName}
            </p>
            <p className="text-xs text-muted-foreground">{winCard.headline}</p>
            {winCard.metrics.length > 0 ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {winCard.metrics.map((m) => (
                  <div
                    key={m.label}
                    className="rounded-lg border border-border/80 bg-background/85 px-2.5 py-2"
                  >
                    <p className="truncate text-base font-bold tabular-nums text-foreground">
                      {m.value}
                    </p>
                    <p className="truncate text-[10px] text-muted-foreground">{m.label}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted-foreground">
                Stats appear automatically once your first reviews, drafts, or loyalty cards arrive.
              </p>
            )}
            <p className="mt-3 text-[10px] text-muted-foreground">{winCard.footerNote}</p>
          </div>
        </div>

        <div className="space-y-3 border-t border-border/70 pt-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <Checkbox
              checked={showBranding}
              onCheckedChange={(v) => setShowBranding(Boolean(v))}
            />
            Show subtle &ldquo;Powered by ReviewGeniePro&rdquo; footer
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="hero"
              disabled={exporting}
              onClick={() => void downloadOrShare("download")}
            >
              <Download className="size-3.5" /> Download PNG
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={exporting}
              onClick={() => void downloadOrShare("share")}
            >
              <Share2 className="size-3.5" /> Share status
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
