import type { ReactNode } from "react";
import { Check, Gift, Stamp } from "lucide-react";
import { CardFace, cardAccent } from "@/components/loyalty/CustomerCardParts";
import { stampGridLayout, stampRowSizes } from "@/lib/loyalty-stamps";

/** Stamp card face shared by the join page, preview, and customer card: balanced centered rows for any stamp count. */
export function StampCardFace({
  title,
  subtitle,
  pill,
  stamps,
  required,
  color,
  logoUrl,
  aside,
}: {
  title: string;
  subtitle: string;
  pill?: string;
  stamps: number;
  required: number;
  color?: string | null;
  logoUrl?: string | null;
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
  // If a card exceeds 50 stamps (unlikely, capped in UI/DB), keep remaining slots in aligned rows.
  while (cursor < total) {
    const remaining = Math.min(layout.columns, total - cursor);
    rows.push(Array.from({ length: remaining }, () => cursor++));
  }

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
        className="flex flex-col"
        style={{ gap: `${layout.gapPx}px` }}
        aria-label={`${Math.min(stamps, total)} of ${total} stamps collected`}
      >
        {rows.map((row, rowIdx) => (
          <div
            key={rowIdx}
            className="flex items-center justify-center"
            style={{ gap: `${layout.gapPx}px` }}
          >
            {row.map((i) => {
              const earned = i < stamps;
              const last = i === total - 1;
              const Icon = earned ? Check : last ? Gift : Stamp;
              return (
                <div
                  key={i}
                  role="listitem"
                  aria-label={earned ? "Stamped" : last ? "Reward" : "Empty"}
                  className={`grid aspect-square min-w-0 flex-1 place-items-center rounded-full transition-all duration-150 ${earned ? "bg-primary text-primary-foreground shadow-sm" : `border border-border/80 bg-surface-alt ${last ? "text-warning" : "text-muted-foreground"}`}`}
                  style={{
                    maxWidth: `${layout.maxCirclePx}px`,
                    ...(earned ? accent?.fill : undefined),
                  }}
                >
                  <Icon className={layout.iconClass} aria-hidden />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </CardFace>
  );
}
