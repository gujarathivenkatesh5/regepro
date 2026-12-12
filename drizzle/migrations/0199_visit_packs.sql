alter table public.loyalty_programs
  add column if not exists pack_visits int check (pack_visits between 1 and 500),
  add column if not exists pack_price numeric(12,2) check (pack_price >= 0),
  add column if not exists pack_valid_days int check (pack_valid_days between 1 and 3650),
  add column if not exists visits_per_redeem int not null default 1 check (visits_per_redeem between 1 and 20);
alter table public.loyalty_programs add constraint loyalty_programs_visit_pack_fields
  check (card_type <> 'visit_pack' or (pack_visits is not null and pack_price is not null)) not valid;
comment on column public.loyalty_programs.reward is 'Stamp card: reward for a full card. Visit pack: what each visit covers.';

create table public.loyalty_visit_packs (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.loyalty_programs(id) on delete restrict,
  business_id text not null references public.businesses(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  name text not null,
  phone text not null,
  phone_key text not null,
  code text not null unique,
  visits_total int not null check (visits_total between 1 and 500),
  visits_used int not null default 0,
  price_paid numeric(12,2) not null default 0 check (price_paid >= 0),
  status text not null default 'active' check (status in ('active','refunded')),
  expires_at timestamptz,
  refunded_amount numeric(12,2) check (refunded_amount >= 0),
  refunded_at timestamptz,
  sold_by uuid,
  sold_at timestamptz not null default now(),
  check (visits_used between 0 and visits_total)
);
create index loyalty_visit_packs_business_idx on public.loyalty_visit_packs (business_id, sold_at desc);
create index loyalty_visit_packs_program_idx on public.loyalty_visit_packs (program_id);
create index loyalty_visit_packs_customer_idx on public.loyalty_visit_packs (customer_id);
create index loyalty_visit_packs_phone_idx on public.loyalty_visit_packs (business_id, phone_key);
grant select on public.loyalty_visit_packs to authenticated;
grant all on public.loyalty_visit_packs to service_role;
alter table public.loyalty_visit_packs enable row level security;
create policy "loyalty_visit_packs read" on public.loyalty_visit_packs for select to authenticated
  using (public.has_any_business_permission(business_id, array['loyalty.manage','crm.view','crm.manage'], null));

create table public.loyalty_visit_pack_events (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.loyalty_visit_packs(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('sell','redeem','reverse','refund')),
  visits int not null default 0,
  amount numeric(12,2) not null default 0,
  note text not null default '' check (char_length(note) <= 300),
  request_id uuid,
  reverses_event_id uuid references public.loyalty_visit_pack_events(id),
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index loyalty_visit_pack_events_request_uq on public.loyalty_visit_pack_events (request_id) where request_id is not null;
create unique index loyalty_visit_pack_events_reverse_uq on public.loyalty_visit_pack_events (reverses_event_id) where reverses_event_id is not null;
create index loyalty_visit_pack_events_pack_idx on public.loyalty_visit_pack_events (pack_id, created_at desc);
create index loyalty_visit_pack_events_business_idx on public.loyalty_visit_pack_events (business_id, created_at desc);
grant select on public.loyalty_visit_pack_events to authenticated;
grant all on public.loyalty_visit_pack_events to service_role;
alter table public.loyalty_visit_pack_events enable row level security;
create policy "loyalty_visit_pack_events read" on public.loyalty_visit_pack_events for select to authenticated
  using (public.has_any_business_permission(business_id, array['loyalty.manage','crm.view','crm.manage'], null));

-- Stamp-only limits apply only to stamp cards; every programme still counts towards max_programs.
create or replace function public.loyalty_programs_limits()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare l jsonb; cnt int;
begin
  l := public.loyalty_limits_for(new.business_id);
  if tg_op = 'INSERT' then
    if new.card_type = 'stamp' and not (l->>'stamp_cards_enabled')::boolean then raise exception 'loyalty_stamp_cards_disabled'; end if;
    select count(*) into cnt from public.loyalty_programs where business_id = new.business_id;
    if cnt >= (l->>'max_programs')::int then raise exception 'loyalty_program_limit'; end if;
  end if;
  if new.card_type <> 'stamp' then return new; end if;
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
end $function$;

-- Self-join and the public join page are for stamp cards only.
create or replace function public.loyalty_program_public(_program_id uuid)
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'reward', p.reward,
    'stamps_required', p.stamps_required, 'color', p.color, 'business_name', b.name, 'logo_url', b.logo_url,
    'referral_enabled', p.referral_enabled and (l.v->>'referrals_enabled')::boolean,
    'friend_bonus_stamps', least(p.friend_bonus_stamps, (l.v->>'max_friend_bonus')::int))
  from public.loyalty_programs p join public.businesses b on b.id = p.business_id
  cross join lateral (select public.loyalty_limits_for(p.business_id) as v) l
  where p.id = _program_id and p.active and p.card_type = 'stamp' and public.business_publicly_listed(p.business_id)
$function$;

create or replace function public.loyalty_enroll_ref(_program_id uuid, _name text, _phone text, _ref text)
 returns text language plpgsql security definer set search_path to 'public' as $function$
declare p public.loyalty_programs; digits text; pkey text; existing text; cust uuid; new_code text; card uuid; tries int := 0;
  r public.loyalty_cards; recent int; lifetime int; l jsonb; monthly int; per_customer int;
begin
  select * into p from public.loyalty_programs where id = _program_id and active and card_type = 'stamp';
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
end $function$;

-- Sell a pack at the counter. Price defaults to the programme price; a lower or higher agreed price may be entered.
create or replace function public.visit_pack_sell(_program_id uuid, _name text, _phone text, _price numeric default null, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.loyalty_programs; digits text; pkey text; cust uuid; new_code text; pack uuid; tries int := 0; price numeric;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into p from public.loyalty_programs where id = _program_id and card_type = 'visit_pack';
  if p.id is null or not public.has_business_permission(p.business_id, 'loyalty.manage', null) then raise exception 'program_unavailable'; end if;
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
end $$;

-- Use visits. request_id makes a double tap harmless.
create or replace function public.visit_pack_redeem(_code text, _visits int, _request_id uuid, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.loyalty_visit_packs;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if _visits is null or _visits < 1 or _visits > 20 then raise exception 'invalid_visits'; end if;
  select * into k from public.loyalty_visit_packs where code = upper(btrim(_code)) for update;
  if k.id is null or not public.has_business_permission(k.business_id, 'loyalty.manage', null) then raise exception 'pack_not_found'; end if;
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
end $$;

-- Undo one visit entry (once), e.g. tapped by mistake. Not on refunded packs.
create or replace function public.visit_pack_reverse(_event_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.loyalty_visit_pack_events; k public.loyalty_visit_packs;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then raise exception 'invalid_reason'; end if;
  select * into e from public.loyalty_visit_pack_events where id = _event_id;
  if e.id is null or not public.has_business_permission(e.business_id, 'loyalty.manage', null) then raise exception 'pack_not_found'; end if;
  if e.kind <> 'redeem' then raise exception 'not_reversible'; end if;
  select * into k from public.loyalty_visit_packs where id = e.pack_id for update;
  if k.status <> 'active' then raise exception 'pack_refunded'; end if;
  if exists (select 1 from public.loyalty_visit_pack_events where reverses_event_id = e.id) then raise exception 'already_reversed'; end if;
  update public.loyalty_visit_packs set visits_used = greatest(0, visits_used - e.visits) where id = k.id;
  insert into public.loyalty_visit_pack_events (pack_id, business_id, kind, visits, note, reverses_event_id, created_by)
  values (k.id, k.business_id, 'reverse', e.visits, btrim(_reason), e.id, auth.uid());
  return jsonb_build_object('remaining', k.visits_total - greatest(0, k.visits_used - e.visits));
end $$;

-- Refund a pack: records the amount handed back (never more than paid); the pack can't be used afterwards.
create or replace function public.visit_pack_refund(_code text, _amount numeric, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.loyalty_visit_packs;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then raise exception 'invalid_reason'; end if;
  select * into k from public.loyalty_visit_packs where code = upper(btrim(_code)) for update;
  if k.id is null or not public.has_business_permission(k.business_id, 'loyalty.manage', null) then raise exception 'pack_not_found'; end if;
  if k.status <> 'active' then raise exception 'pack_refunded'; end if;
  if _amount is null or _amount < 0 or _amount > k.price_paid then raise exception 'invalid_refund_amount'; end if;
  update public.loyalty_visit_packs set status = 'refunded', refunded_amount = round(_amount, 2), refunded_at = now() where id = k.id;
  insert into public.loyalty_visit_pack_events (pack_id, business_id, kind, visits, amount, note, created_by)
  values (k.id, k.business_id, 'refund', k.visits_total - k.visits_used, round(_amount, 2), btrim(_reason), auth.uid());
  return jsonb_build_object('status', 'refunded');
end $$;

-- Customer's own pack by its private code: first name only, no phone, no staff notes.
create or replace function public.visit_pack_public(_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', k.code, 'first_name', split_part(btrim(k.name), ' ', 1),
    'visits_total', k.visits_total, 'visits_used', k.visits_used, 'status', k.status, 'expires_at', k.expires_at, 'sold_at', k.sold_at,
    'program_name', p.name, 'service', p.reward, 'description', p.description, 'color', p.color,
    'business_name', b.name, 'logo_url', b.logo_url,
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'visits', e.visits, 'at', e.created_at) order by e.created_at desc)
       from (select * from public.loyalty_visit_pack_events where pack_id = k.id order by created_at desc limit 20) e), '[]'::jsonb))
  from public.loyalty_visit_packs k
  join public.loyalty_programs p on p.id = k.program_id
  join public.businesses b on b.id = k.business_id
  where k.code = upper(btrim(_code)) and public.business_publicly_listed(k.business_id)
$$;

revoke all on function public.visit_pack_sell(uuid, text, text, numeric, text) from public, anon;
revoke all on function public.visit_pack_redeem(text, int, uuid, text) from public, anon;
revoke all on function public.visit_pack_reverse(uuid, text) from public, anon;
revoke all on function public.visit_pack_refund(text, numeric, text) from public, anon;
grant execute on function public.visit_pack_sell(uuid, text, text, numeric, text) to authenticated, service_role;
grant execute on function public.visit_pack_redeem(text, int, uuid, text) to authenticated, service_role;
grant execute on function public.visit_pack_reverse(uuid, text) to authenticated, service_role;
grant execute on function public.visit_pack_refund(text, numeric, text) to authenticated, service_role;
revoke all on function public.visit_pack_public(text) from public;
grant execute on function public.visit_pack_public(text) to anon, authenticated, service_role;

-- Publish wizard drafts: stamp cards and visit packs.
create or replace function public.publish_loyalty_draft(_draft_id uuid)
returns uuid language plpgsql security invoker set search_path = public as $$
declare d public.loyalty_program_drafts; v jsonb; new_id uuid;
begin
  select * into d from public.loyalty_program_drafts where id = _draft_id for update;
  if d.id is null then raise exception 'draft_not_found'; end if;
  v := d.data;
  if d.card_type = 'stamp' then
    insert into public.loyalty_programs (business_id, card_type, name, reward, description, stamps_required, cooldown_minutes, color, active,
      referral_enabled, referrer_bonus_stamps, friend_bonus_stamps, referral_monthly_limit)
    values (d.business_id, 'stamp', btrim(coalesce(v->>'name', '')), btrim(coalesce(v->>'reward', '')), btrim(coalesce(v->>'terms', '')),
      coalesce((v->>'stamps_required')::int, 10), coalesce((v->>'cooldown_minutes')::int, 60), coalesce(v->>'color', '#5574FF'), true,
      coalesce((v->>'referral_enabled')::boolean, false), coalesce((v->>'referrer_bonus_stamps')::int, 1),
      coalesce((v->>'friend_bonus_stamps')::int, 1), coalesce((v->>'referral_monthly_limit')::int, 10))
    returning id into new_id;
  elsif d.card_type = 'visit_pack' then
    insert into public.loyalty_programs (business_id, card_type, name, reward, description, color, active,
      pack_visits, pack_price, pack_valid_days, visits_per_redeem, referral_enabled)
    values (d.business_id, 'visit_pack', btrim(coalesce(v->>'name', '')), btrim(coalesce(v->>'reward', '')), btrim(coalesce(v->>'terms', '')),
      coalesce(v->>'color', '#5574FF'), true,
      coalesce((v->>'pack_visits')::int, 5), coalesce((v->>'pack_price')::numeric, 0),
      nullif(coalesce((v->>'pack_valid_days')::int, 0), 0), coalesce((v->>'visits_per_redeem')::int, 1), false)
    returning id into new_id;
  else
    raise exception 'card_type_unavailable';
  end if;
  delete from public.loyalty_program_drafts where id = d.id;
  return new_id;
end $$;