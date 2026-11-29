CREATE OR REPLACE FUNCTION public.wallet_adjust_lock() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN IF NEW.amount_paise<0 THEN PERFORM pg_advisory_xact_lock(hashtextextended('wallet:'||NEW.business_id,0)); IF NEW.credit_type<>'ai' AND -NEW.amount_paise>public.promo_wallet_balance(NEW.business_id) THEN RAISE EXCEPTION 'Insufficient available promotional balance'; END IF; END IF; RETURN NEW; END $$;
CREATE FUNCTION public.promotion_settings_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NEW.starts_at IS NOT NULL AND NEW.expires_at IS NOT NULL AND NEW.expires_at<=NEW.starts_at THEN RAISE EXCEPTION 'Expiry must follow start date'; END IF;
 IF NEW.max_uses IS NOT NULL AND NEW.max_uses<NEW.used_count THEN RAISE EXCEPTION 'Usage limit cannot be below existing redemptions'; END IF;
 IF NEW.visibility='invite_only' AND trim(NEW.assigned_customer)='' THEN RAISE EXCEPTION 'Assign a customer for an invite-only voucher'; END IF;
 IF NEW.assigned_staff_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.staff_members s WHERE s.id=NEW.assigned_staff_id AND s.business_id=NEW.business_id AND s.status='active' AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Assigned staff must be active in this business'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER promotion_settings_guard BEFORE INSERT OR UPDATE ON public.promotion_offers FOR EACH ROW EXECUTE FUNCTION public.promotion_settings_guard();
