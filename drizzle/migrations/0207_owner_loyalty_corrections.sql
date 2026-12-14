CREATE TABLE public.loyalty_corrections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id text NOT NULL, target_kind text NOT NULL CHECK(target_kind IN ('stamp','points')), target_id uuid NOT NULL, request_id uuid NOT NULL, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 300), before_value jsonb NOT NULL, after_value jsonb NOT NULL, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(business_id,request_id)
);
CREATE INDEX loyalty_corrections_target_idx ON public.loyalty_corrections(business_id,target_kind,target_id,created_at DESC);
GRANT SELECT ON public.loyalty_corrections TO authenticated; GRANT ALL ON public.loyalty_corrections TO service_role;
ALTER TABLE public.loyalty_corrections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "loyalty corrections read" ON public.loyalty_corrections FOR SELECT TO authenticated USING(public.has_business_permission(business_id,'loyalty.manage',null));
SELECT public.apply_view_as_policies('loyalty_corrections');
ALTER TABLE public.loyalty_card_events DROP CONSTRAINT loyalty_card_events_kind_check;
ALTER TABLE public.loyalty_card_events ADD CONSTRAINT loyalty_card_events_kind_check CHECK(kind IN ('enroll','stamp','reward','redeem','referral_bonus','admin_adjust','admin_reward_adjust','freeze','unfreeze','wallet_unlink','owner_adjust','owner_reward_adjust'));
CREATE OR REPLACE FUNCTION public.owner_correct_stamp(_code text,_stamps int,_rewards int,_reason text,_request_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.loyalty_cards; req int; s int:=coalesce(_stamps,0); w int:=coalesce(_rewards,0); total int; gained int; before_v jsonb; after_v jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
 SELECT * INTO c FROM public.loyalty_cards WHERE code=upper(btrim(_code)) FOR UPDATE;
 IF c.id IS NULL OR NOT public.has_business_permission(c.business_id,'loyalty.manage',null) OR public.view_as_active_for(c.business_id) THEN RAISE EXCEPTION 'card_not_found'; END IF;
 IF _request_id IS NULL THEN RAISE EXCEPTION 'request_required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(c.business_id),hashtext(_request_id::text));
 SELECT after_value INTO after_v FROM public.loyalty_corrections WHERE business_id=c.business_id AND request_id=_request_id AND target_kind='stamp' AND target_id=c.id;
 IF FOUND THEN RETURN jsonb_build_object('duplicate',true,'balance',after_v); END IF;
 IF EXISTS(SELECT 1 FROM public.loyalty_corrections WHERE business_id=c.business_id AND request_id=_request_id) THEN RAISE EXCEPTION 'request_conflict'; END IF;
 IF length(btrim(coalesce(_reason,''))) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
 IF c.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'loyalty_card_frozen'; END IF;
 IF (s=0 AND w=0) OR abs(s)>50 OR abs(w)>10 THEN RAISE EXCEPTION 'wallet_adjust_range'; END IF;
 SELECT stamps_required INTO req FROM public.loyalty_programs WHERE id=c.program_id;
 total:=c.stamps+s;
 IF total<0 OR c.rewards_available+w<0 THEN RAISE EXCEPTION 'wallet_adjust_negative'; END IF;
 gained:=total/req; before_v:=jsonb_build_object('stamps',c.stamps,'total_stamps',c.total_stamps,'rewards',c.rewards_available);
 UPDATE public.loyalty_cards SET stamps=total%req,total_stamps=greatest(0,total_stamps+s),rewards_available=rewards_available+w+gained WHERE id=c.id RETURNING * INTO c;
 after_v:=jsonb_build_object('stamps',c.stamps,'total_stamps',c.total_stamps,'rewards',c.rewards_available);
 INSERT INTO public.loyalty_corrections(business_id,target_kind,target_id,request_id,reason,before_value,after_value,created_by) VALUES(c.business_id,'stamp',c.id,_request_id,btrim(_reason),before_v,after_v,auth.uid());
 IF s<>0 THEN INSERT INTO public.loyalty_card_events(card_id,business_id,kind,amount,note,created_by) VALUES(c.id,c.business_id,'owner_adjust',s,btrim(_reason),auth.uid()); END IF;
 IF w+gained<>0 THEN INSERT INTO public.loyalty_card_events(card_id,business_id,kind,amount,note,created_by) VALUES(c.id,c.business_id,'owner_reward_adjust',w+gained,btrim(_reason),auth.uid()); END IF;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),c.business_id,'loyalty.owner_corrected',jsonb_build_object('card_id',c.id,'before',before_v,'after',after_v,'reason',btrim(_reason)));
 RETURN jsonb_build_object('duplicate',false,'balance',after_v);
END $$;
REVOKE ALL ON FUNCTION public.owner_correct_stamp(text,int,int,text,uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.owner_correct_stamp(text,int,int,text,uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.owner_correct_points(_business_id text,_customer_id uuid,_points int,_reason text,_request_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE bal int; after_v jsonb; l jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_business_permission(_business_id,'loyalty.manage',null) OR public.view_as_active_for(_business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.customers WHERE id=_customer_id AND business_id=_business_id) THEN RAISE EXCEPTION 'customer_not_found'; END IF;
 IF _request_id IS NULL THEN RAISE EXCEPTION 'request_required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(_business_id),hashtext(_request_id::text));
 SELECT after_value INTO after_v FROM public.loyalty_corrections WHERE business_id=_business_id AND request_id=_request_id AND target_kind='points' AND target_id=_customer_id;
 IF FOUND THEN RETURN jsonb_build_object('duplicate',true,'balance',after_v); END IF;
 IF EXISTS(SELECT 1 FROM public.loyalty_corrections WHERE business_id=_business_id AND request_id=_request_id) THEN RAISE EXCEPTION 'request_conflict'; END IF;
 IF length(btrim(coalesce(_reason,''))) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
 l:=public.loyalty_limits_for(_business_id);
 IF _points IS NULL OR _points=0 OR abs(_points)>(l->>'max_points_per_txn')::int THEN RAISE EXCEPTION 'loyalty_points_limit'; END IF;
 IF _points>0 AND NOT (l->>'points_enabled')::boolean THEN RAISE EXCEPTION 'loyalty_points_disabled'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(_customer_id::text));
 SELECT coalesce(sum(points),0)::int INTO bal FROM public.loyalty_ledger WHERE business_id=_business_id AND customer_id=_customer_id;
 IF bal+_points<0 THEN RAISE EXCEPTION 'wallet_adjust_negative'; END IF;
 INSERT INTO public.loyalty_ledger(business_id,customer_id,points,reason,note,reference,created_by) VALUES(_business_id,_customer_id,_points,'adjust',btrim(_reason),'Owner correction',auth.uid());
 after_v:=jsonb_build_object('points',bal+_points);
 INSERT INTO public.loyalty_corrections(business_id,target_kind,target_id,request_id,reason,before_value,after_value,created_by) VALUES(_business_id,'points',_customer_id,_request_id,btrim(_reason),jsonb_build_object('points',bal),after_v,auth.uid());
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),_business_id,'loyalty.points_corrected',jsonb_build_object('customer_id',_customer_id,'before',bal,'after',bal+_points,'reason',btrim(_reason)));
 RETURN jsonb_build_object('duplicate',false,'balance',after_v);
END $$;
REVOKE ALL ON FUNCTION public.owner_correct_points(text,uuid,int,text,uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.owner_correct_points(text,uuid,int,text,uuid) TO authenticated,service_role;