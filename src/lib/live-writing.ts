// Live AI writing display preferences (pure; tested in src/test/live-writing.test.ts).
// Animations only change how genuinely streamed text is revealed — they never invent or delay-fake text.

export const LIVE_STYLES = [
  { id: "typewriter", label: "Typewriter", hint: "Letters appear smoothly as they arrive" },
  { id: "words", label: "Word by word", hint: "Each new word fades in" },
  { id: "instant", label: "As it arrives", hint: "Show each piece the moment it lands" },
] as const;
export type LiveStyle = (typeof LIVE_STYLES)[number]["id"];

export type LiveWritingPrefs = { style: LiveStyle; cursor: boolean; highlight: boolean; autoScroll: boolean; speed: number };
export const DEFAULT_LIVE_PREFS: LiveWritingPrefs = { style: "typewriter", cursor: true, highlight: true, autoScroll: true, speed: 2 };

/** Accepts unknown stored JSON and returns safe preferences (falls back field by field). */
export function parseLivePrefs(raw: unknown, fallback: LiveWritingPrefs = DEFAULT_LIVE_PREFS): LiveWritingPrefs {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const style = LIVE_STYLES.some((s) => s.id === o["style"]) ? (o["style"] as LiveStyle) : fallback.style;
  const bool = (k: keyof LiveWritingPrefs) => (typeof o[k] === "boolean" ? (o[k] as boolean) : (fallback[k] as boolean));
  const speed = typeof o["speed"] === "number" && Number.isFinite(o["speed"]) ? Math.min(3, Math.max(1, Math.round(o["speed"] as number))) : fallback.speed;
  return { style, cursor: bool("cursor"), highlight: bool("highlight"), autoScroll: bool("autoScroll"), speed };
}

/** Effective style: reduced-motion users always get plain "as it arrives" text without animation. */
export function effectiveStyle(prefs: LiveWritingPrefs, reducedMotion: boolean): LiveStyle {
  return reducedMotion ? "instant" : prefs.style;
}

/**
 * How many characters of the received text to reveal on the next animation frame.
 * Catches up faster when far behind so the display never lags more than about a second behind the provider.
 */
export function revealStep(shown: number, received: number, speed: number, style: LiveStyle): number {
  const behind = Math.max(0, received - shown);
  if (!behind) return shown;
  if (style === "instant") return received;
  const base = speed === 1 ? 1 : speed === 3 ? 4 : 2;
  const step = Math.max(base, Math.ceil(behind / 30));
  if (style === "words") {
    return received; // words animate by CSS fade; text itself is never held back
  }
  return Math.min(received, shown + step);
}

export const LIVE_STATUS_LABEL = {
  idle: "",
  connecting: "Connecting…",
  waiting: "Waiting for the AI…",
  generating: "Writing…",
  done: "Done",
  stopped: "Stopped",
  error: "Couldn't finish",
} as const;
export type LiveStatus = keyof typeof LIVE_STATUS_LABEL;
