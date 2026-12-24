-- =============================================================================
-- 29-full-wallet-management.sql
-- Gives Master Admin full control (add, manage, hold, activate, unlink, delete)
-- over ALL 4 customer wallet item types:
--   - card    (public.loyalty_cards)
--   - pack    (public.loyalty_visit_packs)
--   - voucher (public.customer_vouchers)
--   - account (public.loyalty_accounts)
-- Business owners with loyalty.manage also get full control over their own
-- business's wallet items (platform holds remain protected unless Master Admin).
-- Safe, additive, idempotent.
-- =============================================================================

-- 1. Hold / freeze columns on visit packs, customer vouchers, and balance accounts.
ALTER TABLE public.loyalty_visit_packs
  ADD COLUMN IF NOT EXISTS frozen_at timestamptz,
  ADD COLUMN IF NOT EXISTS frozen_reason text,
  ADD COLUMN IF NOT EXISTS frozen_by uuid,
  ADD COLUMN IF NOT EXISTS frozen_scope text;

ALTER TABLE public.loyalty_visit_packs
  DROP CONSTRAINT IF EXISTS loyalty_visit_packs_frozen_scope_check;
ALTER TABLE public.loyalty_visit_packs
  ADD CONSTRAINT loyalty_visit_packs_frozen_scope_check
  CHECK (frozen_scope IS NULL OR frozen_scope = 'owner');

ALTER TABLE public.customer_vouchers
  ADD COLUMN IF NOT EXISTS frozen_at timestamptz,
  ADD COLUMN IF NOT EXISTS frozen_reason text,
  ADD COLUMN IF NOT EXISTS frozen_by uuid,
  ADD COLUMN IF NOT EXISTS frozen_scope text;

ALTER TABLE public.customer_vouchers
  DROP CONSTRAINT IF EXISTS customer_vouchers_frozen_scope_check;
ALTER TABLE public.customer_vouchers
  ADD CONSTRAINT customer_vouchers_frozen_scope_check
  CHECK (frozen_scope IS NULL OR frozen_scope = 'owner');

ALTER TABLE public.loyalty_accounts
  ADD COLUMN IF NOT EXISTS frozen_at timestamptz,
  ADD COLUMN IF NOT EXISTS frozen_reason text,
  ADD COLUMN IF NOT EXISTS frozen_by uuid,
  ADD COLUMN IF NOT EXISTS frozen_scope text;

ALTER TABLE public.loyalty_accounts
  DROP CONSTRAINT IF EXISTS loyalty_accounts_frozen_scope_check;
ALTER TABLE public.loyalty_accounts
  ADD CONSTRAINT loyalty_accounts_frozen_scope_check
  CHECK (frozen_scope IS NULL OR frozen_scope = 'owner');

CREATE INDEX IF NOT EXISTS loyalty_visit_packs_frozen_idx ON public.loyalty_visit_packs (frozen_at) WHERE frozen_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS customer_vouchers_frozen_idx ON public.customer_vouchers (frozen_at) WHERE frozen_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS loyalty_accounts_frozen_idx ON public.loyalty_accounts (frozen_at) WHERE frozen_at IS NOT NULL;

-- Reuse loyalty_cards_frozen_scope_guard() so frozen_scope='owner' can only be set by owner holds.
DROP TRIGGER IF EXISTS loyalty_visit_packs_frozen_scope_guard ON public.loyalty_visit_packs;
CREATE TRIGGER loyalty_visit_packs_frozen_scope_guard
  BEFORE INSERT OR UPDATE ON public.loyalty_visit_packs
  FOR EACH ROW EXECUTE FUNCTION public.loyalty_cards_frozen_scope_guard();

DROP TRIGGER IF EXISTS customer_vouchers_frozen_scope_guard ON public.customer_vouchers;
CREATE TRIGGER customer_vouchers_frozen_scope_guard
  BEFORE INSERT OR UPDATE ON public.customer_vouchers
  FOR EACH ROW EXECUTE FUNCTION public.loyalty_cards_frozen_scope_guard();

