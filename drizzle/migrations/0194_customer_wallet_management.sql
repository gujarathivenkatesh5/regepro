CREATE OR REPLACE FUNCTION public.platform_permission_catalog()
 RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $function$ SELECT ARRAY[
  'businesses.view','businesses.manage','activity.view','payments.view','payments.manage','support.view','security.manage','templates.manage','ai.manage',
  'smart_connect.manage','viewas.start','viewas.assist','admins.manage','access.manage','growth.manage','accounts.manage','accounts.access','ai_logs.view','ai_logs.delete',
  'promotions.view','promotions.manage','promotions.approve','promotions.export',
  'smart.view','smart.qr.generate','smart.qr.edit','smart.qr.status','smart.qr.revoke','smart.qr.delete','smart.qr.export',
  'smart.batch.manage','smart.batch.pause','smart.batch.archive','smart.batch.delete',
  'bulk.view','bulk.generate','bulk.campaigns.manage','bulk.campaigns.delete','bulk.batches.manage','bulk.batches.delete','bulk.recipients.manage',
  'bulk.distribute','bulk.pause','bulk.recall','bulk.revoke','bulk.archive','bulk.delete','bulk.settings.manage','bulk.reports.view','bulk.export',
  'bulk.leads.view','bulk.leads.manage','bulk.leads.export','bulk.notifications.view','bulk.audit.view','bulk.requests.manage','bulk.activated.override',
  'revoked.view','revoked.history','revoked.restore','revoked.delete','revoked.export','revoked.policy.manage',
  'wallets.view','wallets.manage'
]::text[] $function$;

ALTER TABLE public.loyalty_cards
  ADD COLUMN IF NOT EXISTS frozen_at timestamptz,
  ADD COLUMN IF NOT EXISTS frozen_reason text,
  ADD COLUMN IF NOT EXISTS frozen_by uuid;

