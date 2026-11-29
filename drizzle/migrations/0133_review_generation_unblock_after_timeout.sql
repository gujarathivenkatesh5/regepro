DROP INDEX IF EXISTS public.review_generation_one_active_visitor;
CREATE UNIQUE INDEX review_generation_one_active_visitor ON public.review_generation_jobs (business_id, visitor_hash) WHERE status IN ('running','generated');

CREATE OR REPLACE FUNCTION public.claim_review_generation(_request_id uuid, _business_id text, _visitor_hash text, _input_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 -- A request still "running" after 3 minutes has outlived every provider timeout; it becomes unknown
 -- (kept for recovery, never replayed) so it cannot block the customer's next explicit request forever.
 UPDATE public.review_generation_jobs
    SET status = 'unknown', error = 'The original request did not finish in time. No new generation was started for it.', updated_at = now()
  WHERE business_id = _business_id AND visitor_hash = _visitor_hash AND status = 'running' AND created_at < now() - interval '3 minutes';
 INSERT INTO public.review_generation_jobs(request_id,business_id,visitor_hash,input_hash) VALUES(_request_id,_business_id,_visitor_hash,_input_hash) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $function$;