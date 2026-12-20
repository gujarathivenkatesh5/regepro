#!/usr/bin/env bash
# =============================================================================
# Verifies self-hosted PostgreSQL schema integrity, RLS coverage, roles,
# storage buckets, and core tenant isolation invariants.
# =============================================================================
set -euo pipefail

ENV_FILE="${ENV_FILE:-/etc/reviewgeniepro/.env}"
if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is not set." >&2
  exit 1
fi

echo "=== ReviewGeniePro Database Verification ==="
psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 <<'SQL'
SELECT 'public_tables' AS metric, count(*)::text AS value
  FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_vps_migration_history'
UNION ALL
SELECT 'public_views', count(*)::text
  FROM pg_views WHERE schemaname = 'public'
UNION ALL
SELECT 'public_functions', count(*)::text
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
UNION ALL
SELECT 'public_rls_policies', count(*)::text
  FROM pg_policies WHERE schemaname = 'public'
UNION ALL
SELECT 'storage_rls_policies', count(*)::text
  FROM pg_policies WHERE schemaname = 'storage'
UNION ALL
SELECT 'noninternal_triggers', count(*)::text
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND NOT t.tgisinternal
UNION ALL
SELECT 'enums', count(*)::text
  FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype = 'e'
UNION ALL
SELECT 'storage_buckets', count(*)::text
  FROM storage.buckets
UNION ALL
SELECT 'applied_migrations', count(*)::text
  FROM public._vps_migration_history
UNION ALL
SELECT 'businesses_rows', count(*)::text
  FROM public.businesses
UNION ALL
SELECT 'auth_users_rows', count(*)::text
  FROM auth.users;

SELECT '--- Tables without RLS enabled (review carefully!) ---' AS info;
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename <> '_vps_migration_history'
  AND rowsecurity = false
ORDER BY tablename;

SELECT '--- Required Roles Check ---' AS info;
SELECT rolname, rolcanlogin, rolbypassrls
FROM pg_roles
WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')
ORDER BY rolname;

SELECT '--- Storage Buckets (MUST all be public=false) ---' AS info;
SELECT id, public, file_size_limit FROM storage.buckets ORDER BY id;
SQL

echo "=== Verification query completed ==="