ALTER TABLE public.loyalty_card_events ADD COLUMN IF NOT EXISTS request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS loyalty_card_events_request_id_key ON public.loyalty_card_events (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS loyalty_cards_frozen_idx ON public.loyalty_cards (frozen_at) WHERE frozen_at IS NOT NULL;

ALTER TABLE public.loyalty_card_events DROP CONSTRAINT IF EXISTS loyalty_card_events_kind_check;
ALTER TABLE public.loyalty_card_events ADD CONSTRAINT loyalty_card_events_kind_check
  CHECK (kind = ANY (ARRAY['enroll','stamp','reward','redeem','referral_bonus','admin_adjust','admin_reward_adjust','freeze','unfreeze','wallet_unlink']));

-- Counter stamping and redeeming refuse frozen cards.
CREATE OR REPLACE FUNCTION public.loyalty_redeem(_code text, _note text DEFAULT ''::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(_code)) for update;
  if c.id is null or not public.has_business_permission(c.business_id, 'loyalty.manage', null) then raise exception 'card_not_found'; end if;
  if c.frozen_at is not null then raise exception 'loyalty_card_frozen'; end if;
  if c.rewards_available < 1 then raise exception 'no_reward'; end if;
  update public.loyalty_cards set rewards_available = rewards_available - 1, rewards_redeemed = rewards_redeemed + 1 where id = c.id returning * into c;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  values (c.id, c.business_id, 'redeem', 1, left(coalesce(_note, ''), 200), auth.uid());
  return jsonb_build_object('stamps', c.stamps, 'rewards_available', c.rewards_available, 'name', c.name);
end $function$;

CREATE OR REPLACE FUNCTION public.loyalty_stamp(_code text, _count integer, _note text DEFAULT ''::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; p public.loyalty_programs; total int; gained int; ref public.loyalty_referrals; fb int := 0; rb int := 0; before_rewards int; l jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if _count is null or _count < 1 or _count > 10 then raise exception 'invalid_count'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(_code)) for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  if not public.has_business_permission(c.business_id, 'loyalty.manage', null) then raise exception 'card_not_found'; end if;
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

-- Search across businesses. Phone is masked in the list; the full number is only in the logged detail view.
CREATE OR REPLACE FUNCTION public.admin_wallet_search(_q text DEFAULT '', _business text DEFAULT '', _status text DEFAULT 'all', _limit int DEFAULT 50, _offset int DEFAULT 0)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare q text := lower(btrim(coalesce(_q, ''))); digits text; lim int := greatest(1, least(coalesce(_limit, 50), 200)); off int := greatest(0, coalesce(_offset, 0)); result jsonb;
begin
  if not (public.has_platform_permission('wallets.view') or public.has_platform_permission('wallets.manage')) then raise exception 'Not allowed'; end if;
  digits := regexp_replace(q, '\D', '', 'g');
  with f as (
    select c.*, b.name as business_name, b.bid, pr.name as program_name, pr.stamps_required
    from public.loyalty_cards c
    join public.businesses b on b.id = c.business_id
    join public.loyalty_programs pr on pr.id = c.program_id
    where (coalesce(_business, '') = '' or c.business_id = _business or b.bid = upper(btrim(_business)))
      and (coalesce(_status, 'all') = 'all'
           or (_status = 'frozen' and c.frozen_at is not null)
           or (_status = 'active' and c.frozen_at is null)
           or (_status = 'in_wallet' and c.wallet_user_id is not null)
           or (_status = 'reward_ready' and c.rewards_available > 0))
      and (q = '' or lower(c.name) like '%' || q || '%' or c.code = upper(q) or lower(c.ref_code) = q
           or (length(digits) >= 4 and c.phone_key like '%' || digits || '%')
           or lower(b.name) like '%' || q || '%' or lower(coalesce(b.bid, '')) = q)
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(r) from (
      select jsonb_build_object('id', id, 'business_id', business_id, 'bid', bid, 'business_name', business_name, 'program_name', program_name,
        'name', name, 'phone_masked', case when phone_key is null then null else repeat('•', 6) || right(phone_key, 4) end,
        'code', code, 'stamps', stamps, 'stamps_required', stamps_required, 'rewards_available', rewards_available, 'rewards_redeemed', rewards_redeemed,
        'total_stamps', total_stamps, 'in_wallet', wallet_user_id is not null, 'frozen', frozen_at is not null,
        'last_stamp_at', last_stamp_at, 'created_at', created_at) as r
      from f order by coalesce(last_stamp_at, created_at) desc limit lim offset off) x), '[]'::jsonb),
    'summary', (select jsonb_build_object('cards', count(*), 'frozen', count(*) filter (where frozen_at is not null),
        'in_wallet', count(*) filter (where wallet_user_id is not null), 'rewards_outstanding', coalesce(sum(rewards_available), 0))
      from public.loyalty_cards)
  ) into result;
  return result;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_wallet_card(_card_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; result jsonb;
begin
  if not (public.has_platform_permission('wallets.view') or public.has_platform_permission('wallets.manage')) then raise exception 'Not allowed'; end if;
  select * into c from public.loyalty_cards where id = _card_id;
  if c.id is null then raise exception 'card_not_found'; end if;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), c.business_id, 'wallet.card_viewed', jsonb_build_object('card_id', c.id));
  select jsonb_build_object(
    'card', jsonb_build_object('id', c.id, 'business_id', c.business_id, 'business_name', b.name, 'bid', b.bid, 'program_name', p.name, 'reward', p.reward,
      'stamps_required', p.stamps_required, 'program_active', p.active, 'name', c.name, 'phone', c.phone, 'code', c.code, 'ref_code', c.ref_code,
      'stamps', c.stamps, 'total_stamps', c.total_stamps, 'rewards_available', c.rewards_available, 'rewards_redeemed', c.rewards_redeemed,
      'in_wallet', c.wallet_user_id is not null, 'wallet_linked_at', c.wallet_linked_at, 'frozen_at', c.frozen_at, 'frozen_reason', c.frozen_reason,
      'last_stamp_at', c.last_stamp_at, 'created_at', c.created_at),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'amount', e.amount, 'note', e.note, 'created_at', e.created_at,
        'by_admin', public.has_platform_permission_for(e.created_by, 'wallets.manage')) order by e.created_at desc)
      from (select * from public.loyalty_card_events where card_id = c.id order by created_at desc limit 300) e), '[]'::jsonb)
  ) into result
  from public.businesses b, public.loyalty_programs p where b.id = c.business_id and p.id = c.program_id;
  return result;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_wallet_freeze(_card_id uuid, _freeze boolean, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; r text := btrim(coalesce(_reason, ''));
begin
  if not public.has_platform_permission('wallets.manage') then raise exception 'Not allowed'; end if;
  if length(r) < 5 or length(r) > 300 then raise exception 'wallet_reason_required'; end if;
  select * into c from public.loyalty_cards where id = _card_id for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  if _freeze and c.frozen_at is not null then raise exception 'wallet_already_frozen'; end if;
  if not _freeze and c.frozen_at is null then raise exception 'wallet_not_frozen'; end if;
  update public.loyalty_cards set frozen_at = case when _freeze then now() end, frozen_reason = case when _freeze then r end,
    frozen_by = case when _freeze then auth.uid() end where id = c.id;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  values (c.id, c.business_id, case when _freeze then 'freeze' else 'unfreeze' end, 0, left(r, 200), auth.uid());
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), c.business_id, case when _freeze then 'wallet.card_frozen' else 'wallet.card_unfrozen' end, jsonb_build_object('card_id', c.id, 'reason', r));
  return jsonb_build_object('frozen', _freeze);
