import { useState } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

const RATING_FEEDBACK: Readonly<Record<number, string>> = {
  0: "Tap a star to share how it went",
  1: "Sorry it fell short — tell us what happened",
  2: "Not quite right — we'd love to improve",
  3: "It was okay — what stood out to you?",
  4: "Really good — glad you enjoyed it",
  5: "Loved it! Thanks for sharing the love",
};

export function StarPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  const caption = RATING_FEEDBACK[shown] ?? RATING_FEEDBACK[0];

  return (
    <div className="grid w-full min-w-0 justify-items-center gap-2.5">
      <div
        className="grid w-full max-w-[23rem] grid-cols-5 items-center justify-items-center gap-0.5 overflow-hidden rounded-2xl border border-border/60 bg-secondary/25 p-1.5 sm:gap-1.5 sm:p-2.5"
        role="radiogroup"
        aria-label="Your rating"
        onMouseLeave={() => setHover(0)}
      >
        {[1, 2, 3, 4, 5].map((n) => {
          const lit = n <= shown;
          const active = n === shown;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${n} star${n > 1 ? "s" : ""}`}
              onMouseEnter={() => setHover(n)}
              onFocus={() => setHover(n)}
              onBlur={() => setHover(0)}
              onClick={() => {
                if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(35);
                onChange(n);
              }}
              className={cn(
                "grid aspect-square w-full max-w-14 min-w-0 place-items-center overflow-hidden rounded-xl p-1 transition-colors duration-150 active:bg-star/15 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                lit ? "bg-star/10" : "hover:bg-secondary/60",
              )}
            >
              <Star
                key={lit && value >= n ? `${n}-${value}` : n}
                style={lit && value >= n ? { animationDelay: `${(n - 1) * 45}ms` } : undefined}
                className={cn(
                  "h-[72%] w-[72%] max-h-10 max-w-10 shrink-0 transition-[color,fill,transform,filter] duration-150 motion-reduce:transition-none",
                  lit ? "fill-star text-star drop-shadow-[0_2px_6px_color-mix(in_oklch,var(--star)_40%,transparent)]" : "text-muted-foreground/70",
                  lit && value >= n && "animate-star-pop motion-reduce:animate-none",
                  active && "scale-105 motion-reduce:scale-100",
                )}
              />
            </button>
          );
        })}
      </div>
      <p
        key={shown}
        aria-live="polite"
        className={cn(
          "inline-flex min-h-6 max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full px-3 py-0.5 text-center text-xs font-medium transition-colors sm:text-sm animate-pop-in motion-reduce:animate-none",
          shown > 0 ? "bg-star/12 text-foreground" : "text-muted-foreground",
        )}
      >
        {shown > 0 && <span className="font-semibold text-star tabular-nums">{shown}/5</span>}
        <span>{caption}</span>
      </p>
    </div>
  );
}
