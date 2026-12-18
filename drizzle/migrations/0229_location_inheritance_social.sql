ALTER TABLE public.branches
  ADD COLUMN parent_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  ADD COLUMN social jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX branches_parent_idx ON public.branches (parent_id) WHERE parent_id IS NOT NULL;

ALTER TABLE public.businesses ADD COLUMN default_social text NOT NULL DEFAULT ''
  CONSTRAINT businesses_default_social_check CHECK (default_social IN ('', 'facebook', 'instagram', 'youtube', 'twitter', 'linkedin', 'whatsapp'));
GRANT SELECT (default_social) ON public.businesses TO anon;

CREATE OR REPLACE FUNCTION public.branches_inherit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE k text; v jsonb; clean jsonb := '{}'::jsonb; val text;
BEGIN
  IF NEW.location_type <> 'service_area' THEN NEW.parent_id := NULL; END IF;
  IF NEW.parent_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.business_id IS DISTINCT FROM OLD.business_id) THEN
    IF NEW.parent_id = NEW.id OR NOT EXISTS (SELECT 1 FROM public.branches p WHERE p.id = NEW.parent_id AND p.business_id = NEW.business_id AND p.location_type <> 'service_area' AND p.deleted_at IS NULL AND p.archived_at IS NULL) THEN
      RAISE EXCEPTION 'Choose one of your own business locations as the parent location';
    END IF;
  END IF;
  IF NEW.social IS NULL OR jsonb_typeof(NEW.social) <> 'object' THEN RAISE EXCEPTION 'Social links are not valid'; END IF;
  FOR k, v IN SELECT * FROM jsonb_each(NEW.social) LOOP
    IF k NOT IN ('facebook', 'instagram', 'youtube', 'twitter', 'linkedin', 'whatsapp') OR jsonb_typeof(v) <> 'object' THEN RAISE EXCEPTION 'Social links are not valid'; END IF;
    IF v->>'mode' = 'off' THEN clean := clean || jsonb_build_object(k, jsonb_build_object('mode', 'off'));
    ELSIF v->>'mode' = 'own' THEN
      val := btrim(coalesce(v->>'value', ''));
      IF k = 'whatsapp' THEN
        IF val !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'Enter a valid WhatsApp phone number, not a URL.'; END IF;
      ELSIF val !~* '^https://[^[:space:]]{3,490}$' THEN RAISE EXCEPTION 'Social links must be full https:// links';
      END IF;
      clean := clean || jsonb_build_object(k, jsonb_build_object('mode', 'own', 'value', val));
    ELSE RAISE EXCEPTION 'Social links are not valid';
    END IF;
  END LOOP;
  NEW.social := clean;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.branches_inherit_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER branches_inherit_guard BEFORE INSERT OR UPDATE OF parent_id, social, location_type, business_id ON public.branches FOR EACH ROW EXECUTE FUNCTION public.branches_inherit_guard();

CREATE OR REPLACE FUNCTION public.public_review_locations(_business_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        -- The parent applies only while it is active and shown to customers.
        'parent', pr.id,
        'off', (SELECT coalesce(jsonb_agg(DISTINCT x.k), '[]'::jsonb) FROM (
                  SELECT rp.platform_key AS k FROM public.review_platforms rp WHERE rp.business_id = _business_id AND rp.branch_id = br.id AND NOT rp.enabled
                  UNION
                  SELECT rp.platform_key FROM public.review_platforms rp
                  WHERE pr.id IS NOT NULL AND rp.business_id = _business_id AND rp.branch_id = pr.id AND NOT rp.enabled
                    AND NOT EXISTS (SELECT 1 FROM public.review_platforms o WHERE o.business_id = _business_id AND o.branch_id = br.id AND o.platform_key = rp.platform_key)
                ) x),
        'social', coalesce(pr.social, '{}'::jsonb) || br.social
      ) ORDER BY br.is_default DESC, br.position, br.created_at)
      FROM public.branches br
      LEFT JOIN public.branches pr ON pr.id = br.parent_id AND br.location_type = 'service_area' AND pr.business_id = br.business_id
        AND pr.location_type <> 'service_area' AND public.location_customer_visible(pr.id)
      WHERE br.business_id = _business_id AND public.location_customer_visible(br.id)
    ), '[]'::jsonb))
  WHERE public.business_publicly_listed(_business_id)
$function$;