end $function$;

-- Stamp and reward corrections. Stamps that reach the card's goal turn into rewards, as at the counter; nothing can go below zero.
CREATE OR REPLACE FUNCTION public.admin_wallet_adjust(_card_id uuid, _stamps int, _rewards int, _reason text, _request_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; req int; r text := btrim(coalesce(_reason, '')); s int := coalesce(_stamps, 0); w int := coalesce(_rewards, 0);
  new_stamps int; gained int := 0;
begin
  if not public.has_platform_permission('wallets.manage') then raise exception 'Not allowed'; end if;
  if _request_id is null then raise exception 'wallet_request_id_required'; end if;
  if exists (select 1 from public.loyalty_card_events where request_id = _request_id) then
    select * into c from public.loyalty_cards where id = _card_id;
    return jsonb_build_object('duplicate', true, 'stamps', c.stamps, 'rewards_available', c.rewards_available);
  end if;
  if length(r) < 5 or length(r) > 300 then raise exception 'wallet_reason_required'; end if;
  if (s = 0 and w = 0) or s < -50 or s > 50 or w < -10 or w > 10 then raise exception 'wallet_adjust_range'; end if;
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

CREATE OR REPLACE FUNCTION public.admin_wallet_unlink(_card_id uuid, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; r text := btrim(coalesce(_reason, ''));
begin
  if not public.has_platform_permission('wallets.manage') then raise exception 'Not allowed'; end if;
  if length(r) < 5 or length(r) > 300 then raise exception 'wallet_reason_required'; end if;
  select * into c from public.loyalty_cards where id = _card_id for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  if c.wallet_user_id is null then raise exception 'wallet_not_linked'; end if;
  update public.loyalty_cards set wallet_user_id = null, wallet_linked_at = null where id = c.id;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  values (c.id, c.business_id, 'wallet_unlink', 0, left(r, 200), auth.uid());
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), c.business_id, 'wallet.card_unlinked', jsonb_build_object('card_id', c.id, 'reason', r));
  return jsonb_build_object('unlinked', true);
end $function$;

REVOKE EXECUTE ON FUNCTION public.admin_wallet_search(text, text, text, int, int), public.admin_wallet_card(uuid), public.admin_wallet_freeze(uuid, boolean, text),
  public.admin_wallet_adjust(uuid, int, int, text, uuid), public.admin_wallet_unlink(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_wallet_search(text, text, text, int, int), public.admin_wallet_card(uuid), public.admin_wallet_freeze(uuid, boolean, text),
  public.admin_wallet_adjust(uuid, int, int, text, uuid), public.admin_wallet_unlink(uuid, text) TO authenticated, service_role;