-- =============================================================================
-- 28-bulk-qr-lead-delete-and-master-perms.sql
-- 1. Allows Master Admin (has_role(auth.uid(), 'admin')) to permanently delete
--    Bulk QR leads and their linked bulk_qr_lead_activity rows atomically via
--    public.master_delete_bulk_qr_leads(), recording a full JSON snapshot in
--    public.audit_logs. bulk_qr_events and admin_action_audit remain strictly
--    append-only (bulk_qr_append_only checks TG_TABLE_NAME = 'bulk_qr_lead_activity'
--    and the transaction-local setting app.master_lead_delete = 'on').
-- 2. Reinforces public.has_platform_permission_for(_uid, _perm) so Master Admin
--    always returns true, matching SQL 25's has_platform_permission() and
--    my_platform_access().
-- Safe, additive, idempotent.
-- =============================================================================

-- 1. Scoped delete bypass strictly for bulk_qr_lead_activity inside the RPC below.
CREATE OR REPLACE FUNCTION public.bulk_qr_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  IF TG_OP = 'DELETE'
     AND TG_TABLE_NAME = 'bulk_qr_lead_activity'
     AND current_setting('app.master_lead_delete', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'History records cannot be changed or removed';
END
$function$;

-- 2. Master Admin RPC to permanently delete Bulk QR leads (1..200) with audit snapshot.
CREATE OR REPLACE FUNCTION public.master_delete_bulk_qr_leads(
  _ids uuid[],
  _reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_ids uuid[];
  v_leads jsonb;
  v_activity_count integer := 0;
  v_activity_deleted integer := 0;
  v_deleted integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only Master Admin can permanently delete Bulk QR leads.';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::uuid[])
  INTO v_ids
  FROM unnest(COALESCE(_ids, ARRAY[]::uuid[])) AS x
  WHERE x IS NOT NULL;

  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'Select at least one lead to delete.';
  END IF;

  IF cardinality(v_ids) > 200 THEN
    RAISE EXCEPTION 'Delete up to 200 leads at a time.';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.created_at DESC), '[]'::jsonb)
  INTO v_leads
  FROM public.bulk_qr_leads l
  WHERE l.id = ANY(v_ids);

  SELECT count(*)::integer
  INTO v_activity_count
  FROM public.bulk_qr_lead_activity a
  WHERE a.lead_id = ANY(v_ids);

  IF jsonb_array_length(v_leads) > 0 THEN
    INSERT INTO public.audit_logs (actor_id, action, details)
    VALUES (
      auth.uid(),
      'bulk_qr.leads.deleted',
      jsonb_build_object(
        'reason', left(btrim(COALESCE(_reason, '')), 300),
        'count', jsonb_array_length(v_leads),
        'activity_count', v_activity_count,
        'leads', v_leads
      )
    );
  END IF;

  BEGIN
    PERFORM set_config('app.master_lead_delete', 'on', true);

    DELETE FROM public.bulk_qr_lead_activity
    WHERE lead_id = ANY(v_ids);
    GET DIAGNOSTICS v_activity_deleted = ROW_COUNT;

    DELETE FROM public.bulk_qr_leads
    WHERE id = ANY(v_ids);
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    PERFORM set_config('app.master_lead_delete', 'off', true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.master_lead_delete', 'off', true);
    RAISE;
  END;

  RETURN jsonb_build_object(
    'deleted', v_deleted,
    'activityDeleted', v_activity_deleted
  );
END
$function$;

REVOKE ALL ON FUNCTION public.master_delete_bulk_qr_leads(uuid[], text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.master_delete_bulk_qr_leads(uuid[], text) TO authenticated;

-- 3. Reinforce has_platform_permission_for so Master Admin always passes.
CREATE OR REPLACE FUNCTION public.has_platform_permission_for(_uid uuid, _perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT _uid IS NOT NULL AND (
    public.has_role(_uid, 'admin')
    OR EXISTS (
      SELECT 1
      FROM public.platform_admins a
      JOIN public.platform_admin_roles r ON r.id = a.role_id
      WHERE a.user_id = _uid
        AND a.active
        AND r.active
        AND _perm = ANY(r.permissions)
    )
  )
$function$;

REVOKE EXECUTE ON FUNCTION public.has_platform_permission_for(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_platform_permission_for(uuid, text) TO authenticated, service_role;
