ALTER TABLE public.loyalty_programs DROP CONSTRAINT loyalty_programs_card_type_check;
ALTER TABLE public.loyalty_programs ADD CONSTRAINT loyalty_programs_card_type_check CHECK(card_type IN ('stamp','points','prepaid','membership','visit_pack','coupon','gift','rewards','cashback','custom'));
ALTER TABLE public.loyalty_programs ADD COLUMN account_tiers text[] NOT NULL DEFAULT ARRAY['Standard','Gold','VIP']::text[];
ALTER TABLE public.loyalty_programs ADD CONSTRAINT loyalty_account_tiers_valid CHECK(cardinality(account_tiers) BETWEEN 1 AND 20 AND length(array_to_string(account_tiers,''))<=1000);
CREATE TABLE public.loyalty_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id text NOT NULL, program_id uuid NOT NULL REFERENCES public.loyalty_programs(id), customer_id uuid NOT NULL REFERENCES public.customers(id), code text NOT NULL UNIQUE DEFAULT upper(encode(gen_random_bytes(6),'hex')), card_type text NOT NULL CHECK(card_type IN ('points','prepaid','gift','membership','rewards','cashback','custom')), balance numeric(14,2) NOT NULL DEFAULT 0 CHECK(balance>=0), tier text NOT NULL DEFAULT '' CHECK(length(tier)<=80), expires_at timestamptz, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')), created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK(card_type<>'points' OR balance=0)
);
CREATE INDEX loyalty_accounts_business_idx ON public.loyalty_accounts(business_id,created_at DESC,id);
CREATE INDEX loyalty_accounts_customer_idx ON public.loyalty_accounts(customer_id);
CREATE INDEX loyalty_accounts_program_idx ON public.loyalty_accounts(program_id);
GRANT SELECT ON public.loyalty_accounts TO authenticated; GRANT ALL ON public.loyalty_accounts TO service_role;
ALTER TABLE public.loyalty_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "loyalty accounts read" ON public.loyalty_accounts FOR SELECT TO authenticated USING(public.has_any_business_permission(business_id,ARRAY['loyalty.manage','loyalty.earn'],null));
SELECT public.apply_view_as_policies('loyalty_accounts');
CREATE TRIGGER loyalty_accounts_admin_access AFTER INSERT OR UPDATE ON public.loyalty_accounts FOR EACH ROW EXECUTE FUNCTION public.log_admin_access_write();
CREATE TABLE public.loyalty_account_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL REFERENCES public.loyalty_accounts(id), business_id text NOT NULL, kind text NOT NULL CHECK(kind IN ('issue','credit','redeem','adjust','reverse','details','revoke','restore')), amount numeric(14,2) NOT NULL DEFAULT 0, before_value jsonb NOT NULL, after_value jsonb NOT NULL, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 300), request_id uuid NOT NULL, reverses_event_id uuid REFERENCES public.loyalty_account_events(id), created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(account_id,request_id)
);
CREATE UNIQUE INDEX loyalty_account_reverse_once ON public.loyalty_account_events(reverses_event_id) WHERE reverses_event_id IS NOT NULL;
CREATE INDEX loyalty_account_events_account_idx ON public.loyalty_account_events(account_id,created_at DESC,id);
CREATE INDEX loyalty_account_events_business_idx ON public.loyalty_account_events(business_id,created_at DESC,id);
GRANT SELECT ON public.loyalty_account_events TO authenticated; GRANT ALL ON public.loyalty_account_events TO service_role;
ALTER TABLE public.loyalty_account_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "loyalty account events read" ON public.loyalty_account_events FOR SELECT TO authenticated USING(public.has_any_business_permission(business_id,ARRAY['loyalty.manage','loyalty.earn'],null));
SELECT public.apply_view_as_policies('loyalty_account_events');
CREATE TABLE public.loyalty_account_wallet_passes (
 account_id uuid PRIMARY KEY REFERENCES public.loyalty_accounts(id), object_id text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')), created_at timestamptz NOT NULL DEFAULT now(), last_synced_at timestamptz
);
CREATE TABLE public.loyalty_account_wallet_queue (
 account_id uuid PRIMARY KEY REFERENCES public.loyalty_accounts(id), queued_at timestamptz NOT NULL DEFAULT now(), attempts int NOT NULL DEFAULT 0, last_error text, next_attempt_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.loyalty_account_wallet_passes,public.loyalty_account_wallet_queue TO service_role;
ALTER TABLE public.loyalty_account_wallet_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_account_wallet_queue ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.loyalty_account_balance(_a public.loyalty_accounts) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
SELECT CASE WHEN _a.card_type='points' THEN coalesce((SELECT sum(points) FROM public.loyalty_ledger WHERE business_id=_a.business_id AND customer_id=_a.customer_id),0) ELSE _a.balance END $$;
REVOKE ALL ON FUNCTION public.loyalty_account_balance(public.loyalty_accounts) FROM public,anon,authenticated; GRANT EXECUTE ON FUNCTION public.loyalty_account_balance(public.loyalty_accounts) TO service_role;
CREATE OR REPLACE FUNCTION public.loyalty_account_enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.loyalty_account_wallet_passes WHERE account_id=new.id) THEN
 INSERT INTO public.loyalty_account_wallet_queue(account_id) VALUES(new.id) ON CONFLICT(account_id) DO UPDATE SET queued_at=now(),attempts=0,last_error=null,next_attempt_at=now(); END IF; RETURN new;
