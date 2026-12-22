-- =============================================================================
-- 22 — Backfill newly added per-business tables for existing / old businesses.
-- Safe, additive, and 100% idempotent (ON CONFLICT DO NOTHING).
-- Run automatically by infra/vps/scripts/migrate-db.sh on every deploy.
-- =============================================================================

DO $$
BEGIN
  -- 1. business_capabilities from industry_capability_defaults
  IF to_regclass('public.businesses') IS NOT NULL
     AND to_regclass('public.business_capabilities') IS NOT NULL
     AND to_regclass('public.industry_capability_defaults') IS NOT NULL THEN
    INSERT INTO public.business_capabilities (business_id, capability_key, enabled)
    SELECT b.id, d.capability_key, d.enabled_by_default
    FROM public.businesses b
    JOIN public.industry_capability_defaults d
      ON d.business_type = b.business_type
    ON CONFLICT (business_id, capability_key) DO NOTHING;
  END IF;

  -- 2. business_global_settings (one default row per business)
  IF to_regclass('public.businesses') IS NOT NULL
     AND to_regclass('public.business_global_settings') IS NOT NULL THEN
    INSERT INTO public.business_global_settings (business_id)
    SELECT b.id
    FROM public.businesses b
    ON CONFLICT (business_id) DO NOTHING;
  END IF;

  -- 3. business_growth_profiles (one default row per business)
  IF to_regclass('public.businesses') IS NOT NULL
     AND to_regclass('public.business_growth_profiles') IS NOT NULL THEN
    INSERT INTO public.business_growth_profiles (business_id)
    SELECT b.id
    FROM public.businesses b
    ON CONFLICT (business_id) DO NOTHING;
  END IF;

  -- 4. business_feature_configs (if single-row per business)
  IF to_regclass('public.businesses') IS NOT NULL
     AND to_regclass('public.business_feature_configs') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'business_feature_configs'
         AND column_name = 'business_id'
     ) THEN
    BEGIN
      INSERT INTO public.business_feature_configs (business_id)
      SELECT b.id
      FROM public.businesses b
      ON CONFLICT DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      -- Skip if table requires additional NOT NULL columns without defaults
      RAISE NOTICE 'Skipped business_feature_configs backfill: %', SQLERRM;
    END;
  END IF;

END $$;

NOTIFY pgrst, 'reload schema';
