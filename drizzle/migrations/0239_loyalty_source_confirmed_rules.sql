CREATE OR REPLACE FUNCTION public.loyalty_source_action(_code text,_action text,_minor bigint,_reward_index integer,_reason text,_request_id uuid,_expected_rules jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.loyalty_accounts; p public.loyalty_programs; old public.loyalty_source_requests; currency text; amount numeric; kind text; reward jsonb; result jsonb; input jsonb;
BEGIN
 SELECT * INTO a FROM public.loyalty_accounts WHERE code=upper(btrim(_code)) FOR UPDATE;
 IF auth.uid() IS NULL OR a.id IS NULL OR public.view_as_active_for(a.business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 IF NOT public.has_business_permission(a.business_id,'loyalty.manage',null) AND NOT (_action='reward' AND public.has_business_permission(a.business_id,'loyalty.earn',null)) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 IF _request_id IS NULL OR length(btrim(coalesce(_reason,''))) NOT BETWEEN 3 AND 220 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
 input:=jsonb_build_object('action',_action,'minor',_minor,'reward_index',_reward_index,'reason',btrim(_reason));
 SELECT * INTO old FROM public.loyalty_source_requests WHERE account_id=a.id AND request_id=_request_id;
 IF FOUND THEN IF old.input IS DISTINCT FROM input THEN RAISE EXCEPTION 'request_conflict'; END IF; RETURN old.result||jsonb_build_object('duplicate',true); END IF;
 IF EXISTS(SELECT 1 FROM public.loyalty_account_events WHERE account_id=a.id AND request_id=_request_id) THEN RAISE EXCEPTION 'request_conflict'; END IF;
 SELECT * INTO p FROM public.loyalty_programs WHERE id=a.program_id FOR SHARE;
 IF p.source_rules IS NULL OR a.card_type<>p.card_type THEN RAISE EXCEPTION 'source_rules_unavailable'; END IF;
 IF _expected_rules IS NULL OR _expected_rules IS DISTINCT FROM p.source_rules THEN RAISE EXCEPTION 'source_rules_changed'; END IF;
 SELECT coalesce((SELECT cs.currency FROM public.crm_settings cs WHERE cs.business_id=a.business_id),'INR') INTO currency;
 IF (_action='purchase' AND a.card_type='points') OR (_action='top_up' AND a.card_type='prepaid') THEN
 IF _reward_index IS NOT NULL THEN RAISE EXCEPTION 'invalid_source_action'; END IF;
 IF _action='purchase' AND EXISTS(SELECT 1 FROM public.loyalty_source_requests sr WHERE sr.account_id=a.id AND sr.action='purchase' AND sr.created_at>now()-make_interval(mins=>p.cooldown_minutes)) THEN RAISE EXCEPTION 'source_purchase_cooldown'; END IF;
 amount:=public.loyalty_source_credit(a.card_type,p.source_rules,_minor,currency); kind:='credit';
 ELSIF _action='reward' AND a.card_type='points' THEN
 IF _minor IS NOT NULL OR _reward_index IS NULL OR _reward_index<0 OR _reward_index>=jsonb_array_length(p.source_rules->'rewards') THEN RAISE EXCEPTION 'invalid_source_action'; END IF;
 reward:=p.source_rules->'rewards'->_reward_index; amount:=(reward->>'points')::numeric; kind:='redeem';
 ELSE RAISE EXCEPTION 'invalid_source_action'; END IF;
 result:=public.loyalty_account_action(a.code,kind,amount,'',NULL,NULL,left(btrim(_reason)||CASE WHEN kind='redeem' THEN ' · '||(reward->>'title') ELSE ' · '||_action||' '||_minor::text||' minor '||currency END,300),_request_id,NULL);
 result:=result||jsonb_build_object('calculated_amount',amount,'source_action',_action,'reward',reward,'currency',currency);
 INSERT INTO public.loyalty_source_requests(business_id,account_id,request_id,action,input,rules_snapshot,result,created_by) VALUES(a.business_id,a.id,_request_id,_action,input,p.source_rules,result,auth.uid());
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.loyalty_source_action(text,text,bigint,integer,text,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.loyalty_source_action(text,text,bigint,integer,text,uuid,jsonb) TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.loyalty_source_action(text,text,bigint,integer,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON FUNCTION public.loyalty_source_action(text,text,bigint,integer,text,uuid) IS 'DEPRECATED: use overload with expected source rules to prevent stale confirmations.';
CREATE INDEX loyalty_source_requests_account_action_date ON public.loyalty_source_requests(account_id,action,created_at DESC);