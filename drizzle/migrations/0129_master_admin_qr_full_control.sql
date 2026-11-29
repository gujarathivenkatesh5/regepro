SET LOCAL lock_timeout = '20s';

ALTER TABLE public.bulk_qr_events DROP CONSTRAINT IF EXISTS bulk_qr_events_qr_id_fkey;
ALTER TABLE public.bulk_qr_recipients DROP CONSTRAINT IF EXISTS bulk_qr_recipients_qr_id_fkey;
ALTER TABLE public.bulk_qr_manage_links DROP CONSTRAINT IF EXISTS bulk_qr_manage_links_inventory_id_fkey;
ALTER TABLE public.bulk_qr_leads DROP CONSTRAINT IF EXISTS bulk_qr_leads_inventory_id_fkey;
ALTER TABLE public.bulk_qr_requests DROP CONSTRAINT IF EXISTS bulk_qr_requests_inventory_id_fkey;
ALTER TABLE public.smart_code_history DROP CONSTRAINT IF EXISTS smart_code_history_code_id_fkey;
ALTER TABLE public.smart_scan_events DROP CONSTRAINT IF EXISTS smart_scan_events_code_id_fkey;
ALTER TABLE public.nfc_chips DROP CONSTRAINT IF EXISTS nfc_chips_smart_code_id_fkey;
COMMENT ON COLUMN public.bulk_qr_events.qr_id IS 'QR reference; kept as history after a Master Admin permanent delete.';
COMMENT ON COLUMN public.smart_scan_events.code_id IS 'Smart code reference; kept as scan history after a Master Admin permanent delete.';

CREATE TABLE IF NOT EXISTS public.retired_bulk_qr_ids (
  qr_id text PRIMARY KEY,
  retired_at timestamptz NOT NULL DEFAULT now(),
  retired_by uuid,
  reason text NOT NULL DEFAULT ''
);
GRANT SELECT ON public.retired_bulk_qr_ids TO authenticated;
GRANT ALL ON public.retired_bulk_qr_ids TO service_role;
ALTER TABLE public.retired_bulk_qr_ids ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Main admin reads retired bulk QR ids" ON public.retired_bulk_qr_ids FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.master_override_on() RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS
$$ SELECT coalesce(current_setting('app.master_override', true), '') = 'on' $$;

CREATE OR REPLACE FUNCTION public.bulk_qr_no_delete() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF public.master_override_on() THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'QR identifiers and history cannot be permanently deleted';
END $$;

CREATE OR REPLACE FUNCTION public.qr_retention_delete_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF public.master_override_on() THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Permanent QR deletion is paused until history retention is configured.';
END $$;

CREATE OR REPLACE FUNCTION public.bulk_qr_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF TG_TABLE_NAME='bulk_qr_inventory' THEN
  IF NEW.status NOT IN('available','shared','opened','registration_started','activated','suspended','revoked','deleted','recalled') OR (NEW.product IS NOT NULL AND NEW.product NOT IN('basic','smart')) OR NEW.destination NOT IN('webpage','google') THEN RAISE EXCEPTION 'Invalid QR state'; END IF;
  IF TG_OP='INSERT' AND EXISTS (SELECT 1 FROM public.retired_bulk_qr_ids WHERE qr_id = NEW.qr_id) THEN RAISE EXCEPTION 'This QR ID was permanently deleted and can never be reused'; END IF;
  IF TG_OP='UPDATE' AND NEW.qr_id<>OLD.qr_id THEN RAISE EXCEPTION 'QR identity and claimed ownership are permanent'; END IF;
  IF TG_OP='UPDATE' AND NOT public.master_override_on() THEN
   IF NEW.token_hash<>OLD.token_hash AND NOT (coalesce(current_setting('app.bulk_token_reissue', true), '') = 'on' AND OLD.business_id IS NULL AND OLD.status = 'revoked') THEN RAISE EXCEPTION 'QR identity and claimed ownership are permanent'; END IF;
   IF NEW.batch_id<>OLD.batch_id OR (OLD.business_id IS NOT NULL AND (NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id)) THEN RAISE EXCEPTION 'QR identity and claimed ownership are permanent'; END IF;
  END IF;
 ELSIF TG_TABLE_NAME='bulk_qr_settings' THEN IF NEW.trial_days<0 OR NEW.trial_days>90 OR NEW.resume_days<1 OR NEW.resume_days>30 OR NEW.phone!~'^[6-9][0-9]{9}$' OR length(NEW.brand_name)<2 OR length(NEW.cta)<5 THEN RAISE EXCEPTION 'Invalid branding or onboarding settings'; END IF;
 ELSIF TG_TABLE_NAME='bulk_qr_campaigns' THEN IF NEW.status NOT IN('active','paused','revoked') THEN RAISE EXCEPTION 'Invalid campaign state'; END IF; END IF; RETURN NEW; END $$;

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
  ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
   IF NOT public.can_manage_business(OLD.business_id) THEN RAISE EXCEPTION 'QR restoration permission required'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=OLD.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') THEN RAISE EXCEPTION 'Restore the business first'; END IF;
   NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; NEW.deleted_by:=NULL;
  ELSIF OLD.deleted_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Restore this QR before editing it';
  END IF;
  IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN NEW.active_before_delete:=OLD.active; NEW.active:=false; END IF;
  IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL AND OLD.deleted_at IS NULL THEN NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; END IF;
 END IF;
 RETURN NEW; END $$;

