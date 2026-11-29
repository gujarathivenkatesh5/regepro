import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { BUSINESS_ID_RE } from './business-id';
export const getReviewGeneration = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const { readReviewJob } = await import('./review-job.server');
    return readReviewJob(data.businessId, data.requestId);
  });
