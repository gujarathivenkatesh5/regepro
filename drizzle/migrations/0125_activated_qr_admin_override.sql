DO $do$
DECLARE f text;
BEGIN
  -- 1. new permission in the catalogue
  f := pg_get_functiondef('public.platform_permission_catalog()'::regprocedure);
  IF position($q$'bulk.requests.manage',$q$ IN f) = 0 THEN RAISE EXCEPTION 'catalog: expected text not found'; END IF;
  f := replace(f, $q$'bulk.requests.manage',$q$, $q$'bulk.requests.manage','bulk.activated.override',$q$);
  EXECUTE f;

  -- 2. distribution actions: an admin holding the override permission may recall, revoke or delete an activated QR, with a reason
  f := pg_get_functiondef('public.bulk_qr_dist_action(uuid,text,uuid[],jsonb)'::regprocedure);
  IF position($q$v_perm text; v_reason text := left(trim(coalesce(_payload->>'reason', '')), 300); v_new text;$q$ IN f) = 0 THEN RAISE EXCEPTION 'dist: declare not found'; END IF;
  f := replace(f, $q$v_perm text; v_reason text := left(trim(coalesce(_payload->>'reason', '')), 300); v_new text;$q$,
    $q$v_perm text; v_reason text := left(trim(coalesce(_payload->>'reason', '')), 300); v_new text;
  v_override boolean := coalesce(_payload->>'override', '') = 'true';$q$);
  IF position($q$  IF _action = 'revoke' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Enter a reason for revoking (at least 3 characters)'; END IF;$q$ IN f) = 0 THEN RAISE EXCEPTION 'dist: reason check not found'; END IF;
  f := replace(f, $q$  IF _action = 'revoke' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Enter a reason for revoking (at least 3 characters)'; END IF;$q$,
    $q$  IF _action = 'revoke' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Enter a reason for revoking (at least 3 characters)'; END IF;
  IF v_override THEN
    IF _action NOT IN ('recall','revoke','delete','delete_qr') THEN RAISE EXCEPTION 'Override applies only to recall, revoke and delete'; END IF;
    IF NOT public.has_platform_permission_for(_actor, 'bulk.activated.override') THEN RAISE EXCEPTION 'You do not have permission to override activated-business protection'; END IF;
    IF length(v_reason) < 3 THEN RAISE EXCEPTION 'Enter a reason for overriding the protection (at least 3 characters)'; END IF;
  END IF;$q$);
  IF position($q$ELSIF _action IN ('recall','revoke','delete','delete_qr') AND q.business_id IS NOT NULL THEN$q$ IN f) = 0 THEN RAISE EXCEPTION 'dist: protection not found'; END IF;
  f := replace(f, $q$ELSIF _action IN ('recall','revoke','delete','delete_qr') AND q.business_id IS NOT NULL THEN
        outcome := 'protected'; reason := 'Linked to an activated business — never recalled, revoked or deleted';$q$,
    $q$ELSIF _action IN ('recall','revoke','delete','delete_qr') AND q.business_id IS NOT NULL AND NOT v_override THEN
        outcome := 'protected'; reason := 'Linked to an activated business — protected. An admin with "Override activated-business protection" can do this with a reason';$q$);
  IF position($q$CASE WHEN reason <> '' THEN reason ELSE v_reason END, CASE outcome WHEN 'processed' THEN 'ok' ELSE outcome END);$q$ IN f) = 0 THEN RAISE EXCEPTION 'dist: audit not found'; END IF;
  f := replace(f, $q$CASE WHEN reason <> '' THEN reason ELSE v_reason END, CASE outcome WHEN 'processed' THEN 'ok' ELSE outcome END);$q$,
    $q$CASE WHEN reason <> '' THEN reason ELSE v_reason END, CASE outcome WHEN 'processed' THEN 'ok' ELSE outcome END,
        CASE WHEN v_override AND q.business_id IS NOT NULL THEN jsonb_build_object('activatedOverride', true) ELSE '{}'::jsonb END);$q$);
  EXECUTE f;

  -- 3. restoring a revoked activated QR: allowed with the override permission, back to its previous (activated) state and business
  f := pg_get_functiondef('public.bulk_qr_restore_revoked(uuid,uuid,text,text,text)'::regprocedure);
  IF position($q$    WHEN q.business_id IS NOT NULL OR q.owner_id IS NOT NULL THEN 'Linked to a business — activated QR codes are never returned to unclaimed inventory'$q$ IN f) = 0 THEN RAISE EXCEPTION 'restore: text not found'; END IF;
  f := replace(f, $q$    WHEN q.business_id IS NOT NULL OR q.owner_id IS NOT NULL THEN 'Linked to a business — activated QR codes are never returned to unclaimed inventory'$q$,
    $q$    WHEN (q.business_id IS NOT NULL OR q.owner_id IS NOT NULL) AND NOT public.has_platform_permission_for(_actor, 'bulk.activated.override') THEN 'Linked to a business — restoring it needs "Override activated-business protection"'$q$);
  IF position($q$  v_new := CASE WHEN has_r AND r.send_count > 0 THEN 'shared' ELSE 'available' END;$q$ IN f) = 0 THEN RAISE EXCEPTION 'restore: v_new not found'; END IF;
  f := replace(f, $q$  v_new := CASE WHEN has_r AND r.send_count > 0 THEN 'shared' ELSE 'available' END;$q$,
    $q$  v_new := CASE WHEN q.business_id IS NOT NULL OR q.owner_id IS NOT NULL THEN 'activated' WHEN has_r AND r.send_count > 0 THEN 'shared' ELSE 'available' END;$q$);
  f := replace(f, $q$PERFORM public.admin_audit(_actor, 'revoked.restore', 'bulk', 'restore', 'qr', _id::text, q.qr_id, q.batch_id, c.id, NULL, 'revoked', v_new,$q$,
    $q$PERFORM public.admin_audit(_actor, 'revoked.restore', 'bulk', 'restore', 'qr', _id::text, q.qr_id, q.batch_id, c.id, q.business_id, 'revoked', v_new,$q$);
  EXECUTE f;
END $do$;