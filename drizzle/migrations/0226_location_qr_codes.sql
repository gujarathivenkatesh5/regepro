-- Opaque public identifier for permanent QR links
CREATE OR REPLACE FUNCTION public.new_qr_public_id() RETURNS text LANGUAGE sql VOLATILE SET search_path TO 'public' AS $$
  SELECT string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', (get_byte(x.b, i) % 31) + 1, 1), '')
  FROM (SELECT uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) AS b) x,
       unnest(ARRAY[0,1,2,3,4,5,10,11,12,13,14,15,16,17]) AS i
$$;

ALTER TABLE public.review_qr_codes
  ADD COLUMN IF NOT EXISTS public_id text NOT NULL DEFAULT public.new_qr_public_id(),
  ADD COLUMN IF NOT EXISTS location_id uuid,
  ADD COLUMN IF NOT EXISTS location_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS auto boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS replaced_by uuid,
  ADD COLUMN IF NOT EXISTS replaced_at timestamptz,
  ADD COLUMN IF NOT EXISTS replace_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_by uuid;

ALTER TABLE public.review_qr_codes DROP CONSTRAINT review_qr_codes_kind_check;
ALTER TABLE public.review_qr_codes ADD CONSTRAINT review_qr_codes_kind_check CHECK (kind = ANY (ARRAY['business','branch','department','staff','service','campaign','review_destination','main','location','service_area','custom']));
ALTER TABLE public.review_qr_codes ADD CONSTRAINT review_qr_codes_public_id_check CHECK (public_id ~ '^[a-z0-9]{14}$');
ALTER TABLE public.review_qr_codes ADD CONSTRAINT review_qr_codes_purpose_check CHECK (char_length(purpose) <= 200 AND char_length(replace_reason) <= 300);
CREATE UNIQUE INDEX review_qr_codes_public_id_key ON public.review_qr_codes (public_id);
CREATE UNIQUE INDEX review_qr_one_main ON public.review_qr_codes (business_id) WHERE kind = 'main' AND deleted_at IS NULL AND replaced_at IS NULL;
CREATE UNIQUE INDEX review_qr_one_auto_location ON public.review_qr_codes (business_id, location_id) WHERE auto AND kind IN ('location','service_area') AND deleted_at IS NULL AND replaced_at IS NULL;
CREATE INDEX review_qr_location_idx ON public.review_qr_codes (business_id, location_id) WHERE location_id IS NOT NULL;

ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS google_place_id text NOT NULL DEFAULT '';
ALTER TABLE public.branches ADD CONSTRAINT branches_google_place_id_check CHECK (google_place_id = '' OR google_place_id ~ '^[A-Za-z0-9_-]{10,200}$');

ALTER TABLE public.growth_events
  ADD COLUMN IF NOT EXISTS qr_id uuid,
  ADD COLUMN IF NOT EXISTS qr_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS staff_id uuid,
  ADD COLUMN IF NOT EXISTS detail text NOT NULL DEFAULT '';
CREATE INDEX growth_events_qr_idx ON public.growth_events (qr_id, created_at DESC) WHERE qr_id IS NOT NULL;

-- Identity rules for every review QR
CREATE OR REPLACE FUNCTION public.review_qr_identity_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
    SELECT coalesce(nullif(b.display_name, ''), b.name) AS name, b.location_type INTO br
    FROM public.branches b WHERE b.id = NEW.location_id AND b.business_id = NEW.business_id AND b.deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'That location does not belong to this business'; END IF;
    NEW.location_name := left(br.name, 120);
    IF NEW.kind IN ('location','service_area') THEN NEW.kind := CASE WHEN br.location_type = 'service_area' THEN 'service_area' ELSE 'location' END; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER review_qr_identity_guard BEFORE INSERT OR UPDATE ON public.review_qr_codes FOR EACH ROW EXECUTE FUNCTION public.review_qr_identity_guard();

