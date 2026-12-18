import type { CSSProperties, ReactNode } from "react";
import { Gift, Stamp } from "lucide-react";
import { luminance, readableTextOn } from "@/lib/theme";

const HEX = /^#[0-9a-f]{6}$/i;

/** The business's own card colour as the accent; anything that is not a plain hex colour falls back to the app accent. */
function accentStyle(color: string | null | undefined): { frame: CSSProperties; fill: CSSProperties; tint: CSSProperties } | null {
  if (!color || !HEX.test(color)) return null;
  // Near-black or near-white would vanish on the card surface in one of the two modes.
  const lum = luminance(color);
  if (lum < 0.04 || lum > 0.85) return null;
  return {
    frame: { borderColor: `color-mix(in oklab, ${color} 55%, transparent)` },
    fill: { backgroundColor: color, color: readableTextOn(color) },
    tint: { backgroundColor: `color-mix(in oklab, ${color} 22%, transparent)` },
  };
}

/** Stamp card face shared by the join page and the customer's card: title, progress pill and one circle per stamp. */
export function StampCardFace({ title, subtitle, pill, stamps, required, color, logoUrl, aside }: {
  title: string; subtitle: string; pill?: string; stamps: number; required: number; color?: string | null; logoUrl?: string | null; aside?: ReactNode;
}) {
  const accent = accentStyle(color);
  const total = Math.max(1, required);
  return (
    <section aria-label="Stamp card" className="grid gap-4 rounded-2xl border border-primary/35 bg-card p-5 shadow-[var(--shadow-card)]" style={accent?.frame}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {logoUrl && <img src={logoUrl} alt="" className="size-11 shrink-0 rounded-xl border border-border bg-surface-alt object-contain p-1" />}
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{title}</h2>
            <p className="text-[13px] leading-[18px] text-muted-foreground tabular-nums">{subtitle}</p>
          </div>
        </div>
        {pill
          ? <span className="shrink-0 rounded-full bg-primary/15 px-3 py-1 text-[11px] font-semibold tracking-wide text-foreground tabular-nums" style={accent?.tint}>{pill}</span>
          : aside}
      </div>
      <ul className="grid grid-cols-5 gap-2" aria-label={`${Math.min(stamps, total)} of ${total} stamps collected`}>
        {Array.from({ length: total }, (_, i) => {
          const earned = i < stamps;
          const last = i === total - 1;
          const Icon = last ? Gift : Stamp;
          return (
            <li key={i} aria-label={earned ? "Stamped" : last ? "Reward" : "Empty"}
              className={`grid aspect-square place-items-center rounded-full ${earned ? "bg-primary text-primary-foreground" : `border border-border bg-surface-alt ${last ? "text-warning" : "text-muted-foreground"}`}`}
              style={earned ? accent?.fill : undefined}>
              <Icon className="size-5" aria-hidden />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
