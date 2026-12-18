CREATE OR REPLACE FUNCTION public.owner_card_add(_program_id uuid, _name text, _phone text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.loyalty_programs; new_code text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO p FROM public.loyalty_programs WHERE id = _program_id;
  IF p.id IS NULL OR NOT public.has_business_permission(p.business_id, 'loyalty.manage', null) OR public.view_as_active_for(p.business_id) THEN RAISE EXCEPTION 'program_unavailable'; END IF;
  new_code := public.loyalty_enroll_ref(p.id, _name, _phone, NULL);
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), p.business_id, 'loyalty.owner_card_added', jsonb_build_object('program_id', p.id, 'code', new_code));
  RETURN new_code;
END $$;
REVOKE ALL ON FUNCTION public.owner_card_add(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_card_add(uuid, text, text) TO authenticated;