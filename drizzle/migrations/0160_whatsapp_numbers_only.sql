CREATE OR REPLACE FUNCTION public.normalize_whatsapp_number(_v text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE c text; d text; plus boolean;
BEGIN
  c := regexp_replace(coalesce(_v, ''), '[\s().\-]', '', 'g');
  IF c = '' THEN RETURN ''; END IF;
  IF c !~ '^\+?[0-9]+$' THEN RETURN NULL; END IF;
  plus := left(c, 1) = '+';
  d := CASE WHEN plus THEN substr(c, 2) ELSE c END;
  IF NOT plus THEN
    IF length(d) = 11 AND left(d, 1) = '0' THEN d := substr(d, 2); END IF;
    IF length(d) = 10 THEN d := '91' || d; END IF;
  END IF;
  IF left(d, 2) = '91' THEN
    RETURN CASE WHEN d ~ '^91[6-9][0-9]{9}$' THEN '+' || d ELSE NULL END;
  END IF;
  IF d ~ '^[1-9][0-9]{7,14}$' AND (plus OR length(d) >= 11) THEN RETURN '+' || d; END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.whatsapp_number_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE n text;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.whatsapp IS DISTINCT FROM OLD.whatsapp THEN
    IF NEW.whatsapp IS NULL THEN RETURN NEW; END IF;
    n := public.normalize_whatsapp_number(NEW.whatsapp);
    IF n IS NULL THEN RAISE EXCEPTION 'Enter a valid WhatsApp phone number, not a URL.' USING ERRCODE = '22023'; END IF;
    NEW.whatsapp := n;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS businesses_whatsapp_number ON public.businesses;
CREATE TRIGGER businesses_whatsapp_number BEFORE INSERT OR UPDATE OF whatsapp ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.whatsapp_number_guard();
DROP TRIGGER IF EXISTS bulk_qr_leads_whatsapp_number ON public.bulk_qr_leads;
CREATE TRIGGER bulk_qr_leads_whatsapp_number BEFORE INSERT OR UPDATE OF whatsapp ON public.bulk_qr_leads
  FOR EACH ROW EXECUTE FUNCTION public.whatsapp_number_guard();

CREATE OR REPLACE FUNCTION public.admin_whatsapp_review()
RETURNS TABLE(business_id text, bid text, name text, whatsapp text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id::text, b.bid, b.name, b.whatsapp FROM public.businesses b
  WHERE public.has_role(auth.uid(), 'admin')
    AND coalesce(b.whatsapp, '') <> '' AND public.normalize_whatsapp_number(b.whatsapp) IS NULL
  ORDER BY b.name
$$;
REVOKE EXECUTE ON FUNCTION public.admin_whatsapp_review() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_whatsapp_review() TO authenticated, service_role;