DROP TRIGGER IF EXISTS loyalty_accounts_frozen_scope_guard ON public.loyalty_accounts;
CREATE TRIGGER loyalty_accounts_frozen_scope_guard
  BEFORE INSERT OR UPDATE ON public.loyalty_accounts
  FOR EACH ROW EXECUTE FUNCTION public.loyalty_cards_frozen_scope_guard();

-- 2. Expand event kind CHECK constraints for hold / activate / edit / restore / admin_adjust.
ALTER TABLE public.loyalty_visit_pack_events
  DROP CONSTRAINT IF EXISTS loyalty_visit_pack_events_kind_check;
ALTER TABLE public.loyalty_visit_pack_events
  ADD CONSTRAINT loyalty_visit_pack_events_kind_check
  CHECK (kind = ANY (ARRAY['sell','redeem','reverse','refund','freeze','unfreeze','edit','restore','admin_adjust']));

ALTER TABLE public.customer_voucher_events
  DROP CONSTRAINT IF EXISTS customer_voucher_events_kind_check;
ALTER TABLE public.customer_voucher_events
  ADD CONSTRAINT customer_voucher_events_kind_check
  CHECK (kind = ANY (ARRAY['issue','redeem','reverse','revoke','freeze','unfreeze','edit','restore','admin_adjust']));

ALTER TABLE public.loyalty_account_events
  DROP CONSTRAINT IF EXISTS loyalty_account_events_kind_check;
ALTER TABLE public.loyalty_account_events
  ADD CONSTRAINT loyalty_account_events_kind_check
  CHECK (kind = ANY (ARRAY['issue','credit','redeem','adjust','reverse','details','revoke','restore','unlink','freeze','unfreeze','edit','admin_adjust']));

-- 3. Enforce holds inside redeem/action RPCs and expose frozen flag (never admin reason) to customers.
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
  if k.frozen_at is not null then raise exception 'loyalty_card_frozen'; end if;
  if k.status <> 'active' then raise exception 'pack_refunded'; end if;
  if k.expires_at is not null and k.expires_at <= now() then raise exception 'pack_expired'; end if;
  if k.visits_used + _visits > k.visits_total then raise exception 'pack_not_enough_visits'; end if;
  update public.loyalty_visit_packs set visits_used = visits_used + _visits where id = k.id;
  insert into public.loyalty_visit_pack_events (pack_id, business_id, kind, visits, note, request_id, created_by)
  values (k.id, k.business_id, 'redeem', _visits, left(btrim(coalesce(_note, '')), 300), _request_id, auth.uid());
  return jsonb_build_object('remaining', k.visits_total - k.visits_used - _visits);
end $function$;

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
  if v.frozen_at is not null then raise exception 'loyalty_card_frozen'; end if;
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
 IF _kind IN ('credit','redeem','adjust','reverse') AND a.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'loyalty_card_frozen'; END IF;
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

CREATE OR REPLACE FUNCTION public.visit_pack_public(_code text)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select jsonb_build_object('code', k.code, 'first_name', split_part(btrim(k.name), ' ', 1),
    'visits_total', k.visits_total, 'visits_used', k.visits_used, 'status', k.status, 'expires_at', k.expires_at, 'sold_at', k.sold_at,
    'frozen', k.frozen_at is not null,
    'program_name', p.name, 'service', p.reward, 'description', p.description, 'color', p.color,
    'business_name', b.name, 'logo_url', b.logo_url,
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'visits', e.visits, 'at', e.created_at) order by e.created_at desc)
       from (select * from public.loyalty_visit_pack_events where pack_id = k.id order by created_at desc limit 20) e), '[]'::jsonb))
  from public.loyalty_visit_packs k
  join public.loyalty_programs p on p.id = k.program_id
  join public.businesses b on b.id = k.business_id
  where k.code = upper(btrim(_code)) and public.business_publicly_listed(k.business_id)
