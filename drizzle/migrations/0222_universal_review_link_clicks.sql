CREATE OR REPLACE FUNCTION public.record_review_link_open(_business_id text,_destination text,_session uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pk text; pn text;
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
  SELECT platform_key,display_name INTO pk,pn FROM public.public_review_destinations(_business_id) WHERE destination_id::text=_destination;
  IF NOT FOUND THEN RETURN false; END IF;
 END IF;
 INSERT INTO public.growth_events(business_id,event,session_id,platform_key,destination_id,platform_name) VALUES(_business_id,'review_selected',_session,pk,_destination,pn),(_business_id,'review_platform_open',_session,pk,_destination,pn) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.record_review_link_open(text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_review_link_open(text,text,uuid) TO anon,authenticated,service_role;