END $$;
CREATE TRIGGER loyalty_account_enqueue AFTER UPDATE ON public.loyalty_accounts FOR EACH ROW EXECUTE FUNCTION public.loyalty_account_enqueue();
CREATE OR REPLACE FUNCTION public.loyalty_points_account_enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN UPDATE public.loyalty_accounts SET updated_at=now() WHERE business_id=new.business_id AND customer_id=new.customer_id AND card_type='points'; RETURN new; END $$;
CREATE TRIGGER loyalty_points_account_enqueue AFTER INSERT ON public.loyalty_ledger FOR EACH ROW EXECUTE FUNCTION public.loyalty_points_account_enqueue();
CREATE OR REPLACE FUNCTION public.loyalty_account_issue(_program_id uuid,_customer_id uuid,_initial numeric,_tier text,_expires_at timestamptz,_reason text,_request_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.loyalty_programs; a public.loyalty_accounts; v jsonb;
BEGIN
 SELECT * INTO p FROM public.loyalty_programs WHERE id=_program_id;
 IF auth.uid() IS NULL OR p.id IS NULL OR NOT public.has_business_permission(p.business_id,'loyalty.manage',null) OR public.view_as_active_for(p.business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 IF NOT p.active OR p.card_type NOT IN ('points','prepaid','gift','membership','rewards','cashback','custom') THEN RAISE EXCEPTION 'program_inactive'; END IF;
 IF _request_id IS NULL THEN RAISE EXCEPTION 'request_required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p.business_id),hashtext(_request_id::text));
 SELECT la.* INTO a FROM public.loyalty_accounts la JOIN public.loyalty_account_events e ON e.account_id=la.id WHERE e.business_id=p.business_id AND e.request_id=_request_id AND e.kind='issue';
 IF FOUND THEN
 IF a.program_id<>_program_id OR a.customer_id<>_customer_id THEN RAISE EXCEPTION 'request_conflict'; END IF;
 RETURN jsonb_build_object('code',a.code,'duplicate',true); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.customers WHERE id=_customer_id AND business_id=p.business_id) THEN RAISE EXCEPTION 'customer_not_found'; END IF;
 IF length(btrim(coalesce(_reason,''))) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
 IF _initial IS NULL OR _initial<0 OR _initial>1000000 OR (_initial<>0 AND p.card_type IN ('points','membership')) OR (p.card_type='rewards' AND trunc(_initial)<>_initial) THEN RAISE EXCEPTION 'invalid_amount'; END IF;
 IF _expires_at IS NOT NULL AND _expires_at<=now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
 IF p.card_type='membership' AND NOT (coalesce(_tier,'')=ANY(p.account_tiers)) THEN RAISE EXCEPTION 'invalid_tier'; END IF;
 INSERT INTO public.loyalty_accounts(business_id,program_id,customer_id,card_type,balance,tier,expires_at,created_by) VALUES(p.business_id,p.id,_customer_id,p.card_type,_initial,CASE WHEN p.card_type='membership' THEN _tier ELSE '' END,_expires_at,auth.uid()) RETURNING * INTO a;
 v:=jsonb_build_object('balance',public.loyalty_account_balance(a),'tier',a.tier,'expires_at',a.expires_at,'status',a.status,'customer_id',a.customer_id);
 INSERT INTO public.loyalty_account_events(account_id,business_id,kind,amount,before_value,after_value,reason,request_id,created_by) VALUES(a.id,a.business_id,'issue',_initial,'{}',v,btrim(_reason),_request_id,auth.uid());
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),a.business_id,'loyalty.account_issued',jsonb_build_object('account_id',a.id,'after',v,'reason',btrim(_reason)));
 RETURN jsonb_build_object('code',a.code,'duplicate',false);
