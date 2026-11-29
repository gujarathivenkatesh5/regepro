import { z } from 'zod';

export const savedReviewSchema = z.object({
  generation_request_id: z.string().uuid(), review_id: z.string().uuid(),
  business_id: z.string(), user_id: z.string().uuid().nullable(),
  generated_review: z.string().min(1), language: z.string(), tone: z.string(),
  provider: z.string(), status: z.literal('succeeded'), created_at: z.string(),
  review: z.string().min(1), draftId: z.string().uuid(), token: z.string().uuid(),
});
export type SavedReview = z.infer<typeof savedReviewSchema>;
// 'unknown' (e.g. timed out) is never replayed automatically, but must not block the customer's next explicit request.
export function mayStartNewReview(status: string): boolean { return status === 'succeeded' || status === 'failed' || status === 'unknown'; }

// Only explicit HTTP rejections, never timeouts, broken streams or generic 5xx.
export function confirmedReviewRejection(provider: string, message: string): boolean {
  if (/^Provider error (400|401|402|403|404|405|422|429):/.test(message)) return true;
  return provider.toLowerCase() === 'gemini'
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
