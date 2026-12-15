-- 1. Keep balance cards when their CRM customer is deleted
ALTER TABLE public.loyalty_accounts ALTER COLUMN customer_id DROP NOT NULL;
ALTER TABLE public.loyalty_accounts DROP CONSTRAINT loyalty_accounts_customer_id_fkey;
ALTER TABLE public.loyalty_accounts ADD CONSTRAINT loyalty_accounts_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE SET NULL;
-- Child rows belong only to their account; they go only when the account itself is deleted (cascade policy).
ALTER TABLE public.loyalty_account_events DROP CONSTRAINT loyalty_account_events_account_id_fkey;
ALTER TABLE public.loyalty_account_events ADD CONSTRAINT loyalty_account_events_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE;
ALTER TABLE public.loyalty_account_events DROP CONSTRAINT loyalty_account_events_reverses_event_id_fkey;
ALTER TABLE public.loyalty_account_events ADD CONSTRAINT loyalty_account_events_reverses_event_id_fkey FOREIGN KEY (reverses_event_id) REFERENCES public.loyalty_account_events(id) ON DELETE CASCADE;
ALTER TABLE public.loyalty_account_wallet_passes DROP CONSTRAINT loyalty_account_wallet_passes_account_id_fkey;
ALTER TABLE public.loyalty_account_wallet_passes ADD CONSTRAINT loyalty_account_wallet_passes_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE;
ALTER TABLE public.loyalty_account_wallet_queue DROP CONSTRAINT loyalty_account_wallet_queue_account_id_fkey;
ALTER TABLE public.loyalty_account_wallet_queue ADD CONSTRAINT loyalty_account_wallet_queue_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE;
ALTER TABLE public.loyalty_account_events DROP CONSTRAINT loyalty_account_events_kind_check;
ALTER TABLE public.loyalty_account_events ADD CONSTRAINT loyalty_account_events_kind_check CHECK (kind IN ('issue','credit','redeem','adjust','reverse','details','revoke','restore','unlink'));

-- 2. Points history survives customer deletion
ALTER TABLE public.loyalty_ledger ALTER COLUMN customer_id DROP NOT NULL;
ALTER TABLE public.loyalty_ledger DROP CONSTRAINT loyalty_ledger_customer_id_fkey;
ALTER TABLE public.loyalty_ledger ADD CONSTRAINT loyalty_ledger_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE SET NULL;
CREATE OR REPLACE VIEW public.customer_points WITH (security_invoker=true) AS
 SELECT business_id, customer_id, (sum(points))::integer AS balance, (sum(GREATEST(points,0)))::integer AS lifetime
 FROM public.loyalty_ledger WHERE customer_id IS NOT NULL GROUP BY business_id, customer_id;

-- 3. Deletion policy settings
ALTER TABLE public.loyalty_platform_settings
 ADD COLUMN customer_delete_default text NOT NULL DEFAULT 'RETAIN_LOYALTY_HISTORY',
 ADD COLUMN customer_delete_allowed text[] NOT NULL DEFAULT ARRAY['RETAIN_LOYALTY_HISTORY','PREVENT_DELETION_WHILE_ACTIVE']::text[];
ALTER TABLE public.loyalty_platform_settings ADD CONSTRAINT customer_delete_policy_valid CHECK (
 customer_delete_allowed <@ ARRAY['RETAIN_LOYALTY_HISTORY','CASCADE_DELETE_ASSOCIATED_ACCOUNTS','PREVENT_DELETION_WHILE_ACTIVE']::text[]
 AND cardinality(customer_delete_allowed) >= 1 AND customer_delete_default = ANY(customer_delete_allowed));
ALTER TABLE public.crm_settings ADD COLUMN customer_delete_policy text CHECK (customer_delete_policy IN ('RETAIN_LOYALTY_HISTORY','CASCADE_DELETE_ASSOCIATED_ACCOUNTS','PREVENT_DELETION_WHILE_ACTIVE'));

