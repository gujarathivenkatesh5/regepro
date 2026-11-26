CREATE OR REPLACE FUNCTION public.save_business_setup(_business_id text, _business jsonb, _team jsonb, _services jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_link text;
  v_review_url text;
  v_custom_type text;
  v_models text[];
  v_structures text[];
  v_service_depts jsonb;
  v_qr_links jsonb;
BEGIN
  IF NOT public.can_manage_business(_business_id) THEN
    RAISE EXCEPTION 'You cannot edit this business';
  END IF;
  IF jsonb_typeof(_business) <> 'object' OR jsonb_typeof(_team) <> 'array' OR jsonb_typeof(_services) <> 'array' THEN
    RAISE EXCEPTION 'Business setup data is invalid';
  END IF;
  IF jsonb_array_length(_team) > 500 OR jsonb_array_length(_services) > 500 THEN
    RAISE EXCEPTION 'Business setup contains too many rows';
  END IF;
  IF length(trim(coalesce(_business->>'name', ''))) = 0 OR length(trim(coalesce(_business->>'location', ''))) = 0 OR length(trim(coalesce(_business->>'owner_name', ''))) = 0 OR length(trim(coalesce(_business->>'owner_gender', ''))) = 0 THEN
    RAISE EXCEPTION 'Business name, location and owner details are required';
  END IF;
  v_custom_type := coalesce(_business->>'custom_business_type_name', '');
  IF _business->>'business_type' = 'custom' AND length(trim(v_custom_type)) = 0 THEN
    RAISE EXCEPTION 'Enter a custom business type';
  END IF;
  v_review_url := coalesce(_business->>'manual_review_url', '');
  IF v_review_url <> '' AND v_review_url !~* '^https://[^[:space:]]+$' THEN
    RAISE EXCEPTION 'Google review link must start with https://';
  END IF;
  FOREACH v_link IN ARRAY ARRAY[
    coalesce(_business->>'facebook', ''), coalesce(_business->>'instagram', ''), coalesce(_business->>'youtube', ''),
    coalesce(_business->>'twitter', ''), coalesce(_business->>'whatsapp', ''), coalesce(_business->>'linkedin', ''),
    coalesce(_business->>'maps_direction_link', '')
  ] LOOP
    IF v_link <> '' AND v_link !~* '^https?://[^[:space:]]+$' THEN
      RAISE EXCEPTION 'Social and map links must start with http:// or https://';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_team) AS x(row) WHERE length(trim(coalesce(x.row->>'name', ''))) = 0) THEN
    RAISE EXCEPTION 'Every team member needs a name';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_services) AS x(row) WHERE length(trim(coalesce(x.row->>'name', ''))) = 0 OR coalesce(x.row->>'service_type', '') NOT IN ('repeat', 'one-time') OR coalesce(x.row->>'service_category', '') NOT IN ('General', 'Veg', 'Non-Veg')) THEN
    RAISE EXCEPTION 'Every service needs a valid name, type and category';
  END IF;
  v_models := ARRAY(SELECT left(trim(x), 60) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_business->'business_models') = 'array' THEN _business->'business_models' ELSE '[]'::jsonb END) x WHERE trim(x) <> '' LIMIT 40);
  v_structures := ARRAY(SELECT left(trim(x), 60) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_business->'operating_structures') = 'array' THEN _business->'operating_structures' ELSE '[]'::jsonb END) x WHERE trim(x) <> '' LIMIT 24);

  UPDATE public.businesses SET
    name = trim(_business->>'name'),
    location = trim(_business->>'location'),
    business_type = trim(_business->>'business_type'),
    custom_business_type_name = trim(v_custom_type),
    industry_category = nullif(left(trim(coalesce(_business->>'industry_category', '')), 60), ''),
    industry_subcategory = nullif(left(trim(coalesce(_business->>'industry_subcategory', '')), 60), ''),
    industry_item = nullif(left(trim(coalesce(_business->>'industry_item', '')), 120), ''),
    custom_subcategory = left(trim(coalesce(_business->>'custom_subcategory', '')), 80),
    business_models = v_models,
    operating_structures = v_structures,
    google_place_id = trim(coalesce(_business->>'google_place_id', '')),
    manual_review_url = trim(v_review_url),
    owner_name = trim(_business->>'owner_name'),
    owner_gender = trim(_business->>'owner_gender'),
    is_gender_specific = coalesce((_business->>'is_gender_specific')::boolean, false),
    logo_url = coalesce(_business->>'logo_url', ''),
    phone = trim(coalesce(_business->>'phone', '')),
    phone2 = trim(coalesce(_business->>'phone2', '')),
    phone3 = trim(coalesce(_business->>'phone3', '')),
    facebook = trim(coalesce(_business->>'facebook', '')),
    instagram = trim(coalesce(_business->>'instagram', '')),
    youtube = trim(coalesce(_business->>'youtube', '')),
    twitter = trim(coalesce(_business->>'twitter', '')),
    whatsapp = trim(coalesce(_business->>'whatsapp', '')),
    linkedin = trim(coalesce(_business->>'linkedin', '')),
    maps_direction_link = trim(coalesce(_business->>'maps_direction_link', '')),
    setup_completed = true,
    ai_onboarding = CASE WHEN ai_onboarding = 'not_started' THEN 'skipped' ELSE ai_onboarding END,
    updated_at = now()
  WHERE id = _business_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  -- Keep each staff QR link and service department across re-saves by matching on name.
  SELECT coalesce(jsonb_object_agg(k, d), '{}'::jsonb) INTO v_service_depts
  FROM (SELECT DISTINCT ON (lower(name)) lower(name) AS k, department_id AS d FROM public.business_services WHERE business_id = _business_id AND department_id IS NOT NULL) s;
  SELECT coalesce(jsonb_agg(jsonb_build_object('qr', q.id, 'name', lower(t.name))), '[]'::jsonb) INTO v_qr_links
  FROM public.review_qr_codes q JOIN public.business_team t ON t.id = q.team_member_id WHERE t.business_id = _business_id;

  DELETE FROM public.business_team WHERE business_id = _business_id;
  INSERT INTO public.business_team (business_id, name, gender, role, position)
  SELECT _business_id, trim(x.row->>'name'), coalesce(x.row->>'gender', ''), coalesce(x.row->>'role', ''), (x.ordinality - 1)::integer
  FROM jsonb_array_elements(_team) WITH ORDINALITY AS x(row, ordinality);

  UPDATE public.review_qr_codes q SET team_member_id = t.id
  FROM jsonb_array_elements(v_qr_links) l
  JOIN public.business_team t ON t.business_id = _business_id AND lower(t.name) = l->>'name'
  WHERE q.id = (l->>'qr')::uuid;

  DELETE FROM public.business_services WHERE business_id = _business_id;
  INSERT INTO public.business_services (business_id, emoji, name, description, service_type, service_category, sub_services, position, department_id)
  SELECT _business_id, coalesce(x.row->>'emoji', '⭐'), trim(x.row->>'name'), coalesce(x.row->>'description', ''),
    x.row->>'service_type', x.row->>'service_category',
    ARRAY(SELECT jsonb_array_elements_text(coalesce(x.row->'sub_services', '[]'::jsonb))), (x.ordinality - 1)::integer,
    nullif(v_service_depts->>lower(trim(x.row->>'name')), '')::uuid
  FROM jsonb_array_elements(_services) WITH ORDINALITY AS x(row, ordinality);
END;
$function$;