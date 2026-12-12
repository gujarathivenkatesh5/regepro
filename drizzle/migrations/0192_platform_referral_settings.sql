alter table public.loyalty_platform_settings
  add column referrals_enabled boolean not null default true,
  add column max_referrer_bonus int not null default 10 check (max_referrer_bonus between 0 and 10),
  add column max_friend_bonus int not null default 10 check (max_friend_bonus between 0 and 10),
  add column max_referrals_per_month int not null default 100 check (max_referrals_per_month between 0 and 100),
  add column max_referrals_per_customer int not null default 0 check (max_referrals_per_customer between 0 and 1000),
  add column referral_valid_days int not null default 90 check (referral_valid_days between 1 and 365);

alter table public.loyalty_business_overrides
  add column referrals_enabled boolean,
  add column max_referrals_per_month int check (max_referrals_per_month between 0 and 100);

create or replace function public.loyalty_limits_for(_business_id text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'stamp_cards_enabled', s.stamp_cards_enabled and coalesce(o.stamp_cards_enabled, true),
    'points_enabled', s.points_enabled and coalesce(o.points_enabled, true),
    'max_programs', least(s.max_programs, coalesce(o.max_programs, s.max_programs)),
    'max_stamps_required', least(s.max_stamps_required, coalesce(o.max_stamps_required, s.max_stamps_required)),
    'min_cooldown_minutes', s.min_cooldown_minutes,
    'max_stamps_per_action', least(s.max_stamps_per_action, coalesce(o.max_stamps_per_action, s.max_stamps_per_action)),
    'max_points_per_txn', least(s.max_points_per_txn, coalesce(o.max_points_per_txn, s.max_points_per_txn)),
    'referrals_enabled', s.referrals_enabled and coalesce(o.referrals_enabled, true),
    'max_referrer_bonus', s.max_referrer_bonus,
    'max_friend_bonus', s.max_friend_bonus,
    'max_referrals_per_month', least(s.max_referrals_per_month, coalesce(o.max_referrals_per_month, s.max_referrals_per_month)),
    'max_referrals_per_customer', s.max_referrals_per_customer,
    'referral_valid_days', s.referral_valid_days,
    'override', o.business_id is not null)
  from public.loyalty_platform_settings s
  left join public.loyalty_business_overrides o on o.business_id = _business_id and (o.expires_at is null or o.expires_at > now())
  where s.id
$$;

-- Owner saves: referral values may not exceed the platform limits (checked only when they change).
create or replace function public.loyalty_programs_limits() returns trigger language plpgsql security definer set search_path = public as $$
declare l jsonb; cnt int;
begin
  l := public.loyalty_limits_for(new.business_id);
  if tg_op = 'INSERT' then
    if not (l->>'stamp_cards_enabled')::boolean then raise exception 'loyalty_stamp_cards_disabled'; end if;
    select count(*) into cnt from public.loyalty_programs where business_id = new.business_id;
    if cnt >= (l->>'max_programs')::int then raise exception 'loyalty_program_limit'; end if;
  end if;
  if tg_op = 'INSERT' or new.stamps_required is distinct from old.stamps_required then
    if new.stamps_required > (l->>'max_stamps_required')::int then raise exception 'loyalty_stamps_required_limit'; end if;
  end if;
  if tg_op = 'INSERT' or new.cooldown_minutes is distinct from old.cooldown_minutes then
    if new.cooldown_minutes < (l->>'min_cooldown_minutes')::int then raise exception 'loyalty_cooldown_limit'; end if;
  end if;
  if tg_op = 'INSERT' or new.referrer_bonus_stamps is distinct from old.referrer_bonus_stamps or new.friend_bonus_stamps is distinct from old.friend_bonus_stamps then
    if new.referrer_bonus_stamps > (l->>'max_referrer_bonus')::int or new.friend_bonus_stamps > (l->>'max_friend_bonus')::int then
      raise exception 'loyalty_referral_bonus_limit';
    end if;
  end if;
  if tg_op = 'INSERT' or new.referral_monthly_limit is distinct from old.referral_monthly_limit then
    if new.referral_monthly_limit > (l->>'max_referrals_per_month')::int then raise exception 'loyalty_referral_monthly_limit'; end if;
  end if;
  return new;
end $$;

create or replace function public.loyalty_enroll_ref(_program_id uuid, _name text, _phone text, _ref text)
returns text language plpgsql security definer set search_path = public as $$
declare p public.loyalty_programs; digits text; pkey text; existing text; cust uuid; new_code text; card uuid; tries int := 0;
  r public.loyalty_cards; recent int; lifetime int; l jsonb; monthly int; per_customer int;
