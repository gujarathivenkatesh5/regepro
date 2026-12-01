-- ---------- design categories ----------
CREATE TABLE public.design_categories (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{1,40}$'),
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
  group_key text NOT NULL DEFAULT 'custom' CHECK (group_key ~ '^[a-z0-9_]{1,40}$'),
  sort integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  default_unit text NOT NULL DEFAULT 'mm' CHECK (default_unit IN ('mm','cm','in','px','pt')),
  default_width numeric(12,4) NOT NULL CHECK (default_width > 0),
  default_height numeric(12,4) NOT NULL CHECK (default_height > 0),
  default_dpi integer NOT NULL DEFAULT 300 CHECK (default_dpi BETWEEN 72 AND 1200),
  double_sided boolean NOT NULL DEFAULT false,
  is_digital boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX design_categories_group_idx ON public.design_categories (group_key, sort);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.design_categories TO authenticated;
GRANT ALL ON public.design_categories TO service_role;
ALTER TABLE public.design_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read design categories" ON public.design_categories FOR SELECT TO authenticated USING (active OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Master admin adds design categories" ON public.design_categories FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Master admin edits design categories" ON public.design_categories FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Master admin deletes design categories" ON public.design_categories FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER design_categories_touch BEFORE UPDATE ON public.design_categories FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.design_categories (key, label, group_key, sort, default_unit, default_width, default_height, default_dpi, double_sided, is_digital) VALUES
 ('nfc_card','NFC card','cards',10,'mm',85.6,53.98,300,true,false),
 ('business_card','Business card','cards',20,'mm',90,50,300,true,false),
 ('visiting_card','Visiting card','cards',30,'mm',90,55,300,true,false),
 ('pvc_card','PVC card','cards',40,'mm',85.6,53.98,300,true,false),
 ('qr_review_card','QR review card','cards',50,'mm',85.6,53.98,300,true,false),
 ('qr_display_card','QR display card','cards',60,'mm',100,150,300,false,false),
 ('digital_business_card','Digital business card','cards',70,'px',1050,600,300,false,true),
 ('employee_id_card','Employee ID card','cards',80,'mm',53.98,85.6,300,true,false),
 ('staff_id_card','Staff identity card','cards',90,'mm',53.98,85.6,300,true,false),
 ('loyalty_card','Loyalty card','cards',100,'mm',85.6,53.98,300,true,false),
 ('membership_card','Membership card','cards',110,'mm',85.6,53.98,300,true,false),
 ('appointment_card','Appointment card','cards',120,'mm',90,55,300,true,false),
 ('thank_you_card','Thank-you card','cards',130,'mm',105,148,300,true,false),
 ('gift_card','Gift card','cards',140,'mm',85.6,53.98,300,true,false),
 ('invitation_card','Invitation card','cards',150,'in',5,7,300,true,false),
 ('table_top_stand','Table-top QR stand','qr_display',10,'mm',100,150,300,true,false),
 ('restaurant_table_card','Restaurant table QR card','qr_display',20,'mm',100,150,300,false,false),
 ('table_tent','Table tent card','qr_display',30,'mm',100,210,300,true,false),
 ('countertop_display','Countertop QR display','qr_display',40,'mm',148,210,300,false,false),
 ('google_review_display','Google Review QR card','qr_display',50,'mm',100,150,300,false,false),
 ('smart_review_display','Smart AI Review QR card','qr_display',60,'mm',100,150,300,false,false),
 ('staff_review_display','Staff review QR display','qr_display',70,'mm',100,150,300,false,false),
 ('department_display','Department QR display','qr_display',80,'mm',100,150,300,false,false),
 ('nfc_tap_display','NFC tap display','qr_display',90,'mm',100,150,300,false,false),
 ('website_qr_display','Website QR display','qr_display',100,'mm',100,150,300,false,false),
 ('landing_qr_display','Landing page QR display','qr_display',110,'mm',100,150,300,false,false),
 ('enquiry_qr_display','Enquiry QR display','qr_display',120,'mm',100,150,300,false,false),
 ('forms_qr_display','Forms QR display','qr_display',130,'mm',100,150,300,false,false),
 ('emenu_qr_display','E-menu QR display','qr_display',140,'mm',100,150,300,false,false),
 ('custom_qr_display','Custom QR display','qr_display',150,'mm',100,150,300,false,false),
 ('poster','Poster','marketing',10,'mm',297,420,300,false,false),
 ('flyer','Flyer','marketing',20,'mm',148,210,300,false,false),
 ('pamphlet','Pamphlet','marketing',30,'mm',148,210,300,true,false),
 ('brochure','Brochure','marketing',40,'mm',297,210,300,true,false),
 ('banner','Banner','marketing',50,'in',24,72,150,false,false),
 ('flex','Flex design','marketing',60,'in',36,72,150,false,false),
 ('standee','Standee','marketing',70,'mm',800,2000,150,false,false),
 ('promo_graphic','Promotional graphic','marketing',80,'px',1200,1200,72,false,true),
 ('social_qr_creative','Social media QR creative','marketing',90,'px',1080,1080,72,false,true),
 ('digital_ad','Digital advertisement','marketing',100,'px',1200,628,72,false,true),
 ('event_invitation','Event invitation','marketing',110,'in',5,7,300,true,false),
 ('certificate','Certificate','marketing',120,'mm',297,210,300,false,false),
 ('campaign_material','Marketing campaign material','marketing',130,'mm',210,297,300,false,false),
 ('promo_card','Promotional card','marketing',140,'mm',99,210,300,true,false),
 ('sticker','Sticker','labels',10,'mm',50,50,300,false,false),
 ('product_label','Product label','labels',20,'in',3,2,300,false,false),
 ('barcode_label','Barcode label','labels',30,'mm',50,25,300,false,false),
 ('qr_label','QR label','labels',40,'mm',40,40,300,false,false),
 ('product_tag','Product tag','labels',50,'mm',50,90,300,true,false),
 ('price_tag','Price tag','labels',60,'mm',50,30,300,false,false),
 ('packaging_label','Packaging label','labels',70,'mm',100,70,300,false,false),
 ('packaging_design','Product packaging design','labels',80,'mm',300,200,300,false,false),
 ('shipping_label','Shipping label','labels',90,'in',4,6,300,false,false),
 ('custom_tag','Custom tag','labels',100,'mm',50,90,300,true,false),
 ('branding_sticker','Business branding sticker','labels',110,'mm',75,75,300,false,false),
 ('letterhead','Letterhead','office',10,'mm',210,297,300,false,false),
 ('receipt_invoice_qr','Receipt / invoice QR design','office',20,'mm',80,150,300,false,false),
 ('quotation','Quotation design','office',30,'mm',210,297,300,false,false),
 ('stationery','Business stationery','office',40,'mm',210,297,300,false,false),
 ('menu','Menu','office',50,'mm',210,297,300,true,false),
 ('price_list','Price list','office',60,'mm',210,297,300,false,false),
 ('catalogue','Catalogue','office',70,'mm',210,297,300,true,false),
 ('appointment_material','Appointment material','office',80,'mm',148,210,300,false,false),
 ('thank_you_material','Customer thank-you material','office',90,'mm',148,210,300,false,false),
 ('digital_qr_graphic','Digital QR graphic','digital',10,'px',1000,1000,72,false,true),
 ('website_qr_graphic','Website QR graphic','digital',20,'px',800,800,72,false,true),
 ('digital_promo_card','Digital promotional card','digital',30,'px',1080,1350,72,false,true),
 ('digital_invitation','Digital invitation','digital',40,'px',1080,1920,72,false,true),
 ('downloadable_promo','Downloadable promotional material','digital',50,'px',1240,1754,150,false,true),
 ('custom_print','Custom printable design','custom',10,'mm',210,297,300,false,false),
 ('custom_digital','Custom digital design','custom',20,'px',1080,1080,72,false,true);

-- ---------- size presets ----------
CREATE TABLE public.design_size_presets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  design_category text CHECK (design_category IS NULL OR design_category ~ '^[a-z0-9_]{1,40}$'),
  unit text NOT NULL DEFAULT 'mm' CHECK (unit IN ('mm','cm','in','px','pt')),
  width_value numeric(12,4) NOT NULL CHECK (width_value > 0),
  height_value numeric(12,4) NOT NULL CHECK (height_value > 0),
  width_mm numeric(10,4) NOT NULL CHECK (width_mm BETWEEN 5 AND 6000),
  height_mm numeric(10,4) NOT NULL CHECK (height_mm BETWEEN 5 AND 6000),
  orientation text NOT NULL DEFAULT 'landscape' CHECK (orientation IN ('landscape','portrait')),
  bleed_mm numeric(6,2) NOT NULL DEFAULT 3 CHECK (bleed_mm BETWEEN 0 AND 50),
  safe_mm numeric(6,2) NOT NULL DEFAULT 3 CHECK (safe_mm BETWEEN 0 AND 200),
  dpi integer NOT NULL DEFAULT 300 CHECK (dpi BETWEEN 72 AND 1200),
  double_sided boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX design_size_presets_name_uidx ON public.design_size_presets (coalesce(business_id, ''), lower(btrim(name)));
CREATE INDEX design_size_presets_business_idx ON public.design_size_presets (business_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.design_size_presets TO authenticated;
GRANT ALL ON public.design_size_presets TO service_role;
ALTER TABLE public.design_size_presets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read official and own size presets" ON public.design_size_presets FOR SELECT TO authenticated
  USING (business_id IS NULL OR public.can_manage_business(business_id));
CREATE POLICY "Add size presets" ON public.design_size_presets FOR INSERT TO authenticated
  WITH CHECK ((business_id IS NULL AND public.has_role(auth.uid(), 'admin')) OR (business_id IS NOT NULL AND public.can_manage_business(business_id)));
CREATE POLICY "Edit size presets" ON public.design_size_presets FOR UPDATE TO authenticated
  USING ((business_id IS NULL AND public.has_role(auth.uid(), 'admin')) OR (business_id IS NOT NULL AND public.can_manage_business(business_id)))
  WITH CHECK ((business_id IS NULL AND public.has_role(auth.uid(), 'admin')) OR (business_id IS NOT NULL AND public.can_manage_business(business_id)));
CREATE POLICY "Delete size presets" ON public.design_size_presets FOR DELETE TO authenticated
  USING ((business_id IS NULL AND public.has_role(auth.uid(), 'admin')) OR (business_id IS NOT NULL AND public.can_manage_business(business_id)));
CREATE TRIGGER design_size_presets_touch BEFORE UPDATE ON public.design_size_presets FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------- colour palettes ----------
CREATE TABLE public.design_palettes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  colors text[] NOT NULL CHECK (cardinality(colors) BETWEEN 1 AND 24),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX design_palettes_business_idx ON public.design_palettes (business_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.design_palettes TO authenticated;
GRANT ALL ON public.design_palettes TO service_role;
ALTER TABLE public.design_palettes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Managers read palettes" ON public.design_palettes FOR SELECT TO authenticated USING (public.can_manage_business(business_id));
CREATE POLICY "Managers add palettes" ON public.design_palettes FOR INSERT TO authenticated WITH CHECK (public.can_manage_business(business_id));
CREATE POLICY "Managers edit palettes" ON public.design_palettes FOR UPDATE TO authenticated USING (public.can_manage_business(business_id)) WITH CHECK (public.can_manage_business(business_id));
CREATE POLICY "Managers delete palettes" ON public.design_palettes FOR DELETE TO authenticated USING (public.can_manage_business(business_id));
CREATE TRIGGER design_palettes_touch BEFORE UPDATE ON public.design_palettes FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------- designs / templates: type, exact size, DPI ----------
ALTER TABLE public.print_card_designs
  ADD COLUMN design_category text NOT NULL DEFAULT 'nfc_card' CHECK (design_category ~ '^[a-z0-9_]{1,40}$'),
  ADD COLUMN unit text NOT NULL DEFAULT 'mm' CHECK (unit IN ('mm','cm','in','px','pt')),
  ADD COLUMN width_value numeric(12,4) CHECK (width_value IS NULL OR width_value > 0),
  ADD COLUMN height_value numeric(12,4) CHECK (height_value IS NULL OR height_value > 0),
  ADD COLUMN dpi integer NOT NULL DEFAULT 300 CHECK (dpi BETWEEN 72 AND 1200);
ALTER TABLE public.print_card_designs DROP CONSTRAINT print_card_designs_width_mm_check;
ALTER TABLE public.print_card_designs DROP CONSTRAINT print_card_designs_height_mm_check;
ALTER TABLE public.print_card_designs ADD CONSTRAINT print_card_designs_width_mm_check CHECK (width_mm BETWEEN 5 AND 6000);
ALTER TABLE public.print_card_designs ADD CONSTRAINT print_card_designs_height_mm_check CHECK (height_mm BETWEEN 5 AND 6000);
CREATE INDEX print_card_designs_category_idx ON public.print_card_designs (business_id, design_category);

ALTER TABLE public.qr_design_templates
  ADD COLUMN design_category text NOT NULL DEFAULT 'nfc_card' CHECK (design_category ~ '^[a-z0-9_]{1,40}$'),
  ADD COLUMN unit text NOT NULL DEFAULT 'mm' CHECK (unit IN ('mm','cm','in','px','pt')),
  ADD COLUMN width_value numeric(12,4) CHECK (width_value IS NULL OR width_value > 0),
  ADD COLUMN height_value numeric(12,4) CHECK (height_value IS NULL OR height_value > 0),
  ADD COLUMN dpi integer NOT NULL DEFAULT 300 CHECK (dpi BETWEEN 72 AND 1200),
  ADD COLUMN business_ids text[] NOT NULL DEFAULT '{}' CHECK (cardinality(business_ids) <= 500);
ALTER TABLE public.qr_design_templates DROP CONSTRAINT qr_design_templates_width_mm_check;
ALTER TABLE public.qr_design_templates DROP CONSTRAINT qr_design_templates_height_mm_check;
ALTER TABLE public.qr_design_templates DROP CONSTRAINT qr_design_templates_visibility_check;
ALTER TABLE public.qr_design_templates ADD CONSTRAINT qr_design_templates_width_mm_check CHECK (width_mm BETWEEN 5 AND 6000);
ALTER TABLE public.qr_design_templates ADD CONSTRAINT qr_design_templates_height_mm_check CHECK (height_mm BETWEEN 5 AND 6000);
ALTER TABLE public.qr_design_templates ADD CONSTRAINT qr_design_templates_visibility_check CHECK (visibility IN ('global','industry','subcategory','businesses','private'));
CREATE INDEX qr_design_templates_business_ids_idx ON public.qr_design_templates USING gin (business_ids);

ALTER TABLE public.qr_design_template_versions
  ADD COLUMN design_category text NOT NULL DEFAULT 'nfc_card',
  ADD COLUMN unit text NOT NULL DEFAULT 'mm',
  ADD COLUMN width_value numeric(12,4),
  ADD COLUMN height_value numeric(12,4),
  ADD COLUMN dpi integer NOT NULL DEFAULT 300;

-- A design type that is used by a saved design, template or preset can be hidden but not deleted.
CREATE OR REPLACE FUNCTION public.design_categories_guard_delete() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.print_card_designs WHERE design_category = OLD.key)
     OR EXISTS (SELECT 1 FROM public.qr_design_templates WHERE design_category = OLD.key)
     OR EXISTS (SELECT 1 FROM public.design_size_presets WHERE design_category = OLD.key) THEN
    RAISE EXCEPTION 'This design type is in use. Hide it instead of deleting it.';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER design_categories_guard_delete BEFORE DELETE ON public.design_categories FOR EACH ROW EXECUTE FUNCTION public.design_categories_guard_delete();

-- Mirrors templatePublishProblems() in src/lib/print-card/model.ts. A QR is optional (letterheads,
-- packaging), but every QR that is present must be large enough and dark-on-light.
CREATE OR REPLACE FUNCTION public.qr_template_problems(_design jsonb, _double_sided boolean) RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  allowed text[] := ARRAY['logo','business_logo','business_name','staff_name','department','department_name','action','website','business_website','phone','business_phone','email','address','business_address','instagram','facebook','tagline','qr_label','review_url','custom_heading','custom_description','qr_code'];
  problems text[] := '{}';
  el jsonb; sd text; t text; m text[]; nm text; lc numeric; lb numeric; ratio numeric;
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
  RETURN problems;
END $$;

CREATE OR REPLACE FUNCTION public.publish_qr_template(_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.qr_design_templates; p text[]; v integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only the Master Admin can publish templates.'; END IF;
  SELECT * INTO r FROM public.qr_design_templates WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Template not found.'; END IF;
  IF r.status = 'archived' THEN RAISE EXCEPTION 'Restore this template before publishing it.'; END IF;
  IF r.visibility = 'businesses' AND cardinality(r.business_ids) = 0 THEN RAISE EXCEPTION 'Choose at least one business before publishing.'; END IF;
  p := public.qr_template_problems(r.design, r.double_sided);
  IF cardinality(p) > 0 THEN RAISE EXCEPTION 'Cannot publish: %', array_to_string(p, ' '); END IF;
  v := r.published_version + 1;
  INSERT INTO public.qr_design_template_versions (template_id, version, name, category, size_preset, width_mm, height_mm, orientation, double_sided, design, published_by, design_category, unit, width_value, height_value, dpi)
  VALUES (r.id, v, r.name, r.category, r.size_preset, r.width_mm, r.height_mm, r.orientation, r.double_sided, r.design, auth.uid(), r.design_category, r.unit, r.width_value, r.height_value, r.dpi);
  PERFORM set_config('app.qr_template_publish', 'on', true);
  UPDATE public.qr_design_templates SET status = 'published', published_version = v, published_at = now() WHERE id = r.id;
  PERFORM set_config('app.qr_template_publish', '', true);
  INSERT INTO public.audit_logs (actor_id, action, details) VALUES (auth.uid(), 'qr_template.publish', jsonb_build_object('template', r.id, 'name', r.name, 'version', v));
  RETURN v;
END $$;
REVOKE EXECUTE ON FUNCTION public.publish_qr_template(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.publish_qr_template(uuid) TO authenticated;

DROP FUNCTION public.qr_templates_for_business(text);
CREATE FUNCTION public.qr_templates_for_business(_business_id text)
RETURNS TABLE (id uuid, version integer, name text, description text, category text, collection text, featured boolean, is_default boolean,
  size_preset text, width_mm numeric, height_mm numeric, orientation text, double_sided boolean, design jsonb, published_at timestamptz,
  design_category text, unit text, width_value numeric, height_value numeric, dpi integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cat text; sub text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_business(_business_id) THEN RAISE EXCEPTION 'Not allowed for this business.'; END IF;
  SELECT b.industry_category, b.industry_subcategory INTO cat, sub FROM public.businesses b WHERE b.id = _business_id;
  RETURN QUERY
    SELECT t.id, v.version, v.name, t.description, v.category, t.collection, t.featured, t.is_default,
      v.size_preset, v.width_mm, v.height_mm, v.orientation, v.double_sided, v.design, v.published_at,
      v.design_category, v.unit, v.width_value, v.height_value, v.dpi
    FROM public.qr_design_templates t
    JOIN public.qr_design_template_versions v ON v.template_id = t.id AND v.version = t.published_version
    WHERE t.status = 'published'
      AND (t.visibility = 'global'
        OR (t.visibility = 'industry' AND cat IS NOT NULL AND cat = ANY (t.industries))
        OR (t.visibility = 'subcategory' AND sub IS NOT NULL AND sub = ANY (t.subcategories))
        OR (t.visibility = 'businesses' AND _business_id = ANY (t.business_ids)))
    ORDER BY t.featured DESC, t.is_default DESC, v.published_at DESC
    LIMIT 500;
END $$;
REVOKE EXECUTE ON FUNCTION public.qr_templates_for_business(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.qr_templates_for_business(text) TO authenticated;

-- ---------- design images (private bucket design-assets) ----------
-- <business id>/<file>: that business's managers. official/<file>: readable when signed in, written by the Master Admin.
CREATE POLICY "Design assets read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'design-assets' AND ((storage.foldername(name))[1] = 'official' OR public.can_manage_business((storage.foldername(name))[1])));
CREATE POLICY "Design assets upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'design-assets' AND (((storage.foldername(name))[1] = 'official' AND public.has_role(auth.uid(), 'admin')) OR ((storage.foldername(name))[1] <> 'official' AND public.can_manage_business((storage.foldername(name))[1]))));
CREATE POLICY "Design assets delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'design-assets' AND (((storage.foldername(name))[1] = 'official' AND public.has_role(auth.uid(), 'admin')) OR ((storage.foldername(name))[1] <> 'official' AND public.can_manage_business((storage.foldername(name))[1]))));