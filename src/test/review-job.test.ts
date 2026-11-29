import { describe, it, expect } from 'vitest';
import { mayStartNewReview, savedReviewSchema } from '@/lib/review-job';
describe('one click one saved review', () => {
  it.each(['running','generated','unknown','not_found'])('never replays a %s request', status => expect(mayStartNewReview(status)).toBe(false));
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
