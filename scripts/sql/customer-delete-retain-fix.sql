CREATE OR REPLACE FUNCTION public.customers_loyalty_delete_policy() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pol text; act jsonb; snap jsonb; r public.loyalty_accounts;
BEGIN
 -- Whole-business purge: the business row is already gone; leave cascades to the business deletion.
 IF NOT EXISTS(SELECT 1 FROM public.businesses WHERE id=OLD.business_id) THEN RETURN OLD; END IF;
 pol := coalesce(public.customer_delete_policy_for(OLD.business_id),'RETAIN_LOYALTY_HISTORY');
 act := public.customer_active_loyalty(OLD.id);
 IF pol='PREVENT_DELETION_WHILE_ACTIVE' AND jsonb_array_length(act)>0 THEN RAISE EXCEPTION 'customer_has_active_loyalty'; END IF;
 IF pol='CASCADE_DELETE_ASSOCIATED_ACCOUNTS' THEN
  SELECT jsonb_build_object(
   'balance_cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'code',a.code,'type',a.card_type,'balance',public.loyalty_account_balance(a),'status',a.status)) FROM public.loyalty_accounts a WHERE a.customer_id=OLD.id),'[]'::jsonb),
   'stamp_cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'code',c.code,'stamps',c.stamps,'rewards_available',c.rewards_available)) FROM public.loyalty_cards c WHERE c.customer_id=OLD.id),'[]'::jsonb),
   'points',coalesce((SELECT sum(points) FROM public.loyalty_ledger WHERE customer_id=OLD.id),0)) INTO snap;
  DELETE FROM public.loyalty_accounts WHERE customer_id=OLD.id;
  DELETE FROM public.loyalty_cards WHERE customer_id=OLD.id;
  DELETE FROM public.loyalty_ledger WHERE customer_id=OLD.id;
 ELSE
  FOR r IN SELECT a.* FROM public.loyalty_accounts a WHERE a.customer_id=OLD.id LOOP
   INSERT INTO public.loyalty_account_events(account_id,business_id,kind,amount,before_value,after_value,reason,request_id,created_by)
   VALUES(r.id,r.business_id,'unlink',0,jsonb_build_object('customer_id',OLD.id,'customer_name',OLD.name,'balance',public.loyalty_account_balance(r)),jsonb_build_object('customer_id',null),'CRM customer deleted; card kept',gen_random_uuid(),coalesce(auth.uid(),r.created_by));
  END LOOP;
  snap := jsonb_build_object('kept',(SELECT count(*) FROM public.loyalty_accounts WHERE customer_id=OLD.id)+(SELECT count(*) FROM public.loyalty_cards WHERE customer_id=OLD.id)+(SELECT count(*) FROM public.loyalty_visit_packs WHERE customer_id=OLD.id)+(SELECT count(*) FROM public.customer_vouchers WHERE customer_id=OLD.id));
 END IF;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),OLD.business_id,'crm.customer_deleted',jsonb_build_object('customer_id',OLD.id,'customer_code',OLD.code,'policy',pol,'active_items',act,'loyalty',snap));
 RETURN OLD;
END $$;
