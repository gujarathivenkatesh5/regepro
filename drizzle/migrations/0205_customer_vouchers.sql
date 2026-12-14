create table public.customer_vouchers (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  template_id uuid references public.vouchers(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  name text not null,
  phone text not null,
  phone_key text not null,
  code text not null unique,
  title text not null check (char_length(title) between 1 and 80),
  kind text not null default 'discount' check (kind in ('discount','reward')),
  discount_type text check (discount_type in ('percent','amount')),
  value numeric(12,2) check (value is null or value > 0),
  reward text not null default '' check (char_length(reward) <= 200),
  min_order numeric(12,2) not null default 0 check (min_order >= 0),
  terms text not null default '' check (char_length(terms) <= 500),
  valid_from timestamptz,
  expires_at timestamptz,
  max_uses int not null default 1 check (max_uses between 1 and 100),
  used_count int not null default 0,
  status text not null default 'active' check (status in ('active','revoked')),
  revoked_at timestamptz,
  revoke_reason text,
  issued_by uuid,
  issued_at timestamptz not null default now(),
  check (used_count between 0 and max_uses),
  check (kind <> 'discount' or (discount_type is not null and value is not null)),
  check (discount_type <> 'percent' or value <= 100)
);
create index customer_vouchers_business_idx on public.customer_vouchers (business_id, issued_at desc);
create index customer_vouchers_customer_idx on public.customer_vouchers (customer_id);
create index customer_vouchers_template_idx on public.customer_vouchers (template_id);
create index customer_vouchers_phone_idx on public.customer_vouchers (business_id, phone_key);
grant select on public.customer_vouchers to authenticated;
grant all on public.customer_vouchers to service_role;
alter table public.customer_vouchers enable row level security;
create policy "customer_vouchers read" on public.customer_vouchers for select to authenticated
  using (public.has_any_business_permission(business_id, array['loyalty.manage','loyalty.earn','crm.view','crm.manage'], null));

create table public.customer_voucher_events (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.customer_vouchers(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('issue','redeem','reverse','revoke')),
  amount numeric(12,2) not null default 0,
  note text not null default '' check (char_length(note) <= 300),
  request_id uuid,
  reverses_event_id uuid references public.customer_voucher_events(id),
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index customer_voucher_events_request_uq on public.customer_voucher_events (request_id) where request_id is not null;
create unique index customer_voucher_events_reverse_uq on public.customer_voucher_events (reverses_event_id) where reverses_event_id is not null;
create index customer_voucher_events_voucher_idx on public.customer_voucher_events (voucher_id, created_at desc);
create index customer_voucher_events_business_idx on public.customer_voucher_events (business_id, created_at desc);
grant select on public.customer_voucher_events to authenticated;
grant all on public.customer_voucher_events to service_role;
alter table public.customer_voucher_events enable row level security;
create policy "customer_voucher_events read" on public.customer_voucher_events for select to authenticated
  using (public.has_any_business_permission(business_id, array['loyalty.manage','loyalty.earn','crm.view','crm.manage'], null));

create table public.customer_voucher_wallet_passes (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.customer_vouchers(id) on delete cascade,
  platform text not null default 'google' check (platform = 'google'),
  object_id text not null,
  status text not null default 'active' check (status in ('active','revoked')),
  created_at timestamptz not null default now(),
  last_synced_at timestamptz,
  unique (voucher_id, platform)
);
alter table public.customer_voucher_wallet_passes enable row level security;
grant all on public.customer_voucher_wallet_passes to service_role;

create table public.customer_voucher_wallet_queue (
  voucher_id uuid primary key references public.customer_vouchers(id) on delete cascade,
  queued_at timestamptz not null default now(),
  attempts int not null default 0,
  last_error text
);
alter table public.customer_voucher_wallet_queue enable row level security;
grant all on public.customer_voucher_wallet_queue to service_role;

create or replace function public.customer_voucher_wallet_enqueue()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.used_count, new.max_uses, new.status, new.expires_at, new.title) is distinct from (old.used_count, old.max_uses, old.status, old.expires_at, old.title)
     and exists (select 1 from public.customer_voucher_wallet_passes w where w.voucher_id = new.id and w.status = 'active') then
    insert into public.customer_voucher_wallet_queue (voucher_id) values (new.id)
    on conflict (voucher_id) do update set queued_at = now(), attempts = 0, last_error = null;
  end if;
  return new;
end $$;
revoke execute on function public.customer_voucher_wallet_enqueue() from public, anon, authenticated;
create trigger customer_voucher_wallet_enqueue after update on public.customer_vouchers
for each row execute function public.customer_voucher_wallet_enqueue();

create or replace function public.customer_voucher_issue(_business_id text, _template_id uuid, _name text, _phone text,
  _title text, _kind text, _discount_type text, _value numeric, _reward text, _min_order numeric, _expires_at timestamptz, _max_uses int, _terms text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.vouchers; digits text; pkey text; cust uuid; new_code text; vid uuid; tries int := 0;
  v_title text; v_kind text; v_dt text; v_val numeric; v_min numeric; v_exp timestamptz; v_from timestamptz; v_max int;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.has_business_permission(_business_id, 'loyalty.manage', null) then raise exception 'not_allowed'; end if;
  if char_length(btrim(coalesce(_name, ''))) not between 1 and 80 then raise exception 'invalid_name'; end if;
  digits := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
  if char_length(digits) < 10 or char_length(digits) > 15 then raise exception 'invalid_phone'; end if;
  pkey := right(digits, 10);
  if _template_id is not null then
    select * into t from public.vouchers where id = _template_id and business_id = _business_id;
    if t.id is null then raise exception 'template_not_found'; end if;
    if not t.active then raise exception 'template_inactive'; end if;
    v_title := coalesce(nullif(btrim(coalesce(_title, '')), ''), nullif(btrim(t.description), ''), t.code);
    v_kind := 'discount'; v_dt := t.discount_type; v_val := t.value; v_min := t.min_order;
    v_from := t.valid_from::timestamptz;
    v_exp := coalesce(_expires_at, case when t.valid_until is null then null else (t.valid_until + 1)::timestamptz end);
  else
    v_title := btrim(coalesce(_title, ''));
    v_kind := coalesce(_kind, 'discount');
    v_dt := case when v_kind = 'discount' then _discount_type end;
    v_val := case when v_kind = 'discount' then _value end;
    v_min := coalesce(_min_order, 0); v_exp := _expires_at;
  end if;
  v_max := coalesce(_max_uses, 1);
  if char_length(v_title) not between 1 and 80 then raise exception 'invalid_title'; end if;
  if v_kind not in ('discount','reward') then raise exception 'invalid_kind'; end if;
  if v_kind = 'discount' and (v_dt not in ('percent','amount') or v_val is null or v_val <= 0 or (v_dt = 'percent' and v_val > 100)) then raise exception 'invalid_value'; end if;
  if v_kind = 'reward' and char_length(btrim(coalesce(_reward, ''))) not between 1 and 200 then raise exception 'invalid_reward'; end if;
  if v_max < 1 or v_max > 100 then raise exception 'invalid_max_uses'; end if;
  if v_exp is not null and v_exp <= now() then raise exception 'invalid_expiry'; end if;
  select id into cust from public.customers where business_id = _business_id and phone_key = pkey order by created_at limit 1;
  if cust is null then
    insert into public.customers (business_id, name, phone, source) values (_business_id, btrim(_name), btrim(_phone), 'loyalty') returning id into cust;
  end if;
  loop
    new_code := upper(substr(translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/=0O1IL', ''), 1, 10));
    exit when char_length(new_code) = 10 and not exists (select 1 from public.customer_vouchers where code = new_code);
    tries := tries + 1;
    if tries > 10 then raise exception 'code_generation_failed'; end if;
  end loop;
  insert into public.customer_vouchers (business_id, template_id, customer_id, name, phone, phone_key, code, title, kind, discount_type, value, reward,
    min_order, terms, valid_from, expires_at, max_uses, issued_by)
  values (_business_id, _template_id, cust, btrim(_name), btrim(_phone), pkey, new_code, v_title, v_kind, v_dt, v_val,
    case when v_kind = 'reward' then btrim(_reward) else '' end, coalesce(v_min, 0), left(btrim(coalesce(_terms, '')), 500), v_from, v_exp, v_max, auth.uid())
  returning id into vid;
  insert into public.customer_voucher_events (voucher_id, business_id, kind, created_by) values (vid, _business_id, 'issue', auth.uid());
  return jsonb_build_object('id', vid, 'code', new_code);
end $$;

create or replace function public.customer_voucher_redeem(_code text, _request_id uuid, _amount numeric default 0, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.customer_vouchers;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into v from public.customer_vouchers where code = upper(btrim(_code)) for update;
  if v.id is null or not public.has_any_business_permission(v.business_id, array['loyalty.manage','loyalty.earn'], null) then raise exception 'voucher_not_found'; end if;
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
end $$;

create or replace function public.customer_voucher_reverse(_event_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.customer_voucher_events; v public.customer_vouchers;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then raise exception 'invalid_reason'; end if;
  select * into e from public.customer_voucher_events where id = _event_id;
  if e.id is null or not public.has_business_permission(e.business_id, 'loyalty.manage', null) then raise exception 'voucher_not_found'; end if;
  if e.kind <> 'redeem' then raise exception 'not_reversible'; end if;
  select * into v from public.customer_vouchers where id = e.voucher_id for update;
  if exists (select 1 from public.customer_voucher_events where reverses_event_id = e.id) then raise exception 'already_reversed'; end if;
  update public.customer_vouchers set used_count = greatest(0, used_count - 1) where id = v.id;
  insert into public.customer_voucher_events (voucher_id, business_id, kind, note, reverses_event_id, created_by)
  values (v.id, v.business_id, 'reverse', btrim(_reason), e.id, auth.uid());
  return jsonb_build_object('uses_left', v.max_uses - greatest(0, v.used_count - 1));
end $$;

create or replace function public.customer_voucher_revoke(_code text, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.customer_vouchers;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then raise exception 'invalid_reason'; end if;
  select * into v from public.customer_vouchers where code = upper(btrim(_code)) for update;
  if v.id is null or not public.has_business_permission(v.business_id, 'loyalty.manage', null) then raise exception 'voucher_not_found'; end if;
  if v.status <> 'active' then raise exception 'voucher_revoked'; end if;
  update public.customer_vouchers set status = 'revoked', revoked_at = now(), revoke_reason = btrim(_reason) where id = v.id;
  insert into public.customer_voucher_events (voucher_id, business_id, kind, note, created_by)
  values (v.id, v.business_id, 'revoke', btrim(_reason), auth.uid());
  return jsonb_build_object('status', 'revoked');
end $$;

create or replace function public.customer_voucher_public(_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', v.code, 'first_name', split_part(btrim(v.name), ' ', 1), 'title', v.title, 'kind', v.kind,
    'discount_type', v.discount_type, 'value', v.value, 'reward', v.reward, 'min_order', v.min_order, 'terms', v.terms,
    'valid_from', v.valid_from, 'expires_at', v.expires_at, 'max_uses', v.max_uses, 'used_count', v.used_count, 'status', v.status,
    'issued_at', v.issued_at, 'business_name', b.name, 'logo_url', b.logo_url,
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at) order by e.created_at desc)
       from (select * from public.customer_voucher_events where voucher_id = v.id order by created_at desc limit 20) e), '[]'::jsonb))
  from public.customer_vouchers v join public.businesses b on b.id = v.business_id
  where v.code = upper(btrim(_code)) and public.business_publicly_listed(v.business_id)
$$;

revoke all on function public.customer_voucher_issue(text, uuid, text, text, text, text, text, numeric, text, numeric, timestamptz, int, text) from public, anon;
revoke all on function public.customer_voucher_redeem(text, uuid, numeric, text) from public, anon;
revoke all on function public.customer_voucher_reverse(uuid, text) from public, anon;
revoke all on function public.customer_voucher_revoke(text, text) from public, anon;
grant execute on function public.customer_voucher_issue(text, uuid, text, text, text, text, text, numeric, text, numeric, timestamptz, int, text) to authenticated, service_role;
grant execute on function public.customer_voucher_redeem(text, uuid, numeric, text) to authenticated, service_role;
grant execute on function public.customer_voucher_reverse(uuid, text) to authenticated, service_role;
grant execute on function public.customer_voucher_revoke(text, text) to authenticated, service_role;
revoke all on function public.customer_voucher_public(text) from public;
grant execute on function public.customer_voucher_public(text) to anon, authenticated, service_role;