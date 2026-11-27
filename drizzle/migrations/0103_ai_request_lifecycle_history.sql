CREATE TABLE public.ai_request_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid,
  feature text NOT NULL CHECK (char_length(feature) BETWEEN 1 AND 40),
  operation text NOT NULL DEFAULT 'generate' CHECK (operation IN ('generate','stream')),
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED','QUEUED','SUBMITTED','PROCESSING','SUCCEEDED','FAILED','TIMED_OUT','UNKNOWN','CANCELLED')),
  provider_id uuid REFERENCES public.ai_providers(id) ON DELETE SET NULL,
  provider text,
  model text,
  provider_request_id text,
  idempotency_key text,
  submitted_at timestamptz,
  status_checked_at timestamptz,
  completed_at timestamptz,
  http_status integer CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  error_code text,
  error_summary text CHECK (error_summary IS NULL OR char_length(error_summary) <= 300),
  response_metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(response_metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.ai_request_history TO service_role;
ALTER TABLE public.ai_request_history ENABLE ROW LEVEL SECURITY;
CREATE INDEX ai_request_history_business_created_idx ON public.ai_request_history (business_id, created_at DESC);
CREATE INDEX ai_request_history_status_created_idx ON public.ai_request_history (status, created_at DESC);
CREATE INDEX ai_request_history_idempotency_idx ON public.ai_request_history (idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.advance_ai_request_history(
  _request_id uuid,
  _status text,
  _provider_id uuid DEFAULT NULL,
  _provider text DEFAULT NULL,
  _model text DEFAULT NULL,
  _provider_request_id text DEFAULT NULL,
  _http_status integer DEFAULT NULL,
  _duration_ms integer DEFAULT NULL,
  _error_code text DEFAULT NULL,
  _error_summary text DEFAULT NULL,
  _response_metadata jsonb DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE changed integer;
BEGIN
  IF _status NOT IN ('CREATED','QUEUED','SUBMITTED','PROCESSING','SUCCEEDED','FAILED','TIMED_OUT','UNKNOWN','CANCELLED') THEN
    RAISE EXCEPTION 'Invalid AI request state';
  END IF;
  IF _http_status IS NOT NULL AND (_http_status < 100 OR _http_status > 599) THEN
    RAISE EXCEPTION 'Invalid HTTP status';
  END IF;
  IF _duration_ms IS NOT NULL AND _duration_ms < 0 THEN
    RAISE EXCEPTION 'Invalid request duration';
  END IF;
  IF _response_metadata IS NOT NULL AND jsonb_typeof(_response_metadata) <> 'object' THEN
    RAISE EXCEPTION 'AI request metadata must be an object';
  END IF;
  UPDATE public.ai_request_history AS h SET
    status = _status,
    provider_id = COALESCE(_provider_id, h.provider_id),
    provider = COALESCE(_provider, h.provider),
    model = COALESCE(_model, h.model),
    provider_request_id = COALESCE(_provider_request_id, h.provider_request_id),
    submitted_at = CASE WHEN _status IN ('SUBMITTED','PROCESSING') THEN COALESCE(h.submitted_at, now()) ELSE h.submitted_at END,
    status_checked_at = CASE WHEN _status IN ('PROCESSING','UNKNOWN') THEN now() ELSE h.status_checked_at END,
    completed_at = CASE WHEN _status IN ('SUCCEEDED','FAILED','TIMED_OUT','CANCELLED') THEN now() ELSE h.completed_at END,
    http_status = COALESCE(_http_status, h.http_status),
    duration_ms = COALESCE(_duration_ms, h.duration_ms),
    error_code = CASE WHEN _error_code IS NULL THEN h.error_code ELSE _error_code END,
    error_summary = CASE WHEN _error_summary IS NULL THEN h.error_summary ELSE left(_error_summary, 300) END,
    response_metadata = COALESCE(_response_metadata, h.response_metadata),
    updated_at = now()
  WHERE h.request_id = _request_id
    AND (
      (h.status = 'CREATED' AND _status IN ('CREATED','QUEUED','SUBMITTED','FAILED','TIMED_OUT','UNKNOWN','CANCELLED')) OR
      (h.status = 'QUEUED' AND _status IN ('QUEUED','SUBMITTED','FAILED','TIMED_OUT','UNKNOWN','CANCELLED')) OR
      (h.status = 'SUBMITTED' AND _status IN ('SUBMITTED','PROCESSING','SUCCEEDED','FAILED','TIMED_OUT','UNKNOWN','CANCELLED')) OR
      (h.status = 'PROCESSING' AND _status IN ('PROCESSING','SUCCEEDED','FAILED','TIMED_OUT','UNKNOWN','CANCELLED')) OR
      (h.status = 'UNKNOWN' AND _status IN ('UNKNOWN','SUCCEEDED','FAILED','TIMED_OUT','CANCELLED'))
    );
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.advance_ai_request_history(uuid,text,uuid,text,text,text,integer,integer,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.advance_ai_request_history(uuid,text,uuid,text,text,text,integer,integer,text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.purge_expired_ai_logs()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ids bigint[]; retention integer; n integer; history_n integer;
BEGIN
  SELECT COALESCE(log_retention_days, 90) INTO retention FROM public.ai_platform_settings WHERE id = 1;
  retention := GREATEST(COALESCE(retention, 90), 7);
  SELECT array_agg(id) INTO ids FROM (
    SELECT id FROM public.ai_call_logs
    WHERE created_at < now() - make_interval(days => retention)
      AND created_at < date_trunc('month', now())
    LIMIT 20000
  ) s;
  n := public.ai_logs_rollup_and_delete(COALESCE(ids, '{}'));
  WITH expired AS (
    SELECT id FROM public.ai_request_history
    WHERE created_at < now() - make_interval(days => retention)
      AND created_at < date_trunc('month', now())
    LIMIT 20000
  )
  DELETE FROM public.ai_request_history h USING expired e WHERE h.id = e.id;
  GET DIAGNOSTICS history_n = ROW_COUNT;
  IF n + history_n > 0 THEN
    INSERT INTO public.ai_log_cleanup_runs (actor_id, mode, filters, reason, deleted_count)
    VALUES (NULL, 'retention', jsonb_build_object('days', retention), 'Automatic retention', n + history_n);
  END IF;
  RETURN n + history_n;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.purge_expired_ai_logs() FROM PUBLIC, anon, authenticated;