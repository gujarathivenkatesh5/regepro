ALTER TABLE public.ai_model_key_tests
  ADD COLUMN IF NOT EXISTS recent_latencies integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS recent_ttfts integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS recent_outcomes boolean[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS last_ttft_ms integer,
  ADD COLUMN IF NOT EXISTS success_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consecutive_failures integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_success_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_failure_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_failure_kind text,
  ADD COLUMN IF NOT EXISTS excluded_until timestamptz;

-- Backfill: existing verified rows count as one success with their last measured time.
UPDATE public.ai_model_key_tests
   SET recent_latencies = CASE WHEN last_latency_ms IS NOT NULL THEN ARRAY[last_latency_ms] ELSE '{}' END,
       recent_outcomes = ARRAY[true], success_count = 1, last_success_at = coalesce(speed_checked_at, tested_at)
 WHERE test_status = 'ok' AND cardinality(recent_outcomes) = 0;

ALTER TABLE public.ai_platform_settings DROP CONSTRAINT IF EXISTS ai_platform_settings_model_selection_check;
ALTER TABLE public.ai_platform_settings ADD CONSTRAINT ai_platform_settings_model_selection_check CHECK (model_selection = ANY (ARRAY['manual','fastest','balanced']));
ALTER TABLE public.ai_platform_settings ADD COLUMN IF NOT EXISTS min_success_rate integer NOT NULL DEFAULT 80;
ALTER TABLE public.ai_platform_settings ADD CONSTRAINT ai_platform_settings_min_success_rate_check CHECK (min_success_rate BETWEEN 0 AND 100);

-- Atomic rolling-window update for one key+model attempt (tests, speed checks and real requests).
-- Exclusion rule: rate limit -> 2 min pause; 3+ consecutive failures -> 10 min x (failures-2), max 60 min; success clears it.
CREATE OR REPLACE FUNCTION public.record_ai_model_outcome(_key uuid, _model uuid, _ok boolean, _ms integer, _ttft integer, _kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.ai_model_key_tests; fails integer; pause timestamptz;
BEGIN
  SELECT * INTO r FROM public.ai_model_key_tests WHERE key_id = _key AND model_id = _model FOR UPDATE;
  IF r.key_id IS NULL THEN RETURN; END IF;
  IF _ok THEN
    UPDATE public.ai_model_key_tests SET
      recent_latencies = CASE WHEN _ms IS NULL THEN recent_latencies ELSE (recent_latencies || greatest(_ms,0))[greatest(1, cardinality(recent_latencies) - 8):] END,
      recent_ttfts = CASE WHEN _ttft IS NULL THEN recent_ttfts ELSE (recent_ttfts || greatest(_ttft,0))[greatest(1, cardinality(recent_ttfts) - 8):] END,
      last_ttft_ms = coalesce(_ttft, last_ttft_ms),
      recent_outcomes = (recent_outcomes || true)[greatest(1, cardinality(recent_outcomes) - 18):],
      success_count = success_count + 1, consecutive_failures = 0, last_success_at = now(), excluded_until = NULL
    WHERE key_id = _key AND model_id = _model;
  ELSE
    fails := r.consecutive_failures + 1;
    pause := CASE WHEN _kind = 'rate' THEN now() + interval '2 minutes'
                  WHEN fails >= 3 THEN now() + least(60, 10 * (fails - 2)) * interval '1 minute'
                  ELSE r.excluded_until END;
    UPDATE public.ai_model_key_tests SET
      recent_outcomes = (recent_outcomes || false)[greatest(1, cardinality(recent_outcomes) - 18):],
      failure_count = failure_count + 1, consecutive_failures = fails, last_failure_at = now(),
      last_failure_kind = left(coalesce(_kind, 'other'), 40), excluded_until = pause
    WHERE key_id = _key AND model_id = _model;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.record_ai_model_outcome(uuid, uuid, boolean, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ai_model_outcome(uuid, uuid, boolean, integer, integer, text) TO service_role;