-- =============================================================================
-- 18 — Fix missing role grants, RLS on loyalty_automation_executions, and
--      missing updated_at triggers across ReviewGeniePro modules.
-- Safe and idempotent on both fresh installs and existing databases.
-- =============================================================================

-- 1. Service-role full access on all 26 app tables that were missing grants
--    (intentionally excludes _vps_migration_history).
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.affiliate_attribution_decisions,
  public.affiliate_commission_rules,
  public.affiliate_lead_history,
  public.affiliate_leads,
  public.affiliate_referral_corrections,
  public.api_error_logs,
  public.api_health_checks,
  public.api_rate_limits,
  public.api_retry_queue,
  public.apple_wallet_devices,
  public.business_automation_playbooks,
  public.business_feature_configs,
  public.business_global_settings,
  public.business_loyalty_retention,
  public.category_workflow_stages,
  public.client_portal_documents,
  public.coupon_notice_log,
  public.feature_packages,
  public.module_categories,
  public.omnichannel_conversations,
  public.omnichannel_messages,
  public.recurring_billing_plans,
  public.universal_project_days,
  public.universal_project_sessions,
  public.wallet_passes,
  public.wallet_sync_queue
TO service_role;

-- 2. Authenticated role grants on RLS-protected tables with ALL policies.
--    Note: api_error_logs, api_health_checks, api_rate_limits, and api_retry_queue
--    are SELECT-only for authenticated; all writes go through server functions (service_role)
--    so managers cannot delete error logs or flip is_idempotent directly via PostgREST.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.affiliate_commission_rules,
  public.business_automation_playbooks,
  public.business_feature_configs,
  public.business_global_settings,
  public.category_workflow_stages,
  public.client_portal_documents,
  public.feature_packages,
  public.module_categories,
  public.omnichannel_conversations,
  public.omnichannel_messages,
  public.recurring_billing_plans,
  public.universal_project_days,
  public.universal_project_sessions
TO authenticated;

-- 3. Authenticated SELECT-only (least privilege) on audit, API tower, and read-only RLS tables.
GRANT SELECT ON TABLE
  public.affiliate_attribution_decisions,
  public.affiliate_lead_history,
  public.affiliate_leads,
  public.affiliate_referral_corrections,
  public.api_error_logs,
  public.api_health_checks,
  public.api_rate_limits,
  public.api_retry_queue,
  public.business_loyalty_retention,
  public.coupon_notice_log
TO authenticated;

-- 3b. Restrict api_rl_read so non-admins cannot read global/provider cost metadata.
DO $$
BEGIN
  IF to_regclass('public.api_rate_limits') IS NOT NULL THEN
    DROP POLICY IF EXISTS "api_rl_read" ON public.api_rate_limits;
    CREATE POLICY "api_rl_read" ON public.api_rate_limits
      FOR SELECT TO authenticated
      USING (
        public.has_role(auth.uid(), 'admin'::public.app_role)
        OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
      );
  END IF;
END $$;

-- 4. Wallet pass internals remain strictly service_role-only (no authenticated/anon).
REVOKE ALL ON TABLE
  public.apple_wallet_devices,
  public.wallet_passes,
  public.wallet_sync_queue
FROM anon, authenticated;

-- 4b. Protect loyalty_counter_terminals signing_secret / display_key from direct PostgREST reads.
DO $$
BEGIN
  IF to_regclass('public.loyalty_counter_terminals') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.loyalty_counter_terminals FROM anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.loyalty_counter_terminals TO service_role;
  END IF;
END $$;

-- 5. Sequence grant missing on attendance_qr_events_id_seq.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_sequences
    WHERE schemaname = 'public' AND sequencename = 'attendance_qr_events_id_seq'
  ) THEN
    GRANT USAGE, SELECT ON SEQUENCE public.attendance_qr_events_id_seq TO service_role;
  END IF;
END $$;

-- 6. Ensure loyalty_automation_executions has RLS + tenant policy + scoped grants.
DO $$
BEGIN
  IF to_regclass('public.loyalty_automation_executions') IS NOT NULL THEN
    ALTER TABLE public.loyalty_automation_executions ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.loyalty_automation_executions FROM anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.loyalty_automation_executions TO service_role;
    GRANT SELECT ON TABLE public.loyalty_automation_executions TO authenticated;

    DROP POLICY IF EXISTS "loyalty_auto_exec_read" ON public.loyalty_automation_executions;
    CREATE POLICY "loyalty_auto_exec_read" ON public.loyalty_automation_executions
      FOR SELECT TO authenticated
      USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role));
  END IF;
END $$;

-- 7. Ensure updated_at triggers exist on newer mutable tables.
DO $$
DECLARE
  tbl text;
  trig text;
BEGIN
  IF to_regprocedure('public.touch_updated_at()') IS NULL THEN
    RETURN;
  END IF;
  FOREACH tbl IN ARRAY ARRAY[
    'module_categories',
    'api_rate_limits',
    'api_retry_queue',
    'loyalty_counter_terminals'
  ] LOOP
    trig := 'trg_' || tbl || '_updated_at';
    IF to_regclass('public.' || tbl) IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'updated_at'
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = to_regclass('public.' || tbl)
          AND tgname = trig
      )
    THEN
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at()',
        trig, tbl
      );
    END IF;
  END LOOP;
END $$;

-- 8. Tighten loyalty_automation_executions (drop legacy broad policy, revoke writes from authenticated)
--    and revoke all direct anon access on private tables from 13/14/15.
DO $$
DECLARE
  tbl text;
BEGIN
  IF to_regclass('public.loyalty_automation_executions') IS NOT NULL THEN
    DROP POLICY IF EXISTS "loyalty_automation_executions_manage" ON public.loyalty_automation_executions;
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.loyalty_automation_executions FROM authenticated;
  END IF;

  FOREACH tbl IN ARRAY ARRAY[
    -- 13-worldwide-business-os.sql (public portal access uses security-definer RPCs only)
    'business_global_settings',
    'omnichannel_conversations',
    'omnichannel_messages',
    'client_portal_documents',
    'recurring_billing_plans',
    'business_automation_playbooks',
    -- 14-universal-customisation-engine.sql
    'business_feature_configs',
    'feature_packages',
    'module_categories',
    'category_workflow_stages',
    'universal_project_days',
    'universal_project_sessions',
    -- 15-api-control-tower.sql
    'api_error_logs',
    'api_rate_limits',
    'api_health_checks',
    'api_retry_queue'
  ] LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
