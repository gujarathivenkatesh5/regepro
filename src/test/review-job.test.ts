import { describe, it, expect } from 'vitest';
import { committedStreamReview, confirmedReviewRejection, mayStartNewReview, nextReviewAction, savedReviewSchema } from '@/lib/review-job';
describe('one click one saved review', () => {
  it('allows a fresh customer-authorized request after Gemini explicitly rejected overload', () => {
    expect(confirmedReviewRejection('gemini', 'Provider error 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.')).toBe(true);
  });
  it.each(['Provider error 503: Internal server error', 'Provider request timed out', 'Provider stream error: Service unavailable'])('keeps ambiguous outcomes locked: %s', message => {
    expect(confirmedReviewRejection('gemini', message)).toBe(false);
  });
  it('lets a customer explicitly request another completed review', () => {
    expect(nextReviewAction(null, true)).toBe('generate');
  });
  it('never turns recovery into a second generation', () => {
    expect(nextReviewAction('pending-request', true)).toBe('recover');
    expect(nextReviewAction('pending-request', false)).toBe('recover');
  });
  it('returns a refreshed customer to their selections instead of ignoring Write another', () => {
    expect(nextReviewAction(null, false)).toBe('edit');
  });
  it('accepts a committed completion immediately without waiting for another status read', () => {
    expect(committedStreamReview({ text: 'Good care.', draftId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', token: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' })?.review).toBe('Good care.');
  });
  it('never unlocks another generation from partial or uncommitted streamed text', () => {
    expect(committedStreamReview({ text: 'Good care.' })).toBeNull();
    expect(committedStreamReview({ text: 'Good care.', draftId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', token: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', partial: true })).toBeNull();
  });
  it.each(['running','generated','not_found'])('never replays a %s request', status => expect(mayStartNewReview(status)).toBe(false));
  it('lets the customer explicitly write a new review after an unfinished (timed-out) request', () => expect(mayStartNewReview('unknown')).toBe(true));
  it('allows a fresh explicit request only after a confirmed terminal outcome', () => {
    expect(mayStartNewReview('failed')).toBe(true);
    expect(mayStartNewReview('succeeded')).toBe(true);
  });
  it('validates the full saved review response contract', () => {
    const result = savedReviewSchema.parse({ generation_request_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', review_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', business_id: 'AJ2BBP8DSA', user_id: null, generated_review: 'The cleaning was clearly explained.', language: 'English', tone: 'natural', provider: 'Configured provider', status: 'succeeded', created_at: '2026-11-29T07:57:34Z', review: 'The cleaning was clearly explained.', draftId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', token: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' });
    expect(result.review_id).toBe('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    expect(result.generated_review).toBe('The cleaning was clearly explained.');
  });
  it('does not accept provider output without confirmed saved review identity', () => {
    expect(savedReviewSchema.safeParse({ generated_review: 'Good service', status: 'succeeded', review_id: null }).success).toBe(false);
  });
});
