CREATE OR REPLACE FUNCTION public.industry_category_settings_list()
RETURNS TABLE (category_id text, enabled boolean, label text, "position" integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT s.category_id, s.enabled, s.label, s.position
  FROM public.industry_category_settings s
  WHERE auth.uid() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.industry_category_settings_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.industry_category_settings_list() TO authenticated;
DROP POLICY IF EXISTS "Signed-in users read category settings" ON public.industry_category_settings;