$function$;

CREATE OR REPLACE FUNCTION public.customer_voucher_public(_code text)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select jsonb_build_object('code', v.code, 'first_name', split_part(btrim(v.name), ' ', 1), 'title', v.title, 'kind', v.kind,
    'discount_type', v.discount_type, 'value', v.value, 'reward', v.reward, 'min_order', v.min_order, 'terms', v.terms,
    'valid_from', v.valid_from, 'expires_at', v.expires_at, 'max_uses', v.max_uses, 'used_count', v.used_count, 'status', v.status,
    'frozen', v.frozen_at is not null,
    'issued_at', v.issued_at, 'business_name', b.name, 'logo_url', b.logo_url,
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at) order by e.created_at desc)
       from (select * from public.customer_voucher_events where voucher_id = v.id order by created_at desc limit 20) e), '[]'::jsonb))
  from public.customer_vouchers v join public.businesses b on b.id = v.business_id
  where v.code = upper(btrim(_code)) and public.business_publicly_listed(v.business_id)
$function$;

CREATE OR REPLACE FUNCTION public.loyalty_account_public(_code text)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 SELECT jsonb_build_object('code',a.code,'first_name',coalesce(split_part(c.name,' ',1),''),'type',a.card_type,'balance',public.loyalty_account_balance(a),'tier',a.tier,'expires_at',a.expires_at,'status',a.status,
  'frozen',a.frozen_at IS NOT NULL,
  'program_active',p.active,'program_name',p.name,'description',p.description,'benefits',p.reward,'color',p.color,'business_name',b.name,'logo_url',b.logo_url,
  'history',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',e.kind,'amount',e.amount,'at',e.created_at) ORDER BY e.created_at DESC) FROM (SELECT * FROM public.loyalty_account_events WHERE account_id=a.id AND kind<>'unlink' ORDER BY created_at DESC,id DESC LIMIT 30) e),'[]'::jsonb))
 FROM public.loyalty_accounts a JOIN public.loyalty_programs p ON p.id=a.program_id LEFT JOIN public.customers c ON c.id=a.customer_id JOIN public.businesses b ON b.id=a.business_id WHERE a.code=upper(btrim(_code)) AND public.business_publicly_listed(a.business_id)
$function$;

-- 4. Allow Master Admin to also lift platform holds from the business management screen.
CREATE OR REPLACE FUNCTION public.owner_card_freeze(_card_id uuid, _freeze boolean, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.loyalty_cards; r text := btrim(coalesce(_reason, '')); v_master boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  v_master := public.has_role(auth.uid(), 'admin');
  SELECT * INTO c FROM public.loyalty_cards WHERE id = _card_id FOR UPDATE;
  IF c.id IS NULL OR (NOT v_master AND (NOT public.has_business_permission(c.business_id, 'loyalty.manage', null) OR public.view_as_active_for(c.business_id))) THEN RAISE EXCEPTION 'card_not_found'; END IF;
  IF _freeze IS NULL THEN RAISE EXCEPTION 'invalid_action'; END IF;
  IF length(r) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF _freeze THEN
    IF c.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'wallet_already_frozen'; END IF;
    IF v_master THEN
      UPDATE public.loyalty_cards SET frozen_at = now(), frozen_reason = r, frozen_by = auth.uid(), frozen_scope = NULL WHERE id = c.id;
    ELSE
      PERFORM set_config('rgp.owner_freeze', '1', true);
      UPDATE public.loyalty_cards SET frozen_at = now(), frozen_reason = r, frozen_by = auth.uid(), frozen_scope = 'owner' WHERE id = c.id;
      PERFORM set_config('rgp.owner_freeze', '', true);
    END IF;
  ELSE
    IF c.frozen_at IS NULL THEN RAISE EXCEPTION 'wallet_not_frozen'; END IF;
    IF c.frozen_scope IS DISTINCT FROM 'owner' AND NOT v_master THEN RAISE EXCEPTION 'loyalty_platform_hold'; END IF;
    UPDATE public.loyalty_cards SET frozen_at = NULL, frozen_reason = NULL, frozen_by = NULL WHERE id = c.id;
  END IF;
  INSERT INTO public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  VALUES (c.id, c.business_id, CASE WHEN _freeze THEN 'freeze' ELSE 'unfreeze' END, 0, left(r, 200), auth.uid());
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), c.business_id, CASE WHEN _freeze THEN 'loyalty.owner_card_held' ELSE 'loyalty.owner_card_released' END, jsonb_build_object('card_id', c.id, 'reason', r));
  RETURN jsonb_build_object('frozen', _freeze);
