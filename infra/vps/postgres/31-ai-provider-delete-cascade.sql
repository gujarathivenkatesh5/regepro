-- =============================================================================
-- 31-ai-provider-delete-cascade.sql
-- Fixes foreign key constraints that block deleting AI providers or AI keys
-- (e.g. ai_key_batch_records_provider_id_fkey on table "ai_key_batch_records").
--   - NOT NULL child ownership/staging references -> ON DELETE CASCADE
--   - Nullable routing, access, and history references -> ON DELETE SET NULL
--     so historical usage/cost logs remain preserved.
-- Safe, additive, idempotent.
-- =============================================================================

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- NOT NULL foreign keys referencing ai_providers -> CASCADE
      ('public.ai_key_batch_records',   'ai_key_batch_records_provider_id_fkey',         'provider_id',          'public.ai_providers',    'CASCADE'),
      ('public.ai_key_import_jobs',     'ai_key_import_jobs_provider_id_fkey',           'provider_id',          'public.ai_providers',    'CASCADE'),
      ('public.ai_models',              'ai_models_provider_id_fkey',                    'provider_id',          'public.ai_providers',    'CASCADE'),
      ('public.ai_provider_keys',       'ai_provider_keys_provider_id_fkey',             'provider_id',          'public.ai_providers',    'CASCADE'),
      -- Nullable foreign keys referencing ai_providers -> SET NULL
      ('public.ai_feature_routes',      'ai_feature_routes_provider_id_fkey',            'provider_id',          'public.ai_providers',    'SET NULL'),
      ('public.ai_feature_routes',      'ai_feature_routes_backup_provider_id_fkey',     'backup_provider_id',   'public.ai_providers',    'SET NULL'),
      ('public.ai_model_test_runs',     'ai_model_test_runs_provider_id_fkey',           'provider_id',          'public.ai_providers',    'SET NULL'),
      ('public.ai_platform_settings',   'ai_platform_settings_fallback_provider_id_fkey','fallback_provider_id', 'public.ai_providers',    'SET NULL'),
      ('public.ai_request_history',     'ai_request_history_provider_id_fkey',           'provider_id',          'public.ai_providers',    'SET NULL'),
      ('public.ai_routes',              'ai_routes_provider_id_fkey',                    'provider_id',          'public.ai_providers',    'SET NULL'),
      ('public.business_ai_access',     'business_ai_access_default_provider_fkey',      'default_provider',     'public.ai_providers',    'SET NULL'),
      ('public.business_ai_access',     'business_ai_access_fallback_provider_fkey',     'fallback_provider',    'public.ai_providers',    'SET NULL'),
      -- Child foreign keys referencing ai_provider_keys / ai_models
      ('public.ai_key_batch_records',   'ai_key_batch_records_key_id_fkey',              'key_id',               'public.ai_provider_keys','SET NULL'),
      ('public.ai_model_key_tests',     'ai_model_key_tests_key_id_fkey',                'key_id',               'public.ai_provider_keys','CASCADE'),
      ('public.ai_model_key_tests',     'ai_model_key_tests_model_id_fkey',              'model_id',             'public.ai_models',       'CASCADE')
    ) AS v(tbl, conname, col, reftbl, action)
  LOOP
    IF to_regclass(r.tbl) IS NOT NULL
       AND to_regclass(r.reftbl) IS NOT NULL
       AND EXISTS (
         SELECT 1
         FROM pg_constraint c
         WHERE c.conname = r.conname
           AND c.conrelid = to_regclass(r.tbl)
       ) THEN
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
      EXECUTE format(
        'ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s(id) ON DELETE %s',
        r.tbl, r.conname, r.col, r.reftbl, r.action
      );
    END IF;
  END LOOP;
END $$;
