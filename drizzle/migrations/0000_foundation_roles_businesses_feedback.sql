-- Roles
create type public.app_role as enum ('admin', 'user');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create policy "Users read own roles" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

-- Businesses
create type public.subscription_status as enum ('active', 'demo', 'expired', 'inactive');

create table public.businesses (
  id text primary key check (id ~ '^[0-9]{6}$'),
  name text not null default '',
  location text not null default '',
  business_type text not null default 'custom',
  custom_business_type_name text not null default '',
  google_place_id text not null default '',
  owner_name text not null default '',
  owner_gender text not null default '',
  is_gender_specific boolean not null default false,
  logo_url text not null default '' check (char_length(logo_url) <= 700000),
  phone text not null default '',
  phone2 text not null default '',
  phone3 text not null default '',
  facebook text not null default '',
  instagram text not null default '',
  youtube text not null default '',
  twitter text not null default '',
  whatsapp text not null default '',
  linkedin text not null default '',
  maps_direction_link text not null default '',
  qr_message text not null default 'Scan to leave a review!',
  setup_completed boolean not null default false,
  subscription_status public.subscription_status not null default 'demo',
  demo_end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.businesses to anon, authenticated;
grant insert, update, delete on public.businesses to authenticated;
grant all on public.businesses to service_role;
alter table public.businesses enable row level security;

create table public.business_owners (
  business_id text primary key references public.businesses(id) on delete cascade,
  email text not null check (char_length(email) <= 255),
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.business_owners to authenticated;
grant all on public.business_owners to service_role;
alter table public.business_owners enable row level security;

create or replace function public.can_manage_business(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(auth.uid(), 'admin') or exists (
    select 1 from public.business_owners o
    join auth.users u on u.id = auth.uid()
    where o.business_id = _business_id
      and lower(o.email) = lower(u.email)
      and u.email_confirmed_at is not null
  )
$$;

create policy "Anyone can view businesses" on public.businesses for select to anon, authenticated using (true);
create policy "Admins create businesses" on public.businesses for insert to authenticated with check (public.has_role(auth.uid(), 'admin'));
create policy "Managers update businesses" on public.businesses for update to authenticated using (public.can_manage_business(id)) with check (public.can_manage_business(id));
create policy "Admins delete businesses" on public.businesses for delete to authenticated using (public.has_role(auth.uid(), 'admin'));

create policy "Managers view owners" on public.business_owners for select to authenticated using (public.can_manage_business(business_id));
create policy "Admins manage owners" on public.business_owners for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create or replace function public.protect_business_admin_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') and coalesce(auth.role(), '') <> 'service_role' then
    new.subscription_status := old.subscription_status;
    new.demo_end_date := old.demo_end_date;
  end if;
  new.id := old.id;
  new.updated_at := now();
  return new;
end $$;
create trigger businesses_protect before update on public.businesses
  for each row execute function public.protect_business_admin_fields();

create table public.business_team (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  gender text not null default '',
  role text not null default '',
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.business_team (business_id);
grant select on public.business_team to anon, authenticated;
grant insert, update, delete on public.business_team to authenticated;
grant all on public.business_team to service_role;
alter table public.business_team enable row level security;
create policy "Anyone can view team" on public.business_team for select to anon, authenticated using (true);
create policy "Managers manage team" on public.business_team for all to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.business_services (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  emoji text not null default '⭐',
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '',
  service_type text not null default 'repeat' check (service_type in ('repeat', 'one-time')),
  service_category text not null default 'General' check (service_category in ('General', 'Veg', 'Non-Veg')),
  sub_services text[] not null default '{}',
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.business_services (business_id);
grant select on public.business_services to anon, authenticated;
grant insert, update, delete on public.business_services to authenticated;
grant all on public.business_services to service_role;
alter table public.business_services enable row level security;
create policy "Anyone can view services" on public.business_services for select to anon, authenticated using (true);
create policy "Managers manage services" on public.business_services for all to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('private', 'ai_review')),
  rating int not null check (rating between 1 and 5),
  comments text not null default '' check (char_length(comments) <= 3000),
  email text not null default '' check (char_length(email) <= 255),
  phone text not null default '' check (char_length(phone) <= 30),
  service text not null default '' check (char_length(service) <= 200),
  sub_service text not null default '' check (char_length(sub_service) <= 500),
  gender text not null default '' check (char_length(gender) <= 20),
  staff_name text not null default '' check (char_length(staff_name) <= 100),
  status text not null default 'new' check (status in ('new', 'reviewed')),
  created_at timestamptz not null default now()
);
create index on public.feedback (business_id, created_at desc);
grant insert on public.feedback to anon;
grant select, insert, update, delete on public.feedback to authenticated;
grant all on public.feedback to service_role;
alter table public.feedback enable row level security;
create policy "Customers submit feedback" on public.feedback for insert to anon, authenticated
  with check (status = 'new' and exists (select 1 from public.businesses b where b.id = business_id));
create policy "Managers view feedback" on public.feedback for select to authenticated using (public.can_manage_business(business_id));
create policy "Managers update feedback" on public.feedback for update to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create policy "Managers delete feedback" on public.feedback for delete to authenticated using (public.can_manage_business(business_id));

create or replace function public.generate_business_id()
returns text language plpgsql volatile security definer set search_path = public as $$
declare candidate text; tries int := 0;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only admins can create businesses';
  end if;
  loop
    candidate := lpad((1 + floor(random() * 999999))::int::text, 6, '0');
    exit when not exists (select 1 from public.businesses where id = candidate);
    tries := tries + 1;
    if tries > 100 then raise exception 'Could not generate a unique business ID'; end if;
  end loop;
  return candidate;
end $$;
revoke execute on function public.generate_business_id() from anon, public;
grant execute on function public.generate_business_id() to authenticated;

insert into public.businesses (id, name, location, business_type, owner_name, owner_gender, is_gender_specific, phone, instagram, qr_message, setup_completed, subscription_status, demo_end_date)
values ('123456', 'Annapurna Family Restaurant', 'Wanaparthy', 'food_beverage', 'Ravi Kumar', 'Male', false, '+91 90000 00000', '', 'Scan to leave a review!', true, 'active', null);

insert into public.business_team (business_id, name, gender, role, position) values
  ('123456', 'Lakshmi', 'Female', 'Manager', 0),
  ('123456', 'Suresh', 'Male', 'Chef', 1),
  ('123456', 'Anil', 'Male', 'Waiter', 2);

insert into public.business_services (business_id, emoji, name, description, service_type, service_category, sub_services, position) values
  ('123456', '🍛', 'Chicken Biryani', 'Dum-cooked hyderabadi chicken biryani', 'repeat', 'Non-Veg', '{"Raita","Mirchi ka Salan"}', 0),
  ('123456', '🍲', 'Mutton Curry', 'Slow-cooked spicy mutton curry', 'repeat', 'Non-Veg', '{"Butter Naan","Jeera Rice"}', 1),
  ('123456', '🥘', 'Veg Thali', 'Full South Indian veg meals', 'repeat', 'Veg', '{"Sambar","Rasam","Curd Rice"}', 2),
  ('123456', '🧆', 'Paneer Tikka', 'Tandoor-grilled paneer starter', 'repeat', 'Veg', '{"Mint Chutney"}', 3),
  ('123456', '🎂', 'Birthday Party Booking', 'Private hall for family celebrations', 'one-time', 'General', '{"Decoration","Custom Cake"}', 4),
  ('123456', '☕', 'Filter Coffee', 'Fresh South Indian filter coffee', 'repeat', 'General', '{}', 5);

create or replace function public.grant_main_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(new.email) = 'gujarathivenkatesh5@gmail.com' and new.email_confirmed_at is not null then
    insert into public.user_roles (user_id, role) values (new.id, 'admin')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end $$;

create trigger on_auth_user_main_admin
  after insert or update of email_confirmed_at, email on auth.users
  for each row execute function public.grant_main_admin();

insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users
where lower(email) = 'gujarathivenkatesh5@gmail.com' and email_confirmed_at is not null
on conflict (user_id, role) do nothing;

revoke execute on function public.grant_main_admin() from public, anon, authenticated;
revoke execute on function public.protect_business_admin_fields() from public, anon, authenticated;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
revoke execute on function public.can_manage_business(text) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated;
grant execute on function public.can_manage_business(text) to authenticated;