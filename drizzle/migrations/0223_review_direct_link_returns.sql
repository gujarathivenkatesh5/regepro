CREATE OR REPLACE FUNCTION public.record_review_link_return(_business_id text,_destination text,_session uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e public.growth_events%ROWTYPE;
BEGIN
 IF NOT public.business_publicly_listed(_business_id) OR public.view_as_active_for(_business_id) THEN RETURN false; END IF;
 SELECT * INTO e FROM public.growth_events WHERE business_id=_business_id AND session_id=_session AND destination_id=_destination AND event='review_platform_open' AND draft_id IS NULL;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.growth_events(business_id,event,session_id,platform_key,destination_id,platform_name) VALUES(e.business_id,'review_returned',e.session_id,e.platform_key,e.destination_id,e.platform_name) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.record_review_link_return(text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_review_link_return(text,text,uuid) TO anon,authenticated,service_role;