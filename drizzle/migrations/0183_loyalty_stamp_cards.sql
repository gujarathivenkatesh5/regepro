create table public.loyalty_programs (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  reward text not null check (char_length(btrim(reward)) between 1 and 120),
  stamps_required int not null default 8 check (stamps_required between 2 and 50),
  cooldown_minutes int not null default 60 check (cooldown_minutes between 0 and 10080),
  color text not null default '#5574FF' check (color ~ '^#[0-9a-fA-F]{6}$'),
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index loyalty_programs_business_idx on public.loyalty_programs (business_id, created_at desc);
grant select, insert, update, delete on public.loyalty_programs to authenticated;
grant all on public.loyalty_programs to service_role;
alter table public.loyalty_programs enable row level security;
create policy "loyalty_programs read" on public.loyalty_programs for select to authenticated
  using (public.has_any_business_permission(business_id, array['loyalty.manage','crm.view','crm.manage'], null));
create policy "loyalty_programs insert" on public.loyalty_programs for insert to authenticated
  with check (public.has_business_permission(business_id, 'loyalty.manage', null));
create policy "loyalty_programs update" on public.loyalty_programs for update to authenticated
  using (public.has_business_permission(business_id, 'loyalty.manage', null))
  with check (public.has_business_permission(business_id, 'loyalty.manage', null));
create policy "loyalty_programs delete" on public.loyalty_programs for delete to authenticated
  using (public.has_business_permission(business_id, 'loyalty.manage', null));
create trigger loyalty_programs_touch before update on public.loyalty_programs for each row execute function public.touch_updated_at();

create table public.loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.loyalty_programs(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  name text not null,
  phone text not null,
  phone_key text not null,
  code text not null unique,
  stamps int not null default 0 check (stamps >= 0),
  total_stamps int not null default 0 check (total_stamps >= 0),
  rewards_available int not null default 0 check (rewards_available >= 0),
  rewards_redeemed int not null default 0 check (rewards_redeemed >= 0),
  last_stamp_at timestamptz,
  created_at timestamptz not null default now(),
  unique (program_id, phone_key)
);
create index loyalty_cards_business_idx on public.loyalty_cards (business_id, created_at desc);
create index loyalty_cards_customer_idx on public.loyalty_cards (customer_id);
grant select on public.loyalty_cards to authenticated;
grant all on public.loyalty_cards to service_role;
alter table public.loyalty_cards enable row level security;
create policy "loyalty_cards read" on public.loyalty_cards for select to authenticated
  using (public.has_any_business_permission(business_id, array['loyalty.manage','crm.view','crm.manage'], null));

create table public.loyalty_card_events (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('enroll','stamp','reward','redeem')),
  amount int not null default 0,
  note text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);
create index loyalty_card_events_card_idx on public.loyalty_card_events (card_id, created_at desc);
create index loyalty_card_events_business_idx on public.loyalty_card_events (business_id, created_at desc);
grant select on public.loyalty_card_events to authenticated;
grant all on public.loyalty_card_events to service_role;
alter table public.loyalty_card_events enable row level security;
create policy "loyalty_card_events read" on public.loyalty_card_events for select to authenticated
  using (public.has_any_business_permission(business_id, array['loyalty.manage','crm.view','crm.manage'], null));

-- Public programme info for the join page (only active programmes of publicly listed businesses).
create or replace function public.loyalty_program_public(_program_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'reward', p.reward,
    'stamps_required', p.stamps_required, 'color', p.color, 'business_name', b.name, 'logo_url', b.logo_url)
  from public.loyalty_programs p join public.businesses b on b.id = p.business_id
  where p.id = _program_id and p.active and public.business_publicly_listed(p.business_id)
$$;
revoke all on function public.loyalty_program_public(uuid) from public;
grant execute on function public.loyalty_program_public(uuid) to anon, authenticated, service_role;

