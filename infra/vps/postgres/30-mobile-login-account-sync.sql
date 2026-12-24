-- =============================================================================
-- 30-mobile-login-account-sync.sql
-- 1. Service-role-only lookup helpers so mobile sign-in and account linking
--    resolve accurately across owner_accounts, active staff_members,
--    internal @mobile.reviewgeniepro.invalid auth emails, and wallet_mobile
--    user metadata (normalizing legacy spaced/+91/10-digit formats).
-- 2. Normalizes existing unformatted mobile values in owner_accounts and
--    staff_members where doing so cannot create a unique-index conflict.
-- Safe, additive, idempotent.
-- =============================================================================

CREATE OR REPLACE FUNCTION public._normalize_mobile_digits(_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $function$
  SELECT CASE
    WHEN _raw IS NULL THEN ''
    WHEN btrim(_raw) LIKE '00%' AND length(regexp_replace(_raw, '\D', '', 'g')) > 2
      THEN substr(regexp_replace(_raw, '\D', '', 'g'), 3)
    WHEN length(regexp_replace(_raw, '\D', '', 'g')) = 10
      THEN '91' || regexp_replace(_raw, '\D', '', 'g')
    WHEN length(regexp_replace(_raw, '\D', '', 'g')) = 11
         AND regexp_replace(_raw, '\D', '', 'g') LIKE '0%'
      THEN '91' || substr(regexp_replace(_raw, '\D', '', 'g'), 2)
    ELSE regexp_replace(_raw, '\D', '', 'g')
  END
$function$;

REVOKE ALL ON FUNCTION public._normalize_mobile_digits(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._normalize_mobile_digits(text) TO service_role;

CREATE OR REPLACE FUNCTION public.find_auth_user_by_email(_email text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT jsonb_build_object(
    'id', u.id,
    'email', lower(u.email),
    'email_confirmed_at', u.email_confirmed_at,
    'raw_user_meta_data', COALESCE(u.raw_user_meta_data, '{}'::jsonb)
  )
  FROM auth.users u
  WHERE lower(u.email) = lower(btrim(COALESCE(_email, '')))
  LIMIT 1
$function$;

REVOKE ALL ON FUNCTION public.find_auth_user_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_auth_user_by_email(text) TO service_role;

CREATE OR REPLACE FUNCTION public.resolve_login_email_by_mobile(_digits text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_norm text := public._normalize_mobile_digits(_digits);
  v_rec record;
  v_count int;
BEGIN
  IF length(v_norm) < 10 OR length(v_norm) > 15 THEN
    RETURN NULL;
  END IF;

  -- 1. Business owner account (exact normalized mobile match across stored formats).
  SELECT o.user_id, lower(o.login_email) AS email
  INTO v_rec
  FROM public.owner_accounts o
  WHERE o.mobile <> ''
    AND public._normalize_mobile_digits(o.mobile) = v_norm
  LIMIT 1;
  IF FOUND AND v_rec.email <> '' THEN
    RETURN jsonb_build_object('user_id', v_rec.user_id, 'email', v_rec.email, 'source', 'owner_accounts');
  END IF;

  -- 2. Active (non-deleted) staff login.
  SELECT s.user_id, lower(s.login_email) AS email
  INTO v_rec
  FROM public.staff_members s
  WHERE s.deleted_at IS NULL
    AND s.login_mobile <> ''
    AND s.login_email <> ''
    AND public._normalize_mobile_digits(s.login_mobile) = v_norm
  ORDER BY (s.status = 'active') DESC, s.created_at DESC
  LIMIT 1;
  IF FOUND AND v_rec.email <> '' THEN
    RETURN jsonb_build_object('user_id', v_rec.user_id, 'email', v_rec.email, 'source', 'staff_members');
  END IF;

  -- 3. Direct internal mobile login email (@mobile.reviewgeniepro.invalid).
  SELECT u.id AS user_id, lower(u.email) AS email
  INTO v_rec
  FROM auth.users u
  WHERE lower(u.email) = 'm' || v_norm || '@mobile.reviewgeniepro.invalid'
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('user_id', v_rec.user_id, 'email', v_rec.email, 'source', 'auth_mobile');
  END IF;

  -- 4. Existing email/other account with uniquely linked wallet_mobile metadata.
  SELECT count(*)::int INTO v_count
  FROM auth.users u
  WHERE COALESCE(u.raw_user_meta_data->>'wallet_mobile', '') <> ''
    AND public._normalize_mobile_digits(u.raw_user_meta_data->>'wallet_mobile') = v_norm;

  IF v_count = 1 THEN
    SELECT u.id AS user_id, lower(u.email) AS email
    INTO v_rec
    FROM auth.users u
    WHERE COALESCE(u.raw_user_meta_data->>'wallet_mobile', '') <> ''
      AND public._normalize_mobile_digits(u.raw_user_meta_data->>'wallet_mobile') = v_norm
    LIMIT 1;
    IF FOUND AND v_rec.email <> '' THEN
      RETURN jsonb_build_object('user_id', v_rec.user_id, 'email', v_rec.email, 'source', 'auth_meta');
    END IF;
  END IF;

  RETURN NULL;
END
$function$;

REVOKE ALL ON FUNCTION public.resolve_login_email_by_mobile(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_login_email_by_mobile(text) TO service_role;

-- Normalize existing unformatted mobile strings safely without risking unique-index collisions.
UPDATE public.owner_accounts o
SET mobile = public._normalize_mobile_digits(o.mobile),
    updated_at = now()
WHERE o.mobile <> ''
  AND o.mobile <> public._normalize_mobile_digits(o.mobile)
  AND length(public._normalize_mobile_digits(o.mobile)) BETWEEN 10 AND 15
  AND NOT EXISTS (
    SELECT 1 FROM public.owner_accounts o2
    WHERE o2.user_id <> o.user_id
      AND o2.mobile = public._normalize_mobile_digits(o.mobile)
  );

UPDATE public.staff_members s
SET login_mobile = public._normalize_mobile_digits(s.login_mobile)
WHERE s.deleted_at IS NULL
  AND s.login_mobile <> ''
  AND s.login_mobile <> public._normalize_mobile_digits(s.login_mobile)
  AND length(public._normalize_mobile_digits(s.login_mobile)) BETWEEN 10 AND 15;
