DO $do$
DECLARE f text;
BEGIN
  f := pg_get_functiondef('public.bulk_qr_restore_revoked(uuid,uuid,text,text,text)'::regprocedure);
  IF position('draft = NULL' IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_restore_revoked: expected text not found'; END IF;
  f := replace(f, 'draft = NULL', $q$draft = '{}'::jsonb$q$);
  EXECUTE f;
END $do$;