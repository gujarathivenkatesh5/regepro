CREATE TABLE public.business_loyalty_retention (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  closeout_id uuid NOT NULL,
  business_id text NOT NULL,
  business_bid text,
  business_name text NOT NULL DEFAULT '',
  item_type text NOT NULL CHECK (item_type IN ('stamp_card','balance_card','visit_pack','voucher','points_entry')),
  item_id uuid NOT NULL,
  item_code text,
  program_id uuid,
  program_snapshot jsonb,
  customer_snapshot jsonb,
  balance_at_close jsonb NOT NULL DEFAULT '{}'::jsonb,
  record jsonb NOT NULL,
  history jsonb NOT NULL DEFAULT '[]'::jsonb,
  wallet_passes jsonb NOT NULL DEFAULT '[]'::jsonb,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  closed_by uuid NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_loyalty_retention_business_idx ON public.business_loyalty_retention (business_id, closed_at DESC);
CREATE INDEX business_loyalty_retention_closeout_idx ON public.business_loyalty_retention (closeout_id);
ALTER TABLE public.business_loyalty_retention ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_loyalty_retention FROM anon, authenticated;
GRANT SELECT ON public.business_loyalty_retention TO authenticated;
CREATE POLICY "Main admin reads closed-out loyalty items" ON public.business_loyalty_retention
  FOR SELECT TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')));

CREATE OR REPLACE FUNCTION public.business_loyalty_retention_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'Closed-out loyalty records cannot be changed or removed'; END $$;
CREATE TRIGGER business_loyalty_retention_immutable BEFORE UPDATE OR DELETE ON public.business_loyalty_retention
FOR EACH ROW EXECUTE FUNCTION public.business_loyalty_retention_immutable();

CREATE OR REPLACE FUNCTION public.admin_close_out_business_loyalty(_business_id text, _typed_id text, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.businesses; cid uuid := gen_random_uuid(); r text := btrim(coalesce(_reason,''));
  n_cards int; n_accts int; n_packs int; n_vouchers int; n_ledger int;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only the main admin can close out loyalty items'; END IF;
  IF char_length(r) < 3 THEN RAISE EXCEPTION 'Give a reason for closing out the customer loyalty items.'; END IF;
  SELECT * INTO b FROM public.businesses WHERE id = _business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Business not found'; END IF;
  IF btrim(coalesce(_typed_id,'')) <> b.id THEN RAISE EXCEPTION 'Type the business ID exactly to confirm'; END IF;
  IF b.deleted_at IS NULL THEN RAISE EXCEPTION 'Move the business to Deleted items before closing out its customer loyalty items.'; END IF;
  IF public.has_legal_hold('business', b.id) THEN RAISE EXCEPTION 'This business is on a legal hold. Release the hold first.'; END IF;
  -- lock live items so nothing changes while they are copied
  PERFORM 1 FROM public.loyalty_cards WHERE business_id = b.id FOR UPDATE;
  PERFORM 1 FROM public.loyalty_accounts WHERE business_id = b.id FOR UPDATE;
  PERFORM 1 FROM public.loyalty_visit_packs WHERE business_id = b.id FOR UPDATE;
  PERFORM 1 FROM public.customer_vouchers WHERE business_id = b.id FOR UPDATE;

  INSERT INTO public.business_loyalty_retention (closeout_id,business_id,business_bid,business_name,item_type,item_id,item_code,program_id,program_snapshot,customer_snapshot,balance_at_close,record,history,wallet_passes,reason,closed_by)
  SELECT cid,b.id,b.bid,coalesce(b.name,''),'stamp_card',c.id,c.code,c.program_id,
    (SELECT to_jsonb(p) FROM public.loyalty_programs p WHERE p.id=c.program_id),
    (SELECT jsonb_build_object('id',cu.id,'name',cu.name,'phone',cu.phone,'email',cu.email) FROM public.customers cu WHERE cu.id=c.customer_id),
    jsonb_build_object('stamps',c.stamps), to_jsonb(c),
    coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at) FROM public.loyalty_card_events e WHERE e.card_id=c.id),'[]'),
    coalesce((SELECT jsonb_agg(jsonb_build_object('platform',w.platform,'serial',w.serial,'status',w.status)) FROM public.wallet_passes w WHERE w.card_id=c.id),'[]'),
    r, auth.uid()
  FROM public.loyalty_cards c WHERE c.business_id=b.id;
  GET DIAGNOSTICS n_cards = ROW_COUNT;

  INSERT INTO public.business_loyalty_retention (closeout_id,business_id,business_bid,business_name,item_type,item_id,item_code,program_id,program_snapshot,customer_snapshot,balance_at_close,record,history,wallet_passes,reason,closed_by)
  SELECT cid,b.id,b.bid,coalesce(b.name,''),'balance_card',a.id,a.code,a.program_id,
    (SELECT to_jsonb(p) FROM public.loyalty_programs p WHERE p.id=a.program_id),
    (SELECT jsonb_build_object('id',cu.id,'name',cu.name,'phone',cu.phone,'email',cu.email) FROM public.customers cu WHERE cu.id=a.customer_id),
    jsonb_build_object('card_type',a.card_type,'balance',public.loyalty_account_balance(a),'tier',a.tier,'expires_at',a.expires_at,'status',a.status), to_jsonb(a),
    coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at) FROM public.loyalty_account_events e WHERE e.account_id=a.id),'[]'),
    coalesce((SELECT jsonb_agg(to_jsonb(w)) FROM public.loyalty_account_wallet_passes w WHERE w.account_id=a.id),'[]'),
    r, auth.uid()
  FROM public.loyalty_accounts a WHERE a.business_id=b.id;
  GET DIAGNOSTICS n_accts = ROW_COUNT;

  INSERT INTO public.business_loyalty_retention (closeout_id,business_id,business_bid,business_name,item_type,item_id,item_code,program_id,program_snapshot,customer_snapshot,balance_at_close,record,history,wallet_passes,reason,closed_by)
  SELECT cid,b.id,b.bid,coalesce(b.name,''),'visit_pack',k.id,k.code,k.program_id,
    (SELECT to_jsonb(p) FROM public.loyalty_programs p WHERE p.id=k.program_id),
    jsonb_build_object('name',k.name,'phone',k.phone),
    jsonb_build_object('visits_total',k.visits_total,'visits_used',k.visits_used,'status',k.status), to_jsonb(k),
    coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at) FROM public.loyalty_visit_pack_events e WHERE e.pack_id=k.id),'[]'),
    coalesce((SELECT jsonb_agg(to_jsonb(w)) FROM public.visit_pack_wallet_passes w WHERE w.pack_id=k.id),'[]'),
    r, auth.uid()
  FROM public.loyalty_visit_packs k WHERE k.business_id=b.id;
  GET DIAGNOSTICS n_packs = ROW_COUNT;

  INSERT INTO public.business_loyalty_retention (closeout_id,business_id,business_bid,business_name,item_type,item_id,item_code,customer_snapshot,balance_at_close,record,history,wallet_passes,reason,closed_by)
  SELECT cid,b.id,b.bid,coalesce(b.name,''),'voucher',v.id,v.code,
    jsonb_build_object('name',v.name,'phone',v.phone),
    jsonb_build_object('used_count',v.used_count,'max_uses',v.max_uses,'status',v.status), to_jsonb(v),
    coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at) FROM public.customer_voucher_events e WHERE e.voucher_id=v.id),'[]'),
    coalesce((SELECT jsonb_agg(to_jsonb(w)) FROM public.customer_voucher_wallet_passes w WHERE w.voucher_id=v.id),'[]'),
    r, auth.uid()
  FROM public.customer_vouchers v WHERE v.business_id=b.id;
  GET DIAGNOSTICS n_vouchers = ROW_COUNT;

  INSERT INTO public.business_loyalty_retention (closeout_id,business_id,business_bid,business_name,item_type,item_id,customer_snapshot,balance_at_close,record,reason,closed_by)
  SELECT cid,b.id,b.bid,coalesce(b.name,''),'points_entry',l.id,
    (SELECT jsonb_build_object('id',cu.id,'name',cu.name,'phone',cu.phone) FROM public.customers cu WHERE cu.id=l.customer_id),
    jsonb_build_object('points',l.points), to_jsonb(l), r, auth.uid()
  FROM public.loyalty_ledger l WHERE l.business_id=b.id;
  GET DIAGNOSTICS n_ledger = ROW_COUNT;

  -- remove live rows only after every copy succeeded (same transaction: all or nothing)
  DELETE FROM public.loyalty_referrals WHERE business_id=b.id;
  DELETE FROM public.loyalty_cards WHERE business_id=b.id;
  DELETE FROM public.loyalty_accounts WHERE business_id=b.id;
  DELETE FROM public.loyalty_visit_packs WHERE business_id=b.id;
  DELETE FROM public.customer_vouchers WHERE business_id=b.id;
  DELETE FROM public.loyalty_ledger WHERE business_id=b.id;

  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), b.id, 'business.loyalty_closed_out', jsonb_build_object('closeout_id',cid,'reason',r,'stamp_cards',n_cards,'balance_cards',n_accts,'visit_packs',n_packs,'vouchers',n_vouchers,'points_entries',n_ledger));
  RETURN jsonb_build_object('closeout_id',cid,'stamp_cards',n_cards,'balance_cards',n_accts,'visit_packs',n_packs,'vouchers',n_vouchers,'points_entries',n_ledger);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_close_out_business_loyalty(text,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_close_out_business_loyalty(text,text,text) TO authenticated;