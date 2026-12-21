-- =============================================================================
-- ReviewGeniePro — Web Push Subscriptions & Proximity/Automation Indexes
-- Additive, idempotent SQL migration. Safe to re-run.
-- =============================================================================

-- 1. Browser Web Push subscriptions (inserts/updates go through validated server functions)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid NULL REFERENCES public.customers(id) ON DELETE SET NULL,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_biz_active
  ON public.push_subscriptions (business_id, active);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_customer
  ON public.push_subscriptions (customer_id)
  WHERE customer_id IS NOT NULL;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS push_subscriptions_manage ON public.push_subscriptions;
CREATE POLICY push_subscriptions_manage ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (
    public.can_manage_business(business_id)
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  )
  WITH CHECK (
    public.can_manage_business(business_id)
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );
REVOKE ALL ON public.push_subscriptions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated, service_role;

-- 2. Ensure geofence_events deduplication & rate-limit lookup index exists
--    (Schema 04 uses occurred_at; also handles created_at safely if present.)
DO $$
BEGIN
  IF to_regclass('public.geofence_events') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'geofence_events' AND column_name = 'created_at'
    ) THEN
      CREATE INDEX IF NOT EXISTS idx_geofence_events_dedup_created
        ON public.geofence_events (business_id, branch_id, customer_id, created_at DESC);
    END IF;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'geofence_events' AND column_name = 'occurred_at'
    ) THEN
      CREATE INDEX IF NOT EXISTS idx_geofence_events_dedup_occurred
        ON public.geofence_events (business_id, branch_id, customer_id, occurred_at DESC);
    END IF;
  END IF;
END $$;

-- 3. Ensure loyalty_automation_executions exists safely with rule/customer lookup index
CREATE TABLE IF NOT EXISTS public.loyalty_automation_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  rule_id uuid NOT NULL REFERENCES public.loyalty_automation_rules(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('executed', 'skipped_consent', 'skipped_cap', 'failed')),
  detail text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL,
  executed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, idempotency_key)
);

ALTER TABLE public.loyalty_automation_executions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.loyalty_automation_executions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.loyalty_automation_executions TO service_role;
GRANT SELECT ON TABLE public.loyalty_automation_executions TO authenticated;
DROP POLICY IF EXISTS "loyalty_auto_exec_read" ON public.loyalty_automation_executions;
CREATE POLICY "loyalty_auto_exec_read" ON public.loyalty_automation_executions
  FOR SELECT TO authenticated
  USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role));

DO $$
BEGIN
  IF to_regclass('public.loyalty_automation_executions') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'loyalty_automation_executions' AND column_name = 'created_at'
    ) THEN
      CREATE INDEX IF NOT EXISTS idx_loyalty_auto_exec_rule_cust_created
        ON public.loyalty_automation_executions (rule_id, customer_id, created_at DESC);
    END IF;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'loyalty_automation_executions' AND column_name = 'executed_at'
    ) THEN
      CREATE INDEX IF NOT EXISTS idx_loyalty_auto_exec_rule_cust_executed
        ON public.loyalty_automation_executions (rule_id, customer_id, executed_at DESC);
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
