import { z } from 'zod';

export const savedReviewSchema = z.object({
  generation_request_id: z.string().uuid(), review_id: z.string().uuid(),
  business_id: z.string(), user_id: z.string().uuid().nullable(),
  generated_review: z.string().min(1), language: z.string(), tone: z.string(),
  provider: z.string(), status: z.literal('succeeded'), created_at: z.string(),
  review: z.string().min(1), draftId: z.string().uuid(), token: z.string().uuid(),
});
export type SavedReview = z.infer<typeof savedReviewSchema>;
// Only a confirmed terminal outcome may release the original request capability.
export function mayStartNewReview(status: string): boolean { return status === 'succeeded' || status === 'failed'; }

function isGeminiProviderName(provider: string): boolean {
  return /^(?:google\s+)?gemini(?:\s+native)?$/i.test(provider.trim());
}

// Only explicit HTTP rejections, never timeouts, broken streams or generic 5xx.
export function confirmedReviewRejection(provider: string, message: string): boolean {
  if (/^Provider error (400|401|402|403|404|405|422|429)(?::|$)/.test(message)) return true;
  return isGeminiProviderName(provider)
    && /^Provider error 503: This model is currently experiencing high demand\./.test(message);
}

export function nextReviewAction(pendingRequestId: string | null, hasInput: boolean): 'recover' | 'generate' | 'edit' {
  if (pendingRequestId) return 'recover';
  return hasInput ? 'generate' : 'edit';
}

// A done frame is emitted only after the server atomically commits the draft.
export function committedStreamReview(result: { text: string; draftId?: string | null; token?: string | null; partial?: boolean; cancelled?: boolean } | null) {
  if (!result || result.partial || result.cancelled || !result.text.trim()) return null;
  const identity = z.object({ draftId: z.string().uuid(), token: z.string().uuid() }).safeParse(result);
  if (!identity.success) return null;
  return { review: result.text, ...identity.data, canRetry: true };
}

export const REVIEW_RECOVERY_NOTICE = "Checking whether your review was generated. Please check the original request again; no new review has been started.";

/** Every recorded writer call ended with an error and none succeeded, so no review can still arrive.
 * Timeouts are excluded: an aborted wait does not prove the writer stopped. */
export function reviewCallsEndedWithoutReview(calls: readonly { ok: boolean; error: string | null }[]): boolean {
  return calls.length > 0 && calls.every(call => call.ok === false && !/timed? ?out/i.test(call.error ?? ''));
}

export const REVIEW_STOPPED_NOTICE = "The review writer stopped before finishing, so no review arrived. You can write a new one.";

/** Only messages written for customers are shown; owner-facing or technical reasons fall back to a generic line. */
export function customerReviewNotice(message: string | null | undefined): string | null {
  const text = (message ?? '').trim();
  return /^(You've written several drafts|The review writer |Pick a service|This review page is not active|Please check the review details)/.test(text) ? text.slice(0, 300) : null;
}

/** A request the server never recorded was never started: three empty status reads in a row release it. */
export const REVIEW_MISSING_READS = 3;

export function reviewNeedsRecovery(status: string): boolean {
  return status === 'running' || status === 'generated' || status === 'unknown';
}

/** Retry only an explicit refusal before writing, never a generic 5xx or lost connection. */
export function safeReviewRetryDelay(provider: string, message: string, attempt: number, limit: number, retryAfterMs: number | null = null, jitter = Math.random()): number | null {
  const transientRefusal = /^Provider error 429(?::|$)/.test(message)
    || (isGeminiProviderName(provider) && /^Provider error 503: This model is currently experiencing high demand\./.test(message));
  if (!transientRefusal || !confirmedReviewRejection(provider, message) || attempt >= Math.min(3, Math.max(0, limit))) return null;
  // Long Retry-After values defer to the customer rather than holding a server invocation indefinitely.
  if (retryAfterMs !== null && (!Number.isFinite(retryAfterMs) || retryAfterMs > 10_000)) return null;
  return Math.max(Math.max(0, retryAfterMs ?? 0), 500 * 2 ** attempt + Math.floor(Math.max(0, Math.min(1, jitter)) * 250));
}

/** All recorded attempts must be explicit refusals; one success or uncertain call keeps recovery locked. */
export function reviewCallsConfirmRejection(calls: readonly { ok: boolean; provider: string; error: string | null }[]): boolean {
  return calls.length > 0 && calls.every(call => call.ok === false && confirmedReviewRejection(call.provider, call.error ?? ''));
}
