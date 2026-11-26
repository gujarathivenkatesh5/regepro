DROP POLICY IF EXISTS "Anyone reads category settings" ON public.industry_category_settings;
CREATE POLICY "Signed-in users read category settings" ON public.industry_category_settings
  FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.industry_category_settings FROM anon;