END $$;

-- 5. Expand admin_wallet_adjust range for Master Admin while keeping delegated limits safe.
CREATE OR REPLACE FUNCTION public.admin_wallet_adjust(_card_id uuid, _stamps int, _rewards int, _reason text, _request_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; req int; r text := btrim(coalesce(_reason, '')); s int := coalesce(_stamps, 0); w int := coalesce(_rewards, 0);
  new_stamps int; gained int := 0; v_master boolean; max_s int; max_w int;
begin
  v_master := public.has_role(auth.uid(), 'admin');
  if not (v_master or public.has_platform_permission('wallets.manage')) then raise exception 'Not allowed'; end if;
  if _request_id is null then raise exception 'wallet_request_id_required'; end if;
  if exists (select 1 from public.loyalty_card_events where request_id = _request_id) then
    select * into c from public.loyalty_cards where id = _card_id;
    return jsonb_build_object('duplicate', true, 'stamps', c.stamps, 'rewards_available', c.rewards_available);
  end if;
  if length(r) < 5 or length(r) > 300 then raise exception 'wallet_reason_required'; end if;
  max_s := case when v_master then 10000 else 50 end;
  max_w := case when v_master then 1000 else 10 end;
  if (s = 0 and w = 0) or s < -max_s or s > max_s or w < -max_w or w > max_w then raise exception 'wallet_adjust_range'; end if;
  select * into c from public.loyalty_cards where id = _card_id for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  select stamps_required into req from public.loyalty_programs where id = c.program_id;
  new_stamps := c.stamps + s;
  if new_stamps < 0 or c.rewards_available + w < 0 then raise exception 'wallet_adjust_negative'; end if;
  gained := new_stamps / req;
  update public.loyalty_cards set stamps = new_stamps % req, total_stamps = greatest(0, total_stamps + s),
    rewards_available = rewards_available + w + gained where id = c.id returning * into c;
  if s <> 0 then
    insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by, request_id)
    values (c.id, c.business_id, 'admin_adjust', s, left(r, 200), auth.uid(), _request_id);
  end if;
  if w + gained <> 0 then
    insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by, request_id)
    values (c.id, c.business_id, 'admin_reward_adjust', w + gained, left(r, 200), auth.uid(), case when s = 0 then _request_id end);
  end if;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), c.business_id, 'wallet.card_adjusted', jsonb_build_object('card_id', c.id, 'stamps', s, 'rewards', w, 'rewards_from_stamps', gained, 'reason', r));
  return jsonb_build_object('duplicate', false, 'stamps', c.stamps, 'rewards_available', c.rewards_available, 'gained', gained);
end $function$;

