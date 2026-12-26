import type { CSSProperties, ReactNode } from "react";
import { Check, Gift, Sparkles, Stamp } from "lucide-react";
import { CardFace, cardAccent } from "@/components/loyalty/CustomerCardParts";
import { stampGridLayout, stampRowSizes } from "@/lib/loyalty-stamps";
import type { BgPattern, StampStyle } from "@/lib/stamppass-rules";

function patternStyle(pattern: BgPattern | undefined): CSSProperties | undefined {
  switch (pattern) {
    case "rings":
      return {
        backgroundImage:
          "repeating-radial-gradient(circle at 85% 18%, color-mix(in oklab, var(--primary) 10%, transparent) 0 1px, transparent 1px 16px)",
      };
    case "grid":
      return {
        backgroundImage:
          "linear-gradient(to right, color-mix(in oklab, var(--foreground) 7%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 7%, transparent) 1px, transparent 1px)",
        backgroundSize: "18px 18px",
      };
    case "dots":
      return {
        backgroundImage:
          "radial-gradient(color-mix(in oklab, var(--primary) 16%, transparent) 1.25px, transparent 1.25px)",
        backgroundSize: "14px 14px",
      };
    case "stripes":
      return {
        backgroundImage:
          "repeating-linear-gradient(-45deg, color-mix(in oklab, var(--primary) 7%, transparent) 0 6px, transparent 6px 14px)",
      };
    case "waves":
      return {
        backgroundImage:
          "radial-gradient(circle at 50% 100%, transparent 12px, color-mix(in oklab, var(--primary) 9%, transparent) 13px 14px, transparent 15px)",
        backgroundSize: "28px 18px",
      };
    default:
      return undefined;
  }
}

function monogramOf(text: string): string {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "★";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

/** Stamp card face shared by the join page, preview, and customer card: supports StampPass 1.4.2 stamp styles, patterns, watermark, and milestone treats. */
export function StampCardFace({
  title,
  subtitle,
  pill,
  stamps,
  required,
  color,
  logoUrl,
  stampStyle = "ink_seal",
  bgPattern = "none",
  watermarkText,
  treatAt,
  treat,
  aside,
}: {
  title: string;
  subtitle: string;
  pill?: string;
  stamps: number;
  required: number;
  color?: string | null;
  logoUrl?: string | null;
  stampStyle?: StampStyle;
  bgPattern?: BgPattern;
  watermarkText?: string | null;
  treatAt?: number | null;
  treat?: string | null;
  aside?: ReactNode;
}) {
  const accent = cardAccent(color);
  const total = Math.max(1, required);
  const layout = stampGridLayout(total);
  const rowSizes = stampRowSizes(total);
  const rows: number[][] = [];
  let cursor = 0;
  for (const size of rowSizes) {
    rows.push(Array.from({ length: size }, () => cursor++));
  }
  while (cursor < total) {
    const remaining = Math.min(layout.columns, total - cursor);
    rows.push(Array.from({ length: remaining }, () => cursor++));
  }

  const monogram = monogramOf((watermarkText ?? "").trim() || (title ?? "").trim());
  const pat = patternStyle(bgPattern);
  const earnedShapeCls =
    stampStyle === "postage"
      ? "rounded-[6px] border-2 border-dashed border-primary-foreground/60"
      : stampStyle === "badge"
        ? "rounded-xl ring-2 ring-primary/25"
        : "rounded-full ring-2 ring-inset ring-primary-foreground/45";
  const emptyShapeCls =
    stampStyle === "postage"
      ? "rounded-[6px] border border-dashed border-border"
      : stampStyle === "badge"
        ? "rounded-xl border border-border/80"
        : "rounded-full border border-border/80";

  return (
    <CardFace
      label="Stamp card"
      title={title}
      subtitle={subtitle}
      color={color ?? null}
      {...(pill ? { pill } : {})}
      {...(logoUrl ? { logoUrl } : {})}
      aside={aside}
    >
      <div
        role="list"
        className="relative flex flex-col overflow-hidden rounded-xl border border-border/50 p-3"
        style={{ gap: `${layout.gapPx}px`, ...(pat ?? {}) }}
        aria-label={`${Math.min(stamps, total)} of ${total} stamps collected`}
      >
        {bgPattern !== "none" && (
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-3 right-2 select-none font-display text-6xl font-bold tracking-tight text-foreground/[0.045]"
          >
            {monogram}
          </span>
        )}
        {rows.map((row, rowIdx) => (
          <div
            key={rowIdx}
            className="relative z-[1] flex items-center justify-center"
            style={{ gap: `${layout.gapPx}px` }}
          >
            {row.map((i) => {
              const slotNum = i + 1;
              const earned = i < stamps;
              const last = i === total - 1;
              const isTreat = !last && Boolean(treatAt && treat?.trim() && slotNum === treatAt);
              const Icon = earned ? Check : last ? Gift : isTreat ? Sparkles : Stamp;
              return (
                <div
                  key={i}
                  role="listitem"
                  title={isTreat ? `Milestone treat: ${treat}` : last ? "Reward" : undefined}
                  aria-label={earned ? "Stamped" : last ? "Reward" : isTreat ? `Treat: ${treat}` : "Empty"}
                  className={`grid aspect-square min-w-0 flex-1 place-items-center transition-all duration-150 ${
                    earned
                      ? `${earnedShapeCls} bg-primary text-primary-foreground shadow-sm`
                      : `${emptyShapeCls} bg-card/85 ${last || isTreat ? "text-warning" : "text-muted-foreground"}`
                  }`}
                  style={{
                    maxWidth: `${layout.maxCirclePx}px`,
                    ...(earned ? accent?.fill : undefined),
                    ...(earned && stampStyle === "ink_seal" ? { transform: `rotate(${(i % 3 - 1) * 6}deg)` } : undefined),
                  }}
                >
                  {earned && stampStyle === "ink_seal" && logoUrl ? (
                    <img src={logoUrl} alt="" className="size-3/5 rounded-full object-contain opacity-90 brightness-110" />
                  ) : earned && stampStyle === "ink_seal" ? (
                    <span className="text-[10px] font-bold tracking-tight">{monogram}</span>
                  ) : (
                    <Icon className={layout.iconClass} aria-hidden />
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </CardFace>
  );
}