-- Creates the missing Main Business QR and one QR per customer-visible location. Safe to repeat.
CREATE OR REPLACE FUNCTION public.ensure_review_qr_codes_internal(_business_id text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE made int := 0; blocked int := 0; n int; br record; why text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = _business_id AND deleted_at IS NULL AND archived_at IS NULL AND setup_completed IS TRUE) THEN
    RETURN jsonb_build_object('created', 0, 'blocked', 0, 'reason', 'setup');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('review-qr:' || _business_id, 0));
  PERFORM set_config('app.qr_auto', 'on', true);
  IF NOT EXISTS (SELECT 1 FROM public.review_qr_codes WHERE business_id = _business_id AND kind = 'main' AND deleted_at IS NULL AND replaced_at IS NULL) THEN
    BEGIN
      INSERT INTO public.review_qr_codes (business_id, kind, label, code, auto) VALUES (_business_id, 'main', 'Main Business QR', '', true) ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS n = ROW_COUNT; made := made + n;
    EXCEPTION WHEN OTHERS THEN blocked := blocked + 1; why := SQLERRM; END;
  END IF;
  FOR br IN
    SELECT b.id, left(coalesce(nullif(b.display_name, ''), b.name), 80) AS label
    FROM public.branches b
    WHERE b.business_id = _business_id AND b.is_active AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.collect_reviews AND b.show_on_review_page
      AND NOT EXISTS (SELECT 1 FROM public.review_qr_codes q WHERE q.business_id = _business_id AND q.location_id = b.id AND q.auto AND q.kind IN ('location','service_area') AND q.deleted_at IS NULL AND q.replaced_at IS NULL)
    ORDER BY b.position, b.created_at
  LOOP
    BEGIN
      INSERT INTO public.review_qr_codes (business_id, kind, label, code, auto, location_id) VALUES (_business_id, 'location', br.label, '', true, br.id) ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS n = ROW_COUNT; made := made + n;
    EXCEPTION WHEN OTHERS THEN blocked := blocked + 1; why := SQLERRM; END;
  END LOOP;
  PERFORM set_config('app.qr_auto', '', true);
  RETURN jsonb_build_object('created', made, 'blocked', blocked, 'reason', why);
