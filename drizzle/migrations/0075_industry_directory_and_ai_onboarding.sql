ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS industry_category text CHECK (industry_category IS NULL OR char_length(industry_category) <= 60),
  ADD COLUMN IF NOT EXISTS industry_subcategory text CHECK (industry_subcategory IS NULL OR char_length(industry_subcategory) <= 60),
  ADD COLUMN IF NOT EXISTS industry_item text CHECK (industry_item IS NULL OR char_length(industry_item) <= 120),
  ADD COLUMN IF NOT EXISTS custom_subcategory text NOT NULL DEFAULT '' CHECK (char_length(custom_subcategory) <= 80),
  ADD COLUMN IF NOT EXISTS business_models text[] NOT NULL DEFAULT '{}' CHECK (cardinality(business_models) <= 40),
  ADD COLUMN IF NOT EXISTS operating_structures text[] NOT NULL DEFAULT '{}' CHECK (cardinality(operating_structures) <= 24),
  ADD COLUMN IF NOT EXISTS ai_onboarding text NOT NULL DEFAULT 'not_started' CHECK (ai_onboarding IN ('not_started', 'configured', 'skipped'));

-- Businesses that already finished setup never see the new first step.
UPDATE public.businesses SET ai_onboarding = 'configured' WHERE setup_completed = true AND ai_onboarding = 'not_started';

CREATE TABLE public.industry_category_settings (
  category_id text PRIMARY KEY CHECK (char_length(category_id) BETWEEN 1 AND 60),
  enabled boolean NOT NULL DEFAULT true,
  label text CHECK (label IS NULL OR char_length(label) BETWEEN 1 AND 100),
  position integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.industry_category_settings TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.industry_category_settings TO authenticated;
GRANT ALL ON public.industry_category_settings TO service_role;
ALTER TABLE public.industry_category_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads category settings" ON public.industry_category_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admin manages category settings" ON public.industry_category_settings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

ALTER TABLE public.ai_platform_settings
  ADD COLUMN IF NOT EXISTS onboarding_ai_step text NOT NULL DEFAULT 'optional' CHECK (onboarding_ai_step IN ('required', 'optional', 'off')),
  ADD COLUMN IF NOT EXISTS new_business_byok boolean NOT NULL DEFAULT true;

-- What the setup screen needs to know; never exposes keys.
CREATE OR REPLACE FUNCTION public.ai_onboarding_state(_business_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
declare v_step text; v_status text; v_keys int; v_byok boolean;
begin
  if not public.can_manage_business(_business_id) then raise exception 'Not allowed'; end if;
  select coalesce(onboarding_ai_step, 'optional') into v_step from public.ai_platform_settings where id = 1;
  select ai_onboarding into v_status from public.businesses where id = _business_id;
  select count(*) into v_keys from public.ai_provider_keys where scope = 'business' and business_id = _business_id and active and last_test_ok is true;
  select coalesce((select allow_byok from public.business_ai_access where business_id = _business_id), false) into v_byok;
  return jsonb_build_object('step', coalesce(v_step, 'optional'), 'status', coalesce(v_status, 'not_started'), 'tested_keys', v_keys, 'byok_allowed', v_byok);
end $$;
REVOKE EXECUTE ON FUNCTION public.ai_onboarding_state(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_onboarding_state(text) TO authenticated;

-- Finish the AI step: "configured" needs at least one tested, active key of this business;
-- "skipped" is refused when the admin made the step required (unless own keys are not allowed for this business).
CREATE OR REPLACE FUNCTION public.set_ai_onboarding(_business_id text, _status text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare s jsonb;
begin
  if _status not in ('configured', 'skipped') then raise exception 'Invalid status'; end if;
  s := public.ai_onboarding_state(_business_id);
  if _status = 'configured' and (s->>'tested_keys')::int < 1 then
    raise exception 'Add an AI key and press Test first.';
  end if;
  if _status = 'skipped' and s->>'step' = 'required' and (s->>'byok_allowed')::boolean then
    raise exception 'Your administrator requires an AI key before setup.';
  end if;
  update public.businesses set ai_onboarding = _status, updated_at = now() where id = _business_id;
  return _status;
end $$;
REVOKE EXECUTE ON FUNCTION public.set_ai_onboarding(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_ai_onboarding(text, text) TO authenticated;

-- New businesses may add their own AI keys from the start when the admin policy says so.
CREATE OR REPLACE FUNCTION public.new_business_ai_access()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if coalesce((select new_business_byok from public.ai_platform_settings where id = 1), true) then
    insert into public.business_ai_access (business_id, allow_byok) values (new.id, true) on conflict (business_id) do nothing;
  end if;
  return new;
end $$;
REVOKE EXECUTE ON FUNCTION public.new_business_ai_access() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS businesses_new_ai_access ON public.businesses;
CREATE TRIGGER businesses_new_ai_access AFTER INSERT ON public.businesses FOR EACH ROW EXECUTE FUNCTION public.new_business_ai_access();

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
  CREATE TEMP TABLE IF NOT EXISTS _setup_team_keep (name text, old_id uuid) ON COMMIT DROP;
  CREATE TEMP TABLE IF NOT EXISTS _setup_service_keep (name text, department_id uuid) ON COMMIT DROP;
  DELETE FROM _setup_team_keep; DELETE FROM _setup_service_keep;
  INSERT INTO _setup_team_keep SELECT DISTINCT ON (lower(name)) lower(name), id FROM public.business_team WHERE business_id = _business_id;
  INSERT INTO _setup_service_keep SELECT DISTINCT ON (lower(name)) lower(name), department_id FROM public.business_services WHERE business_id = _business_id AND department_id IS NOT NULL;

  CREATE TEMP TABLE IF NOT EXISTS _setup_qr_links (qr_id uuid, member_name text) ON COMMIT DROP;
  DELETE FROM _setup_qr_links;
  INSERT INTO _setup_qr_links SELECT q.id, lower(t.name) FROM public.review_qr_codes q JOIN public.business_team t ON t.id = q.team_member_id WHERE t.business_id = _business_id;

  DELETE FROM public.business_team WHERE business_id = _business_id;
  INSERT INTO public.business_team (business_id, name, gender, role, position)
  SELECT _business_id, trim(x.row->>'name'), coalesce(x.row->>'gender', ''), coalesce(x.row->>'role', ''), (x.ordinality - 1)::integer
  FROM jsonb_array_elements(_team) WITH ORDINALITY AS x(row, ordinality);

  UPDATE public.review_qr_codes q SET team_member_id = t.id
  FROM _setup_qr_links l JOIN public.business_team t ON t.business_id = _business_id AND lower(t.name) = l.member_name
  WHERE q.id = l.qr_id;

  DELETE FROM public.business_services WHERE business_id = _business_id;
  INSERT INTO public.business_services (business_id, emoji, name, description, service_type, service_category, sub_services, position, department_id)
  SELECT _business_id, coalesce(x.row->>'emoji', '⭐'), trim(x.row->>'name'), coalesce(x.row->>'description', ''),
    x.row->>'service_type', x.row->>'service_category',
    ARRAY(SELECT jsonb_array_elements_text(coalesce(x.row->'sub_services', '[]'::jsonb))), (x.ordinality - 1)::integer,
    (SELECT k.department_id FROM _setup_service_keep k WHERE k.name = lower(trim(x.row->>'name')) LIMIT 1)
  FROM jsonb_array_elements(_services) WITH ORDINALITY AS x(row, ordinality);
END;
$function$;