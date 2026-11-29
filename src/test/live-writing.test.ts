import { describe, expect, it } from "vitest";
import { DEFAULT_LIVE_PREFS, effectiveStyle, liveStage, MAX_BACKLOG, parseLivePrefs, revealStep } from "@/lib/live-writing";

describe("live writing preferences", () => {
  it("falls back safely for unknown stored values", () => {
    expect(parseLivePrefs({ style: "matrix", cursor: "yes", speed: 99 })).toEqual({ ...DEFAULT_LIVE_PREFS, speed: 3 });
    expect(parseLivePrefs(null)).toEqual(DEFAULT_LIVE_PREFS);
  });

  it("keeps valid saved choices", () => {
    expect(parseLivePrefs({ style: "words", cursor: false, highlight: false, autoScroll: false, speed: 1, showDetails: false })).toEqual({ style: "words", cursor: false, highlight: false, autoScroll: false, speed: 1, showDetails: false });
  });

  it("uses no animation for reduced-motion users", () => {
    expect(effectiveStyle({ ...DEFAULT_LIVE_PREFS, style: "typewriter" }, true)).toBe("instant");
  });

  it("never reveals more than was received and catches up when far behind", () => {
    expect(revealStep(0, 3, 3, "typewriter")).toBe(3);
    expect(revealStep(0, 300, 1, "typewriter")).toBe(10);
    expect(revealStep(5, 5, 2, "typewriter")).toBe(5);
    expect(revealStep(0, 40, 2, "instant")).toBe(40);
  });

  it("live, instant, minimal and word styles never hold arrived text back", () => {
    for (const style of ["live", "instant", "minimal", "words"] as const) expect(revealStep(0, 50, 1, style)).toBe(50);
  });

  it("skips the animation backlog when it falls far behind", () => {
    expect(revealStep(0, MAX_BACKLOG + 100, 1, "chars")).toBe(MAX_BACKLOG + 88);
    expect(revealStep(0, 10, 1, "chars")).toBe(1);
  });

  it("keeps old saved styles working", () => {
    expect(parseLivePrefs({ style: "typewriter" }).style).toBe("typewriter");
    expect(parseLivePrefs({ style: "chars" }).style).toBe("chars");
  });

  it("stops the thinking stage as soon as the first text arrives", () => {
    expect(liveStage("waiting", false)).toBe("thinking");
    expect(liveStage("waiting", true)).toBe("writing");
    expect(liveStage("generating", true)).toBe("writing");
    expect(liveStage("done", true)).toBe("completed");
  });
});

describe("customer-facing AI status text", () => {
  it("never mentions time, seconds, waiting estimates or the AI model", async () => {
    const { THINKING_MESSAGES, LIVE_STATUS_LABEL } = await import("@/lib/live-writing");
    const all = [...Object.values(THINKING_MESSAGES).flat(), ...Object.values(LIVE_STATUS_LABEL)];
    for (const msg of all) expect(msg).not.toMatch(/\d|second|minute|wait|model|provider|longer/i);
  });
});
