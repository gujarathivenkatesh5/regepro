-- =============================================================================
-- ReviewGeniePro — Add geofence_events & loyalty_automation_executions
-- to log_retention_settings and master_clear_logs()
-- Additive, idempotent. Preserves every existing log key branch.
-- =============================================================================

INSERT INTO public.log_retention_settings (log_key, label, module_group, description, retention_days, auto_clear_enabled)
VALUES
  ('geofence_events', 'Geofence Evaluation Log', 'Loyalty & Wallets', 'Manual & foreground proximity gate evaluations.', 60, true),
  ('loyalty_automation_executions', 'Loyalty Automation Execution Log', 'Loyalty & Wallets', 'Birthday, win-back & reminder run logs.', 90, true)
ON CONFLICT (log_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.master_clear_logs(
  _log_key text,
  _mode text DEFAULT 'all',
  _older_than_days integer DEFAULT NULL,
  _reason text DEFAULT 'Cleared by Master Admin'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_system boolean := (coalesce(auth.role(), '') = 'service_role' OR (auth.uid() IS NULL AND session_user = 'postgres'));
  v_is_admin boolean := (auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'));
  v_cutoff timestamptz;
  v_deleted integer := 0;
  v_protected integer := 0;
  v_ids bigint[];
  v_month_start timestamptz := date_trunc('month', now());
  v_ai_days integer;
BEGIN
  IF NOT (v_is_system OR v_is_admin) THEN
    RAISE EXCEPTION 'Only Master Admin can clear platform logs.';
  END IF;
  IF _mode NOT IN ('all', 'older_than', 'auto') THEN
    RAISE EXCEPTION 'Invalid clear mode: %', _mode;
  END IF;
  IF _mode IN ('older_than', 'auto') THEN
    IF _older_than_days IS NULL OR _older_than_days < 1 THEN
      RAISE EXCEPTION 'Retention days must be at least 1.';
    END IF;
    v_cutoff := now() - make_interval(days => _older_than_days);
  END IF;

  IF _log_key = 'ai_call_logs' THEN
    SELECT array_agg(id) filter (where not (ok and not coalesce(is_test, false) and created_at >= v_month_start)),
           count(*) filter (where ok and not coalesce(is_test, false) and created_at >= v_month_start)
      INTO v_ids, v_protected
      FROM public.ai_call_logs
     WHERE (v_cutoff IS NULL OR created_at < v_cutoff);
    v_deleted := public.ai_logs_rollup_and_delete(coalesce(v_ids, '{}'));
    IF v_cutoff IS NULL THEN
      DELETE FROM public.ai_request_history WHERE created_at < v_month_start;
    ELSE
      DELETE FROM public.ai_request_history WHERE created_at < least(v_cutoff, v_month_start);
    END IF;
  ELSIF _log_key = 'bulk_qr_events' THEN
    PERFORM set_config('app.master_log_clear', 'on', true);
    IF v_cutoff IS NULL THEN
      DELETE FROM public.bulk_qr_events;
    ELSE
      DELETE FROM public.bulk_qr_events WHERE created_at < v_cutoff;
    END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'audit_logs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.audit_logs; ELSE DELETE FROM public.audit_logs WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'login_attempts' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.login_attempts; ELSE DELETE FROM public.login_attempts WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'ai_requests' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.ai_requests; ELSE DELETE FROM public.ai_requests WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'bulk_qr_attempts' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.bulk_qr_attempts; ELSE DELETE FROM public.bulk_qr_attempts WHERE at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'admin_notifications' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.admin_notifications; ELSE DELETE FROM public.admin_notifications WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'smart_scan_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.smart_scan_events; ELSE DELETE FROM public.smart_scan_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'smart_code_history' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.smart_code_history; ELSE DELETE FROM public.smart_code_history WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'nfc_encoding_logs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.nfc_encoding_logs; ELSE DELETE FROM public.nfc_encoding_logs WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'fraud_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.fraud_events; ELSE DELETE FROM public.fraud_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'growth_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.growth_events; ELSE DELETE FROM public.growth_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'brand_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.brand_events; ELSE DELETE FROM public.brand_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'promotion_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.promotion_events; ELSE DELETE FROM public.promotion_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'offer_share_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.offer_share_events; ELSE DELETE FROM public.offer_share_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'coupon_attempts' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.coupon_attempts; ELSE DELETE FROM public.coupon_attempts WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'coupon_notice_log' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.coupon_notice_log; ELSE DELETE FROM public.coupon_notice_log WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'affiliate_link_clicks' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.affiliate_link_clicks; ELSE DELETE FROM public.affiliate_link_clicks WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'referral_link_clicks' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.referral_link_clicks; ELSE DELETE FROM public.referral_link_clicks WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'ad_event_deliveries' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.ad_event_deliveries; ELSE DELETE FROM public.ad_event_deliveries WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'ad_conversion_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.ad_conversion_events; ELSE DELETE FROM public.ad_conversion_events WHERE occurred_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'wallet_integration_log' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.wallet_integration_log; ELSE DELETE FROM public.wallet_integration_log WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'loyalty_notification_log' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.loyalty_notification_log; ELSE DELETE FROM public.loyalty_notification_log WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'loyalty_counter_scans' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.loyalty_counter_scans; ELSE DELETE FROM public.loyalty_counter_scans WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'loyalty_share_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.loyalty_share_events; ELSE DELETE FROM public.loyalty_share_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'geofence_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.geofence_events; ELSE DELETE FROM public.geofence_events WHERE occurred_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'loyalty_automation_executions' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.loyalty_automation_executions; ELSE DELETE FROM public.loyalty_automation_executions WHERE executed_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'review_response_history' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.review_response_history; ELSE DELETE FROM public.review_response_history WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'email_logs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.email_logs; ELSE DELETE FROM public.email_logs WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'api_error_logs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.api_error_logs; ELSE DELETE FROM public.api_error_logs WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'api_health_checks' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.api_health_checks; ELSE DELETE FROM public.api_health_checks WHERE checked_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'webhook_deliveries' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.webhook_deliveries; ELSE DELETE FROM public.webhook_deliveries WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'background_job_runs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.background_job_runs; ELSE DELETE FROM public.background_job_runs WHERE started_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'url_redirect_hits' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.url_redirect_hits; ELSE DELETE FROM public.url_redirect_hits WHERE day < v_cutoff::date; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'icon_generation_log' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.icon_generation_log; ELSE DELETE FROM public.icon_generation_log WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'auth_otp_challenges' THEN
    IF v_cutoff IS NULL THEN
      DELETE FROM public.auth_otp_challenges WHERE expires_at < now() OR consumed_at IS NOT NULL;
    ELSE
      DELETE FROM public.auth_otp_challenges WHERE (expires_at < now() OR consumed_at IS NOT NULL) AND created_at < v_cutoff;
    END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSE
    RAISE EXCEPTION 'Unknown or protected log key: %', _log_key;
  END IF;

  INSERT INTO public.log_cleanup_runs (actor_id, log_key, mode, older_than_days, deleted_count, protected_count, reason)
  VALUES (auth.uid(), _log_key, _mode, _older_than_days, v_deleted, coalesce(v_protected, 0), left(trim(coalesce(_reason, '')), 300));

  IF _log_key = 'ai_call_logs' AND _older_than_days IS NOT NULL THEN
    SELECT log_retention_days INTO v_ai_days FROM public.ai_platform_settings WHERE id = 1;
    IF v_ai_days IS NOT NULL AND _mode = 'auto' THEN
      NULL;
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'log_key', _log_key, 'deleted', v_deleted, 'protected', coalesce(v_protected, 0));
END $function$;

REVOKE ALL ON FUNCTION public.master_clear_logs(text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_clear_logs(text, text, integer, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
