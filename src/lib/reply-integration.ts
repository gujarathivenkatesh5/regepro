// Thin surrounding integration helpers for ReviewGeniePro's AI reply & review stream routes.
// Delegates language detection strictly to src/lib/language-script.ts (no duplicate registry)
// and enforces privacy-safe telemetry (zero review text, prompts, names, or secrets in logs).
import { detectArabicOrUrdu, detectInputLanguage, type Script } from "./language-script";
import type { ReplyType } from "./business-context";
import type { REVIEW_LANGUAGES } from "./review-rules";

type CanonicalLanguage = (typeof REVIEW_LANGUAGES)[number];

const SCRIPT_TO_LANGUAGE: Readonly<Record<Script, CanonicalLanguage>> = {
  telugu: "Telugu",
  devanagari: "Hindi",
  tamil: "Tamil",
  kannada: "Kannada",
  malayalam: "Malayalam",
  bengali: "Bengali",
  gujarati: "Gujarati",
  gurmukhi: "Punjabi",
  odia: "Odia",
  sinhala: "Sinhala",
  arabic: "Urdu",
  cyrillic: "Russian",
  thai: "Thai",
  japanese: "Japanese",
  korean: "Korean",
  cjk: "Chinese (Simplified)",
  latin: "English",
};

/**
 * Resolves the concrete language ID passed into `repairReviewText(...)`.
 * When `requestedLanguage === "match"`, uses the shared `detectInputLanguage` helper
 * so match-language replies and refinements get proper script-aware cleanup instead of literal "match".
 */
export function resolveEffectiveReplyLanguage(
  requestedLanguage: string,
  sourceText: string,
): string {
  const req = (requestedLanguage ?? "").trim();
  if (req && req !== "match") return req;
  const detected = detectInputLanguage(sourceText ?? "");
  if (detected.script === "arabic") return detectArabicOrUrdu(sourceText ?? "");
  return SCRIPT_TO_LANGUAGE[detected.script] ?? "English";
}

export type SafeErrorKind =
  | "timeout"
  | "rate_limit"
  | "safety"
  | "validation"
  | "provider"
  | "auth"
  | "unknown";

/** Coarse, secret-free error bucket for observability logs. */
export function classifySafeErrorKind(err: unknown): SafeErrorKind {
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  if (!msg) return "unknown";
  if (/\b(timeout|timed out|abort(?:ed)?|etimedout)\b/.test(msg)) return "timeout";
  if (/\b(rate limit|too many requests|429|several times|wait a little)\b/.test(msg)) return "rate_limit";
  if (/\b(safety|inappropriate|abusive|profan|blocked content|unsafe)\b/.test(msg)) return "safety";
  if (/\b(sign in|unauthorized|not allowed|forbidden|permission|401|403)\b/.test(msg)) return "auth";
  if (/\b(invalid|between 1 and|duplicate|must be|empty|required|schema)\b/.test(msg)) return "validation";
  if (/\b(provider|model|gateway|upstream|502|503|504|temporarily unavailable)\b/.test(msg)) return "provider";
  return "unknown";
}

export type ReplyTelemetryPayload = {
  channel: "reply_rpc" | "reply_stream" | "reply_auto";
  primaryType: ReplyType;
  requestedLanguage: string;
  resolvedLanguage: string;
  score: number;
  warnings: readonly string[];
  latencyMs: number;
};

/**
 * Builds a strictly PII-free, prompt-free telemetry payload for reply generation quality checks.
 * Never includes customer review text, generated reply text, names, business secrets, or API keys.
 */
export function buildSafeReplyTelemetry(input: ReplyTelemetryPayload) {
  return {
    channel: input.channel,
    primaryType: input.primaryType,
    requestedLanguage: input.requestedLanguage.slice(0, 48),
    resolvedLanguage: input.resolvedLanguage.slice(0, 48),
    score: input.score,
    warningCount: input.warnings.length,
    warnings: input.warnings.slice(0, 12),
    latencyMs: Math.max(0, Math.round(input.latencyMs)),
  };
}
