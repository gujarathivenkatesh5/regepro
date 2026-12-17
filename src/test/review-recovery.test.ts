import { describe, expect, it } from 'vitest';
import { mayStartNewReview, reviewNeedsRecovery, safeReviewRetryDelay, reviewCallsConfirmRejection, reviewCallsEndedWithoutReview, customerReviewNotice } from '@/lib/review-job';

describe('billing-safe review recovery', () => {
  it.each(['running', 'generated', 'unknown'])('retains the original capability for %s', status => {
    expect(reviewNeedsRecovery(status)).toBe(true);
    expect(mayStartNewReview(status)).toBe(false);
  });
  it.each(['failed', 'succeeded'])('allows another explicit request after %s', status => {
    expect(reviewNeedsRecovery(status)).toBe(false);
    expect(mayStartNewReview(status)).toBe(true);
  });
  it('uses exponential backoff and honors Retry-After for explicit rate rejection', () => {
    expect(safeReviewRetryDelay('gemini', 'Provider error 429', 0, 3, 2000, 0)).toBe(2000);
    expect(safeReviewRetryDelay('gemini', 'Provider error 429: Busy', 1, 3, null, 0)).toBe(1000);
    expect(safeReviewRetryDelay('gemini', 'Provider error 429', 2, 3, null, 1)).toBe(2250);
    expect(safeReviewRetryDelay('gemini', 'Provider error 429', 3, 3)).toBeNull();
    expect(safeReviewRetryDelay('gemini', 'Provider error 429', 0, 0)).toBeNull();
    expect(safeReviewRetryDelay('gemini', 'Provider error 429', 0, 3, 60000)).toBeNull();
  });
  it('retries only an explicit Gemini high-demand refusal, not an ambiguous 503', () => {
    expect(safeReviewRetryDelay('gemini', 'Provider error 503: This model is currently experiencing high demand.', 0, 3, null, 0)).toBe(500);
  });
  it.each(['Provider error 503', 'Provider error 502: Bad gateway', 'Provider error 500: Internal server error', 'Provider request timed out', 'Provider connection failed', 'Provider stream ended before its completion marker', 'Provider error 401: Unauthorized', 'Provider error 403: Denied', 'Provider returned an empty answer'])('never replays %s', message => {
    expect(safeReviewRetryDelay('gemini', message, 0, 3)).toBeNull();
  });
});

describe('reconciliation of multiple recorded refusal attempts', () => {
  const busy = { ok: false, provider: 'Gemini native', error: 'Provider error 503: This model is currently experiencing high demand.' };
  it('releases only when every attempt was explicitly refused', () => {
    expect(reviewCallsConfirmRejection([busy, busy, busy])).toBe(true);
  });
  it('keeps successful or ambiguous attempt sets locked', () => {
    expect(reviewCallsConfirmRejection([busy, { ...busy, ok: true, error: null }])).toBe(false);
    expect(reviewCallsConfirmRejection([busy, { ...busy, error: 'Provider stream ended before its completion marker' }])).toBe(false);
    expect(reviewCallsConfirmRejection([])).toBe(false);
  });
});

describe('a writer call that ended without a review', () => {
  const cut = { ok: false, error: 'Provider stream ended before its completion marker (212 characters received)' };
  it('lets the customer write again once every recorded call has ended with an error', () => {
    expect(reviewCallsEndedWithoutReview([cut])).toBe(true);
    expect(reviewCallsEndedWithoutReview([{ ok: false, error: 'Provider error 503' }, { ok: false, error: 'fetch failed' }])).toBe(true);
  });
  it('stays locked when a call succeeded, timed out, or nothing was recorded', () => {
    expect(reviewCallsEndedWithoutReview([cut, { ok: true, error: null }])).toBe(false);
    expect(reviewCallsEndedWithoutReview([{ ok: false, error: 'Provider request timed out' }])).toBe(false);
    expect(reviewCallsEndedWithoutReview([])).toBe(false);
  });
  it('shows customers only messages written for them', () => {
    expect(customerReviewNotice("You've written several drafts in a few minutes. Please wait a little and try again.")).toContain('several drafts');
    expect(customerReviewNotice('AI is temporarily unavailable for this business. Check your AI key and model in AI settings.')).toBeNull();
    expect(customerReviewNotice(null)).toBeNull();
  });
});
