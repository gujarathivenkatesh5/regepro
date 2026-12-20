
INSERT INTO public.permission_catalog(key,label,module,position) VALUES
 ('loyalty.view','See loyalty cards, card holders and history (read only)','Loyalty & shop',34),
 ('loyalty.enrol','Add card holders and issue balance or membership cards','Loyalty & shop',35),
 ('loyalty.earn','Add stamps, points and rewards credit at the counter','Loyalty & shop',36),
 ('loyalty.redeem','Redeem rewards, pack visits, balances and personal vouchers','Loyalty & shop',37),
 ('loyalty.sell','Sell visit packs and load prepaid or gift balances','Loyalty & shop',38),
 ('loyalty.correct','Correct, undo, refund and cancel loyalty transactions','Loyalty & shop',39),
 ('loyalty.referrals','Decline, restore and reverse friend referrals','Loyalty & shop',40)
ON CONFLICT (key) DO NOTHING;

-- One rule for every loyalty action: full loyalty management, or the single right for that action.
CREATE OR REPLACE FUNCTION public.loyalty_can(_business_id text, _action text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $fn$
  SELECT CASE
    WHEN _action = 'read' THEN public.has_any_business_permission(_business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals'], NULL)
    WHEN _action IN ('manage','view','enrol','earn','redeem','sell','correct','referrals')
      THEN public.has_any_business_permission(_business_id, ARRAY['loyalty.manage','loyalty.'||_action], NULL)
    ELSE false END
$fn$;
REVOKE EXECUTE ON FUNCTION public.loyalty_can(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loyalty_can(text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.loyalty_stamp(_code text, _count integer, _note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; p public.loyalty_programs; total int; gained int; ref public.loyalty_referrals; fb int := 0; rb int := 0; before_rewards int; l jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if _count is null or _count < 1 or _count > 10 then raise exception 'invalid_count'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(_code)) for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  if not public.loyalty_can(c.business_id, 'earn') then raise exception 'card_not_found'; end if;
  if not public.can_manage_business(c.business_id) and (
       c.wallet_user_id = auth.uid()
       or exists (select 1 from public.staff_members s where s.user_id = auth.uid() and s.business_id = c.business_id
                  and nullif(right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 10), '') = c.phone_key)) then
    raise exception 'own_card';
  end if;
  if c.frozen_at is not null then raise exception 'loyalty_card_frozen'; end if;
  select * into p from public.loyalty_programs where id = c.program_id;
  if not p.active then raise exception 'program_inactive'; end if;
  if c.last_stamp_at is not null and p.cooldown_minutes > 0 and c.last_stamp_at > now() - make_interval(mins => p.cooldown_minutes) then
    raise exception 'too_soon';
  end if;
  total := c.stamps + _count;
  gained := total / p.stamps_required;
  update public.loyalty_cards set stamps = total % p.stamps_required, total_stamps = total_stamps + _count,
    rewards_available = rewards_available + gained, last_stamp_at = now() where id = c.id
  returning * into c;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  values (c.id, c.business_id, 'stamp', _count, left(coalesce(_note, ''), 200), auth.uid());
  if gained > 0 then
    insert into public.loyalty_card_events (card_id, business_id, kind, amount, created_by) values (c.id, c.business_id, 'reward', gained, auth.uid());
  end if;
  select * into ref from public.loyalty_referrals where referred_card_id = c.id and status = 'pending' for update;
  if ref.id is not null then
    l := public.loyalty_limits_for(c.business_id);
    if ref.created_at < now() - make_interval(days => (l->>'referral_valid_days')::int) then
      update public.loyalty_referrals set status = 'expired' where id = ref.id;
    elsif not p.referral_enabled or not (l->>'referrals_enabled')::boolean then
      update public.loyalty_referrals set status = 'rejected', reject_reason = 'referrals_off' where id = ref.id;
    else
      before_rewards := c.rewards_available;
      fb := public.loyalty_bonus_stamps(c.id, least(p.friend_bonus_stamps, (l->>'max_friend_bonus')::int), 'Welcome bonus for joining through a friend');
      rb := public.loyalty_bonus_stamps(ref.referrer_card_id, least(p.referrer_bonus_stamps, (l->>'max_referrer_bonus')::int), 'Thanks for sharing with a friend');
      update public.loyalty_referrals set status = 'rewarded', rewarded_at = now(), referrer_bonus = rb, friend_bonus = fb where id = ref.id;
      select * into c from public.loyalty_cards where id = c.id;
      gained := gained + (c.rewards_available - before_rewards);
    end if;
  end if;
  return jsonb_build_object('stamps', c.stamps, 'rewards_available', c.rewards_available, 'gained', gained, 'name', c.name, 'referral_bonus', fb);
end $function$;

CREATE OR REPLACE FUNCTION public.loyalty_redeem(_code text, _note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(_code)) for update;
  if c.id is null or not public.loyalty_can(c.business_id, 'redeem') then raise exception 'card_not_found'; end if;
  if c.frozen_at is not null then raise exception 'loyalty_card_frozen'; end if;
  if c.rewards_available < 1 then raise exception 'no_reward'; end if;
  update public.loyalty_cards set rewards_available = rewards_available - 1, rewards_redeemed = rewards_redeemed + 1 where id = c.id returning * into c;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  values (c.id, c.business_id, 'redeem', 1, left(coalesce(_note, ''), 200), auth.uid());
  return jsonb_build_object('stamps', c.stamps, 'rewards_available', c.rewards_available, 'name', c.name);
end $function$;

CREATE OR REPLACE FUNCTION public.visit_pack_sell(_program_id uuid, _name text, _phone text, _price numeric DEFAULT NULL::numeric, _note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p public.loyalty_programs; digits text; pkey text; cust uuid; new_code text; pack uuid; tries int := 0; price numeric;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into p from public.loyalty_programs where id = _program_id and card_type = 'visit_pack';
  if p.id is null or not public.loyalty_can(p.business_id, 'sell') then raise exception 'program_unavailable'; end if;
  if not p.active then raise exception 'program_inactive'; end if;
  if char_length(btrim(coalesce(_name, ''))) not between 1 and 80 then raise exception 'invalid_name'; end if;
  digits := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
  if char_length(digits) < 10 or char_length(digits) > 15 then raise exception 'invalid_phone'; end if;
  pkey := right(digits, 10);
  price := coalesce(_price, p.pack_price, 0);
  if price < 0 or price > 10000000 then raise exception 'invalid_price'; end if;
  select id into cust from public.customers where business_id = p.business_id and phone_key = pkey order by created_at limit 1;
  if cust is null then
    insert into public.customers (business_id, name, phone, source) values (p.business_id, btrim(_name), btrim(_phone), 'loyalty') returning id into cust;
  end if;
  loop
    new_code := upper(substr(translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=0O1IL', ''), 1, 8));
    exit when char_length(new_code) = 8 and not exists (select 1 from public.loyalty_visit_packs where code = new_code)
      and not exists (select 1 from public.loyalty_cards where code = new_code);
    tries := tries + 1;
    if tries > 10 then raise exception 'code_generation_failed'; end if;
  end loop;
  insert into public.loyalty_visit_packs (program_id, business_id, customer_id, name, phone, phone_key, code, visits_total, price_paid, expires_at, sold_by)
  values (p.id, p.business_id, cust, btrim(_name), btrim(_phone), pkey, new_code, p.pack_visits, round(price, 2),
    case when p.pack_valid_days is null then null else now() + make_interval(days => p.pack_valid_days) end, auth.uid())
  returning id into pack;
  insert into public.loyalty_visit_pack_events (pack_id, business_id, kind, visits, amount, note, created_by)
  values (pack, p.business_id, 'sell', p.pack_visits, round(price, 2), left(btrim(coalesce(_note, '')), 300), auth.uid());
  return jsonb_build_object('id', pack, 'code', new_code);
end $function$;

CREATE OR REPLACE FUNCTION public.visit_pack_redeem(_code text, _visits integer, _request_id uuid, _note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.loyalty_visit_packs;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if _visits is null or _visits < 1 or _visits > 20 then raise exception 'invalid_visits'; end if;
  select * into k from public.loyalty_visit_packs where code = upper(btrim(_code)) for update;
  if k.id is null or not public.loyalty_can(k.business_id, 'redeem') then raise exception 'pack_not_found'; end if;
  if _request_id is not null and exists (select 1 from public.loyalty_visit_pack_events where request_id = _request_id) then
    return jsonb_build_object('remaining', k.visits_total - k.visits_used, 'duplicate', true);
  end if;
  if k.status <> 'active' then raise exception 'pack_refunded'; end if;
  if k.expires_at is not null and k.expires_at <= now() then raise exception 'pack_expired'; end if;
  if k.visits_used + _visits > k.visits_total then raise exception 'pack_not_enough_visits'; end if;
  update public.loyalty_visit_packs set visits_used = visits_used + _visits where id = k.id;
  insert into public.loyalty_visit_pack_events (pack_id, business_id, kind, visits, note, request_id, created_by)
  values (k.id, k.business_id, 'redeem', _visits, left(btrim(coalesce(_note, '')), 300), _request_id, auth.uid());
  return jsonb_build_object('remaining', k.visits_total - k.visits_used - _visits);
end $function$;

CREATE OR REPLACE FUNCTION public.visit_pack_reverse(_event_id uuid, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e public.loyalty_visit_pack_events; k public.loyalty_visit_packs;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then raise exception 'invalid_reason'; end if;
  select * into e from public.loyalty_visit_pack_events where id = _event_id;
  if e.id is null or not public.loyalty_can(e.business_id, 'correct') then raise exception 'pack_not_found'; end if;
  if e.kind <> 'redeem' then raise exception 'not_reversible'; end if;
  select * into k from public.loyalty_visit_packs where id = e.pack_id for update;
  if k.status <> 'active' then raise exception 'pack_refunded'; end if;
  if exists (select 1 from public.loyalty_visit_pack_events where reverses_event_id = e.id) then raise exception 'already_reversed'; end if;
  update public.loyalty_visit_packs set visits_used = greatest(0, visits_used - e.visits) where id = k.id;
  insert into public.loyalty_visit_pack_events (pack_id, business_id, kind, visits, note, reverses_event_id, created_by)
  values (k.id, k.business_id, 'reverse', e.visits, btrim(_reason), e.id, auth.uid());
  return jsonb_build_object('remaining', k.visits_total - greatest(0, k.visits_used - e.visits));
end $function$;

CREATE OR REPLACE FUNCTION public.visit_pack_refund(_code text, _amount numeric, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.loyalty_visit_packs;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then raise exception 'invalid_reason'; end if;
  select * into k from public.loyalty_visit_packs where code = upper(btrim(_code)) for update;
  if k.id is null or not public.loyalty_can(k.business_id, 'correct') then raise exception 'pack_not_found'; end if;
  if k.status <> 'active' then raise exception 'pack_refunded'; end if;
  if _amount is null or _amount < 0 or _amount > k.price_paid then raise exception 'invalid_refund_amount'; end if;
  update public.loyalty_visit_packs set status = 'refunded', refunded_amount = round(_amount, 2), refunded_at = now() where id = k.id;
  insert into public.loyalty_visit_pack_events (pack_id, business_id, kind, visits, amount, note, created_by)
  values (k.id, k.business_id, 'refund', k.visits_total - k.visits_used, round(_amount, 2), btrim(_reason), auth.uid());
  return jsonb_build_object('status', 'refunded');
end $function$;

CREATE OR REPLACE FUNCTION public.customer_voucher_reverse(_event_id uuid, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e public.customer_voucher_events; v public.customer_vouchers;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then raise exception 'invalid_reason'; end if;
  select * into e from public.customer_voucher_events where id = _event_id;
  if e.id is null or not public.loyalty_can(e.business_id, 'correct') then raise exception 'voucher_not_found'; end if;
  if e.kind <> 'redeem' then raise exception 'not_reversible'; end if;
  select * into v from public.customer_vouchers where id = e.voucher_id for update;
  if exists (select 1 from public.customer_voucher_events where reverses_event_id = e.id) then raise exception 'already_reversed'; end if;
  update public.customer_vouchers set used_count = greatest(0, used_count - 1) where id = v.id;
  insert into public.customer_voucher_events (voucher_id, business_id, kind, note, reverses_event_id, created_by)
  values (v.id, v.business_id, 'reverse', btrim(_reason), e.id, auth.uid());
  return jsonb_build_object('uses_left', v.max_uses - greatest(0, v.used_count - 1));
end $function$;

CREATE OR REPLACE FUNCTION public.customer_voucher_revoke(_code text, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v public.customer_vouchers;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then raise exception 'invalid_reason'; end if;
  select * into v from public.customer_vouchers where code = upper(btrim(_code)) for update;
  if v.id is null or not public.loyalty_can(v.business_id, 'correct') then raise exception 'voucher_not_found'; end if;
  if v.status <> 'active' then raise exception 'voucher_revoked'; end if;
  update public.customer_vouchers set status = 'revoked', revoked_at = now(), revoke_reason = btrim(_reason) where id = v.id;
  insert into public.customer_voucher_events (voucher_id, business_id, kind, note, created_by)
  values (v.id, v.business_id, 'revoke', btrim(_reason), auth.uid());
  return jsonb_build_object('status', 'revoked');
end $function$;

CREATE OR REPLACE FUNCTION public.owner_correct_stamp(_code text, _stamps integer, _rewards integer, _reason text, _request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.loyalty_cards; req int; s int:=coalesce(_stamps,0); w int:=coalesce(_rewards,0); total int; gained int; before_v jsonb; after_v jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
 SELECT * INTO c FROM public.loyalty_cards WHERE code=upper(btrim(_code)) FOR UPDATE;
 IF c.id IS NULL OR NOT public.loyalty_can(c.business_id, 'correct') OR public.view_as_active_for(c.business_id) THEN RAISE EXCEPTION 'card_not_found'; END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.owner_correct_points(_business_id text, _customer_id uuid, _points integer, _reason text, _request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE bal int; after_v jsonb; l jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.loyalty_can(_business_id, 'correct') OR public.view_as_active_for(_business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.loyalty_account_issue(_program_id uuid, _customer_id uuid, _initial numeric, _tier text, _expires_at timestamp with time zone, _reason text, _request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE p public.loyalty_programs; a public.loyalty_accounts; v jsonb;
BEGIN
 SELECT * INTO p FROM public.loyalty_programs WHERE id=_program_id;
 IF auth.uid() IS NULL OR p.id IS NULL OR NOT public.loyalty_can(p.business_id, 'enrol') OR public.view_as_active_for(p.business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.owner_card_add(_program_id uuid, _name text, _phone text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE p public.loyalty_programs; new_code text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO p FROM public.loyalty_programs WHERE id = _program_id;
  IF p.id IS NULL OR NOT public.loyalty_can(p.business_id, 'enrol') OR public.view_as_active_for(p.business_id) THEN RAISE EXCEPTION 'program_unavailable'; END IF;
  new_code := public.loyalty_enroll_ref(p.id, _name, _phone, NULL);
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), p.business_id, 'loyalty.owner_card_added', jsonb_build_object('program_id', p.id, 'code', new_code));
  RETURN new_code;
END $function$;

CREATE OR REPLACE FUNCTION public.owner_referral_decide(_referral_id uuid, _action text, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE f public.loyalty_referrals; r text := btrim(coalesce(_reason, '')); a int := 0; b int := 0; note text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO f FROM public.loyalty_referrals WHERE id = _referral_id FOR UPDATE;
  IF f.id IS NULL OR NOT public.loyalty_can(f.business_id, 'referrals') OR public.view_as_active_for(f.business_id) THEN RAISE EXCEPTION 'loyalty_referral_not_found'; END IF;
  IF length(r) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF _action = 'reject' THEN
    IF f.status <> 'pending' THEN RAISE EXCEPTION 'loyalty_referral_state'; END IF;
    UPDATE public.loyalty_referrals SET status = 'rejected', reject_reason = 'owner_declined', decided_note = r, decided_by = auth.uid(), decided_at = now() WHERE id = f.id;
  ELSIF _action = 'reopen' THEN
    IF f.status <> 'rejected' OR f.reject_reason IS DISTINCT FROM 'owner_declined' THEN RAISE EXCEPTION 'loyalty_referral_state'; END IF;
    UPDATE public.loyalty_referrals SET status = 'pending', reject_reason = NULL, decided_note = r, decided_by = auth.uid(), decided_at = now() WHERE id = f.id;
  ELSIF _action = 'reverse' THEN
    IF f.status <> 'rewarded' THEN RAISE EXCEPTION 'loyalty_referral_state'; END IF;
    note := 'Referral reversed: ' || r;
    -- Lock both cards in a fixed order so two reversals can never wait on each other.
    PERFORM 1 FROM public.loyalty_cards WHERE id IN (f.referrer_card_id, f.referred_card_id) ORDER BY id FOR UPDATE;
    a := public.loyalty_take_back_stamps(f.referrer_card_id, f.referrer_bonus, note);
    b := public.loyalty_take_back_stamps(f.referred_card_id, f.friend_bonus, note);
    UPDATE public.loyalty_referrals SET status = 'rejected', reject_reason = 'owner_reversed', decided_note = r, decided_by = auth.uid(), decided_at = now() WHERE id = f.id;
  ELSE
    RAISE EXCEPTION 'invalid_action';
  END IF;
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), f.business_id, 'loyalty.owner_referral_' || _action, jsonb_build_object('referral_id', f.id, 'reason', r, 'taken_from_sharer', a, 'taken_from_friend', b));
  RETURN jsonb_build_object('action', _action, 'taken_from_sharer', a, 'taken_from_friend', b);
END $function$;

CREATE OR REPLACE FUNCTION public.customer_voucher_redeem(_code text, _request_id uuid, _amount numeric DEFAULT 0, _note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v public.customer_vouchers;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into v from public.customer_vouchers where code = upper(btrim(_code)) for update;
  if v.id is null or not public.loyalty_can(v.business_id, 'redeem') then raise exception 'voucher_not_found'; end if;
  if _request_id is not null and exists (select 1 from public.customer_voucher_events where request_id = _request_id) then
    return jsonb_build_object('uses_left', v.max_uses - v.used_count, 'duplicate', true);
  end if;
  if v.status <> 'active' then raise exception 'voucher_revoked'; end if;
  if v.valid_from is not null and v.valid_from > now() then raise exception 'voucher_not_started'; end if;
  if v.expires_at is not null and v.expires_at <= now() then raise exception 'voucher_expired'; end if;
  if v.used_count >= v.max_uses then raise exception 'voucher_used_up'; end if;
  if coalesce(_amount, 0) < 0 or coalesce(_amount, 0) > 10000000 then raise exception 'invalid_amount'; end if;
  if v.min_order > 0 and coalesce(_amount, 0) > 0 and _amount < v.min_order then raise exception 'voucher_min_order'; end if;
  update public.customer_vouchers set used_count = used_count + 1 where id = v.id;
  insert into public.customer_voucher_events (voucher_id, business_id, kind, amount, note, request_id, created_by)
  values (v.id, v.business_id, 'redeem', round(coalesce(_amount, 0), 2), left(btrim(coalesce(_note, '')), 300), _request_id, auth.uid());
  return jsonb_build_object('uses_left', v.max_uses - v.used_count - 1);
end $function$;

CREATE OR REPLACE FUNCTION public.loyalty_account_action(_code text, _kind text, _amount numeric, _tier text, _expires_at timestamp with time zone, _customer_id uuid, _reason text, _request_id uuid, _event_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE a public.loyalty_accounts; p public.loyalty_programs; ev public.loyalty_account_events; bal numeric; delta numeric:=0; before_v jsonb; after_v jsonb;
BEGIN
 SELECT * INTO a FROM public.loyalty_accounts WHERE code=upper(btrim(_code)) FOR UPDATE;
 IF auth.uid() IS NULL OR a.id IS NULL OR public.view_as_active_for(a.business_id) THEN RAISE EXCEPTION 'account_not_found'; END IF;
 IF NOT public.loyalty_can(a.business_id, CASE WHEN _kind='credit' AND a.card_type IN ('prepaid','gift') THEN 'sell' WHEN _kind='credit' THEN 'earn' WHEN _kind='redeem' THEN 'redeem' WHEN _kind IN ('adjust','reverse') THEN 'correct' ELSE 'manage' END) THEN RAISE EXCEPTION 'not_allowed'; END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.loyalty_source_action(_code text, _action text, _minor bigint, _reward_index integer, _reason text, _request_id uuid, _expected_rules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE a public.loyalty_accounts; p public.loyalty_programs; old public.loyalty_source_requests; currency text; amount numeric; kind text; reward jsonb; result jsonb; input jsonb;
BEGIN
 SELECT * INTO a FROM public.loyalty_accounts WHERE code=upper(btrim(_code)) FOR UPDATE;
 IF auth.uid() IS NULL OR a.id IS NULL OR public.view_as_active_for(a.business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 IF NOT public.loyalty_can(a.business_id, CASE _action WHEN 'purchase' THEN 'earn' WHEN 'top_up' THEN 'sell' WHEN 'reward' THEN 'redeem' ELSE 'manage' END) THEN RAISE EXCEPTION 'not_allowed'; END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.my_loyalty_limits(_business_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.has_any_business_permission(_business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals'] || ARRAY['crm.view','crm.manage'], null)
          or public.has_platform_permission('businesses.view') or public.has_platform_permission('growth.manage')) then
    raise exception 'Not allowed';
  end if;
  return public.loyalty_limits_for(_business_id);
end $function$;

ALTER POLICY "loyalty read" ON public.loyalty_ledger USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "loyalty_settings read" ON public.loyalty_settings USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "loyalty_programs read" ON public.loyalty_programs USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "loyalty_cards read" ON public.loyalty_cards USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "loyalty_card_events read" ON public.loyalty_card_events USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "loyalty_referrals read" ON public.loyalty_referrals USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "loyalty_visit_packs read" ON public.loyalty_visit_packs USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "loyalty_visit_pack_events read" ON public.loyalty_visit_pack_events USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "customer_vouchers read" ON public.customer_vouchers USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "customer_voucher_events read" ON public.customer_voucher_events USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals','crm.view','crm.manage'], NULL::uuid));

ALTER POLICY "loyalty corrections read" ON public.loyalty_corrections USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals'], NULL::uuid));

ALTER POLICY "loyalty_source_requests_read" ON public.loyalty_source_requests USING (public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals'], NULL::uuid));

ALTER POLICY "loyalty and support read" ON public.loyalty_accounts USING (public.view_as_active_for(business_id) OR public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals'], NULL::uuid));

ALTER POLICY "loyalty and support read" ON public.loyalty_account_events USING (public.view_as_active_for(business_id) OR public.has_any_business_permission(business_id, ARRAY['loyalty.manage','loyalty.view','loyalty.enrol','loyalty.earn','loyalty.redeem','loyalty.sell','loyalty.correct','loyalty.referrals'], NULL::uuid));