CREATE OR REPLACE FUNCTION public.customer_delete_policy_for(_business_id text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT CASE WHEN c.customer_delete_policy IS NOT NULL AND c.customer_delete_policy = ANY(s.customer_delete_allowed) THEN c.customer_delete_policy ELSE s.customer_delete_default END
 FROM public.loyalty_platform_settings s LEFT JOIN public.crm_settings c ON c.business_id=_business_id WHERE s.id
$$;
REVOKE ALL ON FUNCTION public.customer_delete_policy_for(text) FROM public,anon; GRANT EXECUTE ON FUNCTION public.customer_delete_policy_for(text) TO authenticated,service_role;

-- Active loyalty items still held by one customer (internal helper)
CREATE OR REPLACE FUNCTION public.customer_active_loyalty(_customer_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY x->>'kind', x->>'code'),'[]'::jsonb) FROM (
  SELECT jsonb_build_object('kind','balance_card','code',a.code,'label',p.name,'type',a.card_type) x FROM public.loyalty_accounts a JOIN public.loyalty_programs p ON p.id=a.program_id
   WHERE a.customer_id=_customer_id AND a.status='active' AND (a.expires_at IS NULL OR a.expires_at>now())
  UNION ALL SELECT jsonb_build_object('kind','stamp_card','code',c.code,'label',p.name,'type','stamp') FROM public.loyalty_cards c JOIN public.loyalty_programs p ON p.id=c.program_id
   WHERE c.customer_id=_customer_id AND c.frozen_at IS NULL
  UNION ALL SELECT jsonb_build_object('kind','visit_pack','code',v.code,'label',p.name,'type','visit_pack') FROM public.loyalty_visit_packs v JOIN public.loyalty_programs p ON p.id=v.program_id
   WHERE v.customer_id=_customer_id AND v.status='active' AND (v.expires_at IS NULL OR v.expires_at>now()) AND v.visits_used<v.visits_total
  UNION ALL SELECT jsonb_build_object('kind','voucher','code',cv.code,'label',cv.title,'type','voucher') FROM public.customer_vouchers cv
   WHERE cv.customer_id=_customer_id AND cv.status='active' AND (cv.expires_at IS NULL OR cv.expires_at>now()) AND (cv.max_uses IS NULL OR cv.used_count<cv.max_uses)
 ) t
$$;
REVOKE ALL ON FUNCTION public.customer_active_loyalty(uuid) FROM public,anon,authenticated; GRANT EXECUTE ON FUNCTION public.customer_active_loyalty(uuid) TO service_role;

-- What deleting this customer will do (owner preview)
CREATE OR REPLACE FUNCTION public.crm_customer_delete_preview(_customer_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.customers;
BEGIN
 SELECT * INTO c FROM public.customers WHERE id=_customer_id;
 IF auth.uid() IS NULL OR c.id IS NULL OR NOT public.has_business_permission(c.business_id,'crm.manage',c.branch_id) OR public.view_as_active_for(c.business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 RETURN jsonb_build_object('policy',public.customer_delete_policy_for(c.business_id),'active',public.customer_active_loyalty(c.id),
  'linked',(SELECT count(*) FROM public.loyalty_accounts WHERE customer_id=c.id)+(SELECT count(*) FROM public.loyalty_cards WHERE customer_id=c.id)+(SELECT count(*) FROM public.loyalty_visit_packs WHERE customer_id=c.id)+(SELECT count(*) FROM public.customer_vouchers WHERE customer_id=c.id));
END $$;
REVOKE ALL ON FUNCTION public.crm_customer_delete_preview(uuid) FROM public,anon; GRANT EXECUTE ON FUNCTION public.crm_customer_delete_preview(uuid) TO authenticated,service_role;

-- Enforced on every customer delete, whichever screen or API issues it
CREATE OR REPLACE FUNCTION public.customers_loyalty_delete_policy() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pol text; act jsonb; snap jsonb; r record;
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
   VALUES(r.id,r.business_id,'unlink',0,jsonb_build_object('customer_id',OLD.id,'customer_name',OLD.name,'balance',public.loyalty_account_balance(r::public.loyalty_accounts)),jsonb_build_object('customer_id',null),'CRM customer deleted; card kept',gen_random_uuid(),coalesce(auth.uid(),r.created_by));
  END LOOP;
  snap := jsonb_build_object('kept',(SELECT count(*) FROM public.loyalty_accounts WHERE customer_id=OLD.id)+(SELECT count(*) FROM public.loyalty_cards WHERE customer_id=OLD.id)+(SELECT count(*) FROM public.loyalty_visit_packs WHERE customer_id=OLD.id)+(SELECT count(*) FROM public.customer_vouchers WHERE customer_id=OLD.id));
 END IF;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),OLD.business_id,'crm.customer_deleted',jsonb_build_object('customer_id',OLD.id,'customer_code',OLD.code,'policy',pol,'active_items',act,'loyalty',snap));
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.customers_loyalty_delete_policy() FROM public,anon,authenticated;
CREATE TRIGGER customers_loyalty_delete_policy BEFORE DELETE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.customers_loyalty_delete_policy();