begin
  select * into p from public.loyalty_programs where id = _program_id and active;
  if p.id is null or not public.business_publicly_listed(p.business_id) then raise exception 'program_unavailable'; end if;
  if char_length(btrim(coalesce(_name, ''))) not between 1 and 80 then raise exception 'invalid_name'; end if;
  digits := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
  if char_length(digits) < 10 or char_length(digits) > 15 then raise exception 'invalid_phone'; end if;
  pkey := right(digits, 10);
  select code into existing from public.loyalty_cards where program_id = p.id and phone_key = pkey;
  if existing is not null then return existing; end if;
  select id into cust from public.customers where business_id = p.business_id and phone_key = pkey order by created_at limit 1;
  if cust is null then
    insert into public.customers (business_id, name, phone, source)
    values (p.business_id, btrim(_name), btrim(_phone), 'loyalty') returning id into cust;
  end if;
  loop
    new_code := upper(substr(translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=0O1IL', ''), 1, 8));
    exit when char_length(new_code) = 8 and not exists (select 1 from public.loyalty_cards where code = new_code);
    tries := tries + 1;
    if tries > 10 then raise exception 'code_generation_failed'; end if;
  end loop;
  insert into public.loyalty_cards (program_id, business_id, customer_id, name, phone, phone_key, code)
  values (p.id, p.business_id, cust, btrim(_name), btrim(_phone), pkey, new_code) returning id into card;
  insert into public.loyalty_card_events (card_id, business_id, kind) values (card, p.business_id, 'enroll');

  l := public.loyalty_limits_for(p.business_id);
  if p.referral_enabled and (l->>'referrals_enabled')::boolean and nullif(btrim(coalesce(_ref, '')), '') is not null then
    monthly := least(p.referral_monthly_limit, (l->>'max_referrals_per_month')::int);
    per_customer := (l->>'max_referrals_per_customer')::int;
    select * into r from public.loyalty_cards where ref_code = upper(btrim(_ref)) and program_id = p.id;
    if r.id is not null then
      if r.phone_key = pkey then
        insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id, status, reject_reason)
        values (p.id, p.business_id, r.id, card, 'rejected', 'same_number');
      else
        select count(*) filter (where created_at > now() - interval '30 days'), count(*) into recent, lifetime
          from public.loyalty_referrals where referrer_card_id = r.id and status <> 'rejected';
        if recent >= monthly then
          insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id, status, reject_reason)
          values (p.id, p.business_id, r.id, card, 'rejected', 'monthly_limit');
        elsif per_customer > 0 and lifetime >= per_customer then
          insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id, status, reject_reason)
          values (p.id, p.business_id, r.id, card, 'rejected', 'lifetime_limit');
        else
          insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id)
          values (p.id, p.business_id, r.id, card);
        end if;
      end if;
    end if;
  end if;
  return new_code;
