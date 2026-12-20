CREATE OR REPLACE FUNCTION public.attendance_terminal_save(_business_id text, _id uuid, _name text, _branch_id uuid, _active boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE t public.attendance_terminals; nm text := btrim(coalesce(_name, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO t FROM public.attendance_terminals WHERE id = _id FOR UPDATE;
    IF t.id IS NULL OR t.business_id <> _business_id THEN RAISE EXCEPTION 'terminal_not_found'; END IF;
  END IF;
  IF NOT public.has_business_permission(_business_id, 'attendance.terminals', _branch_id)
    OR (_id IS NOT NULL AND NOT public.has_business_permission(_business_id, 'attendance.terminals', t.branch_id))
    OR public.view_as_active_for(_business_id) THEN RAISE EXCEPTION 'terminal_not_found'; END IF;
  IF char_length(nm) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'terminal_name_invalid'; END IF;
  IF _branch_id IS NOT NULL AND (_id IS NULL OR _branch_id IS DISTINCT FROM t.branch_id)
    AND NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = _branch_id AND b.business_id = _business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL) THEN RAISE EXCEPTION 'terminal_location_invalid'; END IF;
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
CREATE OR REPLACE FUNCTION public.attendance_terminal_action(_id uuid, _action text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE t public.attendance_terminals; k text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO t FROM public.attendance_terminals WHERE id = _id FOR UPDATE;
  IF t.id IS NULL OR NOT public.has_business_permission(t.business_id, 'attendance.terminals', t.branch_id) OR public.view_as_active_for(t.business_id) THEN RAISE EXCEPTION 'terminal_not_found'; END IF;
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
-- Rollback: restore the two function definitions from 0242_attendance_live_qr.sql through a new migration. No rows are altered by this migration.