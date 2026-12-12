alter table public.loyalty_programs
  add column referral_enabled boolean not null default true,
  add column referrer_bonus_stamps int not null default 1 check (referrer_bonus_stamps between 0 and 10),
  add column friend_bonus_stamps int not null default 1 check (friend_bonus_stamps between 0 and 10),
  add column referral_monthly_limit int not null default 10 check (referral_monthly_limit between 0 and 100);

alter table public.loyalty_cards
  add column ref_code text,
  add column wallet_user_id uuid references auth.users(id) on delete set null,
  add column wallet_linked_at timestamptz;

update public.loyalty_cards set ref_code = upper(substr(translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=0O1IL', ''), 1, 7)) where ref_code is null;
alter table public.loyalty_cards add constraint loyalty_cards_ref_code_key unique (ref_code);
create index loyalty_cards_wallet_idx on public.loyalty_cards (wallet_user_id) where wallet_user_id is not null;

alter table public.loyalty_card_events drop constraint if exists loyalty_card_events_kind_check;
alter table public.loyalty_card_events add constraint loyalty_card_events_kind_check check (kind in ('enroll','stamp','reward','redeem','referral_bonus'));

create table public.loyalty_referrals (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.loyalty_programs(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  referrer_card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  referred_card_id uuid not null unique references public.loyalty_cards(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','rewarded','rejected','expired')),
  reject_reason text,
  referrer_bonus int not null default 0,
  friend_bonus int not null default 0,
  created_at timestamptz not null default now(),
  rewarded_at timestamptz
);
create index loyalty_referrals_business_idx on public.loyalty_referrals (business_id, created_at desc);
create index loyalty_referrals_referrer_idx on public.loyalty_referrals (referrer_card_id, created_at desc);
grant select on public.loyalty_referrals to authenticated;
grant all on public.loyalty_referrals to service_role;
alter table public.loyalty_referrals enable row level security;
create policy "loyalty_referrals read" on public.loyalty_referrals for select to authenticated
  using (public.has_any_business_permission(business_id, array['loyalty.manage','crm.view','crm.manage'], null));

-- New random share code.
create or replace function public.loyalty_new_ref_code() returns text language plpgsql volatile set search_path = public as $$
declare v text; tries int := 0;
begin
  loop
    v := upper(substr(translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=0O1IL', ''), 1, 7));
    exit when char_length(v) = 7 and not exists (select 1 from public.loyalty_cards where ref_code = v);
    tries := tries + 1;
    if tries > 10 then raise exception 'code_generation_failed'; end if;
  end loop;
  return v;
end $$;
revoke all on function public.loyalty_new_ref_code() from public, anon, authenticated;

create or replace function public.loyalty_cards_ref_default() returns trigger language plpgsql set search_path = public as $$
begin
  if new.ref_code is null then new.ref_code := public.loyalty_new_ref_code(); end if;
  return new;
end $$;
create trigger loyalty_cards_ref_default before insert on public.loyalty_cards for each row execute function public.loyalty_cards_ref_default();

-- Internal: add bonus stamps to a card (rolls over into rewards).
create or replace function public.loyalty_bonus_stamps(_card_id uuid, _n int, _note text) returns int language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards; req int; total int; gained int;
begin
  if _n is null or _n < 1 then return 0; end if;
  select * into c from public.loyalty_cards where id = _card_id for update;
  if c.id is null then return 0; end if;
  select stamps_required into req from public.loyalty_programs where id = c.program_id;
  total := c.stamps + _n;
  gained := total / req;
  update public.loyalty_cards set stamps = total % req, total_stamps = total_stamps + _n, rewards_available = rewards_available + gained where id = c.id;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note) values (c.id, c.business_id, 'referral_bonus', _n, left(_note, 200));
  if gained > 0 then insert into public.loyalty_card_events (card_id, business_id, kind, amount) values (c.id, c.business_id, 'reward', gained); end if;
  return gained;
end $$;
revoke all on function public.loyalty_bonus_stamps(uuid, int, text) from public, anon, authenticated;

-- Join with an optional friend's share code. Same behaviour as before for existing cards (no referral).
create or replace function public.loyalty_enroll_ref(_program_id uuid, _name text, _phone text, _ref text)
returns text language plpgsql security definer set search_path = public as $$
declare p public.loyalty_programs; digits text; pkey text; existing text; cust uuid; new_code text; card uuid; tries int := 0;
  r public.loyalty_cards; recent int;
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

  if p.referral_enabled and nullif(btrim(coalesce(_ref, '')), '') is not null then
    select * into r from public.loyalty_cards where ref_code = upper(btrim(_ref)) and program_id = p.id;
    if r.id is not null then
      if r.phone_key = pkey then
        insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id, status, reject_reason)
        values (p.id, p.business_id, r.id, card, 'rejected', 'same_number');
      else
        select count(*) into recent from public.loyalty_referrals
          where referrer_card_id = r.id and status <> 'rejected' and created_at > now() - interval '30 days';
        if recent >= p.referral_monthly_limit then
          insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id, status, reject_reason)
          values (p.id, p.business_id, r.id, card, 'rejected', 'monthly_limit');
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

create or replace function public.loyalty_enroll(_program_id uuid, _name text, _phone text)
returns text language sql security definer set search_path = public as $$
  select public.loyalty_enroll_ref(_program_id, _name, _phone, null)
$$;
revoke all on function public.loyalty_enroll(uuid, text, text) from public, anon, authenticated;
grant execute on function public.loyalty_enroll(uuid, text, text) to service_role;

-- Counter stamp: unchanged, plus the friend's first stamp rewards both people once.
create or replace function public.loyalty_stamp(_code text, _count integer, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards; p public.loyalty_programs; total int; gained int; ref public.loyalty_referrals; fb int := 0;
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
    if ref.created_at < now() - interval '90 days' then
      update public.loyalty_referrals set status = 'expired' where id = ref.id;
    elsif not p.referral_enabled then
      update public.loyalty_referrals set status = 'rejected', reject_reason = 'referrals_off' where id = ref.id;
    else
      fb := p.friend_bonus_stamps;
      gained := gained + public.loyalty_bonus_stamps(c.id, fb, 'Welcome bonus for joining through a friend');
      perform public.loyalty_bonus_stamps(ref.referrer_card_id, p.referrer_bonus_stamps, 'Thanks for sharing with a friend');
      update public.loyalty_referrals set status = 'rewarded', rewarded_at = now(), referrer_bonus = p.referrer_bonus_stamps, friend_bonus = fb where id = ref.id;
      select * into c from public.loyalty_cards where id = c.id;
    end if;
  end if;
  return jsonb_build_object('stamps', c.stamps, 'rewards_available', c.rewards_available, 'gained', gained, 'name', c.name, 'referral_bonus', fb);
end $$;
revoke all on function public.loyalty_stamp(text, int, text) from public, anon;
grant execute on function public.loyalty_stamp(text, int, text) to authenticated, service_role;

-- Public reads gain share info.
create or replace function public.loyalty_program_public(_program_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'reward', p.reward,
    'stamps_required', p.stamps_required, 'color', p.color, 'business_name', b.name, 'logo_url', b.logo_url,
    'referral_enabled', p.referral_enabled, 'friend_bonus_stamps', p.friend_bonus_stamps)
  from public.loyalty_programs p join public.businesses b on b.id = p.business_id
  where p.id = _program_id and p.active and public.business_publicly_listed(p.business_id)
$$;

create or replace function public.loyalty_card_public(_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', c.code, 'first_name', split_part(btrim(c.name), ' ', 1),
    'stamps', c.stamps, 'rewards_available', c.rewards_available, 'rewards_redeemed', c.rewards_redeemed,
    'program_name', p.name, 'reward', p.reward, 'stamps_required', p.stamps_required, 'color', p.color,
    'active', p.active, 'business_name', b.name, 'logo_url', b.logo_url,
    'program_id', p.id, 'ref_code', c.ref_code, 'referral_enabled', p.referral_enabled,
    'referrer_bonus_stamps', p.referrer_bonus_stamps, 'friend_bonus_stamps', p.friend_bonus_stamps,
    'friends_joined', (select count(*) from public.loyalty_referrals r where r.referrer_card_id = c.id and r.status in ('pending','rewarded')),
    'friends_rewarded', (select count(*) from public.loyalty_referrals r where r.referrer_card_id = c.id and r.status = 'rewarded'),
    'in_wallet', c.wallet_user_id is not null)
  from public.loyalty_cards c
  join public.loyalty_programs p on p.id = c.program_id
  join public.businesses b on b.id = c.business_id
  where c.code = upper(btrim(_code)) and public.business_publicly_listed(c.business_id)
$$;

-- Customer web wallet (signed-in customers).
create or replace function public.wallet_link_card(_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(coalesce(_code, ''))) for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  if c.wallet_user_id is not null and c.wallet_user_id <> auth.uid() then raise exception 'card_in_other_wallet'; end if;
  if c.wallet_user_id is null then
    update public.loyalty_cards set wallet_user_id = auth.uid(), wallet_linked_at = now() where id = c.id;
  end if;
  return jsonb_build_object('linked', true, 'code', c.code);
end $$;
revoke all on function public.wallet_link_card(text) from public, anon;
grant execute on function public.wallet_link_card(text) to authenticated;

create or replace function public.wallet_unlink_card(_code text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update public.loyalty_cards set wallet_user_id = null, wallet_linked_at = null
    where code = upper(btrim(coalesce(_code, ''))) and wallet_user_id = auth.uid();
  return found;
end $$;
revoke all on function public.wallet_unlink_card(text) from public, anon;
grant execute on function public.wallet_unlink_card(text) to authenticated;

create or replace function public.wallet_my_cards() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'linked_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('code', c.code, 'ref_code', c.ref_code, 'name', c.name,
      'stamps', c.stamps, 'total_stamps', c.total_stamps, 'rewards_available', c.rewards_available, 'rewards_redeemed', c.rewards_redeemed,
      'program_id', p.id, 'program_name', p.name, 'reward', p.reward, 'stamps_required', p.stamps_required, 'color', p.color, 'active', p.active,
      'referral_enabled', p.referral_enabled, 'referrer_bonus_stamps', p.referrer_bonus_stamps, 'friend_bonus_stamps', p.friend_bonus_stamps,
      'business_name', b.name, 'logo_url', b.logo_url, 'linked_at', c.wallet_linked_at, 'joined_at', c.created_at,
      'friends_rewarded', (select count(*) from public.loyalty_referrals r where r.referrer_card_id = c.id and r.status = 'rewarded'),
      'history', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'amount', e.amount, 'note', e.note, 'at', e.created_at) order by e.created_at desc), '[]'::jsonb)
                  from (select * from public.loyalty_card_events e2 where e2.card_id = c.id order by e2.created_at desc limit 20) e)) as x
    from public.loyalty_cards c
    join public.loyalty_programs p on p.id = c.program_id
    join public.businesses b on b.id = c.business_id
    where auth.uid() is not null and c.wallet_user_id = auth.uid()
  ) t
$$;
revoke all on function public.wallet_my_cards() from public, anon;
grant execute on function public.wallet_my_cards() to authenticated;