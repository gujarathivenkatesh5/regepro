// Owner-controlled customer journey for the public review page. Pure functions so they can be tested.
// The owner decides, per star rating, what opens first, which messages and questions appear, extra links
// and the thank-you text. One rule is fixed on purpose (no review gating, Google policy): the Google review
// button is shown for every rating — there is deliberately no setting that hides it.
import { z } from "zod";
import { EMAIL_RE, PHONE_RE } from "./review-rules";
import { parsePageDesign, type ReviewPageDesignConfig } from "./review-page-styles";

export const JOURNEY_ACTIONS = ["ai_review", "private_feedback", "google", "message"] as const;
export type JourneyAction = (typeof JOURNEY_ACTIONS)[number];
export const JOURNEY_ACTION_LABELS: Record<JourneyAction, string> = {
  ai_review: "AI review writer",
  private_feedback: "Private feedback form",
  google: "Google review button",
  message: "Message only",
};

export const QUESTION_TYPES = ["text", "choice", "yes_no"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const CONTACT_MODES = ["optional", "required", "hidden"] as const;
export type ContactMode = (typeof CONTACT_MODES)[number];
export const STARS = [1, 2, 3, 4, 5] as const;
export const MAX_QUESTIONS = 10;

const text = (max: number) => z.string().max(max).catch("");

const stepSchema = z.object({
  first: z.enum(JOURNEY_ACTIONS),
  allowAiWriter: z.boolean(),
  allowPrivateFeedback: z.boolean(),
  headline: text(120),
  message: text(600),
  feedbackTitle: text(120),
  feedbackPrompt: text(300),
  minComment: z.number().int().min(0).max(500),
  contact: z.enum(CONTACT_MODES),
  extraLinkLabel: text(60),
  extraLinkUrl: text(500),
  thankYou: text(400),
});
export type StarStep = z.infer<typeof stepSchema>;

const questionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  label: z.string().trim().min(1).max(200),
  type: z.enum(QUESTION_TYPES),
  options: z.array(z.string().trim().min(1).max(80)).max(12),
  required: z.boolean(),
  stars: z.array(z.number().int().min(1).max(5)).max(5),
  // Condition: when the customer gives this answer, open this screen instead of the star's first screen.
  whenAnswer: text(80),
  thenOpen: z.enum(JOURNEY_ACTIONS).nullable(),
});
export type JourneyQuestion = z.infer<typeof questionSchema>;

export type JourneyConfig = {
  ratingTitle: string;
  ratingSubtitle: string;
  googleLabel: string;
  stars: Record<1 | 2 | 3 | 4 | 5, StarStep>;
  questions: JourneyQuestion[];
  pageDesign?: ReviewPageDesignConfig;
};

const lowStep: StarStep = {
  first: "private_feedback",
  allowAiWriter: true,
  allowPrivateFeedback: true,
  headline: "",
  message: "",
  feedbackTitle: "We're sorry it wasn't great",
  feedbackPrompt: "Tell the owner privately what went wrong so they can make it right.",
  minComment: 10,
  contact: "optional",
  extraLinkLabel: "",
  extraLinkUrl: "",
  thankYou: "We're truly sorry about your experience. The owner will look into it personally.",
};
const highStep: StarStep = {
  ...lowStep,
  first: "ai_review",
  feedbackTitle: "Share private feedback",
  feedbackPrompt: "Anything the owner should know? Only the business sees this.",
  thankYou: "Thank you for your feedback — it means a lot to us.",
};

/** The defaults match how the page worked before: 1–3 stars open private feedback first, 4–5 open the AI writer. */
export const DEFAULT_JOURNEY: JourneyConfig = {
  ratingTitle: "How was your experience?",
  ratingSubtitle: "Tap a star",
  googleLabel: "",
  stars: {
    1: lowStep,
    2: lowStep,
    3: { ...lowStep, thankYou: "We appreciate your honest feedback and will use it to do better." },
    4: highStep,
    5: highStep,
  },
  questions: [],
};

/** Reads stored settings safely: anything missing or invalid falls back to the default for that field. */
export function parseJourney(raw: unknown): JourneyConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number, d: string) => (typeof v === "string" ? v.slice(0, max) : d);
  const rawStars = (r["stars"] && typeof r["stars"] === "object" ? r["stars"] : {}) as Record<string, unknown>;
  const stars = {} as JourneyConfig["stars"];
  for (const s of STARS) {
    const base = DEFAULT_JOURNEY.stars[s];
    const given = (rawStars[String(s)] && typeof rawStars[String(s)] === "object" ? rawStars[String(s)] : {}) as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...base };
    for (const k of Object.keys(base) as (keyof StarStep)[]) {
      const one = stepSchema.shape[k].safeParse(given[k]);
      if (given[k] !== undefined && one.success) merged[k] = one.data;
    }
    stars[s] = merged as StarStep;
  }
  const questions = (Array.isArray(r["questions"]) ? r["questions"] : [])
    .map((q) => questionSchema.safeParse(q))
    .filter((p) => p.success)
    .map((p) => p.data!)
    .slice(0, MAX_QUESTIONS);
  return {
    ratingTitle: str(r["ratingTitle"], 120, DEFAULT_JOURNEY.ratingTitle) || DEFAULT_JOURNEY.ratingTitle,
    ratingSubtitle: str(r["ratingSubtitle"], 160, DEFAULT_JOURNEY.ratingSubtitle),
    googleLabel: str(r["googleLabel"], 60, ""),
    stars,
    questions,
    pageDesign: parsePageDesign(r["pageDesign"]),
  };
}