END $$;
REVOKE ALL ON FUNCTION public.ensure_review_qr_codes_internal(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ensure_review_qr_codes(_business_id text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.can_manage_business(_business_id) OR public.view_as_active_for(_business_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN public.ensure_review_qr_codes_internal(_business_id);
END $$;
REVOKE ALL ON FUNCTION public.ensure_review_qr_codes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_review_qr_codes(text) TO authenticated;

-- A saved location or finished Setup gets its QR straight away; a failure here never blocks the save.
CREATE OR REPLACE FUNCTION public.review_qr_auto_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF coalesce(current_setting('app.business_purge', true), '') = 'on' THEN RETURN NEW; END IF;
  BEGIN
    PERFORM public.ensure_review_qr_codes_internal(CASE WHEN TG_TABLE_NAME = 'businesses' THEN NEW.id ELSE NEW.business_id END);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.qr_auto', '', true);
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER branches_review_qr_insert AFTER INSERT ON public.branches FOR EACH ROW EXECUTE FUNCTION public.review_qr_auto_trigger();
CREATE TRIGGER branches_review_qr_update AFTER UPDATE OF is_active, collect_reviews, show_on_review_page, deleted_at, archived_at ON public.branches FOR EACH ROW EXECUTE FUNCTION public.review_qr_auto_trigger();
CREATE TRIGGER businesses_review_qr_setup AFTER UPDATE OF setup_completed ON public.businesses FOR EACH ROW WHEN (NEW.setup_completed IS TRUE AND OLD.setup_completed IS DISTINCT FROM TRUE) EXECUTE FUNCTION public.review_qr_auto_trigger();

-- Replace a QR: a new identity is made, the old one keeps its history and stays off for good.
CREATE OR REPLACE FUNCTION public.replace_review_qr(_id uuid, _reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.review_qr_codes; fresh public.review_qr_codes; r text := btrim(coalesce(_reason, ''));
BEGIN
  SELECT * INTO q FROM public.review_qr_codes WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_business(q.business_id) OR public.view_as_active_for(q.business_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF q.deleted_at IS NOT NULL OR q.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Restore this QR before replacing it'; END IF;
  IF q.replaced_at IS NOT NULL THEN RAISE EXCEPTION 'This QR was already replaced'; END IF;
  IF char_length(r) < 3 OR char_length(r) > 300 THEN RAISE EXCEPTION 'Give a short reason for replacing this QR'; END IF;
  PERFORM set_config('app.qr_auto', 'on', true);
  UPDATE public.review_qr_codes SET replaced_at = now(), active = false, replace_reason = r WHERE id = _id;
  INSERT INTO public.review_qr_codes (business_id, kind, label, code, active, destination_id, team_member_id, staff_member_id, location_id, purpose, auto)
  VALUES (q.business_id, q.kind, q.label, '', true, q.destination_id, q.team_member_id, q.staff_member_id, q.location_id, q.purpose, q.auto)
  RETURNING * INTO fresh;
  UPDATE public.review_qr_codes SET replaced_by = fresh.id WHERE id = _id;
  PERFORM set_config('app.qr_auto', '', true);
  RETURN jsonb_build_object('id', fresh.id, 'public_id', fresh.public_id, 'code', fresh.code);
END $$;
REVOKE ALL ON FUNCTION public.replace_review_qr(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_review_qr(uuid, text) TO authenticated;

-- Public: what a scanned permanent QR link opens. Returns only what the customer page needs.
CREATE OR REPLACE FUNCTION public.resolve_review_qr(_public_id text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.review_qr_codes; b public.businesses; st text := 'ok'; lname text := ''; ltype text := '';
BEGIN
  IF _public_id IS NULL OR _public_id !~ '^[a-z0-9]{14}$' THEN RETURN jsonb_build_object('state', 'not_found'); END IF;
  SELECT * INTO q FROM public.review_qr_codes WHERE public_id = _public_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'not_found'); END IF;
  SELECT * INTO b FROM public.businesses WHERE id = q.business_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'business_unavailable'); END IF;
  IF NOT public.business_publicly_listed(q.business_id) THEN st := 'business_unavailable';
  ELSIF q.replaced_at IS NOT NULL THEN st := 'replaced';
  ELSIF NOT q.active OR q.deleted_at IS NOT NULL OR q.archived_at IS NOT NULL THEN st := 'inactive';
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
END $$;
REVOKE ALL ON FUNCTION public.resolve_review_qr(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_review_qr(text) TO anon, authenticated;

-- Public: which location a review link's QR belongs to, so the page can choose it for the customer.
CREATE OR REPLACE FUNCTION public.review_qr_context(_business_id text, _src text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q record;
BEGIN
  IF _business_id IS NULL OR _src IS NULL OR _src !~ '^[a-z0-9-]{2,40}$' OR NOT public.business_publicly_listed(_business_id) THEN RETURN NULL; END IF;
  SELECT kind, location_id INTO q FROM public.review_qr_codes
  WHERE business_id = _business_id AND code = _src AND active AND deleted_at IS NULL AND archived_at IS NULL AND replaced_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF q.location_id IS NULL THEN RETURN jsonb_build_object('kind', q.kind, 'locationState', 'none'); END IF;
  IF public.location_customer_visible(q.location_id) THEN RETURN jsonb_build_object('kind', q.kind, 'locationState', 'ok', 'locationId', q.location_id); END IF;
  RETURN jsonb_build_object('kind', q.kind, 'locationState', 'unavailable');
END $$;
REVOKE ALL ON FUNCTION public.review_qr_context(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_qr_context(text, text) TO anon, authenticated;

-- Every tracked event remembers the QR it came from (from its own source, its draft, or its writing job).
CREATE OR REPLACE FUNCTION public.growth_event_qr() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE src text := coalesce(NEW.source, ''); q record;
BEGIN
  IF NEW.qr_id IS NOT NULL THEN RETURN NEW; END IF;
  IF src = '' AND NEW.draft_id IS NOT NULL THEN SELECT coalesce(source, '') INTO src FROM public.review_drafts WHERE id = NEW.draft_id; END IF;
  IF coalesce(src, '') = '' AND NEW.session_id IS NOT NULL THEN
    SELECT coalesce(draft_payload->>'source', '') INTO src FROM public.review_generation_jobs WHERE request_id = NEW.session_id;
  END IF;
  IF coalesce(src, '') = '' THEN RETURN NEW; END IF;
  SELECT id, kind, staff_member_id INTO q FROM public.review_qr_codes WHERE business_id = NEW.business_id AND code = src;
  IF NOT FOUND THEN RETURN NEW; END IF;
  NEW.qr_id := q.id; NEW.qr_type := q.kind; NEW.staff_id := q.staff_member_id;
  IF NEW.session_id IS NOT NULL THEN
    UPDATE public.growth_events SET qr_id = q.id, qr_type = q.kind, staff_id = q.staff_member_id WHERE session_id = NEW.session_id AND qr_id IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER growth_event_qr BEFORE INSERT ON public.growth_events FOR EACH ROW EXECUTE FUNCTION public.growth_event_qr();

-- Customers also learn which platforms the owner switched off for a location, so they never fall back to the business link.
CREATE OR REPLACE FUNCTION public.public_review_locations(_business_id text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'allowOther', coalesce((SELECT review_location_other FROM public.businesses WHERE id = _business_id), false),
    'locations', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', br.id,
        'name', coalesce(nullif(br.display_name, ''), br.name),
        'area', concat_ws(', ', nullif(br.locality, ''), nullif(br.city, '')),
        'type', br.location_type,
        'typeLabel', br.custom_type,
        'isDefault', br.is_default,
        'coverage', (SELECT coalesce(jsonb_agg(e->>'value'), '[]'::jsonb) FROM jsonb_array_elements(br.coverage) e),
        'off', (SELECT coalesce(jsonb_agg(DISTINCT rp.platform_key), '[]'::jsonb) FROM public.review_platforms rp WHERE rp.business_id = _business_id AND rp.branch_id = br.id AND NOT rp.enabled)
      ) ORDER BY br.is_default DESC, br.position, br.created_at)
      FROM public.branches br
      WHERE br.business_id = _business_id AND public.location_customer_visible(br.id)
    ), '[]'::jsonb))
  WHERE public.business_publicly_listed(_business_id)
$$;

-- QR performance for one business (its managers) or the whole platform (Master Admin).
CREATE OR REPLACE FUNCTION public.review_qr_report(_business_id text DEFAULT NULL, _since timestamptz DEFAULT '2000-01-01 00:00:00+00', _until timestamptz DEFAULT now()) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE result jsonb;
BEGIN
  IF _business_id IS NULL THEN
    IF NOT public.has_role((SELECT auth.uid()), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  ELSIF NOT public.can_manage_business(_business_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF _since > _until THEN RAISE EXCEPTION 'Invalid range'; END IF;
  WITH ev AS (
    SELECT * FROM public.growth_events
    WHERE (_business_id IS NULL OR business_id = _business_id) AND created_at BETWEEN _since AND _until
      AND (qr_id IS NOT NULL OR session_id IS NOT NULL)),
  per AS (
    SELECT qr_id,
      count(*) FILTER (WHERE event = 'qr_requested') AS requests,
      count(*) FILTER (WHERE event = 'qr_failed') AS failures,
      count(*) FILTER (WHERE event = 'qr_scan') AS visits,
      count(DISTINCT session_id) AS sessions,
      count(DISTINCT session_id) FILTER (WHERE event = 'review_started') AS started,
      count(DISTINCT session_id) FILTER (WHERE event = 'review_generated') AS generated,
      count(DISTINCT session_id) FILTER (WHERE event = 'review_copied') AS copied,
      count(DISTINCT session_id) FILTER (WHERE event = 'review_selected') AS selected,
      count(DISTINCT session_id) FILTER (WHERE event = 'review_platform_open') AS opened,
      count(DISTINCT session_id) FILTER (WHERE event = 'review_submission_confirmed') AS confirmed
    FROM ev GROUP BY qr_id),
  scope AS (SELECT * FROM public.review_qr_codes WHERE (_business_id IS NULL OR business_id = _business_id))
  SELECT jsonb_build_object(
    'codes', CASE WHEN _business_id IS NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', s.id, 'label', s.label, 'kind', s.kind, 'active', s.active, 'auto', s.auto,
        'deleted', s.deleted_at IS NOT NULL, 'replaced', s.replaced_at IS NOT NULL,
        'location_id', s.location_id, 'location', coalesce(nullif(br.display_name, ''), br.name, nullif(s.location_name, ''), ''),
        'staff', coalesce(sm.full_name, bt.name, ''),
        'requests', coalesce(p.requests, 0), 'failures', coalesce(p.failures, 0), 'visits', coalesce(p.visits, 0), 'sessions', coalesce(p.sessions, 0),
        'started', coalesce(p.started, 0), 'generated', coalesce(p.generated, 0), 'copied', coalesce(p.copied, 0), 'selected', coalesce(p.selected, 0),
        'opened', coalesce(p.opened, 0), 'confirmed', coalesce(p.confirmed, 0)
      ) ORDER BY coalesce(p.sessions, 0) DESC, coalesce(p.requests, 0) DESC, s.created_at)
      FROM (SELECT * FROM scope ORDER BY created_at DESC LIMIT 1000) s
      LEFT JOIN per p ON p.qr_id = s.id
      LEFT JOIN public.branches br ON br.id = s.location_id
      LEFT JOIN public.staff_members sm ON sm.id = s.staff_member_id
      LEFT JOIN public.business_team bt ON bt.id = s.team_member_id), '[]'::jsonb) END,
    'direct', (SELECT jsonb_build_object('sessions', coalesce(p.sessions, 0), 'generated', coalesce(p.generated, 0), 'copied', coalesce(p.copied, 0), 'opened', coalesce(p.opened, 0), 'confirmed', coalesce(p.confirmed, 0))
               FROM (SELECT 1) one LEFT JOIN per p ON p.qr_id IS NULL),
    'totals', (SELECT jsonb_build_object(
        'requests', count(*) FILTER (WHERE event = 'qr_requested'), 'failures', count(*) FILTER (WHERE event = 'qr_failed'),
        'visits', count(*) FILTER (WHERE event = 'qr_scan' AND qr_id IS NOT NULL),
        'sessions', count(DISTINCT session_id),
        'qr_sessions', count(DISTINCT session_id) FILTER (WHERE qr_id IS NOT NULL),
        'generated', count(DISTINCT session_id) FILTER (WHERE event = 'review_generated'),
        'copied', count(DISTINCT session_id) FILTER (WHERE event = 'review_copied'),
        'opened', count(DISTINCT session_id) FILTER (WHERE event = 'review_platform_open'),
        'confirmed', count(DISTINCT session_id) FILTER (WHERE event = 'review_submission_confirmed')) FROM ev),
    'failure_reasons', coalesce((SELECT jsonb_object_agg(detail, n) FROM (SELECT detail, count(*) AS n FROM ev WHERE event = 'qr_failed' GROUP BY detail) f), '{}'::jsonb),
    'summary', (SELECT jsonb_build_object(
        'total', count(*), 'active', count(*) FILTER (WHERE active AND deleted_at IS NULL AND archived_at IS NULL),
        'inactive', count(*) FILTER (WHERE NOT active AND deleted_at IS NULL AND replaced_at IS NULL),
        'replaced', count(*) FILTER (WHERE replaced_at IS NOT NULL), 'deleted', count(*) FILTER (WHERE deleted_at IS NOT NULL),
        'main', count(*) FILTER (WHERE kind = 'main' AND deleted_at IS NULL AND replaced_at IS NULL),
        'location', count(*) FILTER (WHERE kind IN ('location','service_area') AND deleted_at IS NULL AND replaced_at IS NULL),
        'staff', count(*) FILTER (WHERE kind = 'staff' AND deleted_at IS NULL AND replaced_at IS NULL),
        'other', count(*) FILTER (WHERE kind NOT IN ('main','location','service_area','staff') AND deleted_at IS NULL AND replaced_at IS NULL),
        'businesses', count(DISTINCT business_id)) FROM scope),
    'diagnostics', CASE WHEN _business_id IS NOT NULL THEN '{}'::jsonb ELSE jsonb_build_object(
        'businesses_without_main', (SELECT count(*) FROM public.businesses b WHERE b.setup_completed IS TRUE AND b.deleted_at IS NULL AND b.account_status = 'active'
            AND NOT EXISTS (SELECT 1 FROM public.review_qr_codes q WHERE q.business_id = b.id AND q.kind = 'main' AND q.deleted_at IS NULL AND q.replaced_at IS NULL)),
        'locations_without_qr', (SELECT count(*) FROM public.branches br JOIN public.businesses b ON b.id = br.business_id AND b.setup_completed IS TRUE AND b.deleted_at IS NULL
            WHERE public.location_customer_visible(br.id) AND NOT EXISTS (SELECT 1 FROM public.review_qr_codes q WHERE q.location_id = br.id AND q.active AND q.deleted_at IS NULL AND q.replaced_at IS NULL)),
        'qr_on_unavailable_location', (SELECT count(*) FROM public.review_qr_codes q WHERE q.location_id IS NOT NULL AND q.active AND q.deleted_at IS NULL AND NOT public.location_customer_visible(q.location_id)),
        'busy_without_sessions', coalesce((SELECT jsonb_agg(x) FROM (
            SELECT jsonb_build_object('business_id', q.business_id, 'business_name', coalesce(b.name, 'Deleted business'), 'label', q.label, 'kind', q.kind, 'requests', p.requests) AS x
            FROM per p JOIN public.review_qr_codes q ON q.id = p.qr_id LEFT JOIN public.businesses b ON b.id = q.business_id
            WHERE p.requests >= 200 AND p.sessions = 0 ORDER BY p.requests DESC LIMIT 20) z), '[]'::jsonb)) END,
    'businesses', CASE WHEN _business_id IS NOT NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(x) FROM (
        SELECT jsonb_build_object('business_id', s.business_id, 'business_name', coalesce(max(b.name), 'Deleted business'),
          'codes', count(*) FILTER (WHERE s.deleted_at IS NULL AND s.replaced_at IS NULL),
          'requests', coalesce(sum(p.requests), 0), 'failures', coalesce(sum(p.failures), 0), 'sessions', coalesce(sum(p.sessions), 0)) AS x
        FROM scope s LEFT JOIN per p ON p.qr_id = s.id LEFT JOIN public.businesses b ON b.id = s.business_id
        GROUP BY s.business_id ORDER BY count(*) DESC LIMIT 200) z), '[]'::jsonb) END
  ) INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.review_qr_report(text, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_qr_report(text, timestamptz, timestamptz) TO authenticated;