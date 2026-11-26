CREATE OR REPLACE FUNCTION public.smart_connect_offer_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.status='active' AND NEW.destination_kind='offer' AND (coalesce(NEW.landing_slug,'')='' OR NOT EXISTS(SELECT 1 FROM public.promotion_offers o WHERE o.code=NEW.landing_slug AND o.business_id=NEW.business_id AND o.deleted_at IS NULL)) THEN RAISE EXCEPTION 'Choose an existing promotional offer for the assigned business'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.smart_connect_offer_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.smart_connect_offer_guard() TO service_role;
CREATE OR REPLACE TRIGGER smart_connect_offer_target BEFORE INSERT OR UPDATE ON public.smart_codes FOR EACH ROW EXECUTE FUNCTION public.smart_connect_offer_guard();