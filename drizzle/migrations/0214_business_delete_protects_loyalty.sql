CREATE OR REPLACE FUNCTION public.business_loyalty_holdings(_business_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'balance_cards', (SELECT count(*) FROM public.loyalty_accounts WHERE business_id = _business_id),
    'stamp_cards', (SELECT count(*) FROM public.loyalty_cards WHERE business_id = _business_id),
    'visit_packs', (SELECT count(*) FROM public.loyalty_visit_packs WHERE business_id = _business_id),
    'vouchers', (SELECT count(*) FROM public.customer_vouchers WHERE business_id = _business_id),
    'points_entries', (SELECT count(*) FROM public.loyalty_ledger WHERE business_id = _business_id),
    'programs', (SELECT count(*) FROM public.loyalty_programs WHERE business_id = _business_id));
$$;
REVOKE EXECUTE ON FUNCTION public.business_loyalty_holdings(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_loyalty_holdings(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.businesses_protect_loyalty_on_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h jsonb;
BEGIN
  h := public.business_loyalty_holdings(OLD.id);
  IF (h->>'balance_cards')::int + (h->>'stamp_cards')::int + (h->>'visit_packs')::int
     + (h->>'vouchers')::int + (h->>'points_entries')::int > 0 THEN
    RAISE EXCEPTION 'loyalty_protected: This business cannot be permanently deleted because customers still hold % balance cards, % stamp cards, % visit packs, % vouchers and % points entries. Keep it archived in Deleted items instead.',
      h->>'balance_cards', h->>'stamp_cards', h->>'visit_packs', h->>'vouchers', h->>'points_entries'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS businesses_protect_loyalty_on_delete ON public.businesses;
CREATE TRIGGER businesses_protect_loyalty_on_delete BEFORE DELETE ON public.businesses
FOR EACH ROW EXECUTE FUNCTION public.businesses_protect_loyalty_on_delete();