-- =============================================================================
-- ReviewGeniePro — Grant service_role EXECUTE on trigger & wallet/loyalty helpers
-- Fixes: "permission denied for function loyalty_new_ref_code" (and prevents
-- similar errors from loyalty_cards_frozen_scope_guard, touch_updated_at,
-- customers_set_code, wallet_card_changed, etc. during server-side writes).
-- Strictly grants to service_role only (never anon or authenticated).
-- Additive, idempotent.
-- =============================================================================

DO $$
DECLARE
  fn_sig text;
  fn_sigs text[] := ARRAY[
    'public.loyalty_new_ref_code()',
    'public.loyalty_cards_ref_default()',
    'public.loyalty_cards_frozen_scope_guard()',
    'public.wallet_card_changed()',
    'public.visit_pack_wallet_enqueue()',
    'public.customer_voucher_wallet_enqueue()',
    'public.customers_set_code()',
    'public.customers_loyalty_delete_policy()',
    'public.customer_orders_guard()',
    'public.touch_updated_at()',
    'public.crm_record_guard()',
    'public.log_admin_access_write()',
    'public.register_entity_id()',
    'public.leads_stage_dates()',
    'public.new_smart_code()',
    'public.promotion_offer_validation()',
    'public.qr_template_problems(jsonb, boolean)',
    'public.staff_members_guard()',
    'public.validate_business_role()',
    'public.validate_business_timezone()'
  ];
BEGIN
  FOREACH fn_sig IN ARRAY fn_sigs LOOP
    IF to_regprocedure(fn_sig) IS NOT NULL THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn_sig);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
