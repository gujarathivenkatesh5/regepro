ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS location_type text NOT NULL DEFAULT 'branch',
  ADD COLUMN IF NOT EXISTS custom_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS locality text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS district text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pin_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS country text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS coverage jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS show_on_review_page boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS collect_reviews boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS valid_from date,
  ADD COLUMN IF NOT EXISTS valid_until date;

ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS review_location_other boolean NOT NULL DEFAULT false;

ALTER TABLE public.review_drafts
  ADD COLUMN IF NOT EXISTS location_id uuid,
  ADD COLUMN IF NOT EXISTS location_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS location_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS location_note text NOT NULL DEFAULT '';

ALTER TABLE public.growth_events
  ADD COLUMN IF NOT EXISTS location_id uuid,
  ADD COLUMN IF NOT EXISTS location_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS location_type text NOT NULL DEFAULT '';

COMMENT ON COLUMN public.review_drafts.location_id IS 'Location the customer chose; no foreign key so history survives a removed location.';
COMMENT ON COLUMN public.review_drafts.location_note IS 'Unverified text typed by the customer for a not-listed location; never sent to the AI.';
COMMENT ON COLUMN public.growth_events.location_id IS 'Location of the review session; no foreign key so analytics survive a removed location.';

CREATE UNIQUE INDEX IF NOT EXISTS branches_one_default ON public.branches(business_id) WHERE is_default;
CREATE INDEX IF NOT EXISTS growth_review_location ON public.growth_events(business_id, location_id, created_at DESC) WHERE session_id IS NOT NULL AND location_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.branches_location_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE c jsonb; total int;
BEGIN
  IF NEW.location_type NOT IN ('branch','office','store','customer_service','customer_visit','home_service','service_area','event','online','custom') THEN
    RAISE EXCEPTION 'Choose a valid location type';
  END IF;
  NEW.custom_type := btrim(NEW.custom_type);
  IF NEW.location_type = 'custom' AND NEW.custom_type = '' THEN RAISE EXCEPTION 'Name your custom location type'; END IF;
  IF NEW.location_type <> 'custom' THEN NEW.custom_type := ''; END IF;
  IF char_length(NEW.custom_type) > 60 OR char_length(NEW.display_name) > 120 OR char_length(NEW.description) > 500
     OR char_length(NEW.email) > 200 OR char_length(NEW.locality) > 80 OR char_length(NEW.district) > 80
     OR char_length(NEW.state) > 80 OR char_length(NEW.pin_code) > 12 OR char_length(NEW.country) > 80 THEN
    RAISE EXCEPTION 'One of the location details is too long';
  END IF;
  IF NEW.email <> '' AND NEW.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'Enter a valid location email'; END IF;
  IF jsonb_typeof(NEW.coverage) <> 'array' OR jsonb_array_length(NEW.coverage) > 50 THEN RAISE EXCEPTION 'Service coverage can list up to 50 areas'; END IF;
  FOR c IN SELECT * FROM jsonb_array_elements(NEW.coverage) LOOP
    IF jsonb_typeof(c) <> 'object' OR coalesce(c->>'kind','') NOT IN ('city','district','state','pin','locality','custom')
       OR char_length(btrim(coalesce(c->>'value',''))) NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'A service coverage entry is not valid';
    END IF;
  END LOOP;
  IF NEW.valid_from IS NOT NULL AND NEW.valid_until IS NOT NULL AND NEW.valid_until < NEW.valid_from THEN
    RAISE EXCEPTION 'The end date must be on or after the start date';
  END IF;
  IF NEW.deleted_at IS NOT NULL OR NEW.archived_at IS NOT NULL OR NOT NEW.is_active THEN NEW.is_default := false; END IF;
  IF NEW.is_default AND (TG_OP = 'INSERT' OR NOT OLD.is_default) THEN
    UPDATE public.branches SET is_default = false WHERE business_id = NEW.business_id AND id <> NEW.id AND is_default;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT count(*) INTO total FROM public.branches WHERE business_id = NEW.business_id AND deleted_at IS NULL;
    IF total >= 500 THEN RAISE EXCEPTION 'A business can have up to 500 locations and service areas'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS branches_location_guard ON public.branches;
