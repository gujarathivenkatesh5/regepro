import { useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Full-screen live "Used" proof screen inspired by StampPass 1.4.1:
 * Ticking live clock, date, business name, reward title, and pulsing rings
 * so counter staff can immediately tell it's live and NOT a screenshot.
 */
export function LiveUsedProof({
  businessName,
  customerName,
  rewardTitle,
  onClose,
}: {
  businessName: string;
  customerName: string;
  rewardTitle: string;
  onClose: () => void;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Reward used live confirmation"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-y-auto bg-success px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] text-center text-success-foreground"
    >
      <div className="relative mb-6 grid size-28 place-items-center">
        <span
          className="absolute inset-0 animate-ping rounded-full bg-success-foreground/25"
          aria-hidden
        />
        <span
          className="absolute inset-2 animate-pulse rounded-full bg-success-foreground/20"
          aria-hidden
        />
        <CheckCircle2 className="relative size-16" aria-hidden />
      </div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] opacity-85">
        Live Verification · Not a screenshot
      </p>
      <h2 className="mt-2 font-display text-4xl font-bold tracking-tight">USED</h2>
      <p className="mt-2 text-xl font-semibold">{rewardTitle}</p>
      <p className="mt-1 text-sm opacity-90">
        {businessName} · {customerName}
      </p>
      <p className="mt-6 rounded-2xl bg-success-foreground/15 px-6 py-3 font-mono text-3xl font-bold tabular-nums tracking-wider">
        {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
      </p>
      <p className="mt-2 text-xs opacity-85 tabular-nums">
        {now.toLocaleDateString([], {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
        })}
      </p>
      <Button
        type="button"
        variant="outline"
        className="mt-8 border-success-foreground/40 bg-success-foreground/15 text-success-foreground hover:bg-success-foreground/25"
        onClick={onClose}
      >
        <X className="size-4" /> Close proof screen
      </Button>
    </div>
  );
}
