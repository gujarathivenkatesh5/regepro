ALTER TABLE public.loyalty_cards ADD COLUMN IF NOT EXISTS frozen_scope text;
ALTER TABLE public.loyalty_cards DROP CONSTRAINT IF EXISTS loyalty_cards_frozen_scope_check;
ALTER TABLE public.loyalty_cards ADD CONSTRAINT loyalty_cards_frozen_scope_check CHECK (frozen_scope IS NULL OR frozen_scope = 'owner');
COMMENT ON COLUMN public.loyalty_cards.frozen_scope IS 'owner = hold placed by the business (owner may lift it); NULL with frozen_at set = platform hold';

ALTER TABLE public.loyalty_referrals ADD COLUMN IF NOT EXISTS decided_note text;
ALTER TABLE public.loyalty_referrals ADD COLUMN IF NOT EXISTS decided_by uuid;
ALTER TABLE public.loyalty_referrals ADD COLUMN IF NOT EXISTS decided_at timestamptz;

ALTER TABLE public.loyalty_card_events DROP CONSTRAINT IF EXISTS loyalty_card_events_kind_check;
ALTER TABLE public.loyalty_card_events ADD CONSTRAINT loyalty_card_events_kind_check CHECK (kind = ANY (ARRAY['enroll','stamp','reward','redeem','referral_bonus','admin_adjust','admin_reward_adjust','freeze','unfreeze','wallet_unlink','owner_adjust','owner_reward_adjust','owner_edit']));

-- The owner marker survives only while the hold it was set with is in place, and only owner_card_freeze can set it.
CREATE OR REPLACE FUNCTION public.loyalty_cards_frozen_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.frozen_at IS NULL THEN
    NEW.frozen_scope := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.frozen_at IS NULL OR NEW.frozen_scope IS DISTINCT FROM OLD.frozen_scope THEN
    IF coalesce(current_setting('rgp.owner_freeze', true), '') <> '1' THEN NEW.frozen_scope := NULL; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS loyalty_cards_frozen_scope_guard ON public.loyalty_cards;
CREATE TRIGGER loyalty_cards_frozen_scope_guard BEFORE INSERT OR UPDATE ON public.loyalty_cards
FOR EACH ROW EXECUTE FUNCTION public.loyalty_cards_frozen_scope_guard();

CREATE OR REPLACE FUNCTION public.owner_card_freeze(_card_id uuid, _freeze boolean, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.loyalty_cards; r text := btrim(coalesce(_reason, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO c FROM public.loyalty_cards WHERE id = _card_id FOR UPDATE;
  IF c.id IS NULL OR NOT public.has_business_permission(c.business_id, 'loyalty.manage', null) OR public.view_as_active_for(c.business_id) THEN RAISE EXCEPTION 'card_not_found'; END IF;
  IF _freeze IS NULL THEN RAISE EXCEPTION 'invalid_action'; END IF;
  IF length(r) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF _freeze THEN
    IF c.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'wallet_already_frozen'; END IF;
    PERFORM set_config('rgp.owner_freeze', '1', true);
    UPDATE public.loyalty_cards SET frozen_at = now(), frozen_reason = r, frozen_by = auth.uid(), frozen_scope = 'owner' WHERE id = c.id;
    PERFORM set_config('rgp.owner_freeze', '', true);
  ELSE
    IF c.frozen_at IS NULL THEN RAISE EXCEPTION 'wallet_not_frozen'; END IF;
    IF c.frozen_scope IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'loyalty_platform_hold'; END IF;
    UPDATE public.loyalty_cards SET frozen_at = NULL, frozen_reason = NULL, frozen_by = NULL WHERE id = c.id;
  END IF;
  INSERT INTO public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  VALUES (c.id, c.business_id, CASE WHEN _freeze THEN 'freeze' ELSE 'unfreeze' END, 0, left(r, 200), auth.uid());
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), c.business_id, CASE WHEN _freeze THEN 'loyalty.owner_card_held' ELSE 'loyalty.owner_card_released' END, jsonb_build_object('card_id', c.id, 'reason', r));
  RETURN jsonb_build_object('frozen', _freeze);
END $$;

CREATE OR REPLACE FUNCTION public.owner_card_update(_card_id uuid, _name text, _phone text, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.loyalty_cards; r text := btrim(coalesce(_reason, '')); nm text := btrim(coalesce(_name, '')); ph text := btrim(coalesce(_phone, '')); digits text; pkey text; changed text[] := '{}';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO c FROM public.loyalty_cards WHERE id = _card_id FOR UPDATE;
  IF c.id IS NULL OR NOT public.has_business_permission(c.business_id, 'loyalty.manage', null) OR public.view_as_active_for(c.business_id) THEN RAISE EXCEPTION 'card_not_found'; END IF;
  IF length(r) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF char_length(nm) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  digits := regexp_replace(ph, '\D', '', 'g');
  IF char_length(digits) < 10 OR char_length(digits) > 15 OR char_length(ph) > 30 THEN RAISE EXCEPTION 'invalid_phone'; END IF;
  pkey := right(digits, 10);
  IF nm <> c.name THEN changed := changed || 'name'; END IF;
  IF ph <> c.phone THEN changed := changed || 'phone'; END IF;
  IF cardinality(changed) = 0 THEN RAISE EXCEPTION 'loyalty_nothing_changed'; END IF;
  IF pkey <> c.phone_key AND EXISTS (SELECT 1 FROM public.loyalty_cards o WHERE o.program_id = c.program_id AND o.phone_key = pkey AND o.id <> c.id) THEN RAISE EXCEPTION 'loyalty_phone_in_use'; END IF;
  UPDATE public.loyalty_cards SET name = nm, phone = ph, phone_key = pkey WHERE id = c.id;
  INSERT INTO public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  VALUES (c.id, c.business_id, 'owner_edit', 0, left(r, 200), auth.uid());
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), c.business_id, 'loyalty.owner_card_edited', jsonb_build_object('card_id', c.id, 'changed', to_jsonb(changed), 'reason', r));
  RETURN jsonb_build_object('changed', to_jsonb(changed));
