INSERT INTO public.permission_catalog(key,label,module,position) VALUES
 ('attendance.terminals','Manage attendance QR terminals and open the live QR display','Attendance',0)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE public.attendance_terminals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  is_active boolean NOT NULL DEFAULT true,
  archived_at timestamptz,
  credentials_changed_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attendance_terminals_business_idx ON public.attendance_terminals(business_id, created_at DESC);
CREATE INDEX attendance_terminals_branch_idx ON public.attendance_terminals(branch_id);
REVOKE ALL ON public.attendance_terminals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.attendance_terminals TO authenticated;
GRANT ALL ON public.attendance_terminals TO service_role;
ALTER TABLE public.attendance_terminals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "attendance_terminals read" ON public.attendance_terminals FOR SELECT TO authenticated
  USING (public.has_any_business_permission(business_id, ARRAY['attendance.terminals','attendance.view','attendance.approve'], branch_id));
SELECT public.apply_view_as_policies('attendance_terminals', true);
CREATE TRIGGER admin_access_log AFTER INSERT OR DELETE OR UPDATE ON public.attendance_terminals FOR EACH ROW EXECUTE FUNCTION public.log_admin_access_write();

CREATE TABLE public.attendance_terminal_secrets (
  terminal_id uuid PRIMARY KEY REFERENCES public.attendance_terminals(id) ON DELETE CASCADE,
  secret text NOT NULL,
  display_key text NOT NULL UNIQUE
);
REVOKE ALL ON public.attendance_terminal_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.attendance_terminal_secrets TO service_role;
ALTER TABLE public.attendance_terminal_secrets ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.attendance_qr_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id text NOT NULL,
  terminal_id uuid,
  staff_id uuid,
  user_id uuid,
  outcome text NOT NULL CHECK (outcome IN ('invalid','expired','terminal_off')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attendance_qr_events_user_idx ON public.attendance_qr_events(user_id, created_at DESC);
CREATE INDEX attendance_qr_events_business_idx ON public.attendance_qr_events(business_id, created_at DESC);
REVOKE ALL ON public.attendance_qr_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.attendance_qr_events TO authenticated;
GRANT ALL ON public.attendance_qr_events TO service_role;
ALTER TABLE public.attendance_qr_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "attendance_qr_events read" ON public.attendance_qr_events FOR SELECT TO authenticated
  USING (public.view_as_active_for(business_id) OR public.has_business_permission(business_id, 'attendance.terminals', NULL));

ALTER TABLE public.attendance_records
  ADD COLUMN in_terminal_id uuid REFERENCES public.attendance_terminals(id) ON DELETE SET NULL,
  ADD COLUMN out_terminal_id uuid REFERENCES public.attendance_terminals(id) ON DELETE SET NULL,
  ADD COLUMN in_qr_slot bigint,
  ADD COLUMN out_qr_slot bigint;
CREATE INDEX attendance_records_in_terminal_idx ON public.attendance_records(in_terminal_id) WHERE in_terminal_id IS NOT NULL;
CREATE INDEX attendance_records_out_terminal_idx ON public.attendance_records(out_terminal_id) WHERE out_terminal_id IS NOT NULL;

-- Signed code for one terminal and one 15-second slot. Never callable from the app.
CREATE FUNCTION public.attendance_token(_terminal uuid, _secret text, _slot bigint) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, extensions AS $fn$
  SELECT 'RGPA1.' || replace(_terminal::text, '-', '') || '.' || _slot::text || '.' ||
    left(translate(encode(extensions.hmac(replace(_terminal::text, '-', '') || '.' || _slot::text, _secret, 'sha256'), 'base64'), '+/=', '-_'), 24)
$fn$;
REVOKE EXECUTE ON FUNCTION public.attendance_token(uuid, text, bigint) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.attendance_new_secret(_bytes int) RETURNS text
LANGUAGE sql VOLATILE SET search_path = public, extensions AS $fn$
  SELECT translate(encode(extensions.gen_random_bytes(_bytes), 'base64'), '+/=', '-_')
$fn$;
REVOKE EXECUTE ON FUNCTION public.attendance_new_secret(int) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.attendance_terminal_save(_business_id text, _id uuid, _name text, _branch_id uuid, _active boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE t public.attendance_terminals; nm text := btrim(coalesce(_name, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO t FROM public.attendance_terminals WHERE id = _id FOR UPDATE;
    IF t.id IS NULL OR t.business_id <> _business_id THEN RAISE EXCEPTION 'terminal_not_found'; END IF;
  END IF;
  IF NOT public.has_business_permission(_business_id, 'attendance.terminals', NULL) OR public.view_as_active_for(_business_id) THEN RAISE EXCEPTION 'terminal_not_found'; END IF;
  IF char_length(nm) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'terminal_name_invalid'; END IF;
  IF _branch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = _branch_id AND b.business_id = _business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL) THEN RAISE EXCEPTION 'terminal_location_invalid'; END IF;
  IF _id IS NULL THEN
    IF (SELECT count(*) FROM public.attendance_terminals WHERE business_id = _business_id AND archived_at IS NULL) >= 50 THEN RAISE EXCEPTION 'terminal_limit'; END IF;
    INSERT INTO public.attendance_terminals(business_id, branch_id, name, is_active, created_by) VALUES (_business_id, _branch_id, nm, coalesce(_active, true), auth.uid()) RETURNING * INTO t;
    INSERT INTO public.attendance_terminal_secrets(terminal_id, secret, display_key) VALUES (t.id, public.attendance_new_secret(32), public.attendance_new_secret(30));
    INSERT INTO public.audit_logs(actor_id, business_id, action, details) VALUES (auth.uid(), _business_id, 'attendance.terminal_created', jsonb_build_object('terminal_id', t.id, 'name', nm, 'branch_id', _branch_id));
  ELSE
    IF t.archived_at IS NOT NULL THEN RAISE EXCEPTION 'terminal_archived'; END IF;
    UPDATE public.attendance_terminals SET name = nm, branch_id = _branch_id, is_active = coalesce(_active, is_active), updated_at = now() WHERE id = t.id;
    INSERT INTO public.audit_logs(actor_id, business_id, action, details) VALUES (auth.uid(), _business_id, 'attendance.terminal_updated',
      jsonb_build_object('terminal_id', t.id, 'before', jsonb_build_object('name', t.name, 'branch_id', t.branch_id, 'is_active', t.is_active), 'after', jsonb_build_object('name', nm, 'branch_id', _branch_id, 'is_active', coalesce(_active, t.is_active))));
  END IF;
  RETURN t.id;
END $fn$;

-- _action: 'archive' | 'restore' | 'regenerate' | 'link'. Returns the private display key for 'regenerate' and 'link'.
CREATE FUNCTION public.attendance_terminal_action(_id uuid, _action text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE t public.attendance_terminals; k text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO t FROM public.attendance_terminals WHERE id = _id FOR UPDATE;
  IF t.id IS NULL OR NOT public.has_business_permission(t.business_id, 'attendance.terminals', NULL) OR public.view_as_active_for(t.business_id) THEN RAISE EXCEPTION 'terminal_not_found'; END IF;
  IF _action = 'link' THEN
    IF t.archived_at IS NOT NULL THEN RAISE EXCEPTION 'terminal_archived'; END IF;
    SELECT display_key INTO k FROM public.attendance_terminal_secrets WHERE terminal_id = t.id;
    RETURN k;
  ELSIF _action = 'regenerate' THEN
    IF t.archived_at IS NOT NULL THEN RAISE EXCEPTION 'terminal_archived'; END IF;
    k := public.attendance_new_secret(30);
    UPDATE public.attendance_terminal_secrets SET secret = public.attendance_new_secret(32), display_key = k WHERE terminal_id = t.id;
    UPDATE public.attendance_terminals SET credentials_changed_at = now(), last_seen_at = NULL, updated_at = now() WHERE id = t.id;
  ELSIF _action = 'archive' THEN
    UPDATE public.attendance_terminals SET archived_at = coalesce(archived_at, now()), is_active = false, updated_at = now() WHERE id = t.id;
  ELSIF _action = 'restore' THEN
    IF (SELECT count(*) FROM public.attendance_terminals WHERE business_id = t.business_id AND archived_at IS NULL) >= 50 THEN RAISE EXCEPTION 'terminal_limit'; END IF;
    UPDATE public.attendance_terminals SET archived_at = NULL, updated_at = now() WHERE id = t.id;
  ELSE RAISE EXCEPTION 'invalid_action'; END IF;
  INSERT INTO public.audit_logs(actor_id, business_id, action, details) VALUES (auth.uid(), t.business_id, 'attendance.terminal_' || _action, jsonb_build_object('terminal_id', t.id, 'name', t.name));
  RETURN k;
END $fn$;

-- The display screen: private key in, the next five 15-second codes out. No sign-in; the key is the credential.
CREATE FUNCTION public.attendance_display(_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE t public.attendance_terminals; sec text; b record; loc text; nowts timestamptz := clock_timestamp(); cur bigint; codes jsonb;
BEGIN
  IF _key IS NULL OR char_length(_key) NOT BETWEEN 30 AND 60 THEN RETURN NULL; END IF;
  SELECT x.* INTO t FROM public.attendance_terminals x JOIN public.attendance_terminal_secrets s ON s.terminal_id = x.id WHERE s.display_key = _key;
  IF t.id IS NULL OR t.archived_at IS NOT NULL THEN RETURN NULL; END IF;
  SELECT name, timezone, account_status, deleted_at, archived_at INTO b FROM public.businesses WHERE id = t.business_id;
  IF b.deleted_at IS NOT NULL OR b.archived_at IS NOT NULL OR b.account_status IN ('suspended','archived') THEN RETURN NULL; END IF;
  IF t.branch_id IS NOT NULL THEN SELECT coalesce(nullif(btrim(display_name), ''), name) INTO loc FROM public.branches WHERE id = t.branch_id; END IF;
  IF NOT t.is_active THEN
    RETURN jsonb_build_object('active', false, 'business', b.name, 'location', loc, 'terminal', t.name, 'timezone', coalesce(b.timezone, 'Asia/Kolkata'), 'server_ms', floor(extract(epoch FROM nowts) * 1000));
  END IF;
  SELECT secret INTO sec FROM public.attendance_terminal_secrets WHERE terminal_id = t.id;
  cur := floor(extract(epoch FROM nowts) / 15);
  SELECT jsonb_agg(jsonb_build_object('slot', g, 'code', public.attendance_token(t.id, sec, g)) ORDER BY g) INTO codes FROM generate_series(cur, cur + 4) g;
  IF t.last_seen_at IS NULL OR t.last_seen_at < nowts - interval '5 minutes' THEN
    UPDATE public.attendance_terminals SET last_seen_at = nowts WHERE id = t.id;
  END IF;
  RETURN jsonb_build_object('active', true, 'business', b.name, 'location', loc, 'terminal', t.name, 'timezone', coalesce(b.timezone, 'Asia/Kolkata'),
    'server_ms', floor(extract(epoch FROM nowts) * 1000), 'slot_seconds', 15, 'codes', codes);
END $fn$;

-- Staff scan. Identity comes from the signed-in session; the code only proves the terminal and the moment.
CREATE FUNCTION public.attendance_qr_scan(_staff_id uuid, _token text, _action text, _lat double precision DEFAULT NULL, _lng double precision DEFAULT NULL, _accuracy double precision DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE s public.staff_members; t public.attendance_terminals; sec text; parts text[]; tid uuid; slot bigint; cur bigint; ep double precision;
  rec public.attendance_records; d date; fl text[]; why text; loc text;
BEGIN
  s := public.active_staff_for_me(_staff_id);
  IF public.view_as_active_for(s.business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
  IF _action NOT IN ('in', 'out') THEN RAISE EXCEPTION 'invalid_action'; END IF;
  IF (SELECT count(*) FROM public.attendance_qr_events WHERE user_id = auth.uid() AND created_at > now() - interval '5 minutes') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many');
  END IF;
  parts := string_to_array(coalesce(_token, ''), '.');
  IF char_length(coalesce(_token, '')) > 120 OR cardinality(parts) <> 4 OR parts[1] <> 'RGPA1' OR parts[2] !~ '^[0-9a-f]{32}$' OR parts[3] !~ '^[0-9]{1,12}$' THEN why := 'invalid';
  ELSE
    tid := parts[2]::uuid; slot := parts[3]::bigint;
    SELECT x.* INTO t FROM public.attendance_terminals x WHERE x.id = tid;
    IF t.id IS NULL OR t.business_id <> s.business_id THEN why := 'invalid'; t := NULL;
    ELSE
      SELECT secret INTO sec FROM public.attendance_terminal_secrets WHERE terminal_id = t.id;
      ep := extract(epoch FROM clock_timestamp()); cur := floor(ep / 15);
      IF sec IS NULL OR public.attendance_token(t.id, sec, slot) <> _token THEN why := 'invalid';
      ELSIF NOT t.is_active OR t.archived_at IS NOT NULL THEN why := 'terminal_off';
      ELSIF slot > cur THEN why := 'invalid';
      ELSIF NOT (slot = cur OR (slot = cur - 1 AND ep - cur * 15 < 5)) THEN why := 'expired';
      END IF;
    END IF;
  END IF;
  IF why IS NOT NULL THEN
    INSERT INTO public.attendance_qr_events(business_id, terminal_id, staff_id, user_id, outcome) VALUES (s.business_id, t.id, s.id, auth.uid(), why);
    RETURN jsonb_build_object('ok', false, 'reason', why);
  END IF;
  IF t.branch_id IS NOT NULL THEN SELECT coalesce(nullif(btrim(display_name), ''), name) INTO loc FROM public.branches WHERE id = t.branch_id; END IF;
  d := public.attendance_local_now(s.business_id)::date;

  IF _action = 'in' THEN
    SELECT * INTO rec FROM public.attendance_records WHERE staff_id = s.id AND work_date = d;
    IF rec.id IS NOT NULL THEN
      IF rec.in_terminal_id = t.id AND rec.in_qr_slot = slot THEN RETURN jsonb_build_object('ok', true, 'duplicate', true, 'action', 'in', 'at', rec.check_in_at, 'flags', to_jsonb(rec.flags), 'location', loc); END IF;
      RETURN jsonb_build_object('ok', false, 'reason', 'already_in');
    END IF;
    BEGIN
      rec := public.staff_check_in(_staff_id, _lat, _lng, _accuracy);
    EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_in');
    END;
    fl := array_remove(rec.flags, 'no_location');
    UPDATE public.attendance_records SET in_terminal_id = t.id, in_qr_slot = slot, branch_id = coalesce(t.branch_id, branch_id), flags = fl,
      review_status = CASE WHEN review_status = 'flagged' AND cardinality(fl) = 0 THEN 'ok' ELSE review_status END
      WHERE id = rec.id RETURNING * INTO rec;
    RETURN jsonb_build_object('ok', true, 'action', 'in', 'at', rec.check_in_at, 'flags', to_jsonb(rec.flags), 'location', loc);
  END IF;

  SELECT * INTO rec FROM public.attendance_records WHERE staff_id = s.id AND check_out_at IS NULL AND check_in_at > now() - interval '20 hours' ORDER BY check_in_at DESC LIMIT 1 FOR UPDATE;
  IF rec.id IS NULL THEN
    SELECT * INTO rec FROM public.attendance_records WHERE staff_id = s.id AND check_out_at IS NOT NULL ORDER BY check_in_at DESC LIMIT 1;
    IF rec.id IS NOT NULL AND rec.out_terminal_id = t.id AND rec.out_qr_slot = slot THEN RETURN jsonb_build_object('ok', true, 'duplicate', true, 'action', 'out', 'at', rec.check_out_at, 'flags', to_jsonb(rec.flags), 'location', loc); END IF;
    IF rec.id IS NOT NULL AND rec.work_date = d THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_out'); END IF;
    RETURN jsonb_build_object('ok', false, 'reason', 'not_in');
  END IF;
  IF rec.in_terminal_id = t.id AND rec.in_qr_slot = slot THEN RETURN jsonb_build_object('ok', false, 'reason', 'same_code'); END IF;
  rec := public.staff_check_out(_staff_id, _lat, _lng, _accuracy);
  fl := array_remove(rec.flags, 'no_location_out');
  UPDATE public.attendance_records SET out_terminal_id = t.id, out_qr_slot = slot, flags = fl,
    review_status = CASE WHEN review_status = 'flagged' AND cardinality(fl) = 0 THEN 'ok' ELSE review_status END
    WHERE id = rec.id RETURNING * INTO rec;
  RETURN jsonb_build_object('ok', true, 'action', 'out', 'at', rec.check_out_at, 'flags', to_jsonb(rec.flags), 'location', loc);
END $fn$;

REVOKE EXECUTE ON FUNCTION public.attendance_terminal_save(text, uuid, text, uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.attendance_terminal_action(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.attendance_qr_scan(uuid, text, text, double precision, double precision, double precision) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.attendance_display(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_terminal_save(text, uuid, text, uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.attendance_terminal_action(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.attendance_qr_scan(uuid, text, text, double precision, double precision, double precision) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.attendance_display(text) TO service_role;