end $$;
revoke all on function public.loyalty_enroll_ref(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.loyalty_enroll_ref(uuid, text, text, text) to service_role;

create or replace function public.loyalty_stamp(_code text, _count integer, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards; p public.loyalty_programs; total int; gained int; ref public.loyalty_referrals; fb int := 0; rb int := 0; before_rewards int; l jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if _count is null or _count < 1 or _count > 10 then raise exception 'invalid_count'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(_code)) for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  if not public.has_business_permission(c.business_id, 'loyalty.manage', null) then raise exception 'card_not_found'; end if;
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
end $$;
revoke all on function public.loyalty_stamp(text, int, text) from public, anon;
grant execute on function public.loyalty_stamp(text, int, text) to authenticated, service_role;

create or replace function public.admin_save_loyalty_settings(_s jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare before jsonb; after jsonb;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' into before from public.loyalty_platform_settings s where s.id;
  update public.loyalty_platform_settings set
    stamp_cards_enabled = coalesce((_s->>'stamp_cards_enabled')::boolean, stamp_cards_enabled),
    points_enabled = coalesce((_s->>'points_enabled')::boolean, points_enabled),
    max_programs = coalesce((_s->>'max_programs')::int, max_programs),
    max_stamps_required = coalesce((_s->>'max_stamps_required')::int, max_stamps_required),
    min_cooldown_minutes = coalesce((_s->>'min_cooldown_minutes')::int, min_cooldown_minutes),
    max_stamps_per_action = coalesce((_s->>'max_stamps_per_action')::int, max_stamps_per_action),
    max_points_per_txn = coalesce((_s->>'max_points_per_txn')::int, max_points_per_txn),
    referrals_enabled = coalesce((_s->>'referrals_enabled')::boolean, referrals_enabled),
    max_referrer_bonus = coalesce((_s->>'max_referrer_bonus')::int, max_referrer_bonus),
    max_friend_bonus = coalesce((_s->>'max_friend_bonus')::int, max_friend_bonus),
    max_referrals_per_month = coalesce((_s->>'max_referrals_per_month')::int, max_referrals_per_month),
    max_referrals_per_customer = coalesce((_s->>'max_referrals_per_customer')::int, max_referrals_per_customer),
    referral_valid_days = coalesce((_s->>'referral_valid_days')::int, referral_valid_days),
    updated_by = auth.uid(), updated_at = now()
  where id;
  select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' into after from public.loyalty_platform_settings s where s.id;
  insert into public.audit_logs (actor_id, action, details) values (auth.uid(), 'loyalty_limits.platform', jsonb_build_object('before', before, 'after', after));
end $$;

create or replace function public.admin_save_loyalty_override(_business_id text, _o jsonb, _reason text, _expires_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare before jsonb; after jsonb;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if char_length(btrim(coalesce(_reason, ''))) < 5 then raise exception 'reason_required'; end if;
  if _expires_at is not null and _expires_at <= now() then raise exception 'expiry_in_past'; end if;
  if not exists (select 1 from public.businesses where id = _business_id and deleted_at is null) then raise exception 'business_not_found'; end if;
  select to_jsonb(o) into before from public.loyalty_business_overrides o where business_id = _business_id;
  insert into public.loyalty_business_overrides as o (business_id, stamp_cards_enabled, points_enabled, max_programs, max_stamps_required, max_stamps_per_action, max_points_per_txn,
    referrals_enabled, max_referrals_per_month, reason, expires_at, updated_by, updated_at)
  values (_business_id, (_o->>'stamp_cards_enabled')::boolean, (_o->>'points_enabled')::boolean, (_o->>'max_programs')::int, (_o->>'max_stamps_required')::int,
          (_o->>'max_stamps_per_action')::int, (_o->>'max_points_per_txn')::int, (_o->>'referrals_enabled')::boolean, (_o->>'max_referrals_per_month')::int,
          btrim(_reason), _expires_at, auth.uid(), now())
  on conflict (business_id) do update set stamp_cards_enabled = excluded.stamp_cards_enabled, points_enabled = excluded.points_enabled,
    max_programs = excluded.max_programs, max_stamps_required = excluded.max_stamps_required, max_stamps_per_action = excluded.max_stamps_per_action,
    max_points_per_txn = excluded.max_points_per_txn, referrals_enabled = excluded.referrals_enabled, max_referrals_per_month = excluded.max_referrals_per_month,
    reason = excluded.reason, expires_at = excluded.expires_at, updated_by = excluded.updated_by, updated_at = now();
  select to_jsonb(o) into after from public.loyalty_business_overrides o where business_id = _business_id;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, 'loyalty_limits.override', jsonb_build_object('before', before, 'after', after));
end $$;

-- Referral analytics for Master Admin: counts only, never customer names, numbers or card codes.
create or replace function public.admin_referral_analytics(_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare since timestamptz;
begin
  if not (public.has_platform_permission('businesses.view') or public.has_platform_permission('growth.manage')) then raise exception 'Not allowed'; end if;
  since := case when _days is null or _days <= 0 then '-infinity'::timestamptz else now() - make_interval(days => least(_days, 3650)) end;
  return jsonb_build_object(
    'totals', (select jsonb_build_object(
        'joined', count(*),
        'pending', count(*) filter (where status = 'pending'),
        'rewarded', count(*) filter (where status = 'rewarded'),
        'rejected', count(*) filter (where status = 'rejected'),
        'expired', count(*) filter (where status = 'expired'),
        'bonus_stamps', coalesce(sum(referrer_bonus + friend_bonus) filter (where status = 'rewarded'), 0),
        'sharers', count(distinct referrer_card_id))
      from public.loyalty_referrals where created_at >= since),
    'reject_reasons', coalesce((select jsonb_object_agg(coalesce(reject_reason, 'other'), n) from (
        select reject_reason, count(*) n from public.loyalty_referrals where status = 'rejected' and created_at >= since group by reject_reason) x), '{}'::jsonb),
    'businesses', coalesce((select jsonb_agg(x order by x.joined desc) from (
        select b.id as business_id, b.bid, b.name, count(*) as joined,
          count(*) filter (where r.status = 'rewarded') as rewarded,
          count(*) filter (where r.status = 'pending') as pending,
          count(*) filter (where r.status = 'rejected') as rejected,
          coalesce(sum(r.referrer_bonus + r.friend_bonus) filter (where r.status = 'rewarded'), 0) as bonus_stamps
        from public.loyalty_referrals r join public.businesses b on b.id = r.business_id
        where r.created_at >= since group by b.id, b.bid, b.name order by count(*) desc limit 500) x), '[]'::jsonb),
    'programs_with_sharing', (select count(*) from public.loyalty_programs where referral_enabled and active));
end $$;
revoke all on function public.admin_referral_analytics(int) from public, anon;
grant execute on function public.admin_referral_analytics(int) to authenticated, service_role;