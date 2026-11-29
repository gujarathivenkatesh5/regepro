// Stage 1 of AI writing: shown from the click until the first real text arrives, never after.
import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { THINKING_MESSAGES, type ThinkingContext } from "@/lib/live-writing";

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset["motion"] === "reduce";
}

/** No timers, countdowns or model names: customers only see short status messages. */
export function AiThinking({ context = "general", connecting }: { context?: ThinkingContext; connecting: boolean }) {
  const messages = THINKING_MESSAGES[context];
  const [index, setIndex] = useState(0);
  const [rotate, setRotate] = useState(false);
  useEffect(() => { setRotate(!prefersReducedMotion()); }, []);
  useEffect(() => {
    if (!rotate || connecting) return;
    const id = setInterval(() => setIndex((i) => Math.min(messages.length - 1, i + 1)), 2600);
    return () => clearInterval(id);
  }, [rotate, connecting, messages.length]);
  const label = messages[connecting ? 0 : index] ?? messages[0];
  return (
    <div className="grid gap-2" role="status" aria-live="polite">
      <div className="flex items-center gap-2 text-sm font-medium text-primary">
        <Sparkles className={`size-4 shrink-0 ${rotate ? "animate-pulse" : ""}`} aria-hidden />
        <span className="min-w-0">{label}</span>
        <span className="ml-1 inline-flex gap-0.5" aria-hidden>
          {[0, 1, 2].map((i) => <span key={i} className={`size-1 rounded-full bg-primary ${rotate ? "animate-bounce" : ""}`} style={{ animationDelay: `${i * 150}ms` }} />)}
        </span>
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className={`h-full w-full rounded-full bg-linear-to-r from-primary/10 via-primary/60 to-primary/10 ${rotate ? "animate-pulse" : ""}`} />
      </div>
    </div>
  );
}
