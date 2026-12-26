-- =============================================================================
-- ReviewGeniePro — Grant service_role SELECT on public summary views
-- Fixes: "permission denied for view customer_points" in Customer Wallet Management
-- and prevents the same error on public.stock_levels when read server-side.
-- Additive, idempotent.
-- =============================================================================

DO $$
BEGIN
  IF to_regclass('public.customer_points') IS NOT NULL THEN
    GRANT SELECT ON public.customer_points TO service_role;
  END IF;
  IF to_regclass('public.stock_levels') IS NOT NULL THEN
    GRANT SELECT ON public.stock_levels TO service_role;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
