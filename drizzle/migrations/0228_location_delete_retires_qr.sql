ALTER TABLE public.review_qr_codes ADD COLUMN removed_with_location boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.review_qr_lifecycle_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE sync boolean := coalesce(current_setting('app.qr_location_sync', true), '') = 'on';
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
  NEW.removed_with_location := false;
 ELSE
  IF (NEW.code,NEW.business_id) IS DISTINCT FROM (OLD.code,OLD.business_id) THEN RAISE EXCEPTION 'Printed QR identifiers cannot be changed'; END IF;
  -- Only the location-deletion step may mark a QR as removed with its location.
  IF NOT sync THEN NEW.removed_with_location := OLD.removed_with_location; END IF;
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
   NEW.active_before_delete:=OLD.active; NEW.active:=false; NEW.deleted_at:=now(); NEW.deleted_by:=auth.uid();
   NEW.recovery_until := now() + make_interval(days => public.review_qr_retention_days());
  ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
   IF NOT sync AND NOT public.can_manage_business(OLD.business_id) THEN RAISE EXCEPTION 'QR restoration permission required'; END IF;
   IF OLD.recovery_until IS NOT NULL AND OLD.recovery_until <= now() AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'The recovery period for this QR has ended'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=OLD.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') THEN RAISE EXCEPTION 'Restore the business first'; END IF;
   IF OLD.location_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.branches l WHERE l.id=OLD.location_id AND l.business_id=OLD.business_id AND l.deleted_at IS NULL AND l.archived_at IS NULL) THEN
    RAISE EXCEPTION 'This QR belongs to a deleted location. Restore the location first.';
   END IF;
   NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; NEW.deleted_by:=NULL; NEW.recovery_until:=NULL;
   NEW.removed_with_location := false;
  ELSIF OLD.deleted_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Restore this QR before editing it';
  END IF;
  IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN NEW.active_before_delete:=OLD.active; NEW.active:=false; END IF;
  IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL AND OLD.deleted_at IS NULL THEN NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; END IF;
 END IF;
 RETURN NEW; END $function$;

CREATE OR REPLACE FUNCTION public.review_qr_identity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE br record; internal boolean := coalesce(current_setting('app.qr_auto', true), '') = 'on';
BEGIN
  IF coalesce(current_setting('app.business_purge', true), '') = 'on' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.public_id := public.new_qr_public_id();
    NEW.created_by := coalesce(NEW.created_by, auth.uid());
    NEW.replaced_at := NULL; NEW.replaced_by := NULL; NEW.replace_reason := '';
    IF NOT internal THEN NEW.auto := false; END IF;
    IF NEW.kind = 'main' AND NOT internal THEN RAISE EXCEPTION 'The Main Business QR is created automatically'; END IF;
    IF coalesce(NEW.code, '') = '' OR NEW.auto THEN NEW.code := 'qr-' || NEW.public_id; END IF;
  ELSE
    IF NEW.public_id IS DISTINCT FROM OLD.public_id THEN RAISE EXCEPTION 'Printed QR identifiers cannot be changed'; END IF;
    IF NEW.auto IS DISTINCT FROM OLD.auto THEN NEW.auto := OLD.auto; END IF;
    IF NOT public.master_override_on() THEN
      IF OLD.replaced_at IS NOT NULL AND (NEW.active OR NEW.replaced_at IS NULL) THEN RAISE EXCEPTION 'This QR was replaced and cannot be switched back on'; END IF;
      IF OLD.replaced_at IS NULL AND NEW.replaced_at IS NOT NULL AND NOT internal THEN RAISE EXCEPTION 'Use Replace QR to replace a QR code'; END IF;
      IF NEW.kind IS DISTINCT FROM OLD.kind AND (OLD.kind IN ('main','location','service_area') OR NEW.kind IN ('main','location','service_area')) AND NOT (OLD.kind IN ('location','service_area') AND NEW.kind IN ('location','service_area')) THEN
        RAISE EXCEPTION 'This QR type cannot be changed';
      END IF;
      IF OLD.kind IN ('location','service_area') AND NEW.location_id IS DISTINCT FROM OLD.location_id THEN
        RAISE EXCEPTION 'A location QR always belongs to its own location. Create a new QR for another location.';
      END IF;
    END IF;
  END IF;
  IF NEW.kind = 'main' AND NEW.location_id IS NOT NULL THEN RAISE EXCEPTION 'The Main Business QR is not tied to one location'; END IF;
  IF NEW.kind IN ('location','service_area') AND NEW.location_id IS NULL THEN RAISE EXCEPTION 'Choose the location for this QR'; END IF;
  IF NEW.location_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.location_id IS DISTINCT FROM OLD.location_id) THEN
    -- The row lock makes a QR created while its location is being deleted either wait and fail, or be removed with it.
    SELECT coalesce(nullif(b.display_name, ''), b.name) AS name, b.location_type INTO br
    FROM public.branches b WHERE b.id = NEW.location_id AND b.business_id = NEW.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'That location does not belong to this business'; END IF;
    NEW.location_name := left(br.name, 120);
    IF NEW.kind IN ('location','service_area') THEN NEW.kind := CASE WHEN br.location_type = 'service_area' THEN 'service_area' ELSE 'location' END; END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.branch_qr_follow_location()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record; nm text;
