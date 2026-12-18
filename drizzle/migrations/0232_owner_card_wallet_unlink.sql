CREATE OR REPLACE FUNCTION public.owner_card_unlink(_card_id uuid, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.loyalty_cards; r text := btrim(coalesce(_reason, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO c FROM public.loyalty_cards WHERE id = _card_id FOR UPDATE;
  IF c.id IS NULL OR NOT public.has_business_permission(c.business_id, 'loyalty.manage', null) OR public.view_as_active_for(c.business_id) THEN RAISE EXCEPTION 'card_not_found'; END IF;
  IF length(r) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF c.wallet_user_id IS NULL THEN RAISE EXCEPTION 'wallet_not_linked'; END IF;
  UPDATE public.loyalty_cards SET wallet_user_id = NULL, wallet_linked_at = NULL WHERE id = c.id;
  INSERT INTO public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  VALUES (c.id, c.business_id, 'wallet_unlink', 0, left(r, 200), auth.uid());
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), c.business_id, 'loyalty.owner_card_unlinked', jsonb_build_object('card_id', c.id, 'reason', r));
  RETURN jsonb_build_object('unlinked', true);
END $$;
REVOKE ALL ON FUNCTION public.owner_card_unlink(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_card_unlink(uuid, text) TO authenticated;