CREATE TRIGGER branches_location_guard BEFORE INSERT OR UPDATE ON public.branches FOR EACH ROW EXECUTE FUNCTION public.branches_location_guard();

-- Service areas and online entries are not branches, so they do not use up the plan's branch allowance.
CREATE OR REPLACE FUNCTION public.enforce_plan_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare lim int; cnt int; what text;
begin
  if tg_table_name = 'branches' then
    if new.location_type in ('service_area','online') then return new; end if;
    lim := public.business_limit(new.business_id, 'branches');
    select count(*) into cnt from public.branches where business_id = new.business_id and location_type not in ('service_area','online'); what := 'branches';
  else
    lim := public.business_limit(new.business_id, 'departments');
    select count(*) into cnt from public.departments where business_id = new.business_id; what := 'departments';
  end if;
  if lim is not null and cnt >= lim then
    raise exception 'Plan limit reached for %: your plan allows %. Ask your admin to upgrade.', what, lim;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.business_usage(_business_id text)
 RETURNS TABLE(plan_id text, plan_name text, branches bigint, max_branches integer, departments bigint, max_departments integer, max_staff integer, ai_drafts_month bigint, max_ai_drafts_month integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select p.id, p.name,
    (select count(*) from public.branches where business_id = _business_id and deleted_at is null and archived_at is null and location_type not in ('service_area','online')), p.max_branches,
    (select count(*) from public.departments where business_id = _business_id), p.max_departments,
    p.max_staff,
    (select count(*) from public.review_drafts where business_id = _business_id and created_at >= date_trunc('month', now())),
    p.max_ai_drafts_month
  from public.plans p
  where p.id = public.business_plan_id(_business_id) and (public.can_manage_business(_business_id) or public.view_as_active_for(_business_id))
$function$;

-- A location's own review links go with it; left behind they would turn into business-wide links to the wrong listing.
CREATE OR REPLACE FUNCTION public.branches_drop_review_links() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  DELETE FROM public.review_platforms WHERE branch_id = OLD.id;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS branches_drop_review_links ON public.branches;
CREATE TRIGGER branches_drop_review_links BEFORE DELETE ON public.branches FOR EACH ROW EXECUTE FUNCTION public.branches_drop_review_links();

CREATE OR REPLACE FUNCTION public.location_customer_visible(_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.branches
    WHERE id = _id AND is_active AND deleted_at IS NULL AND archived_at IS NULL AND show_on_review_page AND collect_reviews
      AND (valid_from IS NULL OR valid_from <= current_date) AND (valid_until IS NULL OR valid_until >= current_date))
$$;
REVOKE ALL ON FUNCTION public.location_customer_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.location_customer_visible(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.public_review_locations(_business_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
        'coverage', (SELECT coalesce(jsonb_agg(e->>'value'), '[]'::jsonb) FROM jsonb_array_elements(br.coverage) e)
      ) ORDER BY br.is_default DESC, br.position, br.created_at)
      FROM public.branches br
      WHERE br.business_id = _business_id AND public.location_customer_visible(br.id)
    ), '[]'::jsonb))
  WHERE public.business_publicly_listed(_business_id)
