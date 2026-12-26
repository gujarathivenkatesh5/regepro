-- =============================================================================
-- 32-fix-qr-retention-touch-definer.sql
-- Fixes "Could not save" (permission denied for table audit_logs) when Master
-- Admin updates review_qr_retention_settings.retention_days under Data
-- Management & Deletion -> Deleted QR Codes -> Recovery period (days).
-- public.review_qr_retention_touch() was the only trigger function inserting
-- into public.audit_logs without SECURITY DEFINER.
-- Safe, additive, idempotent.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.review_qr_retention_touch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (
    auth.uid(),
    NULL,
    'review_qr.retention_changed',
    jsonb_build_object('from', OLD.retention_days, 'to', NEW.retention_days)
  );
  RETURN NEW;
END
$function$;
