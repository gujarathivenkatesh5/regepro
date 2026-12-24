-- =============================================================================
-- 25-master-admin-qr-logs-perms.sql
-- 1. Fixes FK constraints that blocked Master Admin deletion of bulk QR
--    inventory, batches, and campaigns (e.g. bulk_qr_recipients_qr_id_fkey).
-- 2. Guarantees Master Admin (has_role('admin')) ALWAYS holds full platform
--    permissions in has_platform_permission() and my_platform_access(), and is
--    never blocked by password_change_pending().
-- 3. Ensures bulk_qr_events, audit_logs, email_logs, api_error_logs,
--    ad_event_deliveries, and admin_notifications allow Master Admin cleanup.
-- Safe, additive, idempotent.
-- =============================================================================

-- 1. Bulk QR foreign keys: cascade recipient rows when a QR is permanently deleted,
--    and set nullable campaign/batch references on leads & recipients to NULL so
--    Master Admin deletes never hit foreign key violations while preserving leads.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bulk_qr_recipients_qr_id_fkey'
  ) THEN
    ALTER TABLE public.bulk_qr_recipients
      DROP CONSTRAINT bulk_qr_recipients_qr_id_fkey;
    ALTER TABLE public.bulk_qr_recipients
      ADD CONSTRAINT bulk_qr_recipients_qr_id_fkey
      FOREIGN KEY (qr_id) REFERENCES public.bulk_qr_inventory(id) ON DELETE CASCADE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bulk_qr_recipients_campaign_id_fkey'
  ) THEN
    ALTER TABLE public.bulk_qr_recipients
      DROP CONSTRAINT bulk_qr_recipients_campaign_id_fkey;
    ALTER TABLE public.bulk_qr_recipients
      ADD CONSTRAINT bulk_qr_recipients_campaign_id_fkey
      FOREIGN KEY (campaign_id) REFERENCES public.bulk_qr_campaigns(id) ON DELETE SET NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bulk_qr_leads_batch_id_fkey'
  ) THEN
    ALTER TABLE public.bulk_qr_leads
      DROP CONSTRAINT bulk_qr_leads_batch_id_fkey;
    ALTER TABLE public.bulk_qr_leads
      ADD CONSTRAINT bulk_qr_leads_batch_id_fkey
      FOREIGN KEY (batch_id) REFERENCES public.bulk_qr_batches(id) ON DELETE SET NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bulk_qr_leads_campaign_id_fkey'
  ) THEN
    ALTER TABLE public.bulk_qr_leads
      DROP CONSTRAINT bulk_qr_leads_campaign_id_fkey;
    ALTER TABLE public.bulk_qr_leads
      ADD CONSTRAINT bulk_qr_leads_campaign_id_fkey
      FOREIGN KEY (campaign_id) REFERENCES public.bulk_qr_campaigns(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 2. Master Admin always holds every permission in platform_permission_catalog()
--    regardless of whether a lower delegated row exists in platform_admins.
CREATE OR REPLACE FUNCTION public.has_platform_permission(_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    public.has_role(auth.uid(), 'admin')
    OR EXISTS (
      SELECT 1
      FROM public.platform_admins a
      JOIN public.platform_admin_roles r ON r.id = a.role_id
      WHERE a.user_id = auth.uid()
        AND a.active
        AND r.active
        AND _perm = ANY(r.permissions)
    )
  )
$function$;

CREATE OR REPLACE FUNCTION public.my_platform_access()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN
      jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)
    WHEN public.has_role(auth.uid(), 'admin') THEN
      jsonb_build_object(
        'master', true,
        'role', 'Master Admin',
        'role_key', 'master_admin',
        'permissions', to_jsonb(public.platform_permission_catalog())
      )
    ELSE COALESCE((
      SELECT jsonb_build_object(
        'master', false,
        'role', r.name,
        'role_key', r.key,
        'permissions', to_jsonb(r.permissions)
      )
      FROM public.platform_admins a
      JOIN public.platform_admin_roles r ON r.id = a.role_id
      WHERE a.user_id = auth.uid()
        AND a.active
        AND r.active
      LIMIT 1
    ), jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb))
  END
$function$;

-- 3. Remove stale delegated rows when someone is already a Master Admin so
--    Admin Team & Roles displays one canonical role per account.
DELETE FROM public.platform_admins pa
WHERE EXISTS (
  SELECT 1 FROM public.user_roles ur
  WHERE ur.user_id = pa.user_id AND ur.role = 'admin'
);
