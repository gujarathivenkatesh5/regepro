import { describe, expect, it } from "vitest";
import { DEFAULT_LIVE_PREFS, effectiveStyle, parseLivePrefs, revealStep } from "@/lib/live-writing";

describe("live writing preferences", () => {
  it("falls back safely for unknown stored values", () => {
    expect(parseLivePrefs({ style: "matrix", cursor: "yes", speed: 99 })).toEqual({ ...DEFAULT_LIVE_PREFS, speed: 3 });
    expect(parseLivePrefs(null)).toEqual(DEFAULT_LIVE_PREFS);
  });

  it("keeps valid saved choices", () => {
    expect(parseLivePrefs({ style: "words", cursor: false, highlight: false, autoScroll: false, speed: 1 })).toEqual({ style: "words", cursor: false, highlight: false, autoScroll: false, speed: 1 });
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
});
