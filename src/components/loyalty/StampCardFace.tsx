import { useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import {
  Beer,
  CakeSlice,
  Car,
  Check,
  Coffee,
  Dumbbell,
  Flower2,
  Gift,
  Heart,
  IceCreamCone,
  PawPrint,
  Pizza,
  Sandwich,
  Scissors,
  ShoppingBag,
  Sparkles,
  Star,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { BgPattern, StampStyle } from "@/lib/stamppass-rules";
import {
  HERO_ASPECT,
  STRIP_ASPECT,
  inkOn,
  patternBackgroundCss,
  resolveCardTheme,
  stampGridSlots,
  starterDesignByColor,
  type CardPalette,
  type StampPassIconId,
  type StampPassShape,
  type WalletPlatform,
} from "@/lib/stamppass-themes";

export const STAMPPASS_ICON_MAP: Record<StampPassIconId, LucideIcon> = {
  coffee: Coffee,
  star: Star,
  heart: Heart,
  gift: Gift,
  scissors: Scissors,
  pizza: Pizza,
  sandwich: Sandwich,
  "ice-cream-cone": IceCreamCone,
  "cake-slice": CakeSlice,
  beer: Beer,
  "paw-print": PawPrint,
  dumbbell: Dumbbell,
  "flower-2": Flower2,
  car: Car,
  "shopping-bag": ShoppingBag,
  check: Check,
};

function monogramOf(text: string): string {
  const cleaned = text.replace(/[^\p{L}\p{N}\s]/gu, "").trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "★";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

/** Smooth 16-lobe wavy scallop path matching StampArt::badge(). */
const SCALLOP_PATH = (() => {
  const pts: string[] = [];
  const total = 32;
  const cx = 50;
  const cy = 50;
  for (let i = 0; i < total; i++) {
    const a = (Math.PI * 2 * i) / total;
    const r = i % 2 === 0 ? 49 : 43.5;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return `M ${pts.join(" L ")} Z`;
})();

/** Deterministic gentle tilt matching StampArt::tilt(). */
function tiltAngle(seed: string, index: number, maxDeg: number): number {
  let h = 2166136261;
  const str = `${seed}#${index}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (Math.abs(h) % (maxDeg * 2 + 1)) - maxDeg;
}

/**
 * Authentic StampPass 1.4.2 Apple Wallet / Google Wallet Pass Card.
 * Features: 2-zone header + patterned strip, exact StampGridLayout positioning, 3 stamp styles
 * (ink_seal, badge, postage), 16 icons, optional watermark, milestone treat sparkle, reward footer,
 * and interactive 3D holographic tilt sheen.
 */
export function StampCardFace({
  title,
  subtitle,
  eyebrow,
  reward,
  pill,
  stamps,
  required,
  color,
  palette: paletteOverride,
  logoUrl,
  stampStyle = "ink_seal",
  bgPattern = "none",
  icon: iconProp,
  shape: shapeProp,
  platform = "apple",
  watermarkText,
  showWatermark = true,
  coverImageUrl,
  treatAt,
  treat,
  aside,
  compact = false,
  tilt = true,
}: {
  title: string;
  subtitle: string;
  eyebrow?: string;
  reward?: string;
  pill?: string;
  stamps: number;
  required: number;
  color?: string | null;
  palette?: Partial<CardPalette>;
  logoUrl?: string | null;
  stampStyle?: StampStyle;
  bgPattern?: BgPattern;
  icon?: StampPassIconId;
  shape?: StampPassShape;
  platform?: WalletPlatform;
  watermarkText?: string | null;
  showWatermark?: boolean;
  coverImageUrl?: string | null;
  treatAt?: number | null;
  treat?: string | null;
  aside?: ReactNode;
  compact?: boolean;
  tilt?: boolean;
}) {
  const [tiltVars, setTiltVars] = useState<CSSProperties>({});
  const matched = starterDesignByColor(color);
  const pal = resolveCardTheme(color, paletteOverride);
  const total = Math.max(1, Math.min(20, required));
  const clampedStamps = Math.max(0, Math.min(total, stamps));
  const pct = Math.round((clampedStamps / total) * 100);
  const isGoogle = platform === "google";
  const aspect = isGoogle ? HERO_ASPECT : STRIP_ASPECT;
  const grid = stampGridSlots(total, aspect);
  const iconId = iconProp ?? matched?.icon ?? "coffee";
  const shape: StampPassShape = shapeProp ?? matched?.shape ?? (stampStyle === "postage" ? "square" : "circle");
  const IconComp = STAMPPASS_ICON_MAP[iconId] ?? Coffee;
  const monogram = monogramOf((watermarkText ?? "").trim() || (title ?? "").trim());
  const pat = patternBackgroundCss(bgPattern, pal.strip_color);
  const stampInk = inkOn(pal.stamp_color);
  const labelText = reward?.trim() || (subtitle.includes("·") ? subtitle.split("·").slice(1).join("·").trim() : "");
  const headerSubtitle = eyebrow?.trim() || (watermarkText ?? "").trim();

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!tilt || compact) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    setTiltVars({
      "--sp-tilt-x": `${((0.5 - ny) * 8).toFixed(2)}deg`,
      "--sp-tilt-y": `${((nx - 0.5) * 9).toFixed(2)}deg`,
      "--sp-light": "1",
      "--sp-light-x": `${(nx * 100).toFixed(1)}%`,
      "--sp-light-y": `${(ny * 100).toFixed(1)}%`,
    } as CSSProperties);
  }

  function onPointerLeave() {
    if (!tilt || compact) return;
    setTiltVars({
      "--sp-tilt-x": "0deg",
      "--sp-tilt-y": "0deg",
      "--sp-light": "0",
    } as CSSProperties);
  }

  const slotRadiusCls = shape === "square" ? "rounded-lg" : shape === "none" ? "" : "rounded-full";
  const outerBorder =
    inkOn(pal.background_color) === "#171717"
      ? "border border-black/10"
      : "border border-white/10";

  return (
    <div className={tilt && !compact ? "sp-tilt-wrap w-full min-w-0" : "w-full min-w-0"}>
      <section
        aria-label="Stamp card"
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        style={{
          backgroundColor: pal.background_color,
          color: pal.text_color,
          ...tiltVars,
        }}
        className={`${tilt && !compact ? "sp-tilt" : ""} ${outerBorder} w-full min-w-0 overflow-hidden ${
          isGoogle ? "rounded-[24px]" : "rounded-2xl"
        } shadow-[0_14px_34px_-16px_rgba(11,17,32,0.45)]`}
      >
        {/* Wallet header band */}
        <div className={`flex min-w-0 items-center justify-between gap-2.5 ${compact ? "px-3 py-2.5" : "px-4 py-3.5"}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt=""
                className={`${compact ? "size-7" : "size-10"} shrink-0 rounded-full bg-white object-contain p-0.5 shadow-sm ring-1 ring-black/10`}
              />
            ) : (
              <span
                className={`${compact ? "size-7 text-[10px]" : "size-10 text-xs"} grid shrink-0 place-items-center rounded-full font-bold tracking-tight shadow-sm`}
                style={{
                  backgroundColor: pal.strip_color,
                  color: inkOn(pal.strip_color),
                }}
              >
                {monogram}
              </span>
            )}
            <div className="min-w-0">
              {headerSubtitle && !compact && (
                <p
                  className="truncate text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: pal.label_color }}
                >
                  {headerSubtitle}
                </p>
              )}
              <h2 className={`truncate font-semibold leading-tight ${compact ? "text-xs" : "text-[15px]"}`}>
                {title}
              </h2>
              {!compact && (
                <p className="truncate text-[11px] leading-snug tabular-nums" style={{ color: pal.label_color }}>
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {pill ? (
            <span
              className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums"
              style={{
                backgroundColor: "rgba(255,255,255,0.16)",
                color: pal.text_color,
                boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.14)",
              }}
            >
              {pill}
            </span>
          ) : aside ? (
            aside
          ) : (
            <div className="shrink-0 text-right tabular-nums">
              <p className="text-[9px] font-semibold uppercase tracking-wider" style={{ color: pal.label_color }}>
                {isGoogle ? "Stamps" : "Collected"}
              </p>
              <p className={`${compact ? "text-xs" : "text-sm"} font-bold leading-none`}>
                {clampedStamps}/{total}
              </p>
            </div>
          )}
        </div>

        {/* Authentic StampPass 1.4.2 strip canvas with StampGridLayout positioning */}
        <div
          role="list"
          aria-label={`${clampedStamps} of ${total} stamps collected`}
          className="relative w-full overflow-hidden"
          style={{
            aspectRatio: isGoogle ? "1032 / 336" : "375 / 144",
            backgroundColor: pal.strip_color,
            ...(coverImageUrl ? {} : pat),
          }}
        >
          {/* Optional cover photo behind stamps (with light scrim for stamp legibility) */}
          {coverImageUrl && (
            <>
              <img
                src={coverImageUrl}
                alt=""
                className="pointer-events-none absolute inset-0 size-full object-cover"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{ backgroundColor: pal.strip_color, opacity: 0.72 }}
              />
            </>
          )}
          {/* Optional oversized faint seal watermark */}
          {showWatermark && !coverImageUrl && bgPattern !== "none" && (
            <span
              aria-hidden
              className="pointer-events-none absolute -right-5 top-1/2 -translate-y-1/2 select-none rounded-full border-4 border-current p-5 font-display text-5xl font-bold tracking-tight opacity-[0.07]"
              style={{ color: inkOn(pal.strip_color) }}
            >
              {monogram}
            </span>
          )}

          {grid.slots.map((slot, i) => {
            const slotNum = i + 1;
            const earned = i < clampedStamps;
            const last = i === total - 1;
            const isTreat = !last && Boolean(treatAt && treat?.trim() && slotNum === treatAt);
            const deg = stampStyle === "ink_seal" ? tiltAngle(title || monogram, i, 10) : stampStyle === "postage" ? tiltAngle(title || monogram, i, 4) : 0;

            return (
              <div
                key={i}
                role="listitem"
                title={isTreat ? `Milestone treat: ${treat}` : last ? "Reward" : undefined}
                aria-label={earned ? "Stamped" : last ? "Reward" : isTreat ? `Treat: ${treat}` : "Empty"}
                className={`absolute flex aspect-square -translate-x-1/2 -translate-y-1/2 items-center justify-center ${
                  earned ? "sp-stamp-pop" : ""
                }`}
                style={{
                  left: `${slot.x}%`,
                  top: `${slot.y}%`,
                  width: `${grid.diameterPct}%`,
                  animationDelay: earned ? `${i * 35}ms` : undefined,
                }}
              >
                {earned ? (
                  stampStyle === "postage" ? (
                    <div
                      className="relative flex size-full flex-col items-center justify-between bg-white p-[10%] shadow-sm"
                      style={{
                        transform: `rotate(${deg}deg)`,
                        backgroundImage:
                          "radial-gradient(circle at 0 50%, transparent 1.5px, white 1.7px), radial-gradient(circle at 100% 50%, transparent 1.5px, white 1.7px)",
                        outline: `1.5px dashed ${pal.empty_color}`,
                        outlineOffset: "-1px",
                      }}
                    >
                      <div
                        className="flex w-full flex-1 items-center justify-center rounded-[2px]"
                        style={{ backgroundColor: pal.stamp_color, color: stampInk }}
                      >
                        {logoUrl ? (
                          <img src={logoUrl} alt="" className="size-[68%] object-contain" />
                        ) : (
                          <IconComp className="size-[58%]" strokeWidth={2.2} aria-hidden />
                        )}
                      </div>
                      {!compact && (
                        <span
                          className="mt-[6%] max-w-full truncate text-[5px] font-bold uppercase tracking-wider leading-none"
                          style={{ color: pal.stamp_color }}
                        >
                          {monogram}
                        </span>
                      )}
                    </div>
                  ) : stampStyle === "badge" ? (
                    <div className="relative flex size-full items-center justify-center drop-shadow-sm">
                      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden>
                        <path d={SCALLOP_PATH} fill={pal.stamp_color} />
                        <circle
                          cx="50"
                          cy="50"
                          r="36"
                          fill={logoUrl ? "#ffffff" : "none"}
                          stroke={stampInk}
                          strokeOpacity="0.45"
                          strokeWidth="2.5"
                        />
                      </svg>
                      <div className="relative z-[1] flex size-full items-center justify-center" style={{ color: stampInk }}>
                        {logoUrl ? (
                          <img src={logoUrl} alt="" className="size-[48%] rounded-full object-contain" />
                        ) : (
                          <IconComp className="size-[42%]" strokeWidth={2.4} aria-hidden />
                        )}
                      </div>
                    </div>
                  ) : (
                    /* Ink seal: double-ring rubber stamp with organic tilt */
                    <div
                      className="flex size-full items-center justify-center rounded-full shadow-xs"
                      style={{
                        border: `2.5px solid ${pal.stamp_color}`,
                        boxShadow: `inset 0 0 0 2px ${pal.strip_color}, inset 0 0 0 3.5px ${pal.stamp_color}`,
                        color: pal.stamp_color,
                        backgroundColor: "transparent",
                        transform: `rotate(${deg}deg)`,
                      }}
                    >
                      {logoUrl ? (
                        <img src={logoUrl} alt="" className="size-[52%] rounded-full object-contain opacity-95" />
                      ) : (
                        <IconComp className="size-[48%]" strokeWidth={2.4} aria-hidden />
                      )}
                    </div>
                  )
                ) : (
                  /* Unstamped slot */
                  <div
                    className={`flex size-full items-center justify-center ${
                      shape === "none" ? "" : `${slotRadiusCls}`
                    }`}
                    style={{
                      border:
                        shape === "none"
                          ? "none"
                          : stampStyle === "postage"
                            ? `1.5px dashed ${pal.empty_color}`
                            : `1.75px dashed ${pal.empty_color}`,
                      color: last || isTreat ? pal.stamp_color : pal.empty_color,
                      backgroundColor: last || isTreat ? `${pal.stamp_color}18` : "transparent",
                    }}
                  >
                    {last ? (
                      <Gift className="size-[48%]" strokeWidth={2.1} aria-hidden />
                    ) : isTreat ? (
                      <Sparkles className="size-[46%]" strokeWidth={2.1} aria-hidden />
                    ) : (
                      <IconComp className="size-[44%] opacity-75" strokeWidth={1.7} aria-hidden />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Wallet footer strip: reward + live progress bar */}
        {!compact && (
          <div className="grid gap-2 px-4 py-3">
            <div className="flex min-w-0 items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p
                  className="text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: pal.label_color }}
                >
                  Reward
                </p>
                <p className="truncate text-[13px] font-semibold leading-snug">
                  {labelText || `${total}-visit reward`}
                </p>
              </div>
              <span className="shrink-0 text-[11px] font-medium tabular-nums" style={{ color: pal.label_color }}>
                {clampedStamps >= total ? "Ready!" : `${total - clampedStamps} left`}
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "rgba(128,128,128,0.22)" }}
            >
              <div
                className="sp-progress-bar h-full rounded-full"
                style={{
                  width: `${Math.max(clampedStamps > 0 ? 4 : 0, pct)}%`,
                  backgroundColor: pal.stamp_color === pal.background_color ? pal.text_color : pal.stamp_color,
                }}
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
