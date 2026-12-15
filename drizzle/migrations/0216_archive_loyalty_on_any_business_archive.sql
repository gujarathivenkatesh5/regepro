CREATE OR REPLACE FUNCTION public.businesses_loyalty_archive_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.account_status = 'archived' AND OLD.account_status IS DISTINCT FROM 'archived' THEN
    UPDATE public.loyalty_programs SET status_before_archive = status, archive_reason = 'Business archived', status = 'archived'
      WHERE business_id = NEW.id AND status <> 'archived';
  ELSIF OLD.account_status = 'archived' AND NEW.account_status IS DISTINCT FROM 'archived' THEN
    UPDATE public.loyalty_programs SET status = status_before_archive, status_before_archive = NULL, archive_reason = NULL
      WHERE business_id = NEW.id AND archive_reason = 'Business archived' AND status = 'archived' AND status_before_archive IS NOT NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.businesses_loyalty_archive_sync() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS businesses_loyalty_archive_sync ON public.businesses;
CREATE TRIGGER businesses_loyalty_archive_sync AFTER UPDATE OF account_status ON public.businesses
FOR EACH ROW EXECUTE FUNCTION public.businesses_loyalty_archive_sync();