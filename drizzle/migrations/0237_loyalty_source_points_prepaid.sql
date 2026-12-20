ALTER TABLE public.loyalty_programs ADD COLUMN IF NOT EXISTS source_rules jsonb;
CREATE OR REPLACE FUNCTION public.loyalty_source_rules_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE r jsonb; x jsonb; n integer;
BEGIN
 r:=NEW.source_rules;
 IF r IS NULL THEN RETURN NEW; END IF;
 IF jsonb_typeof(r)<>'object' OR octet_length(r::text)>16000 THEN RAISE EXCEPTION 'invalid_source_rules'; END IF;
 IF NEW.card_type='points' THEN
  IF NOT (r ? 'points_per_unit') OR jsonb_typeof(r->'points_per_unit')<>'number' OR (r->>'points_per_unit')::numeric NOT BETWEEN 1 AND 1000 OR trunc((r->>'points_per_unit')::numeric)<>(r->>'points_per_unit')::numeric OR EXISTS(SELECT 1 FROM jsonb_object_keys(r) k WHERE k NOT IN ('points_per_unit','rewards')) THEN RAISE EXCEPTION 'invalid_source_rules'; END IF;
  IF jsonb_typeof(r->'rewards') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_source_rules'; END IF;
  n:=jsonb_array_length(r->'rewards'); IF n NOT BETWEEN 1 AND 12 THEN RAISE EXCEPTION 'invalid_source_rules'; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(r->'rewards') LOOP
   IF jsonb_typeof(x)<>'object' OR jsonb_typeof(x->'title') IS DISTINCT FROM 'string' OR length(btrim(x->>'title')) NOT BETWEEN 1 AND 60 OR jsonb_typeof(x->'points') IS DISTINCT FROM 'number' OR (x->>'points')::numeric NOT BETWEEN 1 AND 1000000 OR trunc((x->>'points')::numeric)<>(x->>'points')::numeric OR EXISTS(SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('title','points')) THEN RAISE EXCEPTION 'invalid_source_rules'; END IF;
  END LOOP;
  IF (SELECT count(DISTINCT (value->>'points')::numeric) FROM jsonb_array_elements(r->'rewards'))<>n THEN RAISE EXCEPTION 'invalid_source_rules'; END IF;
 ELSIF NEW.card_type='prepaid' THEN
  IF jsonb_typeof(r->'min_top_up_minor') IS DISTINCT FROM 'number' OR jsonb_typeof(r->'bonus_percent') IS DISTINCT FROM 'number' OR (r->>'min_top_up_minor')::numeric NOT BETWEEN 1 AND 100000000 OR trunc((r->>'min_top_up_minor')::numeric)<>(r->>'min_top_up_minor')::numeric OR (r->>'bonus_percent')::numeric NOT BETWEEN 0 AND 100 OR trunc((r->>'bonus_percent')::numeric)<>(r->>'bonus_percent')::numeric OR EXISTS(SELECT 1 FROM jsonb_object_keys(r) k WHERE k NOT IN ('min_top_up_minor','bonus_percent')) THEN RAISE EXCEPTION 'invalid_source_rules'; END IF;
 ELSE RAISE EXCEPTION 'invalid_source_type'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER loyalty_source_rules_validate BEFORE INSERT OR UPDATE OF source_rules,card_type ON public.loyalty_programs FOR EACH ROW EXECUTE FUNCTION public.loyalty_source_rules_guard();
CREATE TABLE public.loyalty_source_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id text NOT NULL REFERENCES public.businesses(id),
 account_id uuid NOT NULL REFERENCES public.loyalty_accounts(id),
 request_id uuid NOT NULL,
 action text NOT NULL,
 input jsonb NOT NULL,
 rules_snapshot jsonb NOT NULL,
 result jsonb NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(account_id,request_id)
);
CREATE INDEX loyalty_source_requests_business_date ON public.loyalty_source_requests(business_id,created_at DESC);
GRANT SELECT ON public.loyalty_source_requests TO authenticated;
GRANT ALL ON public.loyalty_source_requests TO service_role;
ALTER TABLE public.loyalty_source_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY loyalty_source_requests_read ON public.loyalty_source_requests FOR SELECT TO authenticated USING (public.has_business_permission(business_id,'loyalty.manage',null) OR public.has_business_permission(business_id,'loyalty.earn',null));
CREATE OR REPLACE FUNCTION public.loyalty_source_credit(_type text,_rules jsonb,_minor bigint,_currency text) RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE scale numeric; credit numeric;
BEGIN
 IF _minor IS NULL OR _minor NOT BETWEEN 1 AND 100000000 THEN RAISE EXCEPTION 'invalid_source_amount'; END IF;
 scale:=CASE WHEN _currency IN ('BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF') THEN 1 ELSE 100 END;
 IF _type='points' THEN credit:=floor(_minor::numeric*(_rules->>'points_per_unit')::numeric/scale);
 ELSIF _type='prepaid' THEN
 IF _minor<(_rules->>'min_top_up_minor')::bigint THEN RAISE EXCEPTION 'source_minimum_top_up'; END IF;
 credit:=(_minor+floor(_minor::numeric*(_rules->>'bonus_percent')::numeric/100))/scale;
 ELSE RAISE EXCEPTION 'invalid_source_type'; END IF;
 IF credit IS NULL OR credit<=0 OR credit>1000000 THEN RAISE EXCEPTION 'invalid_source_amount'; END IF;
 RETURN credit;
END $$;
REVOKE ALL ON FUNCTION public.loyalty_source_credit(text,jsonb,bigint,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.loyalty_source_credit(text,jsonb,bigint,text) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.loyalty_source_action(_code text,_action text,_minor bigint,_reward_index integer,_reason text,_request_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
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
 SELECT b.currency INTO currency FROM public.businesses b WHERE b.id=a.business_id;
 IF (_action='purchase' AND a.card_type='points') OR (_action='top_up' AND a.card_type='prepaid') THEN
 IF _reward_index IS NOT NULL THEN RAISE EXCEPTION 'invalid_source_action'; END IF;
 amount:=public.loyalty_source_credit(a.card_type,p.source_rules,_minor,currency); kind:='credit';
 ELSIF _action='reward' AND a.card_type='points' THEN
 IF _minor IS NOT NULL OR _reward_index IS NULL OR _reward_index<0 OR _reward_index>=jsonb_array_length(p.source_rules->'rewards') THEN RAISE EXCEPTION 'invalid_source_action'; END IF;
 reward:=p.source_rules->'rewards'->_reward_index; amount:=(reward->>'points')::numeric; kind:='redeem';
 ELSE RAISE EXCEPTION 'invalid_source_action'; END IF;
 result:=public.loyalty_account_action(a.code,kind,amount,'',NULL,NULL,left(btrim(_reason)||CASE WHEN kind='redeem' THEN ' · '||(reward->>'title') ELSE ' · '||_action||' '||_minor::text||' minor '||currency END,300),_request_id,NULL);
 result:=result||jsonb_build_object('calculated_amount',amount,'source_action',_action,'reward',reward);
 INSERT INTO public.loyalty_source_requests(business_id,account_id,request_id,action,input,rules_snapshot,result,created_by) VALUES(a.business_id,a.id,_request_id,_action,input,p.source_rules,result,auth.uid());
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.loyalty_source_action(text,text,bigint,integer,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.loyalty_source_action(text,text,bigint,integer,text,uuid) TO authenticated,service_role;
COMMENT ON COLUMN public.loyalty_programs.source_rules IS 'Optional StampPass-compatible rules; NULL retains existing behavior. Source transactions reuse existing balances and history.';