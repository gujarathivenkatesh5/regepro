CREATE OR REPLACE FUNCTION public.landing_business_open(_business_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM businesses b WHERE b.id::text = _business_id AND b.deleted_at IS NULL AND b.account_status NOT IN ('suspended','archived','inactive'))
$$;
REVOKE ALL ON FUNCTION public.landing_business_open(text) FROM public;
GRANT EXECUTE ON FUNCTION public.landing_business_open(text) TO anon, authenticated, service_role;
DROP POLICY IF EXISTS "Visitors view published pages" ON public.landing_pages;
CREATE POLICY "Visitors view published pages" ON public.landing_pages FOR SELECT TO anon
  USING (status = 'published' AND deleted_at IS NULL AND public.landing_business_open(business_id::text));