END $$;
REVOKE ALL ON FUNCTION public.loyalty_account_issue(uuid,uuid,numeric,text,timestamptz,text,uuid) FROM public,anon; GRANT EXECUTE ON FUNCTION public.loyalty_account_issue(uuid,uuid,numeric,text,timestamptz,text,uuid) TO authenticated,service_role;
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
 IF _customer_id IS NOT NULL AND _customer_id<>a.customer_id THEN
 IF a.card_type='points' OR NOT EXISTS(SELECT 1 FROM public.customers WHERE id=_customer_id AND business_id=a.business_id) THEN RAISE EXCEPTION 'customer_not_found'; END IF; a.customer_id:=_customer_id; END IF;
 a.expires_at:=_expires_at; IF a.card_type='membership' THEN a.tier:=_tier; END IF;
 ELSIF _kind='revoke' THEN a.status:='revoked';
 ELSIF _kind='restore' THEN
 IF a.status<>'revoked' OR NOT p.active OR (a.expires_at IS NOT NULL AND a.expires_at<=now()) THEN RAISE EXCEPTION 'account_inactive'; END IF; a.status:='active';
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
CREATE OR REPLACE FUNCTION public.loyalty_account_public(_code text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT jsonb_build_object('code',a.code,'first_name',split_part(c.name,' ',1),'type',a.card_type,'balance',public.loyalty_account_balance(a),'tier',a.tier,'expires_at',a.expires_at,'status',a.status,'program_active',p.active,'program_name',p.name,'description',p.description,'benefits',p.reward,'color',p.color,'business_name',b.name,'logo_url',b.logo_url,'history',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',e.kind,'amount',e.amount,'at',e.created_at) ORDER BY e.created_at DESC) FROM (SELECT * FROM public.loyalty_account_events WHERE account_id=a.id ORDER BY created_at DESC,id DESC LIMIT 30) e),'[]'::jsonb))
 FROM public.loyalty_accounts a JOIN public.loyalty_programs p ON p.id=a.program_id JOIN public.customers c ON c.id=a.customer_id JOIN public.businesses b ON b.id=a.business_id WHERE a.code=upper(btrim(_code)) AND public.business_publicly_listed(a.business_id)
$$;
REVOKE ALL ON FUNCTION public.loyalty_account_public(text) FROM public; GRANT EXECUTE ON FUNCTION public.loyalty_account_public(text) TO anon,authenticated,service_role;
