CREATE TABLE public.qr_design_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  category text NOT NULL DEFAULT 'any' CHECK (category ~ '^[a-z0-9_]{1,40}$'),
  collection text NOT NULL DEFAULT '' CHECK (char_length(collection) <= 60),
  visibility text NOT NULL DEFAULT 'global' CHECK (visibility IN ('global','industry','subcategory','private')),
  industries text[] NOT NULL DEFAULT '{}' CHECK (cardinality(industries) <= 100),
  subcategories text[] NOT NULL DEFAULT '{}' CHECK (cardinality(subcategories) <= 300),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unpublished','archived')),
  featured boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  size_preset text NOT NULL DEFAULT 'cr80',
  width_mm numeric(6,2) NOT NULL CHECK (width_mm BETWEEN 20 AND 300),
  height_mm numeric(6,2) NOT NULL CHECK (height_mm BETWEEN 20 AND 300),
  orientation text NOT NULL DEFAULT 'landscape' CHECK (orientation IN ('landscape','portrait')),
  double_sided boolean NOT NULL DEFAULT true,
  design jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(design::text) < 1500000),
  published_version integer NOT NULL DEFAULT 0,
  published_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  updated_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX qr_design_templates_name_uidx ON public.qr_design_templates (lower(btrim(name))) WHERE status <> 'archived';
CREATE INDEX qr_design_templates_status_idx ON public.qr_design_templates (status, category);

CREATE TABLE public.qr_design_template_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.qr_design_templates(id) ON DELETE CASCADE,
  version integer NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  size_preset text NOT NULL,
  width_mm numeric(6,2) NOT NULL,
  height_mm numeric(6,2) NOT NULL,
  orientation text NOT NULL,
  double_sided boolean NOT NULL,
  design jsonb NOT NULL,
  published_by uuid,
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, version)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.qr_design_templates TO authenticated;
GRANT ALL ON public.qr_design_templates TO service_role;
GRANT SELECT ON public.qr_design_template_versions TO authenticated;
GRANT ALL ON public.qr_design_template_versions TO service_role;
ALTER TABLE public.qr_design_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_design_template_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Master admin reads QR templates" ON public.qr_design_templates FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Master admin adds QR templates" ON public.qr_design_templates FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Master admin edits QR templates" ON public.qr_design_templates FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Master admin deletes QR templates" ON public.qr_design_templates FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Master admin reads QR template versions" ON public.qr_design_template_versions FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Saved business cards remember the official template + version they started from.
ALTER TABLE public.print_card_designs
  ADD COLUMN global_template_id uuid REFERENCES public.qr_design_templates(id) ON DELETE SET NULL,
  ADD COLUMN global_template_version integer;
CREATE INDEX print_card_designs_global_template_idx ON public.print_card_designs (global_template_id) WHERE global_template_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.hex_luminance(_hex text) RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE h text := lower(regexp_replace(coalesce(_hex, ''), '^#', '')); c numeric[]; i int; v numeric;
BEGIN
  IF h ~ '^[0-9a-f]{3}$' THEN h := substr(h,1,1)||substr(h,1,1)||substr(h,2,1)||substr(h,2,1)||substr(h,3,1)||substr(h,3,1); END IF;
  IF h !~ '^[0-9a-f]{6}$' THEN RETURN NULL; END IF;
  c := ARRAY[]::numeric[];
  FOR i IN 0..2 LOOP
    v := ('x' || substr(h, i * 2 + 1, 2))::bit(8)::int / 255.0;
    c := c || CASE WHEN v <= 0.03928 THEN v / 12.92 ELSE power((v + 0.055) / 1.055, 2.4) END;
  END LOOP;
  RETURN 0.2126 * c[1] + 0.7152 * c[2] + 0.0722 * c[3];
END $$;

-- Mirrors templatePublishProblems() in src/lib/print-card/model.ts.
CREATE OR REPLACE FUNCTION public.qr_template_problems(_design jsonb, _double_sided boolean) RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  allowed text[] := ARRAY['logo','business_logo','business_name','staff_name','department','department_name','action','website','business_website','phone','business_phone','email','address','instagram','facebook','tagline','qr_label','review_url','custom_heading','custom_description','qr_code'];
  problems text[] := '{}';
  el jsonb; sd text; t text; m text[]; nm text; has_qr boolean := false; lc numeric; lb numeric; ratio numeric;