$$;
REVOKE ALL ON FUNCTION public.public_review_locations(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_review_locations(text) TO anon, authenticated, service_role;

DROP FUNCTION public.public_review_destinations(text, uuid);
CREATE FUNCTION public.public_review_destinations(_business_id text, _destination_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(destination_id uuid, platform_key text, display_name text, branch_name text, destination_url text, sort_order integer, is_default boolean, location_id uuid)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
   SELECT rp.id, rp.platform_key,
          coalesce(nullif(rp.display_label, ''), rp.name),
          coalesce(nullif(br.display_name, ''), br.name, ''),
          coalesce(nullif(rp.direct_review_url, ''), nullif(rp.profile_url, '')),
          rp.sort_order, rp.is_default, rp.branch_id
   FROM public.review_platforms rp
   JOIN public.businesses b ON b.id = rp.business_id
   LEFT JOIN public.branches br ON br.id = rp.branch_id AND br.business_id = rp.business_id
   WHERE rp.business_id = _business_id
     AND rp.enabled
     AND coalesce(b.account_status, 'active') = 'active'
     AND (rp.branch_id IS NULL OR (br.id IS NOT NULL AND public.location_customer_visible(br.id)))
     AND coalesce(nullif(rp.direct_review_url, ''), nullif(rp.profile_url, '')) IS NOT NULL
     AND (_destination_id IS NULL OR rp.id = _destination_id)
   ORDER BY rp.is_default DESC, rp.sort_order, coalesce(br.name, ''), coalesce(nullif(rp.display_label, ''), rp.name);
$function$;
REVOKE ALL ON FUNCTION public.public_review_destinations(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_review_destinations(text, uuid) TO anon, authenticated, service_role;

-- Every tracking event of a session carries the session's location: from the draft, else from a location-specific link.
CREATE OR REPLACE FUNCTION public.growth_event_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.session_id IS NULL OR NEW.location_id IS NOT NULL OR NEW.location_type <> '' THEN RETURN NEW; END IF;
  IF NEW.draft_id IS NOT NULL THEN
    SELECT d.location_id, d.location_name, d.location_type INTO NEW.location_id, NEW.location_name, NEW.location_type
    FROM public.review_drafts d WHERE d.id = NEW.draft_id;
    NEW.location_name := coalesce(NEW.location_name, ''); NEW.location_type := coalesce(NEW.location_type, '');
  END IF;
  IF NEW.location_id IS NULL AND NEW.location_type = '' AND NEW.destination_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT br.id, coalesce(nullif(br.display_name, ''), br.name), br.location_type INTO NEW.location_id, NEW.location_name, NEW.location_type
    FROM public.review_platforms rp JOIN public.branches br ON br.id = rp.branch_id
    WHERE rp.id = NEW.destination_id::uuid AND rp.business_id = NEW.business_id;
    NEW.location_name := coalesce(NEW.location_name, ''); NEW.location_type := coalesce(NEW.location_type, '');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS growth_event_location ON public.growth_events;
CREATE TRIGGER growth_event_location BEFORE INSERT ON public.growth_events FOR EACH ROW EXECUTE FUNCTION public.growth_event_location();

CREATE OR REPLACE FUNCTION public.review_lifecycle_events() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE sid uuid; p jsonb;
BEGIN
 IF TG_TABLE_NAME='review_drafts' THEN
  sid:=coalesce(NEW.generation_request_id,NEW.id);
  INSERT INTO public.growth_events(business_id,event,session_id,draft_id,created_at) VALUES(NEW.business_id,'review_generated',sid,NEW.id,NEW.created_at) ON CONFLICT DO NOTHING;
  IF NEW.location_id IS NOT NULL OR NEW.location_type<>'' THEN
   UPDATE public.growth_events SET location_id=NEW.location_id,location_name=NEW.location_name,location_type=NEW.location_type WHERE session_id=sid AND location_id IS NULL AND location_type='';
  END IF;
 ELSE
  INSERT INTO public.growth_events(business_id,event,session_id,created_at) VALUES(NEW.business_id,'review_started',NEW.request_id,NEW.created_at) ON CONFLICT DO NOTHING;
  IF NEW.status='failed' THEN
   INSERT INTO public.growth_events(business_id,event,session_id,created_at) VALUES(NEW.business_id,'review_generation_failed',NEW.request_id,NEW.updated_at) ON CONFLICT DO NOTHING;
  END IF;
  p:=NEW.draft_payload;
  IF p IS NOT NULL AND (coalesce(p->>'location_id','')<>'' OR coalesce(p->>'location_type','')<>'') THEN
   UPDATE public.growth_events SET location_id=nullif(p->>'location_id','')::uuid,location_name=left(coalesce(p->>'location_name',''),120),location_type=left(coalesce(p->>'location_type',''),40) WHERE session_id=NEW.request_id AND location_id IS NULL AND location_type='';
  END IF;
 END IF;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.finish_review_generation(_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE j public.review_generation_jobs; d public.review_drafts; p jsonb; r jsonb;
BEGIN
 SELECT * INTO j FROM public.review_generation_jobs WHERE request_id=_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF j.status='succeeded' THEN RETURN j.result; END IF;
 IF j.status<>'generated' OR j.draft_payload IS NULL THEN RAISE EXCEPTION 'No complete answer to save'; END IF;
 p:=j.draft_payload;
 INSERT INTO public.review_drafts(id,client_token,business_id,rating,services,sub_services,staff_name,language,tone,length,experience,checklist,similarity,draft,source,answers,generation_request_id,location_id,location_name,location_type,location_note)
 VALUES((p->>'id')::uuid,(p->>'client_token')::uuid,j.business_id,(p->>'rating')::int,ARRAY(SELECT jsonb_array_elements_text(p->'services')),ARRAY(SELECT jsonb_array_elements_text(p->'sub_services')),p->>'staff_name',p->>'language',p->>'tone',p->>'length',p->>'experience',ARRAY(SELECT jsonb_array_elements_text(p->'checklist')),(p->>'similarity')::real,p->>'draft',p->>'source',p->'answers',j.request_id,
  nullif(p->>'location_id','')::uuid,left(coalesce(p->>'location_name',''),120),left(coalesce(p->>'location_type',''),40),left(coalesce(p->>'location_note',''),120))
 ON CONFLICT(generation_request_id) WHERE generation_request_id IS NOT NULL DO NOTHING;
 SELECT * INTO STRICT d FROM public.review_drafts WHERE generation_request_id=j.request_id AND business_id=j.business_id;
 r:=jsonb_build_object('generation_request_id',j.request_id,'review_id',d.id,'business_id',d.business_id,'user_id',j.user_id,'generated_review',d.draft,'language',d.language,'tone',d.tone,'provider',j.provider,'status','succeeded','created_at',d.created_at,'review',d.draft,'draftId',d.id,'token',d.client_token);
 UPDATE public.review_generation_jobs SET status='succeeded',result=r,error=NULL,updated_at=now() WHERE request_id=j.request_id;
 RETURN r;
END $function$;

DROP FUNCTION public.record_review_link_open(text, text, uuid);
CREATE FUNCTION public.record_review_link_open(_business_id text, _destination text, _session uuid, _location uuid DEFAULT NULL)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE pk text; pn text; lid uuid; lname text:=''; ltype text:='';
BEGIN
 IF _session IS NULL OR NOT public.business_publicly_listed(_business_id) OR public.view_as_active_for(_business_id) THEN RETURN false; END IF;
 IF _destination IN ('google','default') THEN
  IF _destination='google' THEN
   IF NOT EXISTS(SELECT 1 FROM public.businesses WHERE id=_business_id AND (nullif(google_place_id,'') IS NOT NULL OR nullif(manual_review_url,'') IS NOT NULL)) THEN RETURN false; END IF;
  ELSE
   IF NOT EXISTS(SELECT 1 FROM public.public_default_review_platform() WHERE enabled) OR EXISTS(SELECT 1 FROM public.public_review_destinations(_business_id)) OR EXISTS(SELECT 1 FROM public.businesses WHERE id=_business_id AND (nullif(google_place_id,'') IS NOT NULL OR nullif(manual_review_url,'') IS NOT NULL)) THEN RETURN false; END IF;
  END IF;
  pk:='google'; pn:='Google';
 ELSE
  SELECT platform_key,display_name,location_id INTO pk,pn,lid FROM public.public_review_destinations(_business_id) WHERE destination_id::text=_destination;
  IF NOT FOUND THEN RETURN false; END IF;
 END IF;
 -- A link that belongs to one location always counts for that location; otherwise the customer's chosen location is used.
 lid:=coalesce(lid,_location);
 IF lid IS NOT NULL THEN
  SELECT coalesce(nullif(display_name,''),name),location_type INTO lname,ltype FROM public.branches WHERE id=lid AND business_id=_business_id AND public.location_customer_visible(id);
  IF NOT FOUND THEN lid:=NULL; lname:=''; ltype:=''; END IF;
 END IF;
 INSERT INTO public.growth_events(business_id,event,session_id,platform_key,destination_id,platform_name,location_id,location_name,location_type) VALUES(_business_id,'review_selected',_session,pk,_destination,pn,lid,lname,ltype),(_business_id,'review_platform_open',_session,pk,_destination,pn,lid,lname,ltype) ON CONFLICT DO NOTHING;
 RETURN true;
END $function$;
REVOKE ALL ON FUNCTION public.record_review_link_open(text, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_review_link_open(text, text, uuid, uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_review_link_return(_business_id text, _destination text, _session uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE e public.growth_events%ROWTYPE;
BEGIN
 IF NOT public.business_publicly_listed(_business_id) OR public.view_as_active_for(_business_id) THEN RETURN false; END IF;
 SELECT * INTO e FROM public.growth_events WHERE business_id=_business_id AND session_id=_session AND destination_id=_destination AND event='review_platform_open' AND draft_id IS NULL;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.growth_events(business_id,event,session_id,platform_key,destination_id,platform_name,location_id,location_name,location_type) VALUES(e.business_id,'review_returned',e.session_id,e.platform_key,e.destination_id,e.platform_name,e.location_id,e.location_name,e.location_type) ON CONFLICT DO NOTHING;
 RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION public.review_location_report(_business_id text DEFAULT NULL, _since timestamptz DEFAULT '2000-01-01 00:00:00+00', _until timestamptz DEFAULT now(), _platform text DEFAULT '')
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE result jsonb;
BEGIN
 IF _business_id IS NULL THEN
  IF NOT public.has_role((SELECT auth.uid()),'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
 ELSIF NOT public.can_manage_business(_business_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
 IF _since>_until OR char_length(coalesce(_platform,''))>40 THEN RAISE EXCEPTION 'Invalid range'; END IF;
 WITH ev AS (
   SELECT *, coalesce(location_id::text, CASE WHEN location_type='other' THEN 'other' ELSE 'none' END) AS lkey
   FROM public.growth_events
   WHERE session_id IS NOT NULL AND (_business_id IS NULL OR business_id=_business_id) AND created_at BETWEEN _since AND _until
     AND (coalesce(_platform,'')='' OR platform_key=_platform)),
 loc AS (
   SELECT business_id, lkey, max(location_name) AS snap_name, max(location_type) AS snap_type,
     count(DISTINCT session_id) AS sessions,
     count(DISTINCT session_id) FILTER(WHERE event='review_generated') AS generated,
     count(DISTINCT session_id) FILTER(WHERE event='review_copied') AS copied,
     count(*) FILTER(WHERE event='review_platform_open') AS opens,
     count(*) FILTER(WHERE event='review_returned') AS returned,
     count(*) FILTER(WHERE event='review_submission_confirmed') AS confirmed,
     count(DISTINCT session_id) FILTER(WHERE event='review_submission_confirmed') AS confirmed_sessions,
     count(*) FILTER(WHERE event IN ('review_generation_failed','review_copy_failed','review_open_failed')) AS failed
   FROM ev GROUP BY business_id, lkey ORDER BY count(DISTINCT session_id) DESC LIMIT 500),
 plat AS (
   SELECT business_id, lkey, platform_key, max(platform_name) AS platform_name,
     count(*) FILTER(WHERE event='review_copied') AS copied,
     count(*) FILTER(WHERE event='review_platform_open') AS opens,
     count(*) FILTER(WHERE event='review_submission_confirmed') AS confirmed
   FROM ev WHERE destination_id<>'' GROUP BY business_id, lkey, platform_key),
 scope AS (SELECT * FROM public.branches WHERE deleted_at IS NULL AND (_business_id IS NULL OR business_id=_business_id))
 SELECT jsonb_build_object(
   'locations', coalesce((SELECT jsonb_agg(jsonb_build_object(
       'business_id', l.business_id, 'business_name', coalesce(b.name,'Deleted business'), 'key', l.lkey,
       'name', coalesce(nullif(br.display_name,''), br.name, nullif(l.snap_name,''), CASE l.lkey WHEN 'other' THEN 'Other / not listed' WHEN 'none' THEN 'No location recorded' ELSE 'Removed location' END),
       'type', coalesce(br.location_type, l.snap_type, ''), 'custom_type', coalesce(br.custom_type,''),
       'removed', (l.lkey NOT IN ('other','none') AND (br.id IS NULL OR br.deleted_at IS NOT NULL)),
       'sessions', l.sessions, 'generated', l.generated, 'copied', l.copied, 'opens', l.opens, 'returned', l.returned,
       'confirmed', l.confirmed, 'confirmed_sessions', l.confirmed_sessions, 'failed', l.failed,
       'platforms', coalesce((SELECT jsonb_agg(jsonb_build_object('platform_key',p.platform_key,'platform_name',p.platform_name,'copied',p.copied,'opens',p.opens,'confirmed',p.confirmed) ORDER BY p.platform_name) FROM plat p WHERE p.business_id=l.business_id AND p.lkey=l.lkey),'[]'::jsonb)
     ) ORDER BY l.sessions DESC, l.lkey)
     FROM loc l LEFT JOIN public.branches br ON br.id::text=l.lkey LEFT JOIN public.businesses b ON b.id=l.business_id),'[]'::jsonb),
   'summary', jsonb_build_object(
     'total', (SELECT count(*) FROM scope),
     'active', (SELECT count(*) FROM scope WHERE is_active AND archived_at IS NULL),
     'inactive', (SELECT count(*) FROM scope WHERE NOT is_active OR archived_at IS NOT NULL),
     'service_areas', (SELECT count(*) FROM scope WHERE location_type='service_area'),
     'hidden', (SELECT count(*) FROM scope WHERE NOT show_on_review_page OR NOT collect_reviews),
     'businesses_using', (SELECT count(DISTINCT business_id) FROM scope),
     'config_errors', (SELECT count(*) FROM scope s JOIN public.businesses b ON b.id=s.business_id
        WHERE public.location_customer_visible(s.id)
          AND nullif(b.google_place_id,'') IS NULL AND nullif(b.manual_review_url,'') IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.review_platforms rp WHERE rp.business_id=s.business_id AND rp.enabled AND (rp.branch_id IS NULL OR rp.branch_id=s.id) AND coalesce(nullif(rp.direct_review_url,''),nullif(rp.profile_url,'')) IS NOT NULL)),
     'tracking_failures', (SELECT count(*) FROM ev WHERE event IN ('review_generation_failed','review_copy_failed','review_open_failed'))),
   'businesses', CASE WHEN _business_id IS NULL THEN coalesce((SELECT jsonb_agg(x ORDER BY (x->>'locations')::int DESC) FROM (
       SELECT jsonb_build_object('business_id', s.business_id, 'business_name', coalesce(max(b.name),'Deleted business'), 'locations', count(*), 'service_areas', count(*) FILTER(WHERE s.location_type='service_area'), 'visible', count(*) FILTER(WHERE public.location_customer_visible(s.id))) AS x
       FROM scope s LEFT JOIN public.businesses b ON b.id=s.business_id GROUP BY s.business_id ORDER BY count(*) DESC LIMIT 200) q),'[]'::jsonb) ELSE '[]'::jsonb END
 ) INTO result;
 RETURN result;
END $function$;
REVOKE ALL ON FUNCTION public.review_location_report(text, timestamptz, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_location_report(text, timestamptz, timestamptz, text) TO authenticated, service_role;