-- 6. Unified Hold / Activate RPC across ALL 4 wallet types for Master Admin & Business Owners.
CREATE OR REPLACE FUNCTION public.wallet_set_hold(_kind text, _id uuid, _hold boolean, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_master boolean;
  v_platform boolean;
  v_biz text;
  v_frozen_at timestamptz;
  v_frozen_scope text;
  v_reason text := left(btrim(coalesce(_reason, '')), 300);
  v_owner_only boolean;
  v_before jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  IF _hold IS NULL THEN RAISE EXCEPTION 'invalid_action'; END IF;
  IF length(v_reason) < 3 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF _kind NOT IN ('card','pack','voucher','account') THEN RAISE EXCEPTION 'invalid_kind'; END IF;

  v_master := public.has_role(v_uid, 'admin');
  v_platform := v_master OR public.has_platform_permission('wallets.manage');

  IF _kind = 'card' THEN
    SELECT business_id, frozen_at, frozen_scope INTO v_biz, v_frozen_at, v_frozen_scope
    FROM public.loyalty_cards WHERE id = _id FOR UPDATE;
  ELSIF _kind = 'pack' THEN
    SELECT business_id, frozen_at, frozen_scope INTO v_biz, v_frozen_at, v_frozen_scope
    FROM public.loyalty_visit_packs WHERE id = _id FOR UPDATE;
  ELSIF _kind = 'voucher' THEN
    SELECT business_id, frozen_at, frozen_scope INTO v_biz, v_frozen_at, v_frozen_scope
    FROM public.customer_vouchers WHERE id = _id FOR UPDATE;
  ELSE
    SELECT business_id, frozen_at, frozen_scope INTO v_biz, v_frozen_at, v_frozen_scope
    FROM public.loyalty_accounts WHERE id = _id FOR UPDATE;
  END IF;

  IF v_biz IS NULL THEN RAISE EXCEPTION 'wallet_item_not_found'; END IF;
  IF NOT v_platform AND (NOT public.has_business_permission(v_biz, 'loyalty.manage', null) OR public.view_as_active_for(v_biz)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF _hold AND v_frozen_at IS NOT NULL THEN RAISE EXCEPTION 'wallet_already_frozen'; END IF;
  IF NOT _hold AND v_frozen_at IS NULL THEN RAISE EXCEPTION 'wallet_not_frozen'; END IF;
  IF NOT _hold AND v_frozen_scope IS DISTINCT FROM 'owner' AND NOT v_platform THEN
    RAISE EXCEPTION 'loyalty_platform_hold';
  END IF;

  v_owner_only := NOT v_platform;
  IF _hold AND v_owner_only THEN
    PERFORM set_config('rgp.owner_freeze', '1', true);
  END IF;

  BEGIN
    IF _kind = 'card' THEN
      UPDATE public.loyalty_cards
      SET frozen_at = CASE WHEN _hold THEN now() END,
          frozen_reason = CASE WHEN _hold THEN v_reason END,
          frozen_by = CASE WHEN _hold THEN v_uid END,
          frozen_scope = CASE WHEN _hold AND v_owner_only THEN 'owner' END
      WHERE id = _id;
      INSERT INTO public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
      VALUES (_id, v_biz, CASE WHEN _hold THEN 'freeze' ELSE 'unfreeze' END, 0, left(v_reason, 200), v_uid);
    ELSIF _kind = 'pack' THEN
      UPDATE public.loyalty_visit_packs
      SET frozen_at = CASE WHEN _hold THEN now() END,
          frozen_reason = CASE WHEN _hold THEN v_reason END,
          frozen_by = CASE WHEN _hold THEN v_uid END,
          frozen_scope = CASE WHEN _hold AND v_owner_only THEN 'owner' END
      WHERE id = _id;
      INSERT INTO public.loyalty_visit_pack_events (pack_id, business_id, kind, visits, amount, note, created_by)
      VALUES (_id, v_biz, CASE WHEN _hold THEN 'freeze' ELSE 'unfreeze' END, 0, 0, v_reason, v_uid);
    ELSIF _kind = 'voucher' THEN
      UPDATE public.customer_vouchers
      SET frozen_at = CASE WHEN _hold THEN now() END,
          frozen_reason = CASE WHEN _hold THEN v_reason END,
          frozen_by = CASE WHEN _hold THEN v_uid END,
          frozen_scope = CASE WHEN _hold AND v_owner_only THEN 'owner' END
      WHERE id = _id;
      INSERT INTO public.customer_voucher_events (voucher_id, business_id, kind, amount, note, created_by)
      VALUES (_id, v_biz, CASE WHEN _hold THEN 'freeze' ELSE 'unfreeze' END, 0, v_reason, v_uid);
    ELSE
      SELECT jsonb_build_object('frozen', frozen_at IS NOT NULL, 'status', status, 'tier', tier)
      INTO v_before FROM public.loyalty_accounts WHERE id = _id;
      UPDATE public.loyalty_accounts
      SET frozen_at = CASE WHEN _hold THEN now() END,
          frozen_reason = CASE WHEN _hold THEN v_reason END,
          frozen_by = CASE WHEN _hold THEN v_uid END,
          frozen_scope = CASE WHEN _hold AND v_owner_only THEN 'owner' END,
          updated_at = now()
      WHERE id = _id;
      INSERT INTO public.loyalty_account_events (account_id, business_id, kind, amount, before_value, after_value, reason, request_id, created_by)
      VALUES (
        _id, v_biz, CASE WHEN _hold THEN 'freeze' ELSE 'unfreeze' END, 0,
        COALESCE(v_before, '{}'::jsonb),
        jsonb_build_object('frozen', _hold),
        v_reason, gen_random_uuid(), v_uid
      );
    END IF;
    PERFORM set_config('rgp.owner_freeze', '', true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('rgp.owner_freeze', '', true);
    RAISE;
  END;

  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (
    v_uid, v_biz,
    CASE WHEN _hold THEN 'wallet.' || _kind || '_frozen' ELSE 'wallet.' || _kind || '_activated' END,
    jsonb_build_object('kind', _kind, 'id', _id, 'scope', CASE WHEN v_platform THEN 'platform' ELSE 'owner' END, 'reason', v_reason)
  );

  RETURN jsonb_build_object('frozen', _hold, 'kind', _kind, 'id', _id);
END $function$;

REVOKE ALL ON FUNCTION public.wallet_set_hold(text, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wallet_set_hold(text, uuid, boolean, text) TO authenticated, service_role;

-- 7. Unified Permanent Delete RPC across ALL 4 wallet types (with full audit snapshot).
CREATE OR REPLACE FUNCTION public.admin_or_owner_wallet_delete(_kind text, _id uuid, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_platform boolean;
  v_biz text;
  v_snap jsonb;
  v_events int := 0;
  v_reason text := left(btrim(coalesce(_reason, '')), 300);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  IF length(v_reason) < 3 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
  IF _kind NOT IN ('card','pack','voucher','account') THEN RAISE EXCEPTION 'invalid_kind'; END IF;

  v_platform := public.has_role(v_uid, 'admin') OR public.has_platform_permission('wallets.manage');

  IF _kind = 'card' THEN
    SELECT business_id, to_jsonb(c) INTO v_biz, v_snap FROM public.loyalty_cards c WHERE id = _id FOR UPDATE;
    IF v_biz IS NULL THEN RAISE EXCEPTION 'wallet_item_not_found'; END IF;
    IF NOT v_platform AND (NOT public.has_business_permission(v_biz, 'loyalty.manage', null) OR public.view_as_active_for(v_biz)) THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;
    SELECT count(*)::int INTO v_events FROM public.loyalty_card_events WHERE card_id = _id;
    INSERT INTO public.audit_logs (actor_id, business_id, action, details)
    VALUES (v_uid, v_biz, 'wallet.card_deleted', jsonb_build_object('id', _id, 'reason', v_reason, 'events_count', v_events, 'snapshot', v_snap, 'by_platform', v_platform));
    DELETE FROM public.loyalty_cards WHERE id = _id;

  ELSIF _kind = 'pack' THEN
    SELECT business_id, to_jsonb(k) INTO v_biz, v_snap FROM public.loyalty_visit_packs k WHERE id = _id FOR UPDATE;
    IF v_biz IS NULL THEN RAISE EXCEPTION 'wallet_item_not_found'; END IF;
    IF NOT v_platform AND (NOT public.has_business_permission(v_biz, 'loyalty.manage', null) OR public.view_as_active_for(v_biz)) THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;
    SELECT count(*)::int INTO v_events FROM public.loyalty_visit_pack_events WHERE pack_id = _id;
    INSERT INTO public.audit_logs (actor_id, business_id, action, details)
    VALUES (v_uid, v_biz, 'wallet.pack_deleted', jsonb_build_object('id', _id, 'reason', v_reason, 'events_count', v_events, 'snapshot', v_snap, 'by_platform', v_platform));
    UPDATE public.loyalty_visit_pack_events SET reverses_event_id = NULL WHERE pack_id = _id AND reverses_event_id IS NOT NULL;
    DELETE FROM public.loyalty_visit_pack_events WHERE pack_id = _id;
    DELETE FROM public.loyalty_visit_packs WHERE id = _id;

  ELSIF _kind = 'voucher' THEN
    SELECT business_id, to_jsonb(v) INTO v_biz, v_snap FROM public.customer_vouchers v WHERE id = _id FOR UPDATE;
    IF v_biz IS NULL THEN RAISE EXCEPTION 'wallet_item_not_found'; END IF;
    IF NOT v_platform AND (NOT public.has_business_permission(v_biz, 'loyalty.manage', null) OR public.view_as_active_for(v_biz)) THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;
    SELECT count(*)::int INTO v_events FROM public.customer_voucher_events WHERE voucher_id = _id;
    INSERT INTO public.audit_logs (actor_id, business_id, action, details)
    VALUES (v_uid, v_biz, 'wallet.voucher_deleted', jsonb_build_object('id', _id, 'reason', v_reason, 'events_count', v_events, 'snapshot', v_snap, 'by_platform', v_platform));
    UPDATE public.customer_voucher_events SET reverses_event_id = NULL WHERE voucher_id = _id AND reverses_event_id IS NOT NULL;
    DELETE FROM public.customer_voucher_events WHERE voucher_id = _id;
    DELETE FROM public.customer_vouchers WHERE id = _id;

  ELSE
    SELECT business_id, to_jsonb(a) INTO v_biz, v_snap FROM public.loyalty_accounts a WHERE id = _id FOR UPDATE;
    IF v_biz IS NULL THEN RAISE EXCEPTION 'wallet_item_not_found'; END IF;
    IF NOT v_platform AND (NOT public.has_business_permission(v_biz, 'loyalty.manage', null) OR public.view_as_active_for(v_biz)) THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;
    SELECT count(*)::int INTO v_events FROM public.loyalty_account_events WHERE account_id = _id;
    INSERT INTO public.audit_logs (actor_id, business_id, action, details)
    VALUES (v_uid, v_biz, 'wallet.account_deleted', jsonb_build_object('id', _id, 'reason', v_reason, 'events_count', v_events, 'snapshot', v_snap, 'by_platform', v_platform));
    UPDATE public.loyalty_account_events SET reverses_event_id = NULL WHERE account_id = _id AND reverses_event_id IS NOT NULL;
    DELETE FROM public.loyalty_account_events WHERE account_id = _id;
    DELETE FROM public.loyalty_account_wallet_queue WHERE account_id = _id;
    DELETE FROM public.loyalty_account_wallet_passes WHERE account_id = _id;
    DELETE FROM public.loyalty_accounts WHERE id = _id;
  END IF;

  RETURN jsonb_build_object('deleted', true, 'kind', _kind, 'id', _id, 'business_id', v_biz, 'events_deleted', v_events);
END $function$;

REVOKE ALL ON FUNCTION public.admin_or_owner_wallet_delete(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_or_owner_wallet_delete(text, uuid, text) TO authenticated, service_role;
