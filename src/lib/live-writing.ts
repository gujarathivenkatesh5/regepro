// Live AI writing display preferences (pure; tested in src/test/live-writing.test.ts).
// Animations only change how genuinely streamed text is revealed — they never invent or delay-fake text.

// Ids "typewriter", "words" and "instant" are the original saved values and must keep working.
export const LIVE_STYLES = [
  { id: "live", label: "Live streaming", hint: "Each piece shows the moment it arrives, new text softly highlighted" },
  { id: "typewriter", label: "Smooth typing", hint: "Arrived text is revealed smoothly, never held back more than a moment" },
  { id: "words", label: "Word by word", hint: "Each new word fades in" },
  { id: "chars", label: "Character by character", hint: "Classic typing look; jumps ahead if the AI is faster" },
  { id: "instant", label: "Instant display", hint: "Plain text exactly as it arrives, no effects" },
  { id: "minimal", label: "Minimal", hint: "Clean text with a subtle cursor only" },
] as const;
export type LiveStyle = (typeof LIVE_STYLES)[number]["id"];

export type LiveWritingPrefs = { style: LiveStyle; cursor: boolean; highlight: boolean; autoScroll: boolean; speed: number; showDetails: boolean };
export const DEFAULT_LIVE_PREFS: LiveWritingPrefs = { style: "typewriter", cursor: true, highlight: true, autoScroll: true, speed: 2, showDetails: true };

/** Accepts unknown stored JSON and returns safe preferences (falls back field by field). */
export function parseLivePrefs(raw: unknown, fallback: LiveWritingPrefs = DEFAULT_LIVE_PREFS): LiveWritingPrefs {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const style = LIVE_STYLES.some((s) => s.id === o["style"]) ? (o["style"] as LiveStyle) : fallback.style;
  const bool = (k: keyof LiveWritingPrefs) => (typeof o[k] === "boolean" ? (o[k] as boolean) : (fallback[k] as boolean));
  const speed = typeof o["speed"] === "number" && Number.isFinite(o["speed"]) ? Math.min(3, Math.max(1, Math.round(o["speed"] as number))) : fallback.speed;
  return { style, cursor: bool("cursor"), highlight: bool("highlight"), autoScroll: bool("autoScroll"), speed, showDetails: bool("showDetails") };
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
  if (style === "instant" || style === "live" || style === "minimal" || style === "words") return received; // never held back
  // Backlog guard: when the animation falls far behind, skip ahead so the screen shows the latest text.
  if (behind > MAX_BACKLOG) return received - 12;
  if (style === "chars") return Math.min(received, shown + (speed === 1 ? 1 : speed === 3 ? 3 : 2) + Math.floor(behind / 60));
  const base = speed === 1 ? 1 : speed === 3 ? 4 : 2;
  return Math.min(received, shown + Math.max(base, Math.ceil(behind / 30)));
}
export const MAX_BACKLOG = 400;

/** Styles that add a highlight to freshly arrived text. */
export function highlightsFresh(style: LiveStyle, prefs: LiveWritingPrefs): boolean {
  return prefs.highlight && (style === "live" || style === "typewriter" || style === "chars");
}

export type ThinkingContext = "general" | "review" | "reply" | "content";
/** Shown only while no text has arrived yet; none of them claims a specific processing step happened. */
export const THINKING_MESSAGES: Record<ThinkingContext, readonly string[]> = {
  general: ["Preparing your content…", "Getting your response ready…", "Waiting for the first words…"],
  review: ["Finding the right tone…", "Preparing natural-sounding feedback…", "Waiting for the first words…"],
  reply: ["Preparing a suitable response…", "Refining the wording…", "Waiting for the first words…"],
  content: ["Organizing your content…", "Preparing engaging content…", "Waiting for the first words…"],
};
/** After this long with no text, the screen says so plainly (the request is still open). */
export const SLOW_WAIT_MS = 20_000;

/** Which of the three stages to show. Thinking ends the moment the first real text arrives. */
export function liveStage(status: LiveStatus, hasText: boolean): "idle" | "thinking" | "writing" | "completed" | "stopped" | "error" {
  if (status === "error") return "error";
  if (status === "stopped") return "stopped";
  if (status === "done") return "completed";
  if (status === "idle") return "idle";
  return hasText ? "writing" : "thinking";
}

export const LIVE_STATUS_LABEL = {
  idle: "",
  connecting: "Connecting to the selected AI model…",
  waiting: "Waiting for the AI…",
  generating: "Writing…",
  done: "Done",
  stopped: "Stopped",
  error: "Couldn't finish",
} as const;
export type LiveStatus = keyof typeof LIVE_STATUS_LABEL;
