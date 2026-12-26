import { useRef, useState } from "react";
import { ChevronsRight, Loader2 } from "lucide-react";

/**
 * StampPass 1.4.1 counter swipe-to-use slider:
 * Customers slide across in front of staff to redeem a reward/gift on their phone.
 * Supports touch/pointer drag plus keyboard activation on the thumb button.
 */
export function SwipeToUse({
  label = "Swipe to use at counter",
  busy = false,
  disabled = false,
  onConfirm,
}: {
  label?: string;
  busy?: boolean;
  disabled?: boolean;
  onConfirm: () => void | Promise<void>;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const startXRef = useRef<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);

  const maxOffset = () => {
    const w = trackRef.current?.clientWidth ?? 260;
    return Math.max(120, w - 52);
  };

  function handlePointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (disabled || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    startXRef.current = e.clientX;
    setDragging(true);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (startXRef.current === null || disabled || busy) return;
    const dx = Math.max(0, e.clientX - startXRef.current);
    setProgress(Math.min(1, dx / maxOffset()));
  }

  function handlePointerUp() {
    if (startXRef.current === null) return;
    const pct = progress;
    startXRef.current = null;
    setDragging(false);
    if (pct >= 0.82 && !disabled && !busy) {
      setProgress(1);
      void Promise.resolve(onConfirm()).finally(() => setProgress(0));
    } else {
      setProgress(0);
    }
  }

  const offsetPx = Math.round(progress * maxOffset());

  return (
    <div
      ref={trackRef}
      className={`relative flex h-12 w-full select-none items-center overflow-hidden rounded-full border border-success/40 bg-success-container px-1 touch-pan-y ${disabled ? "opacity-55" : ""}`}
      aria-label={label}
    >
      <div
        className="pointer-events-none absolute inset-y-0 left-0 bg-success/20 transition-all"
        style={{ width: `${Math.round(progress * 100)}%`, transitionDuration: dragging ? "0ms" : "180ms" }}
        aria-hidden
      />
      <p className="pointer-events-none w-full truncate pl-14 pr-4 text-center text-xs font-semibold text-success sm:text-sm">
        {busy ? "Confirming…" : label}
      </p>
      <button
        type="button"
        disabled={disabled || busy}
        aria-label={`${label} (drag right or press Enter)`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !disabled && !busy) {
            e.preventDefault();
            void onConfirm();
          }
        }}
        className="absolute left-1 top-1 grid size-10 cursor-grab touch-none place-items-center rounded-full bg-success text-success-foreground shadow-sm active:cursor-grabbing disabled:cursor-not-allowed"
        style={{
          transform: `translateX(${offsetPx}px)`,
          transition: dragging ? "none" : "transform 200ms cubic-bezier(0.2, 0.9, 0.3, 1)",
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ChevronsRight className="size-5" aria-hidden />}
      </button>
    </div>
  );
}
