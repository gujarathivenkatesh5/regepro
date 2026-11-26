CREATE OR REPLACE FUNCTION public.save_business_setup(_business_id text, _business jsonb, _team jsonb, _services jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link text;
  v_review_url text;
  v_custom_type text;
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

  UPDATE public.businesses SET
    name = trim(_business->>'name'),
    location = trim(_business->>'location'),
    business_type = trim(_business->>'business_type'),
    custom_business_type_name = trim(v_custom_type),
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
    updated_at = now()
  WHERE id = _business_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  DELETE FROM public.business_team WHERE business_id = _business_id;
  INSERT INTO public.business_team (business_id, name, gender, role, position)
  SELECT _business_id, trim(x.row->>'name'), coalesce(x.row->>'gender', ''), coalesce(x.row->>'role', ''), (x.ordinality - 1)::integer
  FROM jsonb_array_elements(_team) WITH ORDINALITY AS x(row, ordinality);

  DELETE FROM public.business_services WHERE business_id = _business_id;
  INSERT INTO public.business_services (business_id, emoji, name, description, service_type, service_category, sub_services, position)
  SELECT _business_id, coalesce(x.row->>'emoji', '⭐'), trim(x.row->>'name'), coalesce(x.row->>'description', ''),
    x.row->>'service_type', x.row->>'service_category',
    ARRAY(SELECT jsonb_array_elements_text(coalesce(x.row->'sub_services', '[]'::jsonb))), (x.ordinality - 1)::integer
  FROM jsonb_array_elements(_services) WITH ORDINALITY AS x(row, ordinality);
END;
$$;
REVOKE ALL ON FUNCTION public.save_business_setup(text, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_business_setup(text, jsonb, jsonb, jsonb) TO authenticated, service_role;