ALTER TABLE public.growth_events ADD COLUMN session_id uuid, ADD COLUMN draft_id uuid, ADD COLUMN platform_key text NOT NULL DEFAULT '', ADD COLUMN destination_id text NOT NULL DEFAULT '', ADD COLUMN platform_name text NOT NULL DEFAULT '';
ALTER TABLE public.review_drafts ADD COLUMN copied boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX growth_review_event_once ON public.growth_events(session_id, platform_key, destination_id, event) WHERE session_id IS NOT NULL;
CREATE INDEX growth_review_business_time ON public.growth_events(business_id, created_at DESC, id DESC) WHERE session_id IS NOT NULL;
CREATE INDEX growth_review_platform_time ON public.growth_events(platform_key, created_at DESC) WHERE session_id IS NOT NULL;
CREATE INDEX growth_review_draft ON public.growth_events(draft_id) WHERE draft_id IS NOT NULL;
CREATE INDEX growth_review_event_time ON public.growth_events(event, created_at DESC) WHERE session_id IS NOT NULL;
COMMENT ON COLUMN public.review_drafts.approved IS 'Legacy customer text acceptance; NOT submission or externally verified approval.';
COMMENT ON COLUMN public.review_drafts.google_opened IS 'Legacy Google open flag; new reporting uses per-destination growth_events.';
CREATE OR REPLACE FUNCTION public.review_lifecycle_events() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE sid uuid;
BEGIN
 IF TG_TABLE_NAME='review_drafts' THEN
  sid:=coalesce(NEW.generation_request_id,NEW.id);
  INSERT INTO public.growth_events(business_id,event,session_id,draft_id,created_at) VALUES(NEW.business_id,'review_generated',sid,NEW.id,NEW.created_at) ON CONFLICT DO NOTHING;
 ELSE
  INSERT INTO public.growth_events(business_id,event,session_id,created_at) VALUES(NEW.business_id,'review_started',NEW.request_id,NEW.created_at) ON CONFLICT DO NOTHING;
  IF NEW.status='failed' THEN
   INSERT INTO public.growth_events(business_id,event,session_id,created_at) VALUES(NEW.business_id,'review_generation_failed',NEW.request_id,NEW.updated_at) ON CONFLICT DO NOTHING;
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.review_lifecycle_events() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER review_draft_lifecycle AFTER INSERT ON public.review_drafts FOR EACH ROW EXECUTE FUNCTION public.review_lifecycle_events();
CREATE TRIGGER review_job_lifecycle AFTER INSERT OR UPDATE OF status ON public.review_generation_jobs FOR EACH ROW EXECUTE FUNCTION public.review_lifecycle_events();
INSERT INTO public.growth_events(business_id,event,session_id,draft_id,created_at) SELECT business_id,'review_generated',coalesce(generation_request_id,id),id,created_at FROM public.review_drafts ON CONFLICT DO NOTHING;
INSERT INTO public.growth_events(business_id,event,session_id,created_at) SELECT business_id,'review_started',request_id,created_at FROM public.review_generation_jobs ON CONFLICT DO NOTHING;
INSERT INTO public.growth_events(business_id,event,session_id,created_at) SELECT business_id,'review_generation_failed',request_id,updated_at FROM public.review_generation_jobs WHERE status='failed' ON CONFLICT DO NOTHING;
INSERT INTO public.growth_events(business_id,event,session_id,draft_id,platform_key,platform_name,created_at) SELECT business_id,'review_legacy_open',coalesce(generation_request_id,id),id,'google','Google',updated_at FROM public.review_drafts WHERE google_opened ON CONFLICT DO NOTHING;
INSERT INTO public.growth_events(business_id,event,session_id,draft_id,created_at) SELECT business_id,'review_legacy_accepted',coalesce(generation_request_id,id),id,updated_at FROM public.review_drafts WHERE approved ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION public.record_review_event(_business_id text,_id uuid,_token uuid,_destination text,_event text,_final_text text DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.review_drafts%ROWTYPE; sid uuid; pk text:=''; pn text:=''; dst text:=coalesce(_destination,''); start_at timestamptz;
BEGIN
 IF _event NOT IN ('review_selected','review_copied','review_platform_open','review_returned','review_instructions','review_submission_confirmed','review_copy_failed','review_open_failed') THEN RETURN false; END IF;
 IF char_length(coalesce(_final_text,''))>4000 THEN RETURN false; END IF;
 SELECT * INTO d FROM public.review_drafts WHERE id=_id AND client_token=_token AND business_id=_business_id FOR UPDATE;
 IF NOT FOUND OR NOT public.business_publicly_listed(_business_id) OR public.view_as_active_for(_business_id) THEN RETURN false; END IF;
 sid:=coalesce(d.generation_request_id,d.id);
 IF dst<>'' THEN
  IF dst IN ('google','default') THEN
   IF dst='google' THEN
    IF NOT EXISTS(SELECT 1 FROM public.businesses WHERE id=_business_id AND (nullif(google_place_id,'') IS NOT NULL OR nullif(manual_review_url,'') IS NOT NULL)) THEN RETURN false; END IF;
   ELSE
    IF NOT EXISTS(SELECT 1 FROM public.public_default_review_platform() WHERE enabled) OR EXISTS(SELECT 1 FROM public.public_review_destinations(_business_id)) OR EXISTS(SELECT 1 FROM public.businesses WHERE id=_business_id AND (nullif(google_place_id,'') IS NOT NULL OR nullif(manual_review_url,'') IS NOT NULL)) THEN RETURN false; END IF;
   END IF;
   pk:='google'; pn:='Google';
  ELSE
   SELECT platform_key,display_name INTO pk,pn FROM public.public_review_destinations(_business_id) WHERE destination_id::text=dst;
   IF NOT FOUND THEN RETURN false; END IF;
  END IF;
 ELSE
  IF _event NOT IN ('review_copied','review_copy_failed') THEN RETURN false; END IF;
 END IF;
 IF _event IN ('review_returned','review_submission_confirmed') AND NOT EXISTS(SELECT 1 FROM public.growth_events WHERE session_id=sid AND destination_id=dst AND event='review_platform_open') THEN RETURN false; END IF;
 IF dst<>'' THEN
  SELECT created_at INTO start_at FROM public.review_generation_jobs WHERE request_id=sid;
  IF start_at IS NOT NULL THEN
   INSERT INTO public.growth_events(business_id,event,session_id,draft_id,platform_key,destination_id,platform_name,created_at) VALUES(_business_id,'review_started',sid,d.id,pk,dst,pn,start_at) ON CONFLICT DO NOTHING;
  END IF;
  INSERT INTO public.growth_events(business_id,event,session_id,draft_id,platform_key,destination_id,platform_name,created_at) VALUES(_business_id,'review_generated',sid,d.id,pk,dst,pn,d.created_at) ON CONFLICT DO NOTHING;
  INSERT INTO public.growth_events(business_id,event,session_id,draft_id,platform_key,destination_id,platform_name) VALUES(_business_id,'review_selected',sid,d.id,pk,dst,pn) ON CONFLICT DO NOTHING;
 END IF;
 INSERT INTO public.growth_events(business_id,event,session_id,draft_id,platform_key,destination_id,platform_name) VALUES(_business_id,_event,sid,d.id,pk,dst,pn) ON CONFLICT DO NOTHING;
 IF _event='review_copied' THEN UPDATE public.review_drafts SET copied=true,final_text=coalesce(_final_text,final_text),updated_at=now() WHERE id=d.id; END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.record_review_event(text,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_review_event(text,uuid,uuid,text,text,text) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.mark_review_draft(_id uuid,_token uuid,_final_text text,_google_opened boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE bid text; ok boolean;
BEGIN
 SELECT business_id INTO bid FROM public.review_drafts WHERE id=_id AND client_token=_token;
 IF bid IS NULL THEN RETURN false; END IF;
 ok:=public.record_review_event(bid,_id,_token,'','review_copied',_final_text);
 IF ok AND coalesce(_google_opened,false) THEN PERFORM public.record_review_event(bid,_id,_token,'google','review_platform_open',NULL); END IF;
 RETURN ok;
END $$;
CREATE OR REPLACE FUNCTION public.review_tracking_report(_business_id text DEFAULT NULL,_since timestamptz DEFAULT '2000-01-01',_until timestamptz DEFAULT now(),_page integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result jsonb;
BEGIN
 IF _business_id IS NULL THEN
  IF NOT public.has_role((SELECT auth.uid()),'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
 ELSIF NOT public.can_manage_business(_business_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
 IF _since>_until OR _page<0 OR _page>100000 THEN RAISE EXCEPTION 'Invalid range'; END IF;
 WITH ev AS (SELECT * FROM public.growth_events WHERE session_id IS NOT NULL AND (_business_id IS NULL OR business_id=_business_id) AND created_at BETWEEN _since AND _until),
 totals AS (SELECT count(DISTINCT session_id) AS sessions,count(DISTINCT session_id) FILTER(WHERE event='review_generated') AS generated,count(DISTINCT session_id) FILTER(WHERE event='review_copied') AS copied,count(*) FILTER(WHERE event='review_platform_open') AS opens,count(*) FILTER(WHERE event='review_submission_confirmed') AS confirmed,count(*) FILTER(WHERE event IN ('review_generation_failed','review_copy_failed','review_open_failed')) AS failed,count(*) FILTER(WHERE event='review_legacy_open') AS legacy_opens,count(*) FILTER(WHERE event='review_legacy_accepted') AS legacy_accepted FROM ev),
 platforms AS (SELECT platform_key,platform_name,count(*) FILTER(WHERE event='review_generated') AS generated,count(*) FILTER(WHERE event='review_copied') AS copied,count(*) FILTER(WHERE event='review_platform_open') AS opens,count(*) FILTER(WHERE event='review_returned') AS returned,count(*) FILTER(WHERE event='review_submission_confirmed') AS confirmed,count(*) FILTER(WHERE event IN ('review_copy_failed','review_open_failed')) AS failed FROM ev WHERE destination_id<>'' GROUP BY platform_key,platform_name),
 businesses AS (SELECT ev.business_id,coalesce(b.name,'Deleted business') AS business_name,count(DISTINCT session_id) AS sessions,count(DISTINCT session_id) FILTER(WHERE event='review_generated') AS generated,count(DISTINCT session_id) FILTER(WHERE event='review_copied') AS copied,count(*) FILTER(WHERE event='review_platform_open') AS opens,count(*) FILTER(WHERE event='review_submission_confirmed') AS confirmed FROM ev LEFT JOIN public.businesses b ON b.id=ev.business_id GROUP BY ev.business_id,b.name),
 history AS (SELECT id,business_id,event,session_id,draft_id,platform_key,destination_id,platform_name,created_at FROM ev ORDER BY created_at DESC,id DESC LIMIT 50 OFFSET _page*50)
 SELECT jsonb_build_object('totals',(SELECT to_jsonb(t) FROM totals t),'platforms',coalesce((SELECT jsonb_agg(p ORDER BY platform_name) FROM platforms p),'[]'::jsonb),'businesses',coalesce((SELECT jsonb_agg(b ORDER BY business_name) FROM businesses b),'[]'::jsonb),'history',coalesce((SELECT jsonb_agg(h ORDER BY created_at DESC,id DESC) FROM history h),'[]'::jsonb),'eventCount',(SELECT count(*) FROM ev)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.review_tracking_report(text,timestamptz,timestamptz,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_tracking_report(text,timestamptz,timestamptz,integer) TO authenticated,service_role;