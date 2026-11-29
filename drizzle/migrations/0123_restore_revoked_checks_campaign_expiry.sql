DO $do$
DECLARE f text;
BEGIN
  f := pg_get_functiondef('public.bulk_qr_restore_revoked(uuid,uuid,text,text,text)'::regprocedure);
  IF position($q$    WHEN c.status = 'revoked' THEN 'Its campaign is revoked — restore the campaign first'$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_restore_revoked: expected text not found'; END IF;
  f := replace(f, $q$    WHEN c.status = 'revoked' THEN 'Its campaign is revoked — restore the campaign first'$q$, $q$    WHEN c.status = 'revoked' THEN 'Its campaign is revoked — restore the campaign first'
    WHEN c.expires_at IS NOT NULL AND c.expires_at <= now() THEN 'Its campaign has expired — extend the campaign first'$q$);
  EXECUTE f;
END $do$;