-- Run through Lovable Cloud's privileged SQL tool; it ends with LOCATION_INHERIT_OK and rolls every fixture back.
-- Rule: Main Business → Location → Service Area. A service area uses its parent's settings only while the parent
-- is shown to customers; "off" never comes back; parents must be the business's own non-service-area locations.
DO $$
DECLARE actor uuid; main uuid; area uuid; other uuid; a jsonb;
BEGIN
  SELECT user_id INTO actor FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  INSERT INTO public.businesses(id, name, setup_completed, demo_end_date) VALUES ('LIS18TEST1', 'Disposable inherit', true, now() + interval '1 day'), ('LIS18TEST2', 'Disposable neighbour', true, now() + interval '1 day');
  INSERT INTO public.branches(business_id, name, social) VALUES ('LIS18TEST1', 'Main', '{"instagram":{"mode":"own","value":"https://instagram.com/main"},"facebook":{"mode":"off"}}') RETURNING id INTO main;
  INSERT INTO public.branches(business_id, name) VALUES ('LIS18TEST2', 'Elsewhere') RETURNING id INTO other;
  INSERT INTO public.branches(business_id, name, location_type, parent_id, social) VALUES ('LIS18TEST1', 'Area', 'service_area', main, '{"facebook":{"mode":"own","value":"https://facebook.com/area"},"whatsapp":{"mode":"own","value":"+919876543210"}}') RETURNING id INTO area;
  INSERT INTO public.review_platforms(business_id, branch_id, platform_key, name, direct_review_url, enabled) VALUES
    ('LIS18TEST1', main, 'zomato', 'Zomato', '', false), ('LIS18TEST1', main, 'justdial', 'Justdial', '', false), ('LIS18TEST1', area, 'justdial', 'Justdial', 'https://justdial.com/area', true);
  SELECT e INTO a FROM jsonb_array_elements(public.public_review_locations('LIS18TEST1')->'locations') e WHERE e->>'id' = area::text;
  IF a IS NULL OR a->>'parent' IS DISTINCT FROM main::text THEN RAISE EXCEPTION 'parent missing: %', a; END IF;
  IF a->'social'->'instagram'->>'value' <> 'https://instagram.com/main' OR a->'social'->'facebook'->>'value' <> 'https://facebook.com/area' THEN RAISE EXCEPTION 'social merge wrong: %', a->'social'; END IF;
  IF NOT (a->'off' ? 'zomato') OR (a->'off' ? 'justdial') THEN RAISE EXCEPTION 'off inheritance wrong: %', a->'off'; END IF;
  UPDATE public.branches SET show_on_review_page = false WHERE id = main;
  SELECT e INTO a FROM jsonb_array_elements(public.public_review_locations('LIS18TEST1')->'locations') e WHERE e->>'id' = area::text;
  IF a->>'parent' IS NOT NULL OR a->'social' ? 'instagram' OR a->'off' ? 'zomato' THEN RAISE EXCEPTION 'hidden parent still applied: %', a; END IF;
  BEGIN UPDATE public.branches SET parent_id = other WHERE id = area; RAISE EXCEPTION 'cross-business parent accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'Choose one of your own%' THEN RAISE; END IF; END;
  BEGIN UPDATE public.branches SET social = '{"whatsapp":{"mode":"own","value":"https://wa.me/919876543210"}}' WHERE id = area; RAISE EXCEPTION 'whatsapp link accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'Enter a valid WhatsApp%' THEN RAISE; END IF; END;
  BEGIN UPDATE public.branches SET social = '{"instagram":{"mode":"own","value":"http://insecure.example"}}' WHERE id = area; RAISE EXCEPTION 'non-https accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'Social links must be%' THEN RAISE; END IF; END;
  UPDATE public.branches SET location_type = 'online' WHERE id = area;
  IF (SELECT parent_id FROM public.branches WHERE id = area) IS NOT NULL THEN RAISE EXCEPTION 'non service area kept a parent'; END IF;
  UPDATE public.branches SET location_type = 'service_area', parent_id = main WHERE id = area;
  DELETE FROM public.branches WHERE id = main;
  IF (SELECT parent_id FROM public.branches WHERE id = area) IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.branches WHERE id = area AND deleted_at IS NULL) THEN RAISE EXCEPTION 'deleting the parent damaged the service area'; END IF;
  RAISE EXCEPTION 'LOCATION_INHERIT_OK';
END $$;
