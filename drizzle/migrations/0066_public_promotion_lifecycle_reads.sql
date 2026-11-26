CREATE OR REPLACE FUNCTION public.promotion_business_available(_business_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=_business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') $$;
REVOKE EXECUTE ON FUNCTION public.promotion_business_available(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promotion_business_available(text) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.public_promotion_business_name(_business_id text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT b.name FROM public.businesses b WHERE b.id=_business_id AND public.promotion_business_available(b.id) $$;
REVOKE EXECUTE ON FUNCTION public.public_promotion_business_name(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_promotion_business_name(text) TO anon,authenticated,service_role;
DROP POLICY IF EXISTS "Public views active public offers" ON public.promotion_offers;
CREATE POLICY "Public views active public offers" ON public.promotion_offers FOR SELECT TO anon USING (deleted_at IS NULL AND status='active' AND visibility='public' AND (starts_at IS NULL OR starts_at<=now()) AND (expires_at IS NULL OR expires_at>now()) AND (scope='platform' OR public.promotion_business_available(business_id)));