BEGIN
  IF coalesce(current_setting('app.business_purge', true), '') = 'on' THEN RETURN coalesce(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    nm := coalesce(nullif(OLD.display_name, ''), OLD.name);
    PERFORM set_config('app.qr_location_sync', 'on', true);
    UPDATE public.review_qr_codes SET deleted_at = now(), deletion_reason = left('Location deleted: ' || nm, 200), removed_with_location = true
    WHERE business_id = OLD.business_id AND location_id = OLD.id AND deleted_at IS NULL AND replaced_at IS NULL;
    PERFORM set_config('app.qr_location_sync', '', true);
    RETURN OLD;
  END IF;
  nm := coalesce(nullif(NEW.display_name, ''), NEW.name);
  IF (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) OR (OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL) THEN
    -- Only QR codes tied to this exact location of this exact business; a failure here cancels the deletion.
    PERFORM set_config('app.qr_location_sync', 'on', true);
    UPDATE public.review_qr_codes SET deleted_at = now(), deletion_reason = left('Location deleted: ' || nm, 200), removed_with_location = true
    WHERE business_id = NEW.business_id AND location_id = NEW.id AND deleted_at IS NULL AND replaced_at IS NULL;
    PERFORM set_config('app.qr_location_sync', '', true);
  ELSIF NEW.deleted_at IS NULL AND NEW.archived_at IS NULL AND (OLD.deleted_at IS NOT NULL OR OLD.archived_at IS NOT NULL) THEN
    FOR r IN SELECT id FROM public.review_qr_codes
             WHERE business_id = NEW.business_id AND location_id = NEW.id AND removed_with_location AND deleted_at IS NOT NULL
               AND replaced_at IS NULL AND (recovery_until IS NULL OR recovery_until > now())
    LOOP
      BEGIN
        PERFORM set_config('app.qr_location_sync', 'on', true);
        UPDATE public.review_qr_codes SET deleted_at = NULL WHERE id = r.id;
      EXCEPTION WHEN OTHERS THEN NULL; -- stays in Deleted QR codes; the location itself is still restored
      END;
    END LOOP;
    PERFORM set_config('app.qr_location_sync', '', true);
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.branch_qr_follow_location() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER branches_qr_follow_location AFTER UPDATE OF deleted_at, archived_at ON public.branches FOR EACH ROW EXECUTE FUNCTION public.branch_qr_follow_location();
CREATE TRIGGER branches_qr_follow_location_delete BEFORE DELETE ON public.branches FOR EACH ROW EXECUTE FUNCTION public.branch_qr_follow_location();

CREATE OR REPLACE FUNCTION public.resolve_review_qr(_public_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.review_qr_codes; b public.businesses; st text := 'ok'; lname text := ''; ltype text := '';
BEGIN
  IF _public_id IS NULL OR _public_id !~ '^[a-z0-9]{14}$' THEN RETURN jsonb_build_object('state', 'not_found'); END IF;
  SELECT * INTO q FROM public.review_qr_codes WHERE public_id = _public_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'not_found'); END IF;
  SELECT * INTO b FROM public.businesses WHERE id = q.business_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'business_unavailable'); END IF;
  IF NOT public.business_publicly_listed(q.business_id) THEN st := 'business_unavailable';
  ELSIF q.replaced_at IS NOT NULL THEN st := 'replaced';
  ELSIF q.deleted_at IS NOT NULL THEN st := 'removed';
  ELSIF NOT q.active OR q.archived_at IS NOT NULL THEN st := 'inactive';
  ELSIF q.location_id IS NOT NULL AND NOT public.location_customer_visible(q.location_id) THEN st := 'location_unavailable';
  END IF;
  IF q.location_id IS NOT NULL THEN
    SELECT coalesce(nullif(display_name, ''), name), location_type INTO lname, ltype FROM public.branches WHERE id = q.location_id;
  END IF;
  IF NOT public.view_as_active_for(q.business_id)
     AND (SELECT count(*) FROM public.growth_events WHERE qr_id = q.id AND created_at > now() - interval '1 minute') < 300 THEN
    INSERT INTO public.growth_events (business_id, event, source, qr_id, qr_type, staff_id, location_id, location_name, location_type, detail)
    VALUES (q.business_id, CASE WHEN st = 'ok' THEN 'qr_requested' ELSE 'qr_failed' END, q.code, q.id, q.kind, q.staff_member_id,
            q.location_id, coalesce(lname, q.location_name, ''), coalesce(ltype, ''), CASE WHEN st = 'ok' THEN '' ELSE st END);
  END IF;
  IF st <> 'ok' THEN RETURN jsonb_build_object('state', st); END IF;
  RETURN jsonb_build_object('state', 'ok', 'business', coalesce(b.bid, b.id), 'src', q.code, 'kind', q.kind);
END $function$;

-- One-time repair: QR codes still listed for locations that were already deleted.
SELECT set_config('app.qr_location_sync', 'on', true);
UPDATE public.review_qr_codes q SET deleted_at = now(), deletion_reason = left('Location deleted: ' || coalesce(nullif(b.display_name, ''), b.name), 200), removed_with_location = true
FROM public.branches b
WHERE b.id = q.location_id AND b.business_id = q.business_id AND q.deleted_at IS NULL AND q.replaced_at IS NULL AND (b.deleted_at IS NOT NULL OR b.archived_at IS NOT NULL);
SELECT set_config('app.qr_location_sync', '', true);