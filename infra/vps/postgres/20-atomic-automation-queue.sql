-- Additive, backward-compatible atomic claiming for public.automation_queue.
-- Prevents duplicate webhook deliveries or duplicate AI reply drafts when worker runs overlap.
-- Keeps all existing rows and statuses intact.

BEGIN;

ALTER TABLE public.automation_queue
  ADD COLUMN IF NOT EXISTS locked_at timestamptz;

ALTER TABLE public.automation_queue
  DROP CONSTRAINT IF EXISTS automation_queue_status_check;

ALTER TABLE public.automation_queue
  ADD CONSTRAINT automation_queue_status_check
  CHECK (status = ANY (ARRAY['pending'::text, 'processing'::text, 'done'::text, 'failed'::text]));

CREATE OR REPLACE FUNCTION public.claim_automation_queue_batch(
  _limit integer DEFAULT 50,
  _stale_minutes integer DEFAULT 15
)
RETURNS SETOF public.automation_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 50), 1), 200);
  v_stale interval := make_interval(mins => LEAST(GREATEST(COALESCE(_stale_minutes, 15), 1), 120));
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT q.id
    FROM public.automation_queue q
    WHERE q.kind IN ('webhook', 'ai_reply')
      AND (
        (q.status = 'pending' AND q.run_at <= now())
        OR (q.status = 'processing' AND q.locked_at IS NOT NULL AND q.locked_at < now() - v_stale)
      )
    ORDER BY q.run_at ASC, q.created_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.automation_queue q
  SET status = 'processing',
      locked_at = now(),
      attempts = q.attempts + 1
  FROM picked
  WHERE q.id = picked.id
  RETURNING q.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_automation_queue_batch(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_automation_queue_batch(integer, integer) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