export function stepFor(config: JourneyConfig, rating: number): StarStep | null {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  return config.stars[rating as 1 | 2 | 3 | 4 | 5];
}

/** Only https links are shown as the extra button. */
export function safeExtraLink(step: StarStep): { label: string; url: string } | null {
  const url = step.extraLinkUrl.trim();
  if (!/^https:\/\/[^\s<>"]+$/i.test(url)) return null;
  return { label: step.extraLinkLabel.trim() || "Visit link", url };
}

export type StepActions = { aiWriter: boolean; privateFeedback: boolean; google: true; extraLink: { label: string; url: string } | null };

/** What a customer may do at this rating. Google is always available — it cannot be switched off. */
export function actionsFor(step: StarStep): StepActions {
  return {
    aiWriter: step.allowAiWriter || step.first === "ai_review",
    privateFeedback: step.allowPrivateFeedback || step.first === "private_feedback",
    google: true,
    extraLink: safeExtraLink(step),
  };
}

export function canUseAiWriter(config: JourneyConfig, rating: number): boolean {
  const s = stepFor(config, rating);
  return !!s && actionsFor(s).aiWriter;
}

export function canSendPrivateFeedback(config: JourneyConfig, rating: number): boolean {
  const s = stepFor(config, rating);
  return !!s && actionsFor(s).privateFeedback;
}

/** Questions the owner chose for this rating (a question with no stars picked shows for every rating). */
export function questionsFor(config: JourneyConfig, rating: number): JourneyQuestion[] {
  if (!stepFor(config, rating)) return [];
  return config.questions.filter((q) => !q.stars.length || q.stars.includes(rating));
}

export function answerChoices(q: JourneyQuestion): string[] {
  return q.type === "yes_no" ? ["Yes", "No"] : q.type === "choice" ? q.options : [];
}

function isAllowed(action: JourneyAction, a: StepActions): boolean {
  return action === "google" || action === "message" || (action === "ai_review" ? a.aiWriter : a.privateFeedback);
}

/** The screen that opens first: the star's choice, unless a condition on an answered question says otherwise. */
export function firstActionFor(config: JourneyConfig, rating: number, answers: Record<string, string>): JourneyAction | null {
  const step = stepFor(config, rating);
  if (!step) return null;
  const a = actionsFor(step);
  for (const q of questionsFor(config, rating)) {
    if (q.thenOpen && q.whenAnswer && answers[q.id] === q.whenAnswer && isAllowed(q.thenOpen, a)) return q.thenOpen;
  }
  return step.first;
}

export type CleanAnswer = { question: string; answer: string };

/**
 * Checks the customer's answers against the owner's questions for this rating: required ones must be filled,
 * choices must be one of the owner's options. Unknown questions are ignored. Returns the stored form.
 */
export function checkAnswers(
  config: JourneyConfig,
  rating: number,
  answers: Record<string, string>,
): { ok: true; answers: CleanAnswer[] } | { ok: false; error: string } {
  const out: CleanAnswer[] = [];
  for (const q of questionsFor(config, rating)) {
    const v = String(answers[q.id] ?? "").trim().slice(0, 500);
    if (!v) {
      if (q.required) return { ok: false, error: `Please answer: ${q.label}` };
      continue;
    }
    const choices = answerChoices(q);
    if (choices.length && !choices.includes(v)) return { ok: false, error: `Please pick an option for: ${q.label}` };
    out.push({ question: q.label, answer: v });
  }
  return { ok: true, answers: out };
}

/** Private feedback rules for this rating: the owner's minimum length and contact requirement. */
export function checkPrivateFeedback(
  step: StarStep,
  v: { comments: string; email: string; phone: string; consent: boolean },
): string | null {
  if (v.comments.trim().length < step.minComment) return `Please tell us a little more (at least ${step.minComment} characters)`;
  const e = step.contact === "hidden" ? "" : v.email.trim();
  const p = step.contact === "hidden" ? "" : v.phone.trim();
  if (e && !EMAIL_RE.test(e)) return "Please check the email address.";
  if (p && !PHONE_RE.test(p)) return "Please check the phone number.";
  if ((step.contact === "required" || (step.contact === "optional" && v.consent)) && !e && !p) {
    return "Please enter a valid email or phone number so the business can contact you.";
  }
  return null;
}

export function newQuestionId(): string {
  return `q-${Math.random().toString(36).slice(2, 10)}`;
}
