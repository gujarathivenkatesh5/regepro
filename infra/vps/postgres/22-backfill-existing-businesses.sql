-- =============================================================================
-- 22 — Backfill newly added per-business tables for existing / old businesses
--      and seed missing industry_capability_defaults for all categories.
-- Safe, additive, and 100% idempotent (ON CONFLICT DO NOTHING).
-- Run automatically by infra/vps/scripts/migrate-db.sh on every deploy.
-- =============================================================================

-- 0. Seed baseline industry_capability_defaults for every remaining business_type
INSERT INTO public.industry_capability_defaults (business_type, capability_key, enabled_by_default, is_mandatory, allow_owner_toggle)
SELECT t.business_type, c.capability_key, c.enabled_by_default, false, true
FROM (VALUES
  ('fashion_lifestyle'),
  ('healthcare_wellness'),
  ('technology_communication'),
  ('beauty_personal_care'),
  ('real_estate_construction'),
  ('media_printing_advertising'),
  ('finance_banking'),
  ('education_training'),
  ('automotive'),
  ('professional_services'),
  ('home_services'),
  ('custom')
) AS t(business_type)
CROSS JOIN (VALUES
  ('bookings', true),
  ('pos_billing', false),
  ('inventory', false),
  ('projects', false),
  ('contracts_vault', false),
  ('equipment_assets', false),
  ('food_kot', false),
  ('food_bot', false),
  ('food_tables', false),
  ('food_reservations', false),
  ('food_recipes', false),
  ('photo_studio', false)
) AS c(capability_key, enabled_by_default)
ON CONFLICT (business_type, capability_key) DO NOTHING;

-- Also ensure any other business_type already present in public.businesses gets defaults
INSERT INTO public.industry_capability_defaults (business_type, capability_key, enabled_by_default, is_mandatory, allow_owner_toggle)
SELECT DISTINCT b.business_type, c.capability_key, c.enabled_by_default, false, true
FROM public.businesses b
CROSS JOIN (VALUES
  ('bookings', true),
  ('food_kot', false),
  ('food_bot', false),
  ('food_tables', false),
  ('food_reservations', false),
  ('food_recipes', false),
  ('photo_studio', false)
) AS c(capability_key, enabled_by_default)
WHERE b.business_type IS NOT NULL AND b.business_type <> ''
ON CONFLICT (business_type, capability_key) DO NOTHING;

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
      RAISE NOTICE 'Skipped business_feature_configs backfill: %', SQLERRM;
    END;
  END IF;
END $$;

-- 5. Keep future businesses automatically synced with default rows on INSERT
CREATE OR REPLACE FUNCTION public.seed_business_default_rows()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF to_regclass('public.business_global_settings') IS NOT NULL THEN
    INSERT INTO public.business_global_settings (business_id)
    VALUES (NEW.id)
    ON CONFLICT (business_id) DO NOTHING;
  END IF;

  IF to_regclass('public.business_growth_profiles') IS NOT NULL THEN
    INSERT INTO public.business_growth_profiles (business_id)
    VALUES (NEW.id)
    ON CONFLICT (business_id) DO NOTHING;
  END IF;

  IF to_regclass('public.business_capabilities') IS NOT NULL
     AND to_regclass('public.industry_capability_defaults') IS NOT NULL THEN
    INSERT INTO public.business_capabilities (business_id, capability_key, enabled)
    SELECT NEW.id, d.capability_key, d.enabled_by_default
    FROM public.industry_capability_defaults d
    WHERE d.business_type = NEW.business_type
    ON CONFLICT (business_id, capability_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_businesses_seed_defaults ON public.businesses;
CREATE TRIGGER trg_businesses_seed_defaults
  AFTER INSERT ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION public.seed_business_default_rows();

NOTIFY pgrst, 'reload schema';
