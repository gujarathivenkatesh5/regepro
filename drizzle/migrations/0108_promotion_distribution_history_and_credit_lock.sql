CREATE TABLE public.promotion_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),offer_id uuid NOT NULL REFERENCES public.promotion_offers(id) ON DELETE RESTRICT,business_id text,event text NOT NULL,source text NOT NULL DEFAULT '',actor_id uuid,visitor_hash text,dedupe_key text UNIQUE,created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.promotion_events TO authenticated; GRANT ALL ON public.promotion_events TO service_role;
ALTER TABLE public.promotion_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authorized promotion history reads" ON public.promotion_events FOR SELECT TO authenticated USING(public.has_platform_permission('promotions.view') OR public.has_platform_permission('promotions.manage') OR public.has_platform_permission('growth.manage') OR (business_id IS NOT NULL AND public.has_any_business_permission(business_id,ARRAY['promotions.reports','promotions.manage','loyalty.manage'])));
CREATE INDEX promotion_events_offer_date_idx ON public.promotion_events(offer_id,created_at DESC);
CREATE FUNCTION public.track_promotion_view(_code text,_visitor_hash text,_source text DEFAULT '') RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE r public.promotion_offers; v_key text; BEGIN
 IF _visitor_hash !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 SELECT * INTO r FROM public.promotion_offers WHERE upper(code)=upper(trim(_code)) AND deleted_at IS NULL AND status='active' AND visibility='public' AND (starts_at IS NULL OR starts_at<=now()) AND (expires_at IS NULL OR expires_at>now()) AND (business_id IS NULL OR public.promotion_business_available(business_id));
 IF NOT FOUND THEN RETURN false; END IF;
 v_key:=r.id::text||':'||_visitor_hash||':'||floor(extract(epoch FROM now())/600)::text;
 INSERT INTO public.promotion_events(offer_id,business_id,event,source,visitor_hash,dedupe_key) VALUES(r.id,r.business_id,'viewed',left(regexp_replace(lower(_source),'[^a-z0-9_-]','','g'),40),_visitor_hash,v_key) ON CONFLICT(dedupe_key) DO NOTHING;
 RETURN true; END $$;
REVOKE ALL ON FUNCTION public.track_promotion_view(text,text,text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.track_promotion_view(text,text,text) TO anon,authenticated,service_role;
CREATE FUNCTION public.promotion_change_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(coalesce(auth.uid(),NEW.created_by),NEW.business_id,'promotion.'||lower(TG_OP),jsonb_build_object('id',NEW.id,'code',NEW.code,'before',CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE NULL END,'after',to_jsonb(NEW)));
 RETURN NEW; END $$;
CREATE TRIGGER promotion_change_audit AFTER INSERT OR UPDATE ON public.promotion_offers FOR EACH ROW EXECUTE FUNCTION public.promotion_change_audit();
CREATE FUNCTION public.wallet_adjust_lock() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NEW.amount_paise<0 THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('wallet:'||NEW.business_id,0));
  IF NEW.credit_type<>'ai' AND -NEW.amount_paise>coalesce((SELECT sum(l.amount_paise) FROM public.promo_wallet_ledger l WHERE l.business_id=NEW.business_id AND l.credit_type<>'ai' AND (l.expires_at IS NULL OR l.expires_at>now())),0) THEN RAISE EXCEPTION 'Insufficient available promotional balance'; END IF;
 END IF; RETURN NEW; END $$;
CREATE TRIGGER wallet_adjust_lock BEFORE INSERT ON public.promo_wallet_ledger FOR EACH ROW EXECUTE FUNCTION public.wallet_adjust_lock();