BEGIN
  IF _design IS NULL OR _design->>'version' IS DISTINCT FROM '1' OR jsonb_typeof(_design->'front'->'elements') IS DISTINCT FROM 'array' THEN
    RETURN ARRAY['The design is empty or damaged.'];
  END IF;
  FOREACH sd IN ARRAY CASE WHEN _double_sided THEN ARRAY['front','back'] ELSE ARRAY['front'] END LOOP
    FOR el IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_design->sd->'elements') = 'array' THEN _design->sd->'elements' ELSE '[]'::jsonb END) LOOP
      IF coalesce(el->>'hidden', 'false') = 'true' THEN CONTINUE; END IF;
      nm := coalesce(el->>'name', 'element');
      IF el->>'type' = 'text' THEN
        t := coalesce(el->>'text', '');
        FOR m IN SELECT regexp_matches(t, '\{\{\s*([A-Za-z0-9_]*)\s*(\|[^{}]*)?\}\}', 'g') LOOP
          IF NOT (lower(m[1]) = ANY (allowed)) THEN
            problems := problems || format('%s: "%s" uses an unknown placeholder {{%s}}.', initcap(sd), nm, m[1]);
          END IF;
        END LOOP;
        IF regexp_replace(t, '\{\{\s*[A-Za-z0-9_]*\s*(\|[^{}]*)?\}\}', '', 'g') ~ '\{\{|\}\}' THEN
          problems := problems || format('%s: "%s" has an incomplete placeholder.', initcap(sd), nm);
        END IF;
      ELSIF el->>'type' = 'image' THEN
        IF coalesce(el->>'src', '') LIKE '{{%' AND el->>'src' NOT IN ('{{logo}}', '{{business_logo}}') THEN
          problems := problems || format('%s: image "%s" uses an unknown placeholder.', initcap(sd), nm);
        END IF;
      ELSIF el->>'type' = 'qr' THEN
        IF coalesce(el->>'qrSource', 'primary') <> 'secondary' THEN has_qr := true; END IF;
        IF coalesce((el->>'w')::numeric, 0) < 15 THEN
          problems := problems || format('%s: QR "%s" is smaller than 15 mm.', initcap(sd), nm);
        END IF;
        lc := public.hex_luminance(coalesce(el->>'qrColor', '#000000'));
        lb := public.hex_luminance(coalesce(el->>'qrBg', '#ffffff'));
        IF lc IS NULL OR lb IS NULL THEN
          problems := problems || format('%s: QR "%s" has an invalid colour.', initcap(sd), nm);
        ELSE
          ratio := (greatest(lc, lb) + 0.05) / (least(lc, lb) + 0.05);
          IF ratio < 4 THEN problems := problems || format('%s: QR "%s" colour and background are too similar.', initcap(sd), nm);
          ELSIF lc > lb THEN problems := problems || format('%s: QR "%s" is light on dark, which many phones cannot read.', initcap(sd), nm);
          END IF;
        END IF;
      END IF;
    END LOOP;
  END LOOP;
  IF NOT has_qr THEN problems := problems || 'The template has no visible QR code for the selected link.'::text; END IF;
  RETURN problems;
END $$;

CREATE OR REPLACE FUNCTION public.qr_design_templates_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'published' THEN RAISE EXCEPTION 'Unpublish or archive this template before deleting it.'; END IF;
    RETURN OLD;
  END IF;
  IF coalesce(current_setting('app.qr_template_publish', true), '') <> 'on' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status = 'published' THEN RAISE EXCEPTION 'Use Publish to publish a template.'; END IF;
      NEW.published_version := 0;
      NEW.published_at := NULL;
    ELSE
      IF NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'Use Publish to publish a template.'; END IF;
      IF NEW.published_version IS DISTINCT FROM OLD.published_version OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
        RAISE EXCEPTION 'Template versions change only when the template is published.';
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_at := now();
  END IF;
  NEW.updated_by := coalesce(auth.uid(), NEW.updated_by);
  RETURN NEW;
