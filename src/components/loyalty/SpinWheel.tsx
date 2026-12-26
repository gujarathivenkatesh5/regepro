import { useEffect, useMemo, useRef, useState } from "react";
import type { SpinPrize } from "@/lib/stamppass-rules";
import { isBlankPrize } from "@/lib/stamppass-rules";
import { readableTextOn } from "@/lib/theme";

const WHEEL_COLORS = [
  "#1C2AC8",
  "#0D6E4E",
  "#7E2A00",
  "#535998",
  "#0284C7",
  "#9333EA",
  "#B45309",
  "#BE123C",
];

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function slicePath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const span = Math.max(0.01, Math.min(359.99, endDeg - startDeg));
  const s = polar(cx, cy, r, startDeg);
  const e = polar(cx, cy, r, startDeg + span);
  const large = span > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)} Z`;
}

function shortLabel(title: string): string {
  const clean = title.trim();
  return clean.length > 15 ? `${clean.slice(0, 14)}…` : clean;
}

/**
 * Interactive weighted SVG Spin-to-Win wheel matching StampPass 1.4.1.
 * The server chooses `targetIndex`; the wheel animates smoothly and stops cleanly on that slice.
 */
export function SpinWheel({
  prizes,
  accentColor = "#1C2AC8",
  spinning = false,
  targetIndex = null,
  spinSeq = 0,
  disabled = false,
  onSpinClick,
  onSpinEnd,
  size = 272,
}: {
  prizes: SpinPrize[];
  accentColor?: string;
  spinning?: boolean;
  targetIndex?: number | null;
  spinSeq?: number;
  disabled?: boolean;
  onSpinClick?: () => void;
  onSpinEnd?: () => void;
  size?: number;
}) {
  const [rotation, setRotation] = useState(0);
  const prevSeqRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const slices = useMemo(() => {
    const valid = prizes.filter((p) => p.title.trim().length > 0 && Number(p.weight) > 0);
    if (valid.length === 0) return [];
    const total = valid.reduce((s, p) => s + Math.max(1, Number(p.weight)), 0);
    let cursor = 0;
    return valid.map((p, i) => {
      const span = (Math.max(1, Number(p.weight)) / total) * 360;
      const start = cursor;
      const end = cursor + span;
      cursor = end;
      const blank = isBlankPrize(p);
      const fill = blank ? "#454655" : i === 0 && /^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : WHEEL_COLORS[i % WHEEL_COLORS.length]!;
      return {
        index: i,
        title: p.title,
        blank,
        start,
        end,
        mid: start + span / 2,
        span,
        fill,
        ink: readableTextOn(fill),
      };
    });
  }, [prizes, accentColor]);

  useEffect(() => {
    if (targetIndex === null || spinSeq === prevSeqRef.current || slices.length === 0) return;
    prevSeqRef.current = spinSeq;
    const hit = slices.find((s) => s.index === targetIndex) ?? slices[0]!;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const targetMod = (360 - hit.mid + 360) % 360;
    setRotation((prev) => {
      const base = Math.ceil(prev / 360) * 360;
      return base + (reduced ? 0 : 360 * 5) + targetMod;
    });
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      onSpinEnd?.();
    }, reduced ? 80 : 3800);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [targetIndex, spinSeq, slices, onSpinEnd]);

  if (slices.length === 0) return null;
  const cx = 150;
  const cy = 150;
  const r = 136;

  return (
    <div className="relative mx-auto flex flex-col items-center select-none" style={{ width: size, maxWidth: "100%" }}>
      {/* Pointer marker at 12 o'clock */}
      <div
        aria-hidden
        className="z-10 -mb-3 h-0 w-0 border-x-[11px] border-t-[18px] border-x-transparent border-t-foreground drop-shadow"
      />
      <div className="relative aspect-square w-full">
        <svg
          viewBox="0 0 300 300"
          className="size-full drop-shadow-md"
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: "transform 3.7s cubic-bezier(0.14, 0.85, 0.18, 1)",
          }}
          role="img"
          aria-label={`Prize wheel with ${slices.length} slices`}
        >
          <circle cx={cx} cy={cy} r={r + 6} className="fill-card stroke-border" strokeWidth="4" />
          {slices.map((s) => {
            const labelPos = polar(cx, cy, r * 0.63, s.mid);
            const rot = s.mid - 90;
            return (
              <g key={`${s.index}-${s.title}`}>
                <path d={slicePath(cx, cy, r, s.start, s.end)} fill={s.fill} stroke="#FFFFFF" strokeWidth="2" strokeOpacity="0.6" />
                {s.span >= 18 && (
                  <text
                    x={labelPos.x}
                    y={labelPos.y}
                    fill={s.ink}
                    fontSize={s.span < 32 ? "9.5" : "11"}
                    fontWeight="600"
                    textAnchor="middle"
                    dominantBaseline="central"
                    transform={`rotate(${rot > 90 && rot < 270 ? rot + 180 : rot} ${labelPos.x.toFixed(1)} ${labelPos.y.toFixed(1)})`}
                  >
                    {shortLabel(s.title)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        <button
          type="button"
          disabled={disabled || spinning || !onSpinClick}
          onClick={onSpinClick}
          aria-label={spinning ? "Spinning wheel" : "Spin the wheel"}
          className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-4 border-card bg-foreground text-xs font-bold uppercase tracking-wider text-background shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {spinning ? "…" : "Spin"}
        </button>
      </div>
    </div>
  );
}
