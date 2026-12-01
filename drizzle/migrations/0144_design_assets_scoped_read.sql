CREATE OR REPLACE FUNCTION public.can_read_design_asset(_name text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  folder text := split_part(_name, '/', 1);
  needle text := '"asset:' || _name || '"';
BEGIN
  IF auth.uid() IS NULL OR _name IS NULL OR _name = '' THEN RETURN false; END IF;
  IF folder <> 'official' THEN RETURN public.can_manage_business(folder); END IF;
  IF public.has_role(auth.uid(), 'admin') THEN RETURN true; END IF;
  -- A saved design of a business the caller manages uses this image
  IF EXISTS (
    SELECT 1 FROM (SELECT d.business_id FROM public.print_card_designs d WHERE strpos(d.design::text, needle) > 0) m
    WHERE public.can_manage_business(m.business_id)
  ) THEN RETURN true; END IF;
  -- A published official template using this image is shared with a business the caller manages
  RETURN EXISTS (
    SELECT 1
    FROM (
      SELECT t.visibility, t.industries, t.subcategories, t.business_ids
      FROM public.qr_design_templates t
      JOIN public.qr_design_template_versions v ON v.template_id = t.id AND v.version = t.published_version
      WHERE t.status = 'published' AND strpos(v.design::text, needle) > 0
    ) tm
    JOIN public.businesses b ON (
      tm.visibility = 'global'
      OR (tm.visibility = 'industry' AND b.industry_category = ANY (tm.industries))
      OR (tm.visibility = 'subcategory' AND b.industry_subcategory = ANY (tm.subcategories))
      OR (tm.visibility = 'businesses' AND b.id = ANY (tm.business_ids))
    )
    WHERE public.can_manage_business(b.id)
  );
END $$;
REVOKE EXECUTE ON FUNCTION public.can_read_design_asset(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_read_design_asset(text) TO authenticated;

DROP POLICY IF EXISTS "Design assets read" ON storage.objects;
CREATE POLICY "Design assets read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'design-assets' AND public.can_read_design_asset(name));