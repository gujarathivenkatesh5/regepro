create table public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  category text not null default '' check (length(category) <= 60),
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 500),
  price numeric(10,2) not null default 0 check (price >= 0 and price <= 10000000),
  diet text not null default '' check (diet in ('', 'veg', 'non_veg', 'egg', 'vegan')),
  is_available boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index catalog_items_business_idx on public.catalog_items(business_id, position);
grant select, insert, update, delete on public.catalog_items to authenticated;
grant all on public.catalog_items to service_role;
alter table public.catalog_items enable row level security;
create policy "Managers manage catalogue" on public.catalog_items for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 40),
  token text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, label)
);
grant select, insert, update, delete on public.dining_tables to authenticated;
grant all on public.dining_tables to service_role;
alter table public.dining_tables enable row level security;
create policy "Managers manage tables" on public.dining_tables for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.customer_orders (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  order_no integer not null default 0,
  table_id uuid references public.dining_tables(id) on delete set null,
  table_label text not null default '',
  mode text not null default 'dine_in' check (mode in ('dine_in', 'takeaway', 'pickup', 'delivery')),
  customer_name text not null default '' check (length(customer_name) <= 80),
  customer_phone text not null default '' check (length(customer_phone) <= 20),
  address text not null default '' check (length(address) <= 300),
  note text not null default '' check (length(note) <= 300),
  items jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) not null default 0,
  status text not null default 'placed' check (status in ('placed', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled')),
  source text not null default 'online' check (source in ('online', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customer_orders_business_idx on public.customer_orders(business_id, created_at desc);
grant select, insert, update, delete on public.customer_orders to authenticated;
grant all on public.customer_orders to service_role;
alter table public.customer_orders enable row level security;
create policy "Managers manage orders" on public.customer_orders for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create or replace function public.customer_orders_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare line jsonb; it public.catalog_items; lines jsonb := '[]'::jsonb; total numeric := 0; q int;
begin
  if tg_op = 'INSERT' or new.items is distinct from old.items then
    if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) = 0 or jsonb_array_length(new.items) > 40 then
      raise exception 'An order needs between 1 and 40 items';
    end if;
    for line in select * from jsonb_array_elements(new.items) loop
      q := coalesce((line->>'qty')::int, 0);
      if q < 1 or q > 50 then raise exception 'Each item quantity must be between 1 and 50'; end if;
      select * into it from public.catalog_items where id = (line->>'id')::uuid and business_id = new.business_id;
      if not found then raise exception 'An item is no longer on the menu'; end if;
      if tg_op = 'INSERT' and not it.is_available then raise exception '% is sold out', it.name; end if;
      lines := lines || jsonb_build_array(jsonb_build_object('id', it.id, 'name', it.name, 'price', it.price, 'qty', q, 'diet', it.diet));
      total := total + it.price * q;
    end loop;
    new.items := lines;
    new.subtotal := total;
  end if;
  if new.table_id is not null then
    select label into new.table_label from public.dining_tables where id = new.table_id and business_id = new.business_id;
    if new.table_label is null then raise exception 'Unknown table'; end if;
  end if;
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('order_no:' || new.business_id));
    select coalesce(max(order_no), 0) + 1 into new.order_no from public.customer_orders where business_id = new.business_id;
  else
    new.order_no := old.order_no;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.customer_orders_guard() from public, anon, authenticated;
create trigger customer_orders_guard before insert or update on public.customer_orders
  for each row execute function public.customer_orders_guard();

create or replace function public.public_catalog(_business_id text)
returns table (id uuid, category text, name text, description text, price numeric, diet text, is_available boolean)
language sql stable security definer set search_path = public as $$
  select i.id, i.category, i.name, i.description, i.price, i.diet, i.is_available
  from public.catalog_items i join public.businesses b on b.id = i.business_id
  where i.business_id = _business_id and b.account_status not in ('suspended', 'archived') and b.deleted_at is null
  order by i.position, i.name
$$;
revoke execute on function public.public_catalog(text) from public;
grant execute on function public.public_catalog(text) to anon, authenticated;

create or replace function public.public_table(_business_id text, _token text)
returns table (id uuid, label text)
language sql stable security definer set search_path = public as $$
  select t.id, t.label from public.dining_tables t
  where t.business_id = _business_id and t.token = _token and t.is_active
$$;
revoke execute on function public.public_table(text, text) from public;
grant execute on function public.public_table(text, text) to anon, authenticated;

create or replace function public.place_customer_order(_business_id text, _table_token text, _mode text, _items jsonb,
  _name text, _phone text, _address text default '', _note text default '')
returns table (order_id uuid, order_no integer, subtotal numeric)
language plpgsql security definer set search_path = public as $$
declare tid uuid; st text; del timestamptz; o public.customer_orders;
begin
  select account_status, deleted_at into st, del from public.businesses where id = _business_id;
  if st is null or st in ('suspended', 'archived') or del is not null then raise exception 'This business is not taking orders right now'; end if;
  if not exists (select 1 from public.catalog_items where business_id = _business_id) then raise exception 'This business has no menu yet'; end if;
  if coalesce(_table_token, '') <> '' then
    select id into tid from public.dining_tables where business_id = _business_id and token = _table_token and is_active;
    if tid is null then raise exception 'This table QR code is not active'; end if;
    if (select count(*) from public.customer_orders c where c.table_id = tid and c.created_at > now() - interval '2 minutes') >= 3 then
      raise exception 'Too many orders from this table — please wait a moment';
    end if;
  end if;
  if (select count(*) from public.customer_orders c where c.business_id = _business_id and c.source = 'online' and c.created_at > now() - interval '1 minute') >= 30 then
    raise exception 'The kitchen is very busy — please try again in a minute';
  end if;
  if _mode not in ('dine_in', 'takeaway', 'pickup', 'delivery') then raise exception 'Choose how you want your order'; end if;
  if _mode = 'dine_in' and tid is null then raise exception 'Scan the QR code on your table to order to the table'; end if;
  if _mode <> 'dine_in' and length(regexp_replace(coalesce(_phone, ''), '\D', '', 'g')) < 8 then raise exception 'Enter your phone number'; end if;
  if _mode = 'delivery' and length(trim(coalesce(_address, ''))) < 5 then raise exception 'Enter the delivery address'; end if;
  insert into public.customer_orders (business_id, table_id, mode, customer_name, customer_phone, address, note, items, source)
  values (_business_id, tid, _mode, left(trim(coalesce(_name, '')), 80), left(trim(coalesce(_phone, '')), 20),
          left(trim(coalesce(_address, '')), 300), left(trim(coalesce(_note, '')), 300), coalesce(_items, '[]'::jsonb), 'online')
  returning * into o;
  return query select o.id, o.order_no, o.subtotal;
end $$;
revoke execute on function public.place_customer_order(text, text, text, jsonb, text, text, text, text) from public;
grant execute on function public.place_customer_order(text, text, text, jsonb, text, text, text, text) to anon, authenticated;

create or replace function public.customer_order_status(_order_id uuid)
returns table (order_no integer, status text, subtotal numeric, table_label text, items jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.order_no, o.status, o.subtotal, o.table_label, o.items, o.created_at from public.customer_orders o where o.id = _order_id
$$;
revoke execute on function public.customer_order_status(uuid) from public;
grant execute on function public.customer_order_status(uuid) to anon, authenticated;

create table public.room_types (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 500),
  capacity integer not null default 2 check (capacity between 1 and 20),
  rooms_count integer not null default 1 check (rooms_count between 0 and 1000),
  base_rate numeric(10,2) not null default 0 check (base_rate >= 0),
  is_active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.room_types to authenticated;
grant all on public.room_types to service_role;
alter table public.room_types enable row level security;
create policy "Managers manage room types" on public.room_types for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.room_reservations (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  room_type_id uuid not null references public.room_types(id) on delete restrict,
  check_in date not null,
  check_out date not null,
  rooms integer not null default 1 check (rooms between 1 and 50),
  guests integer not null default 1 check (guests between 1 and 200),
  guest_name text not null check (length(trim(guest_name)) between 1 and 80),
  guest_phone text not null default '' check (length(guest_phone) <= 20),
  guest_email text not null default '' check (length(guest_email) <= 120),
  note text not null default '' check (length(note) <= 500),
  rate numeric(10,2) not null default 0 check (rate >= 0),
  total numeric(12,2) generated always as (rate * rooms * (check_out - check_in)) stored,
  status text not null default 'enquiry' check (status in ('enquiry', 'confirmed', 'checked_in', 'checked_out', 'cancelled')),
  source text not null default 'online' check (source in ('online', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in and check_out - check_in <= 60)
);
create index room_reservations_business_idx on public.room_reservations(business_id, check_in);
grant select, insert, update, delete on public.room_reservations to authenticated;
grant all on public.room_reservations to service_role;
alter table public.room_reservations enable row level security;
create policy "Managers manage reservations" on public.room_reservations for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create or replace function public.rooms_free(_room_type_id uuid, _from date, _to date, _ignore uuid default null)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(min(rt.rooms_count - coalesce((
    select sum(r.rooms) from public.room_reservations r
    where r.room_type_id = rt.id and r.status in ('confirmed', 'checked_in') and r.check_in <= d::date and r.check_out > d::date
      and (_ignore is null or r.id <> _ignore)), 0))::int, 0)
  from public.room_types rt, generate_series(_from, _to - 1, interval '1 day') d
  where rt.id = _room_type_id
$$;
revoke execute on function public.rooms_free(uuid, date, date, uuid) from public, anon;
grant execute on function public.rooms_free(uuid, date, date, uuid) to authenticated;

create or replace function public.room_reservations_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.room_types where id = new.room_type_id and business_id = new.business_id) then
    raise exception 'Unknown room type';
  end if;
  if new.status in ('confirmed', 'checked_in') and (tg_op = 'INSERT' or old.status not in ('confirmed', 'checked_in')
       or new.check_in <> old.check_in or new.check_out <> old.check_out or new.rooms <> old.rooms or new.room_type_id <> old.room_type_id) then
    perform pg_advisory_xact_lock(hashtext('rooms:' || new.room_type_id::text));
    if public.rooms_free(new.room_type_id, new.check_in, new.check_out, case when tg_op = 'UPDATE' then old.id end) < new.rooms then
      raise exception 'Not enough rooms free on every night of this stay';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.room_reservations_guard() from public, anon, authenticated;
create trigger room_reservations_guard before insert or update on public.room_reservations
  for each row execute function public.room_reservations_guard();

create or replace function public.public_room_availability(_business_id text, _from date, _to date)
returns table (room_type_id uuid, name text, description text, capacity integer, base_rate numeric, free integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if _to <= _from or _to - _from > 60 or _from < current_date - 1 then raise exception 'Choose valid dates (up to 60 nights)'; end if;
  return query
    select rt.id, rt.name, rt.description, rt.capacity, rt.base_rate, public.rooms_free(rt.id, _from, _to)
    from public.room_types rt join public.businesses b on b.id = rt.business_id
    where rt.business_id = _business_id and rt.is_active and rt.rooms_count > 0 and b.account_status not in ('suspended', 'archived') and b.deleted_at is null
    order by rt.position, rt.name;
end $$;
revoke execute on function public.public_room_availability(text, date, date) from public;
grant execute on function public.public_room_availability(text, date, date) to anon, authenticated;

create or replace function public.request_stay(_business_id text, _room_type_id uuid, _check_in date, _check_out date, _rooms int, _guests int,
  _name text, _phone text, _email text default '', _note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare rt public.room_types; rid uuid;
begin
  select r.* into rt from public.room_types r join public.businesses b on b.id = r.business_id
   where r.id = _room_type_id and r.business_id = _business_id and r.is_active and b.account_status not in ('suspended', 'archived') and b.deleted_at is null;
  if rt.id is null then raise exception 'Choose a room type'; end if;
  if _check_in < current_date then raise exception 'Check-in can''t be in the past'; end if;
  if _check_out <= _check_in or _check_out - _check_in > 60 then raise exception 'Choose valid dates (up to 60 nights)'; end if;
  if length(trim(coalesce(_name, ''))) < 2 then raise exception 'Enter your name'; end if;
  if length(regexp_replace(coalesce(_phone, ''), '\D', '', 'g')) < 8 then raise exception 'Enter your phone number'; end if;
  if coalesce(_guests, 0) > rt.capacity * coalesce(_rooms, 1) then raise exception 'Too many guests for the rooms chosen'; end if;
  if public.rooms_free(rt.id, _check_in, _check_out) < coalesce(_rooms, 1) then raise exception 'Not enough rooms free for these dates'; end if;
  if (select count(*) from public.room_reservations x where x.business_id = _business_id and x.source = 'online' and x.created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Too many requests — please try again in a minute';
  end if;
  insert into public.room_reservations (business_id, room_type_id, check_in, check_out, rooms, guests, guest_name, guest_phone, guest_email, note, rate, status, source)
  values (_business_id, rt.id, _check_in, _check_out, coalesce(_rooms, 1), coalesce(_guests, 1), left(trim(_name), 80), left(trim(_phone), 20),
          left(trim(coalesce(_email, '')), 120), left(trim(coalesce(_note, '')), 500), rt.base_rate, 'enquiry', 'online')
  returning id into rid;
  return rid;
end $$;
revoke execute on function public.request_stay(text, uuid, date, date, int, int, text, text, text, text) from public;
grant execute on function public.request_stay(text, uuid, date, date, int, int, text, text, text, text) to anon, authenticated;

create table public.studio_packages (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 600),
  price numeric(12,2) not null default 0 check (price >= 0),
  hours numeric(5,1) not null default 0 check (hours >= 0),
  deliverables text not null default '' check (length(deliverables) <= 600),
  is_active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.studio_packages to authenticated;
grant all on public.studio_packages to service_role;
alter table public.studio_packages enable row level security;
create policy "Managers manage packages" on public.studio_packages for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.studio_shoots (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  package_id uuid references public.studio_packages(id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 120),
  client_name text not null check (length(trim(client_name)) between 1 and 80),
  client_phone text not null default '' check (length(client_phone) <= 20),
  client_email text not null default '' check (length(client_email) <= 120),
  shoot_date date,
  shoot_time text not null default '' check (length(shoot_time) <= 40),
  location text not null default '' check (length(location) <= 200),
  status text not null default 'enquiry' check (status in ('enquiry', 'booked', 'shot', 'editing', 'delivered', 'cancelled')),
  amount_total numeric(12,2) not null default 0 check (amount_total >= 0),
  gallery_url text not null default '' check (gallery_url = '' or (gallery_url ~ '^https://' and length(gallery_url) <= 500)),
  gallery_token text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),
  gallery_shared boolean not null default false,
  notes text not null default '' check (length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_shoots_business_idx on public.studio_shoots(business_id, shoot_date);
grant select, insert, update, delete on public.studio_shoots to authenticated;
grant all on public.studio_shoots to service_role;
alter table public.studio_shoots enable row level security;
create policy "Managers manage shoots" on public.studio_shoots for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.studio_payments (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  shoot_id uuid not null references public.studio_shoots(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  method text not null default 'cash' check (method in ('cash', 'upi', 'card', 'bank', 'other')),
  note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.studio_payments to authenticated;
grant all on public.studio_payments to service_role;
alter table public.studio_payments enable row level security;
create policy "Managers manage studio payments" on public.studio_payments for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create or replace function public.studio_links_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'studio_shoots' then
    if new.package_id is not null and not exists (select 1 from public.studio_packages where id = new.package_id and business_id = new.business_id) then
      raise exception 'Unknown package';
    end if;
    if tg_op = 'UPDATE' then new.gallery_token := old.gallery_token; end if;
    new.updated_at := now();
  else
    if not exists (select 1 from public.studio_shoots where id = new.shoot_id and business_id = new.business_id) then
      raise exception 'Unknown shoot';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.studio_links_guard() from public, anon, authenticated;
create trigger studio_shoots_guard before insert or update on public.studio_shoots for each row execute function public.studio_links_guard();
create trigger studio_payments_guard before insert or update on public.studio_payments for each row execute function public.studio_links_guard();

create or replace function public.public_gallery(_token text)
returns table (title text, business_name text, status text, shoot_date date, gallery_url text)
language sql stable security definer set search_path = public as $$
  select s.title, b.name, s.status, s.shoot_date, s.gallery_url
  from public.studio_shoots s join public.businesses b on b.id = s.business_id
  where s.gallery_token = _token and s.gallery_shared and s.gallery_url <> '' and b.account_status not in ('suspended', 'archived') and b.deleted_at is null
$$;
revoke execute on function public.public_gallery(text) from public;
grant execute on function public.public_gallery(text) to anon, authenticated;

select public.apply_view_as_policies(t, true)
from unnest(array['catalog_items','dining_tables','customer_orders','room_types','room_reservations','studio_packages','studio_shoots','studio_payments']) t;
