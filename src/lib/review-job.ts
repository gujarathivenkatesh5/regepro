import { z } from 'zod';

export const savedReviewSchema = z.object({
  generation_request_id: z.string().uuid(), review_id: z.string().uuid(),
  business_id: z.string(), user_id: z.string().uuid().nullable(),
  generated_review: z.string().min(1), language: z.string(), tone: z.string(),
  provider: z.string(), status: z.literal('succeeded'), created_at: z.string(),
  review: z.string().min(1), draftId: z.string().uuid(), token: z.string().uuid(),
});
export type SavedReview = z.infer<typeof savedReviewSchema>;
export function mayStartNewReview(status: string): boolean { return status === 'succeeded' || status === 'failed'; }