-- Public card view by its private code: first name only, no phone.
create or replace function public.loyalty_card_public(_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', c.code, 'first_name', split_part(btrim(c.name), ' ', 1),
    'stamps', c.stamps, 'rewards_available', c.rewards_available, 'rewards_redeemed', c.rewards_redeemed,
    'program_name', p.name, 'reward', p.reward, 'stamps_required', p.stamps_required, 'color', p.color,
    'active', p.active, 'business_name', b.name, 'logo_url', b.logo_url)
  from public.loyalty_cards c
  join public.loyalty_programs p on p.id = c.program_id
  join public.businesses b on b.id = c.business_id
  where c.code = upper(btrim(_code)) and public.business_publicly_listed(c.business_id)
$$;
revoke all on function public.loyalty_card_public(text) from public;
grant execute on function public.loyalty_card_public(text) to anon, authenticated, service_role;

-- Join a programme. Called only by the rate-limited server function (service role).
create or replace function public.loyalty_enroll(_program_id uuid, _name text, _phone text)
returns text language plpgsql security definer set search_path = public as $$
declare p public.loyalty_programs; digits text; pkey text; existing text; cust uuid; new_code text; card uuid; tries int := 0;
begin
  select * into p from public.loyalty_programs where id = _program_id and active;
  if p.id is null or not public.business_publicly_listed(p.business_id) then raise exception 'program_unavailable'; end if;
  if char_length(btrim(coalesce(_name, ''))) not between 1 and 80 then raise exception 'invalid_name'; end if;
  digits := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
  if char_length(digits) < 10 or char_length(digits) > 15 then raise exception 'invalid_phone'; end if;
  pkey := right(digits, 10);
  select code into existing from public.loyalty_cards where program_id = p.id and phone_key = pkey;
  if existing is not null then return existing; end if;
  select id into cust from public.customers where business_id = p.business_id and (phone_key = pkey or right(regexp_replace(phone, '\D', '', 'g'), 10) = pkey) order by created_at limit 1;
  if cust is null then
    insert into public.customers (business_id, name, phone, phone_key, source)
    values (p.business_id, btrim(_name), btrim(_phone), pkey, 'loyalty') returning id into cust;
  end if;
  loop
    new_code := upper(substr(translate(encode(gen_random_bytes(9), 'base64'), '+/=0O1IL', ''), 1, 8));
    exit when char_length(new_code) = 8 and not exists (select 1 from public.loyalty_cards where code = new_code);
    tries := tries + 1;
    if tries > 10 then raise exception 'code_generation_failed'; end if;
  end loop;
  insert into public.loyalty_cards (program_id, business_id, customer_id, name, phone, phone_key, code)
  values (p.id, p.business_id, cust, btrim(_name), btrim(_phone), pkey, new_code) returning id into card;
  insert into public.loyalty_card_events (card_id, business_id, kind) values (card, p.business_id, 'enroll');
  return new_code;
end $$;
revoke all on function public.loyalty_enroll(uuid, text, text) from public, anon, authenticated;
grant execute on function public.loyalty_enroll(uuid, text, text) to service_role;

-- Counter: add stamps (team members with loyalty access only). Same maths as stampResult in src/lib/loyalty-stamps.ts.
create or replace function public.loyalty_stamp(_code text, _count int, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards; p public.loyalty_programs; total int; gained int;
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
  return jsonb_build_object('stamps', c.stamps, 'rewards_available', c.rewards_available, 'gained', gained, 'name', c.name);
end $$;
revoke all on function public.loyalty_stamp(text, int, text) from public, anon;
grant execute on function public.loyalty_stamp(text, int, text) to authenticated, service_role;

create or replace function public.loyalty_redeem(_code text, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(_code)) for update;
  if c.id is null or not public.has_business_permission(c.business_id, 'loyalty.manage', null) then raise exception 'card_not_found'; end if;
  if c.rewards_available < 1 then raise exception 'no_reward'; end if;
  update public.loyalty_cards set rewards_available = rewards_available - 1, rewards_redeemed = rewards_redeemed + 1 where id = c.id returning * into c;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  values (c.id, c.business_id, 'redeem', 1, left(coalesce(_note, ''), 200), auth.uid());
  return jsonb_build_object('stamps', c.stamps, 'rewards_available', c.rewards_available, 'name', c.name);
end $$;
revoke all on function public.loyalty_redeem(text, text) from public, anon;
grant execute on function public.loyalty_redeem(text, text) to authenticated, service_role;