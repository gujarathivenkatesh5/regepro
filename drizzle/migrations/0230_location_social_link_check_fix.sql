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
      ELSIF val !~* '^https://[^[:space:]]+$' OR char_length(val) NOT BETWEEN 11 AND 500 THEN RAISE EXCEPTION 'Social links must be full https:// links';
      END IF;
      clean := clean || jsonb_build_object(k, jsonb_build_object('mode', 'own', 'value', val));
    ELSE RAISE EXCEPTION 'Social links are not valid';
    END IF;
  END LOOP;
  NEW.social := clean;
  RETURN NEW;
END $function$;