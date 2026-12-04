CREATE TABLE public.review_qr_retention_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  retention_days integer NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 1 AND 3650),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.review_qr_retention_settings (id) VALUES (true);
GRANT SELECT, UPDATE ON public.review_qr_retention_settings TO authenticated;
GRANT ALL ON public.review_qr_retention_settings TO service_role;
ALTER TABLE public.review_qr_retention_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read QR retention" ON public.review_qr_retention_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Main admin updates QR retention" ON public.review_qr_retention_settings FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.review_qr_retention_days() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT coalesce((SELECT retention_days FROM public.review_qr_retention_settings WHERE id), 90) $$;
GRANT EXECUTE ON FUNCTION public.review_qr_retention_days() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.review_qr_retention_touch() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := now(); NEW.updated_by := auth.uid();
 INSERT INTO public.audit_logs(actor_id, business_id, action, details) VALUES (auth.uid(), NULL, 'review_qr.retention_changed', jsonb_build_object('from', OLD.retention_days, 'to', NEW.retention_days));
 RETURN NEW; END $$;
CREATE TRIGGER review_qr_retention_touch BEFORE UPDATE ON public.review_qr_retention_settings FOR EACH ROW EXECUTE FUNCTION public.review_qr_retention_touch();

UPDATE public.review_qr_codes SET recovery_until = deleted_at + make_interval(days => 90) WHERE deleted_at IS NOT NULL AND recovery_until IS NULL;

CREATE OR REPLACE FUNCTION public.review_qr_lifecycle_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
 IF TG_OP='UPDATE' AND public.master_override_on() THEN
  IF NEW.code IS DISTINCT FROM OLD.code THEN RAISE EXCEPTION 'Printed QR identifiers cannot be changed'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND coalesce(current_setting('app.business_purge', true), '') = 'on' THEN
  IF (NEW.code,NEW.business_id) IS DISTINCT FROM (OLD.code,OLD.business_id) THEN RAISE EXCEPTION 'Printed QR identifiers cannot be changed'; END IF;
  IF OLD.deleted_at IS NULL THEN NEW.active_before_delete := OLD.active; END IF;
  NEW.active := false;
  RETURN NEW;
 END IF;
 IF TG_OP='INSERT' THEN
  IF EXISTS(SELECT 1 FROM public.retired_review_qr_sources WHERE business_id=NEW.business_id AND code=NEW.code) THEN RAISE EXCEPTION 'This QR identifier is permanently reserved'; END IF;
  IF NEW.deleted_at IS NOT NULL OR NEW.archived_at IS NOT NULL THEN RAISE EXCEPTION 'New QR codes cannot be deleted or archived'; END IF;
 ELSE
  IF (NEW.code,NEW.business_id) IS DISTINCT FROM (OLD.code,OLD.business_id) THEN RAISE EXCEPTION 'Printed QR identifiers cannot be changed'; END IF;
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
   NEW.active_before_delete:=OLD.active; NEW.active:=false; NEW.deleted_at:=now(); NEW.deleted_by:=auth.uid();
   NEW.recovery_until := now() + make_interval(days => public.review_qr_retention_days());
  ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
   IF NOT public.can_manage_business(OLD.business_id) THEN RAISE EXCEPTION 'QR restoration permission required'; END IF;
   IF OLD.recovery_until IS NOT NULL AND OLD.recovery_until <= now() AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'The recovery period for this QR has ended'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=OLD.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') THEN RAISE EXCEPTION 'Restore the business first'; END IF;
   NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; NEW.deleted_by:=NULL; NEW.recovery_until:=NULL;
  ELSIF OLD.deleted_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Restore this QR before editing it';
  END IF;
  IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN NEW.active_before_delete:=OLD.active; NEW.active:=false; END IF;
  IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL AND OLD.deleted_at IS NULL THEN NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; END IF;
 END IF;
 RETURN NEW; END $$;

CREATE OR REPLACE FUNCTION public.review_qr_purge_row(_id uuid, _actor uuid, _mode text, _reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.review_qr_codes;
BEGIN
  SELECT * INTO r FROM public.review_qr_codes WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR r.deleted_at IS NULL THEN RETURN false; END IF;
  INSERT INTO public.retired_review_qr_sources(business_id, code) VALUES (r.business_id, r.code) ON CONFLICT DO NOTHING;
  INSERT INTO public.audit_logs(actor_id, business_id, action, details)
    VALUES (_actor, r.business_id, 'review_qr.purge', jsonb_build_object('id', r.id, 'code', r.code, 'mode', _mode, 'reason', left(coalesce(_reason, ''), 300), 'before', to_jsonb(r)));
  PERFORM set_config('app.master_override', 'on', true);
  DELETE FROM public.review_qr_codes WHERE id = r.id;
  PERFORM set_config('app.master_override', '', true);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.review_qr_purge_row(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_qr_purge_row(uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.review_qr_purge(_ids uuid[], _reason text DEFAULT '', _override boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.review_qr_codes; v_done int := 0; v_skipped jsonb := '[]'; v_admin boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF coalesce(array_length(_ids,1),0) = 0 OR array_length(_ids,1) > 500 THEN RAISE EXCEPTION 'Select between 1 and 500 QR codes'; END IF;
  v_admin := public.has_role(auth.uid(), 'admin');
  IF _override AND NOT v_admin THEN RAISE EXCEPTION 'Only the main admin can delete before the recovery period ends'; END IF;
  IF _override AND length(trim(coalesce(_reason,''))) < 5 THEN RAISE EXCEPTION 'Give a reason for deleting early'; END IF;
  FOR r IN SELECT * FROM public.review_qr_codes WHERE id = ANY(_ids) ORDER BY id FOR UPDATE LOOP
    IF NOT public.can_manage_business(r.business_id) OR public.view_as_active_for(r.business_id) THEN RAISE EXCEPTION 'QR management permission required'; END IF;
    IF r.deleted_at IS NULL THEN v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', r.id, 'reason', 'Delete the QR first'));
    ELSIF coalesce(r.recovery_until, r.deleted_at + make_interval(days => public.review_qr_retention_days())) > now() AND NOT _override THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', r.id, 'reason', 'Still in the recovery period'));
    ELSIF public.review_qr_purge_row(r.id, auth.uid(), CASE WHEN _override THEN 'admin_override' ELSE 'manual' END, _reason) THEN v_done := v_done + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('done', v_done, 'skipped', v_skipped);
END $$;
REVOKE ALL ON FUNCTION public.review_qr_purge(uuid[], text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_qr_purge(uuid[], text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_qr_purge_expired() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; n int := 0;
BEGIN
  FOR v_id IN SELECT id FROM public.review_qr_codes WHERE deleted_at IS NOT NULL
      AND coalesce(recovery_until, deleted_at + make_interval(days => public.review_qr_retention_days())) <= now()
      ORDER BY deleted_at LIMIT 1000 LOOP
    IF public.review_qr_purge_row(v_id, NULL, 'scheduled', 'Recovery period ended') THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.review_qr_purge_expired() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_qr_purge_expired() TO service_role;

SELECT cron.schedule('review-qr-purge-expired', '17 3 * * *', $$SELECT public.review_qr_purge_expired()$$);