-- Owner: read and choose an allowed rule
CREATE OR REPLACE FUNCTION public.customer_delete_options(_business_id text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.loyalty_platform_settings;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_business_permission(_business_id,'crm.manage',null) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 SELECT * INTO s FROM public.loyalty_platform_settings WHERE id;
 RETURN jsonb_build_object('effective',public.customer_delete_policy_for(_business_id),'chosen',(SELECT customer_delete_policy FROM public.crm_settings WHERE business_id=_business_id),'allowed',to_jsonb(s.customer_delete_allowed),'platform_default',s.customer_delete_default);
END $$;
REVOKE ALL ON FUNCTION public.customer_delete_options(text) FROM public,anon; GRANT EXECUTE ON FUNCTION public.customer_delete_options(text) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.set_customer_delete_policy(_business_id text,_policy text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.loyalty_platform_settings; before text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_business_permission(_business_id,'crm.manage',null) OR public.view_as_active_for(_business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 SELECT * INTO s FROM public.loyalty_platform_settings WHERE id;
 IF _policy IS NOT NULL AND NOT (_policy = ANY(s.customer_delete_allowed)) THEN RAISE EXCEPTION 'policy_not_permitted'; END IF;
 SELECT customer_delete_policy INTO before FROM public.crm_settings WHERE business_id=_business_id;
 INSERT INTO public.crm_settings(business_id,customer_delete_policy) VALUES(_business_id,_policy)
  ON CONFLICT (business_id) DO UPDATE SET customer_delete_policy=EXCLUDED.customer_delete_policy, updated_at=now();
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),_business_id,'crm.customer_delete_policy',jsonb_build_object('before',before,'after',_policy));
END $$;
REVOKE ALL ON FUNCTION public.set_customer_delete_policy(text,text) FROM public,anon; GRANT EXECUTE ON FUNCTION public.set_customer_delete_policy(text,text) TO authenticated,service_role;

-- Master Admin: platform default and permitted rules
CREATE OR REPLACE FUNCTION public.admin_customer_delete_policy() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT (public.has_platform_permission('growth.manage') OR public.has_platform_permission('growth.view')) THEN RAISE EXCEPTION 'Not allowed'; END IF;
 RETURN (SELECT jsonb_build_object('default',customer_delete_default,'allowed',to_jsonb(customer_delete_allowed),'can_manage',public.has_platform_permission('growth.manage')) FROM public.loyalty_platform_settings WHERE id);
END $$;
REVOKE ALL ON FUNCTION public.admin_customer_delete_policy() FROM public,anon; GRANT EXECUTE ON FUNCTION public.admin_customer_delete_policy() TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.admin_save_customer_delete_policy(_default text,_allowed text[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE before jsonb;
BEGIN
 IF NOT public.has_platform_permission('growth.manage') THEN RAISE EXCEPTION 'Not allowed'; END IF;
 IF _allowed IS NULL OR cardinality(_allowed)<1 OR NOT (_default = ANY(_allowed)) THEN RAISE EXCEPTION 'invalid_policy'; END IF;
 SELECT jsonb_build_object('default',customer_delete_default,'allowed',customer_delete_allowed) INTO before FROM public.loyalty_platform_settings WHERE id;
 UPDATE public.loyalty_platform_settings SET customer_delete_default=_default, customer_delete_allowed=(SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(_allowed) x), updated_by=auth.uid(), updated_at=now() WHERE id;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),null,'loyalty_limits.customer_delete_policy',jsonb_build_object('before',before,'after',jsonb_build_object('default',_default,'allowed',_allowed)));
END $$;
REVOKE ALL ON FUNCTION public.admin_save_customer_delete_policy(text,text[]) FROM public,anon; GRANT EXECUTE ON FUNCTION public.admin_save_customer_delete_policy(text,text[]) TO authenticated,service_role;

-- 4. Unlinked cards keep working on the customer page and in Wallet
CREATE OR REPLACE FUNCTION public.loyalty_account_public(_code text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT jsonb_build_object('code',a.code,'first_name',coalesce(split_part(c.name,' ',1),''),'type',a.card_type,'balance',public.loyalty_account_balance(a),'tier',a.tier,'expires_at',a.expires_at,'status',a.status,'program_active',p.active,'program_name',p.name,'description',p.description,'benefits',p.reward,'color',p.color,'business_name',b.name,'logo_url',b.logo_url,'history',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',e.kind,'amount',e.amount,'at',e.created_at) ORDER BY e.created_at DESC) FROM (SELECT * FROM public.loyalty_account_events WHERE account_id=a.id AND kind<>'unlink' ORDER BY created_at DESC,id DESC LIMIT 30) e),'[]'::jsonb))
 FROM public.loyalty_accounts a JOIN public.loyalty_programs p ON p.id=a.program_id LEFT JOIN public.customers c ON c.id=a.customer_id JOIN public.businesses b ON b.id=a.business_id WHERE a.code=upper(btrim(_code)) AND public.business_publicly_listed(a.business_id)
$$;
CREATE OR REPLACE FUNCTION public.wallet_account_data(_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT jsonb_build_object('id',a.id,'program_id',a.program_id,'business_id',a.business_id,'code',a.code,'first_name',coalesce(split_part(c.name,' ',1),''),'type',a.card_type,'balance',public.loyalty_account_balance(a),'tier',a.tier,'expires_at',a.expires_at,'status',a.status,'program_active',p.active AND b.deleted_at IS NULL AND b.account_status NOT IN ('suspended','archived','inactive'),'program_name',p.name,'description',p.description,'benefits',p.reward,'color',p.color,'business_name',b.name,'logo_url',b.logo_url,'currency','INR','history','[]'::jsonb) FROM public.loyalty_accounts a JOIN public.loyalty_programs p ON p.id=a.program_id LEFT JOIN public.customers c ON c.id=a.customer_id JOIN public.businesses b ON b.id=a.business_id WHERE a.id=_id
$$;

-- 5. Owner actions on unlinked cards: explicit reconnect; points cards need a customer
CREATE OR REPLACE FUNCTION public.loyalty_account_action(_code text,_kind text,_amount numeric,_tier text,_expires_at timestamptz,_customer_id uuid,_reason text,_request_id uuid,_event_id uuid DEFAULT null) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.loyalty_accounts; p public.loyalty_programs; ev public.loyalty_account_events; bal numeric; delta numeric:=0; before_v jsonb; after_v jsonb;
BEGIN
 SELECT * INTO a FROM public.loyalty_accounts WHERE code=upper(btrim(_code)) FOR UPDATE;
 IF auth.uid() IS NULL OR a.id IS NULL OR public.view_as_active_for(a.business_id) THEN RAISE EXCEPTION 'account_not_found'; END IF;
 IF NOT public.has_business_permission(a.business_id,'loyalty.manage',null) AND NOT (_kind='redeem' AND public.has_business_permission(a.business_id,'loyalty.earn',null)) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 IF _request_id IS NULL THEN RAISE EXCEPTION 'request_required'; END IF;
 SELECT after_value INTO after_v FROM public.loyalty_account_events WHERE account_id=a.id AND request_id=_request_id;
 IF FOUND THEN RETURN jsonb_build_object('duplicate',true,'balance',after_v); END IF;
 IF length(btrim(coalesce(_reason,''))) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
 SELECT * INTO p FROM public.loyalty_programs WHERE id=a.program_id;
 IF a.card_type='points' AND a.customer_id IS NULL AND _kind IN ('credit','redeem','adjust','reverse') THEN RAISE EXCEPTION 'account_unlinked'; END IF;
 IF a.card_type='points' THEN PERFORM pg_advisory_xact_lock(hashtext(a.customer_id::text)); END IF;
 bal:=public.loyalty_account_balance(a); before_v:=jsonb_build_object('balance',bal,'tier',a.tier,'expires_at',a.expires_at,'status',a.status,'customer_id',a.customer_id);
 IF _kind IN ('credit','redeem','adjust') THEN
 IF a.status<>'active' OR NOT p.active OR (a.expires_at IS NOT NULL AND a.expires_at<=now()) THEN RAISE EXCEPTION 'account_inactive'; END IF;
 IF _amount IS NULL OR abs(_amount)>1000000 OR _amount=0 OR (_kind IN ('credit','redeem') AND _amount<0) OR a.card_type='membership' OR (a.card_type IN ('points','rewards') AND trunc(_amount)<>_amount) THEN RAISE EXCEPTION 'invalid_amount'; END IF;
 delta:=CASE WHEN _kind='redeem' THEN -_amount ELSE _amount END;
 ELSIF _kind='reverse' THEN
 IF a.status<>'active' THEN RAISE EXCEPTION 'account_inactive'; END IF;
 SELECT * INTO ev FROM public.loyalty_account_events WHERE id=_event_id AND account_id=a.id;
 IF ev.id IS NULL OR ev.kind NOT IN ('credit','redeem','adjust') THEN RAISE EXCEPTION 'not_reversible'; END IF;
 IF EXISTS(SELECT 1 FROM public.loyalty_account_events WHERE reverses_event_id=ev.id) THEN RAISE EXCEPTION 'already_reversed'; END IF;
 delta:=-ev.amount;
 ELSIF _kind='details' THEN
 IF _expires_at IS NOT NULL AND _expires_at<=now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
 IF a.card_type='membership' AND NOT (coalesce(_tier,'')=ANY(p.account_tiers)) THEN RAISE EXCEPTION 'invalid_tier'; END IF;
 IF _customer_id IS NOT NULL AND _customer_id IS DISTINCT FROM a.customer_id THEN
 IF a.card_type='points' THEN RAISE EXCEPTION 'points_relink'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.customers WHERE id=_customer_id AND business_id=a.business_id) THEN RAISE EXCEPTION 'customer_not_found'; END IF; a.customer_id:=_customer_id; END IF;
 a.expires_at:=_expires_at; IF a.card_type='membership' THEN a.tier:=_tier; END IF;
 ELSIF _kind='revoke' THEN a.status:='revoked';
 ELSIF _kind='restore' THEN
 IF a.status<>'revoked' OR NOT p.active OR (a.expires_at IS NOT NULL AND a.expires_at<=now()) THEN RAISE EXCEPTION 'account_inactive'; END IF;
 IF a.card_type='points' AND a.customer_id IS NULL THEN RAISE EXCEPTION 'account_unlinked'; END IF; a.status:='active';
 ELSE RAISE EXCEPTION 'invalid_action'; END IF;
 IF bal+delta<0 OR bal+delta>1000000 THEN RAISE EXCEPTION 'insufficient_balance'; END IF;
 IF a.card_type='points' AND delta<>0 THEN
 IF abs(delta)>(public.loyalty_limits_for(a.business_id)->>'max_points_per_txn')::int THEN RAISE EXCEPTION 'loyalty_points_limit'; END IF;
 INSERT INTO public.loyalty_ledger(business_id,customer_id,points,reason,note,reference,created_by) VALUES(a.business_id,a.customer_id,delta::int,CASE WHEN _kind='redeem' THEN 'redeem' ELSE 'adjust' END,btrim(_reason),'Account '||a.code,auth.uid());
 ELSE a.balance:=bal+delta; END IF;
 UPDATE public.loyalty_accounts SET balance=a.balance,tier=a.tier,expires_at=a.expires_at,status=a.status,customer_id=a.customer_id,updated_at=now() WHERE id=a.id;
 after_v:=jsonb_build_object('balance',bal+delta,'tier',a.tier,'expires_at',a.expires_at,'status',a.status,'customer_id',a.customer_id);
 INSERT INTO public.loyalty_account_events(account_id,business_id,kind,amount,before_value,after_value,reason,request_id,reverses_event_id,created_by) VALUES(a.id,a.business_id,_kind,delta,before_v,after_v,btrim(_reason),_request_id,CASE WHEN _kind='reverse' THEN ev.id END,auth.uid());
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),a.business_id,'loyalty.account_'||_kind,jsonb_build_object('account_id',a.id,'before',before_v,'after',after_v,'reason',btrim(_reason)));
 RETURN jsonb_build_object('duplicate',false,'balance',after_v);
END $$;
REVOKE ALL ON FUNCTION public.loyalty_account_action(text,text,numeric,text,timestamptz,uuid,text,uuid,uuid) FROM public,anon; GRANT EXECUTE ON FUNCTION public.loyalty_account_action(text,text,numeric,text,timestamptz,uuid,text,uuid,uuid) TO authenticated,service_role;