END $$;
CREATE TRIGGER qr_design_templates_guard_iu BEFORE INSERT OR UPDATE ON public.qr_design_templates FOR EACH ROW EXECUTE FUNCTION public.qr_design_templates_guard();
CREATE TRIGGER qr_design_templates_guard_d BEFORE DELETE ON public.qr_design_templates FOR EACH ROW EXECUTE FUNCTION public.qr_design_templates_guard();

-- One default template per QR category.
CREATE OR REPLACE FUNCTION public.qr_design_templates_single_default() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.is_default THEN
    UPDATE public.qr_design_templates SET is_default = false WHERE id <> NEW.id AND category = NEW.category AND is_default;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER qr_design_templates_single_default AFTER INSERT OR UPDATE OF is_default, category ON public.qr_design_templates FOR EACH ROW WHEN (NEW.is_default) EXECUTE FUNCTION public.qr_design_templates_single_default();

CREATE OR REPLACE FUNCTION public.publish_qr_template(_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.qr_design_templates; p text[]; v integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only the Master Admin can publish templates.'; END IF;
  SELECT * INTO r FROM public.qr_design_templates WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Template not found.'; END IF;
  IF r.status = 'archived' THEN RAISE EXCEPTION 'Restore this template before publishing it.'; END IF;
  p := public.qr_template_problems(r.design, r.double_sided);
  IF cardinality(p) > 0 THEN RAISE EXCEPTION 'Cannot publish: %', array_to_string(p, ' '); END IF;
  v := r.published_version + 1;
  INSERT INTO public.qr_design_template_versions (template_id, version, name, category, size_preset, width_mm, height_mm, orientation, double_sided, design, published_by)
  VALUES (r.id, v, r.name, r.category, r.size_preset, r.width_mm, r.height_mm, r.orientation, r.double_sided, r.design, auth.uid());
  PERFORM set_config('app.qr_template_publish', 'on', true);
  UPDATE public.qr_design_templates SET status = 'published', published_version = v, published_at = now() WHERE id = r.id;
  PERFORM set_config('app.qr_template_publish', '', true);
  INSERT INTO public.audit_logs (actor_id, action, details) VALUES (auth.uid(), 'qr_template.publish', jsonb_build_object('template', r.id, 'name', r.name, 'version', v));
  RETURN v;
END $$;
REVOKE EXECUTE ON FUNCTION public.publish_qr_template(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.publish_qr_template(uuid) TO authenticated;

-- Business template library: last published version of every template this business may use.
CREATE OR REPLACE FUNCTION public.qr_templates_for_business(_business_id text)
RETURNS TABLE (id uuid, version integer, name text, description text, category text, collection text, featured boolean, is_default boolean,
  size_preset text, width_mm numeric, height_mm numeric, orientation text, double_sided boolean, design jsonb, published_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cat text; sub text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_business(_business_id) THEN RAISE EXCEPTION 'Not allowed for this business.'; END IF;
  SELECT b.industry_category, b.industry_subcategory INTO cat, sub FROM public.businesses b WHERE b.id = _business_id;
  RETURN QUERY
    SELECT t.id, v.version, v.name, t.description, v.category, t.collection, t.featured, t.is_default,
      v.size_preset, v.width_mm, v.height_mm, v.orientation, v.double_sided, v.design, v.published_at
    FROM public.qr_design_templates t
    JOIN public.qr_design_template_versions v ON v.template_id = t.id AND v.version = t.published_version
    WHERE t.status = 'published'
      AND (t.visibility = 'global'
        OR (t.visibility = 'industry' AND cat IS NOT NULL AND cat = ANY (t.industries))
        OR (t.visibility = 'subcategory' AND sub IS NOT NULL AND sub = ANY (t.subcategories)))
    ORDER BY t.featured DESC, t.is_default DESC, v.published_at DESC
    LIMIT 500;
END $$;
REVOKE EXECUTE ON FUNCTION public.qr_templates_for_business(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.qr_templates_for_business(text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.qr_template_problems(jsonb, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.qr_template_problems(jsonb, boolean) TO authenticated;