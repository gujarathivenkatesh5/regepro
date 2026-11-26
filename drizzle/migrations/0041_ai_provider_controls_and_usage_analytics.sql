ALTER TABLE public.business_ai_access
  ADD COLUMN IF NOT EXISTS preferred_mode text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'business_ai_access_preferred_mode_check'
      AND conrelid = 'public.business_ai_access'::regclass
  ) THEN
    ALTER TABLE public.business_ai_access
      ADD CONSTRAINT business_ai_access_preferred_mode_check
      CHECK (preferred_mode IS NULL OR preferred_mode IN ('platform', 'byok', 'hybrid'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ai_call_logs_provider_time_idx
  ON public.ai_call_logs (provider, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_call_logs_model_time_idx
  ON public.ai_call_logs (model, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_call_logs_feature_time_idx
  ON public.ai_call_logs (feature, created_at DESC);

CREATE OR REPLACE FUNCTION public.ai_usage_summary(
  _from_date date,
  _to_date date,
  _provider text DEFAULT NULL,
  _model text DEFAULT NULL,
  _business_id text DEFAULT NULL,
  _feature text DEFAULT NULL,
  _ok boolean DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
WITH filtered AS (
  SELECT created_at, business_id, provider, model, feature, key_id, ok,
         est_cost, input_tokens, output_tokens, error_kind, is_test,
         source, fallback, fallback_reason, ms, error
  FROM public.ai_call_logs
  WHERE created_at >= (_from_date::timestamp AT TIME ZONE 'UTC')
    AND created_at < ((_to_date + 1)::timestamp AT TIME ZONE 'UTC')
    AND NOT is_test
    AND (_provider IS NULL OR provider = _provider)
    AND (_model IS NULL OR position(lower(_model) in lower(coalesce(model, ''))) > 0)
    AND (_business_id IS NULL OR business_id = _business_id)
    AND (_feature IS NULL OR feature = _feature)
    AND (_ok IS NULL OR ok = _ok)
),
stats AS (
  SELECT count(*)::bigint AS total,
         count(*) FILTER (WHERE ok)::bigint AS ok,
         coalesce(sum(coalesce(input_tokens, 0) + coalesce(output_tokens, 0)), 0)::bigint AS tokens,
         coalesce(round(sum(coalesce(est_cost, 0))::numeric, 4), 0)::numeric AS cost,
         count(*) FILTER (WHERE coalesce(source, CASE
           WHEN provider = 'Built-in AI' THEN 'builtin'
           WHEN key_id IS NOT NULL AND NOT fallback AND business_id IS NOT NULL THEN 'byok'
           ELSE 'platform' END) = 'byok')::bigint AS own_key,
         count(*) FILTER (WHERE coalesce(source, CASE
           WHEN provider = 'Built-in AI' THEN 'builtin'
           WHEN key_id IS NOT NULL AND NOT fallback AND business_id IS NOT NULL THEN 'byok'
           ELSE 'platform' END) = 'platform')::bigint AS platform,
         count(*) FILTER (WHERE coalesce(source, CASE
           WHEN provider = 'Built-in AI' THEN 'builtin'
           WHEN key_id IS NOT NULL AND NOT fallback AND business_id IS NOT NULL THEN 'byok'
           ELSE 'platform' END) = 'builtin')::bigint AS builtin,
         count(*) FILTER (WHERE fallback)::bigint AS fallback_used,
         count(*) FILTER (WHERE error_kind = 'rate')::bigint AS rate_limit_events,
         round(avg(ms))::integer AS avg_response_ms
  FROM filtered
), daily_rows AS (
  SELECT day::date AS day,
         count(f.created_at)::bigint AS calls,
         count(*) FILTER (WHERE f.created_at IS NOT NULL AND NOT f.ok)::bigint AS failed
  FROM generate_series(_from_date::timestamp, _to_date::timestamp, interval '1 day') AS days(day)
  LEFT JOIN filtered f ON (f.created_at AT TIME ZONE 'UTC')::date = day::date
  GROUP BY day::date
), monthly_groups AS (
  SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
         count(*)::bigint AS calls,
         count(*) FILTER (WHERE NOT ok)::bigint AS failed
  FROM filtered
  GROUP BY date_trunc('month', created_at AT TIME ZONE 'UTC')
), provider_groups AS (
  SELECT coalesce(provider, '—') AS key, count(*)::bigint AS calls,
         count(*) FILTER (WHERE NOT ok)::bigint AS failed,
         coalesce(sum(coalesce(input_tokens, 0) + coalesce(output_tokens, 0)), 0)::bigint AS tokens,
         coalesce(round(sum(coalesce(est_cost, 0))::numeric, 4), 0)::numeric AS cost
  FROM filtered GROUP BY coalesce(provider, '—')
), model_groups AS (
  SELECT coalesce(nullif(model, ''), '—') AS key, count(*)::bigint AS calls,
         count(*) FILTER (WHERE NOT ok)::bigint AS failed,
         coalesce(sum(coalesce(input_tokens, 0) + coalesce(output_tokens, 0)), 0)::bigint AS tokens,
         coalesce(round(sum(coalesce(est_cost, 0))::numeric, 4), 0)::numeric AS cost
  FROM filtered GROUP BY coalesce(nullif(model, ''), '—')
), feature_groups AS (
  SELECT coalesce(nullif(feature, ''), '—') AS key, count(*)::bigint AS calls,
         count(*) FILTER (WHERE NOT ok)::bigint AS failed,
         coalesce(sum(coalesce(input_tokens, 0) + coalesce(output_tokens, 0)), 0)::bigint AS tokens,
         coalesce(round(sum(coalesce(est_cost, 0))::numeric, 4), 0)::numeric AS cost
  FROM filtered GROUP BY coalesce(nullif(feature, ''), '—')
), business_groups AS (
  SELECT coalesce(business_id, 'platform') AS key, count(*)::bigint AS calls,
         count(*) FILTER (WHERE NOT ok)::bigint AS failed,
         coalesce(sum(coalesce(input_tokens, 0) + coalesce(output_tokens, 0)), 0)::bigint AS tokens,
         coalesce(round(sum(coalesce(est_cost, 0))::numeric, 4), 0)::numeric AS cost
  FROM filtered GROUP BY coalesce(business_id, 'platform')
), key_groups AS (
  SELECT coalesce(key_id::text, 'built-in') AS key, count(*)::bigint AS calls,
         count(*) FILTER (WHERE NOT ok)::bigint AS failed,
         coalesce(sum(coalesce(input_tokens, 0) + coalesce(output_tokens, 0)), 0)::bigint AS tokens,
         coalesce(round(sum(coalesce(est_cost, 0))::numeric, 4), 0)::numeric AS cost
  FROM filtered GROUP BY coalesce(key_id::text, 'built-in')
), reason_groups AS (
  SELECT fallback_reason AS key, count(*)::bigint AS calls,
         count(*) FILTER (WHERE NOT ok)::bigint AS failed,
         coalesce(sum(coalesce(input_tokens, 0) + coalesce(output_tokens, 0)), 0)::bigint AS tokens,
         coalesce(round(sum(coalesce(est_cost, 0))::numeric, 4), 0)::numeric AS cost
  FROM filtered WHERE fallback AND fallback_reason IS NOT NULL GROUP BY fallback_reason
), errors AS (
  SELECT created_at, coalesce(provider, '—') AS provider,
         coalesce(model, '—') AS model, coalesce(feature, '—') AS feature,
         coalesce(nullif(error_kind, ''), 'other') AS error_kind
  FROM filtered WHERE NOT ok ORDER BY created_at DESC LIMIT 20
)
SELECT jsonb_build_object(
  'total', s.total,
  'ok', s.ok,
  'failed', s.total - s.ok,
  'successRate', CASE WHEN s.total = 0 THEN NULL ELSE round((s.ok * 100.0 / s.total))::integer END,
  'tokens', s.tokens,
  'cost', s.cost,
  'ownKey', s.own_key,
  'platform', s.platform,
  'builtin', s.builtin,
  'fallbackUsed', s.fallback_used,
  'fallbackRate', CASE WHEN s.total = 0 THEN NULL ELSE round((s.fallback_used * 100.0 / s.total))::integer END,
  'rateLimitEvents', s.rate_limit_events,
  'avgResponseMs', s.avg_response_ms,
  'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', d.day, 'calls', d.calls, 'failed', d.failed) ORDER BY d.day) FROM daily_rows d), '[]'::jsonb),
  'monthly', coalesce((SELECT jsonb_agg(jsonb_build_object('month', m.month, 'calls', m.calls, 'failed', m.failed) ORDER BY m.month) FROM monthly_groups m), '[]'::jsonb),
  'byProvider', coalesce((SELECT jsonb_agg(jsonb_build_object('key', g.key, 'calls', g.calls, 'failed', g.failed, 'tokens', g.tokens, 'cost', g.cost, 'successRate', CASE WHEN g.calls = 0 THEN NULL ELSE round(((g.calls - g.failed) * 100.0 / g.calls))::integer END) ORDER BY g.calls DESC) FROM provider_groups g), '[]'::jsonb),
  'byModel', coalesce((SELECT jsonb_agg(jsonb_build_object('key', g.key, 'calls', g.calls, 'failed', g.failed, 'tokens', g.tokens, 'cost', g.cost, 'successRate', CASE WHEN g.calls = 0 THEN NULL ELSE round(((g.calls - g.failed) * 100.0 / g.calls))::integer END) ORDER BY g.calls DESC) FROM model_groups g), '[]'::jsonb),
  'byFeature', coalesce((SELECT jsonb_agg(jsonb_build_object('key', g.key, 'calls', g.calls, 'failed', g.failed, 'tokens', g.tokens, 'cost', g.cost, 'successRate', CASE WHEN g.calls = 0 THEN NULL ELSE round(((g.calls - g.failed) * 100.0 / g.calls))::integer END) ORDER BY g.calls DESC) FROM feature_groups g), '[]'::jsonb),
  'byBusiness', coalesce((SELECT jsonb_agg(jsonb_build_object('key', g.key, 'calls', g.calls, 'failed', g.failed, 'tokens', g.tokens, 'cost', g.cost, 'successRate', CASE WHEN g.calls = 0 THEN NULL ELSE round(((g.calls - g.failed) * 100.0 / g.calls))::integer END) ORDER BY g.calls DESC) FROM business_groups g), '[]'::jsonb),
  'byKey', coalesce((SELECT jsonb_agg(jsonb_build_object('key', g.key, 'calls', g.calls, 'failed', g.failed, 'tokens', g.tokens, 'cost', g.cost, 'successRate', CASE WHEN g.calls = 0 THEN NULL ELSE round(((g.calls - g.failed) * 100.0 / g.calls))::integer END) ORDER BY g.calls DESC) FROM key_groups g), '[]'::jsonb),
  'byReason', coalesce((SELECT jsonb_agg(jsonb_build_object('key', g.key, 'calls', g.calls, 'failed', g.failed, 'tokens', g.tokens, 'cost', g.cost, 'successRate', CASE WHEN g.calls = 0 THEN NULL ELSE round(((g.calls - g.failed) * 100.0 / g.calls))::integer END) ORDER BY g.calls DESC) FROM reason_groups g), '[]'::jsonb),
  'recentErrors', coalesce((SELECT jsonb_agg(jsonb_build_object('created_at', e.created_at, 'provider', e.provider, 'model', e.model, 'feature', e.feature, 'error_kind', e.error_kind) ORDER BY e.created_at DESC) FROM errors e), '[]'::jsonb)
)
FROM stats s;
$$;

REVOKE ALL ON FUNCTION public.ai_usage_summary(date, date, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_usage_summary(date, date, text, text, text, text, boolean) TO service_role;