END $$;

-- Takes back up to _n bonus stamps from one card, turning a ready reward back into stamps when needed.
CREATE OR REPLACE FUNCTION public.loyalty_take_back_stamps(_card_id uuid, _n integer, _note text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.loyalty_cards; req int; val int; take int; nv int; dr int;
BEGIN
  IF coalesce(_n, 0) <= 0 THEN RETURN 0; END IF;
  SELECT * INTO c FROM public.loyalty_cards WHERE id = _card_id FOR UPDATE;
  IF c.id IS NULL THEN RETURN 0; END IF;
  IF c.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'loyalty_card_frozen'; END IF;
  SELECT greatest(1, stamps_required) INTO req FROM public.loyalty_programs WHERE id = c.program_id;
  val := c.rewards_available * req + c.stamps;
  take := least(_n, val);
  IF take = 0 THEN RETURN 0; END IF;
  nv := val - take; dr := nv / req - c.rewards_available;
  UPDATE public.loyalty_cards SET stamps = nv % req, rewards_available = nv / req, total_stamps = greatest(0, total_stamps - take) WHERE id = c.id;
  INSERT INTO public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by) VALUES (c.id, c.business_id, 'owner_adjust', -take, left(_note, 200), auth.uid());
  IF dr <> 0 THEN INSERT INTO public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by) VALUES (c.id, c.business_id, 'owner_reward_adjust', dr, left(_note, 200), auth.uid()); END IF;
  RETURN take;
END $$;

CREATE OR REPLACE FUNCTION public.owner_referral_decide(_referral_id uuid, _action text, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f public.loyalty_referrals; r text := btrim(coalesce(_reason, '')); a int := 0; b int := 0; note text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO f FROM public.loyalty_referrals WHERE id = _referral_id FOR UPDATE;
  IF f.id IS NULL OR NOT public.has_business_permission(f.business_id, 'loyalty.manage', null) OR public.view_as_active_for(f.business_id) THEN RAISE EXCEPTION 'loyalty_referral_not_found'; END IF;
  IF length(r) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF _action = 'reject' THEN
    IF f.status <> 'pending' THEN RAISE EXCEPTION 'loyalty_referral_state'; END IF;
    UPDATE public.loyalty_referrals SET status = 'rejected', reject_reason = 'owner_declined', decided_note = r, decided_by = auth.uid(), decided_at = now() WHERE id = f.id;
  ELSIF _action = 'reopen' THEN
    IF f.status <> 'rejected' OR f.reject_reason IS DISTINCT FROM 'owner_declined' THEN RAISE EXCEPTION 'loyalty_referral_state'; END IF;
    UPDATE public.loyalty_referrals SET status = 'pending', reject_reason = NULL, decided_note = r, decided_by = auth.uid(), decided_at = now() WHERE id = f.id;
  ELSIF _action = 'reverse' THEN
    IF f.status <> 'rewarded' THEN RAISE EXCEPTION 'loyalty_referral_state'; END IF;
    note := 'Referral reversed: ' || r;
    -- Lock both cards in a fixed order so two reversals can never wait on each other.
    PERFORM 1 FROM public.loyalty_cards WHERE id IN (f.referrer_card_id, f.referred_card_id) ORDER BY id FOR UPDATE;
    a := public.loyalty_take_back_stamps(f.referrer_card_id, f.referrer_bonus, note);
    b := public.loyalty_take_back_stamps(f.referred_card_id, f.friend_bonus, note);
    UPDATE public.loyalty_referrals SET status = 'rejected', reject_reason = 'owner_reversed', decided_note = r, decided_by = auth.uid(), decided_at = now() WHERE id = f.id;
  ELSE
    RAISE EXCEPTION 'invalid_action';
  END IF;
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), f.business_id, 'loyalty.owner_referral_' || _action, jsonb_build_object('referral_id', f.id, 'reason', r, 'taken_from_sharer', a, 'taken_from_friend', b));
  RETURN jsonb_build_object('action', _action, 'taken_from_sharer', a, 'taken_from_friend', b);
END $$;

REVOKE ALL ON FUNCTION public.owner_card_freeze(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_card_update(uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_referral_decide(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.loyalty_take_back_stamps(uuid, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.loyalty_cards_frozen_scope_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_card_freeze(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_card_update(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_referral_decide(uuid, text, text) TO authenticated;