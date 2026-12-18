CREATE OR REPLACE FUNCTION public.owner_card_update(_card_id uuid, _name text, _phone text, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.loyalty_cards; r text := btrim(coalesce(_reason, '')); nm text := btrim(coalesce(_name, '')); ph text := btrim(coalesce(_phone, '')); digits text; pkey text; changed text[] := ARRAY[]::text[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO c FROM public.loyalty_cards WHERE id = _card_id FOR UPDATE;
  IF c.id IS NULL OR NOT public.has_business_permission(c.business_id, 'loyalty.manage', null) OR public.view_as_active_for(c.business_id) THEN RAISE EXCEPTION 'card_not_found'; END IF;
  IF length(r) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF char_length(nm) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  digits := regexp_replace(ph, '\D', '', 'g');
  IF char_length(digits) < 10 OR char_length(digits) > 15 OR char_length(ph) > 30 THEN RAISE EXCEPTION 'invalid_phone'; END IF;
  pkey := right(digits, 10);
  IF nm <> c.name THEN changed := array_append(changed, 'name'); END IF;
  IF ph <> c.phone THEN changed := array_append(changed, 'phone'); END IF;
  IF cardinality(changed) = 0 THEN RAISE EXCEPTION 'loyalty_nothing_changed'; END IF;
  IF pkey <> c.phone_key AND EXISTS (SELECT 1 FROM public.loyalty_cards o WHERE o.program_id = c.program_id AND o.phone_key = pkey AND o.id <> c.id) THEN RAISE EXCEPTION 'loyalty_phone_in_use'; END IF;
  UPDATE public.loyalty_cards SET name = nm, phone = ph, phone_key = pkey WHERE id = c.id;
  INSERT INTO public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  VALUES (c.id, c.business_id, 'owner_edit', 0, left(r, 200), auth.uid());
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), c.business_id, 'loyalty.owner_card_edited', jsonb_build_object('card_id', c.id, 'changed', to_jsonb(changed), 'reason', r));
  RETURN jsonb_build_object('changed', to_jsonb(changed));
END $$;
REVOKE ALL ON FUNCTION public.owner_card_update(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_card_update(uuid, text, text, text) TO authenticated;