SET LOCAL lock_timeout = '20s';
ALTER TABLE public.promotion_redemptions DROP CONSTRAINT IF EXISTS promotion_redemptions_offer_id_fkey;
ALTER TABLE public.promotion_events DROP CONSTRAINT IF EXISTS promotion_events_offer_id_fkey;
ALTER TABLE public.platform_referrals DROP CONSTRAINT IF EXISTS platform_referrals_code_id_fkey;
COMMENT ON COLUMN public.promotion_redemptions.offer_id IS 'Offer redeemed. Kept as history after the offer''s business is permanently deleted; new rows checked by history_ref_guard.';
COMMENT ON COLUMN public.promotion_events.offer_id IS 'Offer this event belongs to. Kept as history after permanent business deletion; new rows checked by history_ref_guard.';
COMMENT ON COLUMN public.platform_referrals.code_id IS 'Referral code used. Kept as history after the referrer is permanently deleted; new rows checked by history_ref_guard.';

CREATE OR REPLACE FUNCTION public.history_ref_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME IN ('promotion_redemptions','promotion_events') THEN
    IF NEW.offer_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.offer_id IS DISTINCT FROM OLD.offer_id)
       AND NOT EXISTS (SELECT 1 FROM public.promotion_offers WHERE id = NEW.offer_id) THEN
      RAISE EXCEPTION 'Offer does not exist' USING ERRCODE = '23503';
    END IF;
  ELSIF TG_TABLE_NAME = 'platform_referrals' THEN
    IF NEW.code_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.code_id IS DISTINCT FROM OLD.code_id)
       AND NOT EXISTS (SELECT 1 FROM public.referral_codes WHERE id = NEW.code_id) THEN
      RAISE EXCEPTION 'Referral code does not exist' USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS history_ref_guard ON public.promotion_redemptions;
CREATE TRIGGER history_ref_guard BEFORE INSERT OR UPDATE OF offer_id ON public.promotion_redemptions FOR EACH ROW EXECUTE FUNCTION public.history_ref_guard();
DROP TRIGGER IF EXISTS history_ref_guard ON public.promotion_events;
CREATE TRIGGER history_ref_guard BEFORE INSERT OR UPDATE OF offer_id ON public.promotion_events FOR EACH ROW EXECUTE FUNCTION public.history_ref_guard();
DROP TRIGGER IF EXISTS history_ref_guard ON public.platform_referrals;
CREATE TRIGGER history_ref_guard BEFORE INSERT OR UPDATE OF code_id ON public.platform_referrals FOR EACH ROW EXECUTE FUNCTION public.history_ref_guard();

ALTER TABLE public.room_reservations DROP CONSTRAINT IF EXISTS room_reservations_room_type_id_fkey;
ALTER TABLE public.room_reservations ADD CONSTRAINT room_reservations_room_type_id_fkey
  FOREIGN KEY (room_type_id) REFERENCES public.room_types(id) ON DELETE NO ACTION;