import { describe, expect, it } from "vitest";
import {
  actionsFor,
  canSendPrivateFeedback,
  canUseAiWriter,
  checkAnswers,
  checkPrivateFeedback,
  DEFAULT_JOURNEY,
  firstActionFor,
  parseJourney,
  questionsFor,
  stepFor,
  type JourneyConfig,
  type JourneyQuestion,
} from "@/lib/review-journey";

const q = (over: Partial<JourneyQuestion>): JourneyQuestion => ({
  id: "q-1", label: "Would you visit again?", type: "yes_no", options: [], required: false, stars: [], whenAnswer: "", thenOpen: null, ...over,
});
const withStar = (s: 1 | 2 | 3 | 4 | 5, patch: Partial<JourneyConfig["stars"][1]>, questions: JourneyQuestion[] = []): JourneyConfig =>
  ({ ...DEFAULT_JOURNEY, stars: { ...DEFAULT_JOURNEY.stars, [s]: { ...DEFAULT_JOURNEY.stars[s], ...patch } }, questions });

describe("customer journey", () => {
  it("defaults keep the old flow: 1–3 stars open private feedback, 4–5 open the AI writer", () => {
    expect([1, 2, 3].map((r) => firstActionFor(DEFAULT_JOURNEY, r, {}))).toEqual(["private_feedback", "private_feedback", "private_feedback"]);
    expect([4, 5].map((r) => firstActionFor(DEFAULT_JOURNEY, r, {}))).toEqual(["ai_review", "ai_review"]);
  });

  it("Google stays available for every rating, whatever the owner sets", () => {
    const cfg = parseJourney({ stars: { 1: { first: "message", allowAiWriter: false, allowPrivateFeedback: false, google: false, hideGoogle: true } } });
    for (const r of [1, 2, 3, 4, 5]) expect(actionsFor(stepFor(cfg, r)!).google).toBe(true);
  });

  it("an owner can make 5 stars open private feedback and 1 star open the AI writer", () => {
    const cfg = parseJourney({ stars: { 5: { first: "private_feedback" }, 1: { first: "ai_review" } } });
    expect(firstActionFor(cfg, 5, {})).toBe("private_feedback");
    expect(firstActionFor(cfg, 1, {})).toBe("ai_review");
  });

  it("a switched-off private feedback form is refused for that rating", () => {
    const cfg = withStar(4, { first: "ai_review", allowPrivateFeedback: false });
    expect(canSendPrivateFeedback(cfg, 4)).toBe(false);
    expect(canSendPrivateFeedback(cfg, 5)).toBe(true);
  });

  it("a switched-off AI writer is refused unless it is the first screen", () => {
    expect(canUseAiWriter(withStar(2, { first: "private_feedback", allowAiWriter: false }), 2)).toBe(false);
    expect(canUseAiWriter(withStar(2, { first: "ai_review", allowAiWriter: false }), 2)).toBe(true);
  });

  it("questions show only for the stars the owner picked; none picked means every star", () => {
    const cfg = { ...DEFAULT_JOURNEY, questions: [q({ id: "a", stars: [1, 2] }), q({ id: "b" })] };
    expect(questionsFor(cfg, 1).map((x) => x.id)).toEqual(["a", "b"]);
    expect(questionsFor(cfg, 5).map((x) => x.id)).toEqual(["b"]);
  });

  it("a condition opens another screen when the customer gives that answer", () => {
    const cfg = { ...DEFAULT_JOURNEY, questions: [q({ whenAnswer: "No", thenOpen: "private_feedback" })] };
    expect(firstActionFor(cfg, 5, { "q-1": "No" })).toBe("private_feedback");
    expect(firstActionFor(cfg, 5, { "q-1": "Yes" })).toBe("ai_review");
  });

  it("a condition can't open a screen the owner switched off for that star", () => {
    const cfg = withStar(5, { first: "ai_review", allowPrivateFeedback: false }, [q({ whenAnswer: "No", thenOpen: "private_feedback" })]);
    expect(firstActionFor(cfg, 5, { "q-1": "No" })).toBe("ai_review");
  });

  it("required questions must be answered and choices must be the owner's options", () => {
    const cfg = { ...DEFAULT_JOURNEY, questions: [q({ required: true }), q({ id: "q-2", label: "Which branch?", type: "choice", options: ["Main", "City"] })] };
    expect(checkAnswers(cfg, 5, {}).ok).toBe(false);
    expect(checkAnswers(cfg, 5, { "q-1": "Maybe" }).ok).toBe(false);
    expect(checkAnswers(cfg, 5, { "q-1": "Yes", "q-2": "Airport" }).ok).toBe(false);
    expect(checkAnswers(cfg, 5, { "q-1": "Yes", "q-2": "City", other: "x" })).toEqual({
      ok: true,
      answers: [{ question: "Would you visit again?", answer: "Yes" }, { question: "Which branch?", answer: "City" }],
    });
  });

  it("private feedback follows the owner's minimum length and contact rule", () => {
    const base = { comments: "", email: "", phone: "", consent: false };
    expect(checkPrivateFeedback({ ...DEFAULT_JOURNEY.stars[1], minComment: 0, contact: "optional" }, base)).toBeNull();
    expect(checkPrivateFeedback({ ...DEFAULT_JOURNEY.stars[1], minComment: 20 }, { ...base, comments: "too short" })).not.toBeNull();
    expect(checkPrivateFeedback({ ...DEFAULT_JOURNEY.stars[1], minComment: 0, contact: "required" }, base)).not.toBeNull();
    expect(checkPrivateFeedback({ ...DEFAULT_JOURNEY.stars[1], minComment: 0, contact: "required" }, { ...base, phone: "+91 98765 43210" })).toBeNull();
  });

  it("only https extra links are shown", () => {
    expect(actionsFor({ ...DEFAULT_JOURNEY.stars[5], extraLinkUrl: "javascript:alert(1)" }).extraLink).toBeNull();
    expect(actionsFor({ ...DEFAULT_JOURNEY.stars[5], extraLinkLabel: "Book again", extraLinkUrl: "https://example.com/book" }).extraLink)
      .toEqual({ label: "Book again", url: "https://example.com/book" });
  });

  it("broken saved settings fall back to defaults field by field", () => {
    const cfg = parseJourney({ ratingTitle: 42, stars: { 3: { first: "teleport", headline: "Hi" } }, questions: [{ bad: true }] });
    expect(cfg.ratingTitle).toBe(DEFAULT_JOURNEY.ratingTitle);
    expect(cfg.stars[3].first).toBe("private_feedback");
    expect(cfg.stars[3].headline).toBe("Hi");
    expect(cfg.questions).toEqual([]);
  });
});
