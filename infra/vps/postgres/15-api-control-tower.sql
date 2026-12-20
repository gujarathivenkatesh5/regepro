-- =============================================================================
-- ReviewGeniePro — API Management Control Tower Extensions
-- Reuses existing integration_credentials, integration_credential_events,
-- business_api_keys, webhook_endpoints, and webhook_deliveries (zero duplicates).
-- Adds: api_error_logs, api_rate_limits, api_retry_queue, api_health_checks.
-- Strict RLS: platform rows admin-only; business rows via can_manage_business().
-- =============================================================================

-- 1. Categorized API Error Monitoring Log (secrets redacted before insert)
CREATE TABLE IF NOT EXISTS public.api_error_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  credential_id uuid REFERENCES public.integration_credentials(id) ON DELETE SET NULL,
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  scope text NOT NULL DEFAULT 'business' CHECK (scope IN ('platform','agency','business')),
  provider text NOT NULL,
  integration_name text NOT NULL DEFAULT '',
  error_category text NOT NULL CHECK (error_category IN (
    'auth','invalid_credentials','oauth_failure','token_refresh_failure',
    'permission_scope','invalid_endpoint','rate_limit','quota_exceeded',
    'network_failure','timeout','invalid_payload','invalid_response',
    'provider_unavailable','webhook_failure','config_db_error'
  )),
  http_status integer,
  error_message text NOT NULL CHECK (char_length(error_message) <= 2000),
  recommended_action text NOT NULL DEFAULT '',
  last_success_at timestamptz,
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  resolution_status text NOT NULL DEFAULT 'open' CHECK (resolution_status IN ('open','acknowledged','resolved','ignored')),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_err_biz_created ON public.api_error_logs (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_err_status ON public.api_error_logs (resolution_status, error_category, created_at DESC);
ALTER TABLE public.api_error_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "api_err_access" ON public.api_error_logs;
CREATE POLICY "api_err_access" ON public.api_error_logs
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
  );

-- 2. API Rate Limits, Quotas, Timeout/Retry Policies & Configurable Pricing
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('global','provider','business')),
  provider text NOT NULL DEFAULT '*',
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  daily_limit integer CHECK (daily_limit IS NULL OR daily_limit >= 0),
  monthly_limit integer CHECK (monthly_limit IS NULL OR monthly_limit >= 0),
  warning_threshold_pct integer NOT NULL DEFAULT 80 CHECK (warning_threshold_pct BETWEEN 1 AND 100),
  timeout_ms integer NOT NULL DEFAULT 15000 CHECK (timeout_ms BETWEEN 1000 AND 120000),
  max_retries integer NOT NULL DEFAULT 2 CHECK (max_retries BETWEEN 0 AND 10),
  auto_disable_on_failure boolean NOT NULL DEFAULT false,
  cost_per_1k_usd numeric(12,6) CHECK (cost_per_1k_usd IS NULL OR cost_per_1k_usd >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_rl_scope ON public.api_rate_limits (scope, provider, business_id);
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "api_rl_read" ON public.api_rate_limits;
CREATE POLICY "api_rl_read" ON public.api_rate_limits
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR scope IN ('global','provider')
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
  );
DROP POLICY IF EXISTS "api_rl_admin_write" ON public.api_rate_limits;
CREATE POLICY "api_rl_admin_write" ON public.api_rate_limits
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- 3. Historical Real API Health Checks
CREATE TABLE IF NOT EXISTS public.api_health_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  credential_id uuid REFERENCES public.integration_credentials(id) ON DELETE CASCADE,
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  provider text NOT NULL,
  ok boolean NOT NULL,
  tested boolean NOT NULL DEFAULT true,
  http_status integer,
  latency_ms integer,
  result_label text NOT NULL,
  message text NOT NULL DEFAULT '',
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_hc_cred ON public.api_health_checks (credential_id, checked_at DESC);
ALTER TABLE public.api_health_checks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "api_hc_access" ON public.api_health_checks;
CREATE POLICY "api_hc_access" ON public.api_health_checks
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
  );

-- 4. Idempotent API Retry & Dead-Letter Queue
CREATE TABLE IF NOT EXISTS public.api_retry_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  provider text NOT NULL,
  operation text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  is_idempotent boolean NOT NULL DEFAULT true,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','retrying','succeeded','dead_letter','cancelled')),
  last_error text NOT NULL DEFAULT '',
  next_retry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_rq_biz ON public.api_retry_queue (business_id, status, created_at DESC);
ALTER TABLE public.api_retry_queue ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "api_rq_access" ON public.api_retry_queue;
CREATE POLICY "api_rq_access" ON public.api_retry_queue
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
  );

NOTIFY pgrst, 'reload schema';