CREATE OR REPLACE FUNCTION public.nfc_chips_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE base text; c text;
BEGIN
 IF TG_OP='UPDATE' AND NOT public.master_override_on() THEN
  IF NEW.url_mode IS DISTINCT FROM OLD.url_mode OR NEW.smart_code_id IS DISTINCT FROM OLD.smart_code_id THEN RAISE EXCEPTION 'A chip''s link mode cannot change; register a new chip instead'; END IF;
  IF OLD.status='locked' AND (NEW.fixed_url IS DISTINCT FROM OLD.fixed_url OR NEW.status<>'locked' OR NEW.writable) THEN RAISE EXCEPTION 'This chip is locked and cannot be rewritten'; END IF;
 END IF;
 IF NEW.branch_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.branches WHERE id=NEW.branch_id AND business_id=NEW.business_id) THEN RAISE EXCEPTION 'The branch must belong to the assigned business'; END IF;
 IF NEW.staff_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.staff_members WHERE id=NEW.staff_id AND business_id=NEW.business_id) THEN RAISE EXCEPTION 'The staff member must belong to the assigned business'; END IF;
 IF NEW.url_mode='fixed' THEN
  IF NEW.fixed_url='' THEN RAISE EXCEPTION 'Enter the web link to store on the chip'; END IF;
  NEW.target_url:=NEW.fixed_url;
 ELSIF TG_OP='UPDATE' THEN
  NEW.target_url:=OLD.target_url;
 ELSE
  SELECT code INTO c FROM public.smart_codes WHERE id=NEW.smart_code_id;
  IF c IS NULL THEN RAISE EXCEPTION 'Smart chips need a smart code'; END IF;
  SELECT base_url INTO base FROM public.smart_connect_settings WHERE id;
  IF coalesce(base,'')='' THEN RAISE EXCEPTION 'Set the website address in Configuration first'; END IF;
  NEW.target_url:=base || '/s/' || c || '?via=nfc';
 END IF;
 IF TG_OP='UPDATE' AND NEW.target_url IS DISTINCT FROM OLD.target_url AND OLD.status IN('encoded','verified') THEN NEW.status:='pending'; END IF;
 NEW.updated_at:=now(); RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.master_qr_one(_source text, _id uuid, _action text, _reason text, _business_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q record; s record; r record; label text; biz text; warn text := ''; n int;
BEGIN
  PERFORM set_config('app.master_override', 'on', true);
  PERFORM set_config('app.smart_lifecycle', 'on', true);
  IF _action = 'reassign' AND (_business_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = _business_id AND deleted_at IS NULL)) THEN
    RETURN jsonb_build_object('id', _id, 'label', null, 'outcome', 'failed', 'reason', 'Choose an existing business to reassign to');
  END IF;

  IF _source = 'bulk' THEN
    SELECT * INTO q FROM public.bulk_qr_inventory WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('id', _id, 'label', null, 'outcome', 'failed', 'reason', 'QR not found'); END IF;
    label := q.qr_id; biz := q.business_id;
    IF q.business_id IS NOT NULL THEN warn := 'Linked to activated business ' || q.business_id; END IF;
    IF _action = 'unlink' THEN
      UPDATE public.bulk_qr_inventory SET business_id = NULL, owner_id = NULL, status = CASE WHEN status IN ('deleted','revoked') THEN status ELSE 'available' END,
        claimed_at = NULL, activated_at = NULL, draft = '{}'::jsonb, draft_owner = NULL, draft_until = NULL WHERE id = _id;
    ELSIF _action = 'reassign' THEN
      UPDATE public.bulk_qr_inventory SET business_id = _business_id, owner_id = NULL, status = 'activated', deleted_at = NULL,
        claimed_at = coalesce(claimed_at, now()), activated_at = coalesce(activated_at, now()) WHERE id = _id;
    ELSIF _action = 'restore' THEN
      UPDATE public.bulk_qr_inventory SET deleted_at = NULL, revoked_at = NULL, revoked_by = NULL, revoke_reason = '',
        status = CASE WHEN business_id IS NOT NULL THEN 'activated' ELSE coalesce(nullif(nullif(status_before_revoke, 'revoked'), 'deleted'), 'available') END, status_before_revoke = NULL WHERE id = _id;
      IF q.business_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = q.business_id) THEN
        UPDATE public.bulk_qr_inventory SET business_id = NULL, owner_id = NULL, status = 'available' WHERE id = _id;
        warn := 'Its business no longer exists, so it was returned to unassigned inventory';
      END IF;
    ELSIF _action = 'delete' THEN
      INSERT INTO public.retired_bulk_qr_ids (qr_id, retired_by, reason) VALUES (q.qr_id, auth.uid(), coalesce(_reason, '')) ON CONFLICT DO NOTHING;
      UPDATE public.bulk_qr_manage_links SET revoked_at = coalesce(revoked_at, now()) WHERE inventory_id = _id;
      DELETE FROM public.bulk_qr_inventory WHERE id = _id;
    ELSE RETURN jsonb_build_object('id', _id, 'label', label, 'outcome', 'failed', 'reason', 'Unknown action'); END IF;
    IF _action <> 'delete' THEN
      INSERT INTO public.bulk_qr_events (qr_id, event, channel, actor_id, details)
      VALUES (_id, 'master_' || _action, 'admin', auth.uid(), jsonb_build_object('reason', coalesce(_reason,''), 'business_before', biz, 'business_after', _business_id));
    END IF;

  ELSIF _source = 'smart' THEN
    SELECT * INTO s FROM public.smart_codes WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('id', _id, 'label', null, 'outcome', 'failed', 'reason', 'Code not found'); END IF;
    label := s.code; biz := s.business_id;
    IF s.business_id IS NOT NULL THEN warn := 'Linked to business ' || s.business_id; END IF;
    IF s.retired_at IS NOT NULL THEN warn := trim(warn || ' · was retired'); END IF;
    IF _action = 'unlink' THEN
      UPDATE public.smart_codes SET business_id = NULL, branch_id = NULL, staff_id = NULL,
        status = CASE WHEN status = 'active' AND destination_kind <> 'custom' THEN 'inactive' ELSE status END WHERE id = _id;
    ELSIF _action = 'reassign' THEN
      UPDATE public.smart_codes SET business_id = _business_id, branch_id = NULL, staff_id = NULL,
        status = CASE WHEN destination_kind = 'appreciation' AND status = 'active' THEN 'inactive' ELSE status END WHERE id = _id;
    ELSIF _action = 'restore' THEN
      UPDATE public.smart_codes SET retired_at = NULL, removed_at = NULL, removed_mode = NULL, removed_by = NULL, remove_reason = '',
        status = coalesce(status_before_remove, 'inactive'), status_before_remove = NULL WHERE id = _id;
    ELSIF _action = 'delete' THEN
      SELECT count(*) INTO n FROM public.nfc_chips WHERE smart_code_id = _id;
      IF n > 0 THEN warn := trim(warn || ' · ' || n || ' NFC chip record(s) kept'); END IF;
      UPDATE public.smart_codes SET replaced_by = NULL WHERE replaced_by = _id;
      INSERT INTO public.retired_smart_codes (code, kind, batch_id, visits, purged_by, purged_at)
      VALUES (s.code, s.kind, s.batch_id, coalesce((SELECT count(*) FROM public.smart_scan_events WHERE code_id = _id), 0), auth.uid(), now())
      ON CONFLICT DO NOTHING;
      DELETE FROM public.smart_codes WHERE id = _id;
    ELSE RETURN jsonb_build_object('id', _id, 'label', label, 'outcome', 'failed', 'reason', 'Unknown action'); END IF;

  ELSIF _source = 'review' THEN
    SELECT * INTO r FROM public.review_qr_codes WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('id', _id, 'label', null, 'outcome', 'failed', 'reason', 'QR not found'); END IF;
    label := r.label || ' (' || r.code || ')'; biz := r.business_id;
    warn := 'Linked to business ' || r.business_id;
    IF _action = 'reassign' THEN
      UPDATE public.review_qr_codes SET business_id = _business_id, destination_id = NULL, team_member_id = NULL, staff_member_id = NULL WHERE id = _id;
    ELSIF _action = 'restore' THEN
      UPDATE public.review_qr_codes SET deleted_at = NULL, deleted_by = NULL, archived_at = NULL, active = coalesce(active_before_delete, true), active_before_delete = NULL WHERE id = _id;
    ELSIF _action = 'delete' THEN
      INSERT INTO public.retired_review_qr_sources (business_id, code) VALUES (r.business_id, r.code) ON CONFLICT DO NOTHING;
      DELETE FROM public.review_qr_codes WHERE id = _id;
    ELSIF _action = 'unlink' THEN
      RETURN jsonb_build_object('id', _id, 'label', label, 'outcome', 'skipped', 'reason', 'Review QR codes always belong to a business — use Reassign or Delete');
    ELSE RETURN jsonb_build_object('id', _id, 'label', label, 'outcome', 'failed', 'reason', 'Unknown action'); END IF;
  ELSE
    RETURN jsonb_build_object('id', _id, 'label', null, 'outcome', 'failed', 'reason', 'Unknown QR type');
  END IF;

  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), coalesce(biz, _business_id), 'master_qr.' || _action,
          jsonb_build_object('source', _source, 'record_id', _id, 'label', label, 'business_before', biz, 'business_after', _business_id,
                             'reason', coalesce(_reason, ''), 'warning', warn, 'result', 'processed'));
  RETURN jsonb_build_object('id', _id, 'label', label, 'outcome', 'processed', 'reason', '', 'warning', warn);
