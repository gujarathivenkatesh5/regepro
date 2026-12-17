import { cleanReviewText } from './review-prompt';
import { applyScript } from './language-script';
import { reviewDraftTextFits } from './review-rules';
import { reviewCallsConfirmRejection, reviewCallsEndedWithoutReview, REVIEW_STOPPED_NOTICE, savedReviewSchema } from './review-job';
import { visitorHash } from './visitor.server';
import type { ReviewGenerationInput } from './review-generation-schema';

export async function claimReviewJob(input: ReviewGenerationInput) {
  const requestId = input.requestKey;
  if (!requestId) throw new Error('A private request ID is required.');
  const visitor = await visitorHash(input.businessId);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input)));
  const inputHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
  const claimed = await db.rpc('claim_review_generation', { _request_id: requestId, _business_id: input.businessId, _visitor_hash: visitor, _input_hash: inputHash });
  if (claimed.error) throw new Error('Could not safely start this review request.');
  const row = await db.from('review_generation_jobs').select('*').eq('request_id', requestId).eq('business_id', input.businessId).eq('visitor_hash', visitor).maybeSingle();
  if (row.error || !row.data || row.data.input_hash !== inputHash) throw new Error('Another review is still running. Recover it before writing another.');
  return { db, requestId, claimed: claimed.data === true, job: row.data };
}

export async function readReviewJob(businessId: string, requestId: string) {
  // UUID is a private capability, like review_drafts.client_token; never list other visitors' jobs.
  const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
  const row = await db.from('review_generation_jobs').select('status,result,error,updated_at,ai_request_key,draft_payload').eq('business_id', businessId).eq('request_id', requestId).maybeSingle();
  if (row.error) throw new Error('Could not check your saved review.');
  if (!row.data) return { status: 'not_found', result: null, error: null };
  if ((row.data.status === 'running' || row.data.status === 'unknown') && row.data.ai_request_key && row.data.draft_payload) {
    const answer = await db.from('ai_idempotency').select('result,status').eq('request_key', row.data.ai_request_key).eq('business_id', businessId).maybeSingle();
    if (answer.data?.status === 'done' && typeof answer.data.result === 'string') {
      const payload = row.data.draft_payload;
      const language = payload && typeof payload === 'object' && !Array.isArray(payload) && typeof payload['language'] === 'string' ? payload['language'] : null;
      // Recovered drafts get the same script check as live ones (no new AI call).
      const draft = applyScript(cleanReviewText(answer.data.result), language);
      const { unsafeContentReason, UNSAFE_CONTENT_MESSAGE } = await import('./review-safety');
      if (draft && unsafeContentReason(draft)) {
        const closed = await db.from('review_generation_jobs').update({ status: 'failed', error: UNSAFE_CONTENT_MESSAGE, updated_at: new Date().toISOString() }).eq('request_id', requestId).in('status', ['running','unknown']);
        if (!closed.error) return { status: 'failed', result: null, error: UNSAFE_CONTENT_MESSAGE };
      }
      if (draft && !unsafeContentReason(draft) && reviewDraftTextFits(draft) && payload && typeof payload === 'object' && !Array.isArray(payload)) {
        const logs = await db.from('ai_call_logs').select('provider').eq('request_id', requestId).eq('business_id', businessId).eq('ok', true).limit(1).maybeSingle();
        const staged = await db.from('review_generation_jobs').update({ status: 'generated', draft_payload: { ...payload, draft }, provider: logs.data?.provider ?? '', updated_at: new Date().toISOString() }).eq('request_id', requestId).in('status', ['running','unknown']);
        if (!staged.error) row.data.status = 'generated';
      }
    }
  }
  if (row.data.status === 'generated') {
    const saved = await db.rpc('finish_review_generation', { _request_id: requestId });
    if (!saved.error) return { status: 'succeeded', result: savedReviewSchema.parse(saved.data), error: null };
    return { status: 'generated', result: null, error: 'Your review was written but could not be saved. Check again to save it without generating again.' };
  }
  if (row.data.status === 'unknown') {
    // Reconcile a recorded pre-execution rejection without calling the provider.
    const calls = await db.from('ai_call_logs').select('ok,provider,error').eq('request_id', requestId).eq('business_id', businessId);
    const refused = !calls.error && reviewCallsConfirmRejection(calls.data ?? []);
    // The writer's call has ended with an error and nothing was saved, so waiting can never deliver a review.
    if (refused || (!calls.error && reviewCallsEndedWithoutReview(calls.data ?? []))) {
      const error = refused ? 'The review writer was unavailable and did not write a review. You can choose to try again later.' : REVIEW_STOPPED_NOTICE;
      const failed = await db.from('review_generation_jobs').update({ status: 'failed', error, updated_at: new Date().toISOString() }).eq('request_id', requestId).eq('business_id', businessId).eq('status', 'unknown').select('request_id').maybeSingle();
      if (!failed.error && failed.data) return { status: 'failed', result: null, error };
    }
  }
  return { status: row.data.status, result: row.data.status === 'succeeded' ? savedReviewSchema.parse(row.data.result) : null, error: row.data.error };
}