END $$;
REVOKE ALL ON FUNCTION public.master_qr_one(text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.master_qr_action(_source text, _ids uuid[], _action text, _reason text DEFAULT '', _business_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE res jsonb := '[]'::jsonb; one jsonb; i uuid; ids uuid[] := _ids; src text := _source; master boolean;
BEGIN
  master := public.has_role(auth.uid(), 'admin');
  IF _action = 'delete' AND NOT master THEN RAISE EXCEPTION 'Only the Master Admin can permanently delete QR codes'; END IF;
  IF NOT master AND NOT public.has_platform_permission_for(auth.uid(), 'bulk.activated.override') THEN
    RAISE EXCEPTION 'You need the "Override activated-business protection" permission';
  END IF;
  IF _action NOT IN ('unlink','reassign','restore','delete') THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF coalesce(array_length(_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Select at least one record'; END IF;
  IF array_length(_ids, 1) > 1000 THEN RAISE EXCEPTION 'Select at most 1000 records at a time'; END IF;

  IF _source = 'bulk_batch' THEN
    SELECT coalesce(array_agg(id), '{}') INTO ids FROM public.bulk_qr_inventory WHERE batch_id = ANY(_ids); src := 'bulk';
  ELSIF _source = 'smart_batch' THEN
    SELECT coalesce(array_agg(id), '{}') INTO ids FROM public.smart_codes WHERE batch_id = ANY(_ids); src := 'smart';
  END IF;

  FOREACH i IN ARRAY ids LOOP
    BEGIN
      one := public.master_qr_one(src, i, _action, _reason, _business_id);
    EXCEPTION WHEN OTHERS THEN
      one := jsonb_build_object('id', i, 'label', null, 'outcome', 'failed', 'reason', SQLERRM);
      INSERT INTO public.audit_logs (actor_id, business_id, action, details)
      VALUES (auth.uid(), _business_id, 'master_qr.' || _action, jsonb_build_object('source', src, 'record_id', i, 'reason', coalesce(_reason,''), 'result', 'failed', 'error', SQLERRM));
    END;
    res := res || jsonb_build_array(one);
  END LOOP;

  IF _action = 'delete' AND _source = 'bulk_batch' THEN
    UPDATE public.bulk_qr_batches b SET deleted_at = coalesce(b.deleted_at, now()) WHERE b.id = ANY(_ids)
      AND NOT EXISTS (SELECT 1 FROM public.bulk_qr_inventory x WHERE x.batch_id = b.id);
  ELSIF _action = 'delete' AND _source = 'smart_batch' THEN
    UPDATE public.smart_batches b SET deleted_at = coalesce(b.deleted_at, now()), deleted_by = coalesce(b.deleted_by, auth.uid()) WHERE b.id = ANY(_ids)
      AND NOT EXISTS (SELECT 1 FROM public.smart_codes x WHERE x.batch_id = b.id);
  END IF;
  PERFORM set_config('app.master_override', 'off', true);
  PERFORM set_config('app.smart_lifecycle', 'off', true);

  RETURN jsonb_build_object(
    'processed', (SELECT count(*) FROM jsonb_array_elements(res) e WHERE e->>'outcome' = 'processed'),
    'failed', (SELECT count(*) FROM jsonb_array_elements(res) e WHERE e->>'outcome' = 'failed'),
    'skipped', (SELECT count(*) FROM jsonb_array_elements(res) e WHERE e->>'outcome' = 'skipped'),
    'results', res);
END $$;
REVOKE ALL ON FUNCTION public.master_qr_action(text, uuid[], text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_qr_action(text, uuid[], text, text, text) TO authenticated;