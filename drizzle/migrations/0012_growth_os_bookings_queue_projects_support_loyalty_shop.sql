
-- Flood protection for public actions (unreadable from the app)
create table public.public_actions (
  id bigint generated always as identity primary key,
  business_id text not null,
  kind text not null,
  key_hash text not null,
  created_at timestamptz not null default now()
);
create index public_actions_lookup on public.public_actions(business_id, kind, key_hash, created_at);
grant all on public.public_actions to service_role;
alter table public.public_actions enable row level security;

create or replace function public.public_flood_ok(_business_id text, _kind text, _key text, _max int, _window interval)
returns boolean language plpgsql security definer set search_path = public as $$
declare h text := md5(coalesce(_key, ''));
begin
  delete from public.public_actions where created_at < now() - interval '2 days';
  if (select count(*) from public.public_actions where business_id = _business_id and kind = _kind and key_hash = h and created_at > now() - _window) >= _max then
    return false;
  end if;
  insert into public.public_actions (business_id, kind, key_hash) values (_business_id, _kind, h);
  return true;
end $$;
revoke execute on function public.public_flood_ok(text, text, text, int, interval) from public, anon, authenticated;

create or replace function public.business_open_for_public(_business_id text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.businesses where id = _business_id and account_status not in ('suspended','archived','inactive'))
$$;
revoke execute on function public.business_open_for_public(text) from public, anon, authenticated;

-- ===== Bookings =====
create table public.booking_settings (
  business_id text primary key references public.businesses(id) on delete cascade,
  enabled boolean not null default false,
  slot_minutes int not null default 30 check (slot_minutes between 5 and 480),
  days_ahead int not null default 30 check (days_ahead between 1 and 365),
  open_hours jsonb not null default '{"1":["09:00","18:00"],"2":["09:00","18:00"],"3":["09:00","18:00"],"4":["09:00","18:00"],"5":["09:00","18:00"],"6":["09:00","14:00"]}'::jsonb,
  require_confirmation boolean not null default true,
  services jsonb not null default '[]'::jsonb check (jsonb_typeof(services) = 'array'),
  note text not null default '' check (char_length(note) <= 1000),
  deposit_note text not null default '' check (char_length(deposit_note) <= 300),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.booking_settings to authenticated;
grant all on public.booking_settings to service_role;
alter table public.booking_settings enable row level security;
create policy "booking_settings read" on public.booking_settings for select to authenticated using (public.has_any_business_permission(business_id, array['bookings.view','bookings.manage']));
create policy "booking_settings write" on public.booking_settings for all to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create trigger booking_settings_touch before update on public.booking_settings for each row execute function public.touch_updated_at();

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null default 'staff' check (kind in ('staff','room','equipment','table','vehicle')),
  staff_id uuid references public.staff_members(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  color text not null default '' check (char_length(color) <= 20),
  bookable_online boolean not null default true,
  active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('resources', 'bookings.view', 'bookings.manage');

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  number text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  customer_phone text not null default '' check (char_length(customer_phone) <= 30),
  customer_email text not null default '' check (char_length(customer_email) <= 200),
  service_name text not null default '' check (char_length(service_name) <= 160),
  resource_id uuid references public.resources(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('requested','confirmed','checked_in','completed','cancelled','no_show','waitlist')),
  deposit_amount numeric not null default 0 check (deposit_amount >= 0),
  deposit_paid boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 1000),
  source text not null default 'manual' check (source in ('manual','online','walk_in','phone')),
  custom jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '24 hours')
);
select public.setup_module_table('appointments', 'bookings.view', 'bookings.manage', 'appointment', 'APT');
create index appointments_time_idx on public.appointments(business_id, starts_at);
create policy "appointments own calendar" on public.appointments for select to authenticated
  using (exists (select 1 from public.resources r where r.id = resource_id and r.staff_id is not null and r.staff_id = public.my_staff_id(business_id)));

create or replace function public.appointments_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.resource_id is not null and new.status in ('requested','confirmed','checked_in') and exists (
    select 1 from public.appointments a where a.resource_id = new.resource_id and a.id <> new.id
      and a.status in ('requested','confirmed','checked_in') and tstzrange(a.starts_at, a.ends_at) && tstzrange(new.starts_at, new.ends_at)) then
    raise exception 'This calendar is already booked at that time';
  end if;
  return new;
end $$;
create trigger appointments_check before insert or update on public.appointments for each row execute function public.appointments_check();

create or replace function public.notify_on_appointment() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if new.source = 'online' then
    perform public.notify_users(new.business_id, array['bookings.manage'], 'booking', 'New online booking: ' || new.customer_name, new.service_name || ' · ' || to_char(new.starts_at at time zone 'UTC', 'DD Mon HH24:MI') || ' UTC', '/manage/' || new.business_id || '?tab=appointments');
  end if;
  select r.staff_id into u from public.resources r where r.id = new.resource_id;
  if u is not null then
    select user_id into u from public.staff_members where id = u;
    if u is not null then perform public.notify_users(new.business_id, null, 'booking', 'Appointment: ' || new.customer_name, new.service_name, '/work', u); end if;
  end if;
  return new;
end $$;
create trigger appointments_notify after insert on public.appointments for each row execute function public.notify_on_appointment();

create or replace function public.booking_page(_business_id text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when s.enabled and public.business_open_for_public(_business_id) then jsonb_build_object(
    'name', b.name, 'timezone', b.timezone, 'slot_minutes', s.slot_minutes, 'days_ahead', s.days_ahead, 'open_hours', s.open_hours,
    'services', s.services, 'note', s.note, 'deposit_note', s.deposit_note, 'require_confirmation', s.require_confirmation,
    'resources', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'kind', r.kind) order by r.name) from public.resources r
       where r.business_id = _business_id and r.active and r.bookable_online), '[]'::jsonb))
  else null end
  from public.businesses b join public.booking_settings s on s.business_id = b.id where b.id = _business_id
$$;
grant execute on function public.booking_page(text) to anon, authenticated;

create or replace function public.booking_busy(_business_id text, _from timestamptz, _to timestamptz)
returns table(resource_id uuid, starts_at timestamptz, ends_at timestamptz) language sql stable security definer set search_path = public as $$
  select a.resource_id, a.starts_at, a.ends_at from public.appointments a
  join public.booking_settings s on s.business_id = a.business_id and s.enabled
  where a.business_id = _business_id and a.status in ('requested','confirmed','checked_in')
    and a.starts_at < _to and a.ends_at > _from and _to - _from <= interval '8 days'
$$;
grant execute on function public.booking_busy(text, timestamptz, timestamptz) to anon, authenticated;

create or replace function public.book_appointment(_business_id text, _resource uuid, _starts timestamptz, _service text, _name text, _phone text, _email text, _notes text)
returns text language plpgsql security definer set search_path = public as $$
declare s public.booking_settings; tz text; mins int := 0; local_ts timestamp; dow text; hrs jsonb; svc jsonb; num text; e timestamptz;
begin
  select * into s from public.booking_settings where business_id = _business_id;
  if not found or not s.enabled or not public.business_open_for_public(_business_id) then raise exception 'Online booking is not available'; end if;
  if coalesce(btrim(_name), '') = '' or char_length(_name) > 120 then raise exception 'Please enter your name'; end if;
  if regexp_replace(coalesce(_phone, ''), '\D', '', 'g') !~ '^\d{8,15}$' then raise exception 'Please enter a valid phone number'; end if;
  if not public.public_flood_ok(_business_id, 'booking', regexp_replace(_phone, '\D', '', 'g'), 3, interval '1 hour') then raise exception 'Too many bookings from this number. Please call the business.'; end if;
  if _starts < now() + interval '15 minutes' or _starts > now() + make_interval(days => s.days_ahead) then raise exception 'Please pick a time within the booking window'; end if;
  select timezone into tz from public.businesses where id = _business_id;
  for svc in select * from jsonb_array_elements(s.services) loop
    if svc->>'name' = _service and (svc->>'minutes') ~ '^\d{1,3}$' then mins := (svc->>'minutes')::int; end if;
  end loop;
  if mins = 0 then mins := s.slot_minutes; end if;
  e := _starts + make_interval(mins => mins);
  local_ts := _starts at time zone coalesce(tz, 'Asia/Kolkata');
  dow := extract(dow from local_ts)::text;
  hrs := s.open_hours -> dow;
  if hrs is null or jsonb_typeof(hrs) <> 'array' or to_char(local_ts, 'HH24:MI') < (hrs->>0) or to_char(e at time zone coalesce(tz, 'Asia/Kolkata'), 'HH24:MI') > (hrs->>1)
     or (e at time zone coalesce(tz, 'Asia/Kolkata'))::date <> local_ts::date then
    raise exception 'The business is closed at that time';
  end if;
  if _resource is not null and not exists (select 1 from public.resources where id = _resource and business_id = _business_id and active and bookable_online) then raise exception 'Unknown calendar'; end if;
  insert into public.appointments (business_id, customer_name, customer_phone, customer_email, service_name, resource_id, starts_at, ends_at, status, notes, source, created_by)
  values (_business_id, left(btrim(_name), 120), left(_phone, 30), left(coalesce(_email, ''), 200), left(coalesce(_service, ''), 160), _resource, _starts, e,
    case when s.require_confirmation then 'requested' else 'confirmed' end, left(coalesce(_notes, ''), 1000), 'online', null)
  returning number into num;
  return num;
end $$;
grant execute on function public.book_appointment(text, uuid, timestamptz, text, text, text, text, text) to anon, authenticated;

-- ===== Queue =====
create table public.queue_counters (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  prefix text not null default 'A' check (prefix ~ '^[A-Z]{1,3}$'),
  branch_id uuid references public.branches(id) on delete set null,
  active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('queue_counters', 'bookings.view', 'queue.manage');

create table public.queue_tokens (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  counter_id uuid not null references public.queue_counters(id) on delete cascade,
  token_date date not null,
  token_no int not null,
  display text not null,
  name text not null default '' check (char_length(name) <= 80),
  phone text not null default '' check (char_length(phone) <= 30),
  status text not null default 'waiting' check (status in ('waiting','called','done','skipped')),
  called_at timestamptz, done_at timestamptz, served_by uuid,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (counter_id, token_date, token_no)
);
select public.setup_module_table('queue_tokens', 'bookings.view', 'queue.manage');

create or replace function public.take_queue_token(_business_id text, _counter uuid, _name text default '', _phone text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.queue_counters; d date; n int; disp text; ahead int; key text;
begin
  select * into c from public.queue_counters where id = _counter and business_id = _business_id and active;
  if not found or not public.business_open_for_public(_business_id) then raise exception 'This queue is not open'; end if;
  key := coalesce(nullif(regexp_replace(coalesce(_phone, ''), '\D', '', 'g'), ''), 'anon');
  if not public.public_flood_ok(_business_id, 'queue', key, case when key = 'anon' then 200 else 3 end, interval '1 hour') then raise exception 'Too many tokens. Please ask at the counter.'; end if;
  d := (now() at time zone coalesce((select timezone from public.businesses where id = _business_id), 'Asia/Kolkata'))::date;
  perform pg_advisory_xact_lock(hashtext(_counter::text || d::text));
  select coalesce(max(token_no), 0) + 1 into n from public.queue_tokens where counter_id = _counter and token_date = d;
  disp := c.prefix || lpad(n::text, 3, '0');
  insert into public.queue_tokens (business_id, counter_id, token_date, token_no, display, name, phone, created_by)
  values (_business_id, _counter, d, n, disp, left(coalesce(_name, ''), 80), left(coalesce(_phone, ''), 30), null);
  select count(*) into ahead from public.queue_tokens where counter_id = _counter and token_date = d and status = 'waiting' and token_no < n;
  return jsonb_build_object('token', disp, 'ahead', ahead, 'counter', c.name);
end $$;
grant execute on function public.take_queue_token(text, uuid, text, text) to anon, authenticated;

create or replace function public.call_next_token(_counter uuid) returns text language plpgsql security definer set search_path = public as $$
declare c public.queue_counters; d date; t public.queue_tokens;
begin
  select * into c from public.queue_counters where id = _counter;
  if not found or not public.has_business_permission(c.business_id, 'queue.manage') then raise exception 'You cannot run this counter'; end if;
  d := (now() at time zone coalesce((select timezone from public.businesses where id = c.business_id), 'Asia/Kolkata'))::date;
  update public.queue_tokens set status = 'done', done_at = now() where counter_id = _counter and token_date = d and status = 'called';
  select * into t from public.queue_tokens where counter_id = _counter and token_date = d and status = 'waiting' order by token_no limit 1 for update skip locked;
  if not found then return null; end if;
  update public.queue_tokens set status = 'called', called_at = now(), served_by = auth.uid() where id = t.id;
  return t.display;
end $$;
grant execute on function public.call_next_token(uuid) to authenticated;

create or replace function public.queue_board(_business_id text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.business_open_for_public(_business_id) then coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name,
    'now', (select t.display from public.queue_tokens t where t.counter_id = c.id and t.token_date = (now() at time zone b.timezone)::date and t.status = 'called' order by t.called_at desc limit 1),
    'waiting', (select count(*) from public.queue_tokens t where t.counter_id = c.id and t.token_date = (now() at time zone b.timezone)::date and t.status = 'waiting')
  ) order by c.name), '[]'::jsonb) else null end
  from public.businesses b left join public.queue_counters c on c.business_id = b.id and c.active
  where b.id = _business_id group by b.id
$$;
grant execute on function public.queue_board(text) to anon, authenticated;

-- ===== Projects =====
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  number text not null default '',
  name text not null check (char_length(name) between 1 and 160),
  customer_id uuid references public.customers(id) on delete set null,
  manager_staff_id uuid references public.staff_members(id) on delete set null,
  status text not null default 'planning' check (status in ('planning','active','on_hold','completed','cancelled')),
  start_date date, due_date date,
  budget numeric not null default 0 check (budget >= 0),
  hourly_rate numeric not null default 0 check (hourly_rate >= 0),
  description text not null default '' check (char_length(description) <= 4000),
  custom jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('projects', 'projects.view', 'projects.manage', 'project', 'PRJ');

create table public.project_items (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  kind text not null default 'task' check (kind in ('milestone','task')),
  depends_on uuid references public.project_items(id) on delete set null,
  assignee_staff_id uuid references public.staff_members(id) on delete set null,
  start_date date, due_date date,
  status text not null default 'todo' check (status in ('todo','in_progress','done','blocked')),
  progress int not null default 0 check (progress between 0 and 100),
  position int not null default 0,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('project_items', 'projects.view', 'projects.manage');
create policy "project_items assignee read" on public.project_items for select to authenticated using (assignee_staff_id = public.my_staff_id(business_id));
create policy "project_items assignee update" on public.project_items for update to authenticated
  using (assignee_staff_id = public.my_staff_id(business_id)) with check (assignee_staff_id = public.my_staff_id(business_id));

create or replace function public.project_items_check() returns trigger language plpgsql security definer set search_path = public as $$
declare dep text;
begin
  if new.depends_on = new.id then raise exception 'An item cannot depend on itself'; end if;
  if new.status in ('in_progress','done') and new.depends_on is not null then
    select status into dep from public.project_items where id = new.depends_on;
    if dep is distinct from 'done' then raise exception 'Finish the item this depends on first'; end if;
  end if;
  if new.status = 'done' then new.progress := 100; end if;
  if tg_op = 'UPDATE' and not public.has_business_permission(new.business_id, 'projects.manage')
     and (new.title, new.depends_on, new.assignee_staff_id, new.due_date, new.project_id) is distinct from (old.title, old.depends_on, old.assignee_staff_id, old.due_date, old.project_id) then
    raise exception 'You can only update status and progress';
  end if;
  return new;
end $$;
create trigger project_items_check before insert or update on public.project_items for each row execute function public.project_items_check();

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  item_id uuid references public.project_items(id) on delete set null,
  staff_id uuid references public.staff_members(id) on delete set null,
  work_date date not null default current_date,
  hours numeric not null check (hours > 0 and hours <= 24),
  billable boolean not null default true,
  note text not null default '' check (char_length(note) <= 500),
  invoice_id uuid references public.invoices(id) on delete set null,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('time_entries', 'projects.view', 'projects.manage');
create policy "time own read" on public.time_entries for select to authenticated using (staff_id = public.my_staff_id(business_id));
create policy "time own add" on public.time_entries for insert to authenticated with check (staff_id = public.my_staff_id(business_id) and invoice_id is null);
create policy "time own edit" on public.time_entries for update to authenticated using (staff_id = public.my_staff_id(business_id) and invoice_id is null) with check (staff_id = public.my_staff_id(business_id) and invoice_id is null);
create policy "time own remove" on public.time_entries for delete to authenticated using (staff_id = public.my_staff_id(business_id) and invoice_id is null);

create or replace function public.invoice_project_time(_project uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare p public.projects; items jsonb; inv uuid; cname text;
begin
  select * into p from public.projects where id = _project;
  if not found or not public.has_business_permission(p.business_id, 'projects.manage') or not public.has_business_permission(p.business_id, 'finance.manage') then
    raise exception 'You need project and finance rights to bill time';
  end if;
  if p.hourly_rate <= 0 then raise exception 'Set an hourly rate on the project first'; end if;
  select jsonb_agg(jsonb_build_object('name', p.name || ' — ' || coalesce(s.full_name, 'Team') || ' (hours)', 'qty', x.h, 'price', p.hourly_rate, 'tax', 18))
    into items
  from (select staff_id, sum(hours) h from public.time_entries where project_id = _project and billable and invoice_id is null group by staff_id) x
  left join public.staff_members s on s.id = x.staff_id;
  if items is null then raise exception 'No unbilled billable hours'; end if;
  select name into cname from public.customers where id = p.customer_id;
  insert into public.invoices (business_id, customer_id, customer_name, items, project_id, notes)
  values (p.business_id, p.customer_id, coalesce(cname, ''), items, p.id, 'Time billed for project ' || p.number)
  returning id into inv;
  update public.time_entries set invoice_id = inv where project_id = _project and billable and invoice_id is null;
  return inv;
end $$;
grant execute on function public.invoice_project_time(uuid) to authenticated;

-- ===== Support =====
create table public.support_settings (
  business_id text primary key references public.businesses(id) on delete cascade,
  portal_enabled boolean not null default true,
  sla_urgent_hours int not null default 4 check (sla_urgent_hours between 1 and 720),
  sla_high_hours int not null default 8 check (sla_high_hours between 1 and 720),
  sla_normal_hours int not null default 24 check (sla_normal_hours between 1 and 720),
  sla_low_hours int not null default 72 check (sla_low_hours between 1 and 720),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.support_settings to authenticated;
grant all on public.support_settings to service_role;
alter table public.support_settings enable row level security;
create policy "support_settings read" on public.support_settings for select to authenticated using (public.has_any_business_permission(business_id, array['support.view','support.manage']));
create policy "support_settings write" on public.support_settings for all to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  number text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  email text not null default '' check (char_length(email) <= 200),
  phone text not null default '' check (char_length(phone) <= 30),
  subject text not null check (char_length(subject) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','pending','resolved','closed')),
  channel text not null default 'manual' check (channel in ('manual','phone','email','walk_in','whatsapp','portal','web')),
  assignee_staff_id uuid references public.staff_members(id) on delete set null,
  due_at timestamptz,
  first_response_at timestamptz, resolved_at timestamptz,
  csat int check (csat between 1 and 5),
  csat_comment text not null default '' check (char_length(csat_comment) <= 1000),
  portal_token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  custom jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('support_tickets', 'support.view', 'support.manage', 'ticket', 'TKT');
create policy "tickets assignee read" on public.support_tickets for select to authenticated using (assignee_staff_id = public.my_staff_id(business_id));
create policy "tickets assignee edit" on public.support_tickets for update to authenticated using (assignee_staff_id = public.my_staff_id(business_id)) with check (assignee_staff_id = public.my_staff_id(business_id));

create or replace function public.support_tickets_sla() returns trigger language plpgsql security definer set search_path = public as $$
declare s public.support_settings; h int;
begin
  select * into s from public.support_settings where business_id = new.business_id;
  if tg_op = 'INSERT' or new.priority is distinct from old.priority then
    h := case new.priority when 'urgent' then coalesce(s.sla_urgent_hours, 4) when 'high' then coalesce(s.sla_high_hours, 8)
      when 'low' then coalesce(s.sla_low_hours, 72) else coalesce(s.sla_normal_hours, 24) end;
    new.due_at := coalesce(case when tg_op = 'INSERT' then now() else old.created_at end, now()) + make_interval(hours => h);
  end if;
  if new.status in ('resolved','closed') and (tg_op = 'INSERT' or old.status not in ('resolved','closed')) then new.resolved_at := now(); end if;
  if new.status in ('open','pending') then new.resolved_at := null; end if;
  return new;
end $$;
create trigger support_tickets_sla before insert or update on public.support_tickets for each row execute function public.support_tickets_sla();

create or replace function public.notify_on_ticket() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(new.business_id, array['support.manage'], 'ticket', 'New ticket ' || new.number || ': ' || new.subject, new.priority, '/manage/' || new.business_id || '?tab=tickets');
  end if;
  if new.assignee_staff_id is not null and (tg_op = 'INSERT' or new.assignee_staff_id is distinct from old.assignee_staff_id) then
    select user_id into u from public.staff_members where id = new.assignee_staff_id;
    if u is not null then perform public.notify_users(new.business_id, null, 'ticket', 'Ticket assigned to you: ' || new.subject, new.number, '/work', u); end if;
  end if;
  return new;
end $$;
create trigger support_tickets_notify after insert or update of assignee_staff_id on public.support_tickets for each row execute function public.notify_on_ticket();

create table public.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_kind text not null default 'staff' check (author_kind in ('staff','customer')),
  author_name text not null default '' check (char_length(author_name) <= 120),
  body text not null check (char_length(body) between 1 and 5000),
  internal boolean not null default false,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('ticket_messages', null, 'support.manage', null, null, false);
create policy "ticket_messages read" on public.ticket_messages for select to authenticated using (
  public.has_any_business_permission(business_id, array['support.view','support.manage'])
  or exists (select 1 from public.support_tickets t where t.id = ticket_id and t.assignee_staff_id = public.my_staff_id(t.business_id)));
create policy "ticket_messages add" on public.ticket_messages for insert to authenticated with check (author_kind = 'staff' and (
  public.has_business_permission(business_id, 'support.manage')
  or exists (select 1 from public.support_tickets t where t.id = ticket_id and t.assignee_staff_id = public.my_staff_id(t.business_id))));
create policy "ticket_messages remove" on public.ticket_messages for delete to authenticated using (public.has_business_permission(business_id, 'support.manage'));

create or replace function public.ticket_messages_after() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.author_kind = 'staff' and not new.internal then
    update public.support_tickets set first_response_at = coalesce(first_response_at, now()), status = case when status = 'open' then 'pending' else status end where id = new.ticket_id;
  elsif new.author_kind = 'customer' then
    update public.support_tickets set status = 'open' where id = new.ticket_id and status in ('pending','resolved');
  end if;
  return new;
end $$;
create trigger ticket_messages_after after insert on public.ticket_messages for each row execute function public.ticket_messages_after();

create table public.kb_articles (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  category text not null default '' check (char_length(category) <= 80),
  body text not null default '' check (char_length(body) <= 20000),
  published boolean not null default false,
  position int not null default 0,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('kb_articles', 'support.view', 'support.manage');

create or replace function public.create_support_ticket(_business_id text, _name text, _email text, _phone text, _subject text, _description text)
returns text language plpgsql security definer set search_path = public as $$
declare tok text; s public.support_settings;
begin
  select * into s from public.support_settings where business_id = _business_id;
  if (s.business_id is not null and not s.portal_enabled) or not public.business_open_for_public(_business_id) then raise exception 'Support requests are not open'; end if;
  if coalesce(btrim(_name), '') = '' or coalesce(btrim(_subject), '') = '' then raise exception 'Please fill in your name and subject'; end if;
  if coalesce(_email, '') = '' and coalesce(_phone, '') = '' then raise exception 'Add an email or phone so the business can reply'; end if;
  if not public.public_flood_ok(_business_id, 'ticket', coalesce(nullif(lower(_email), ''), regexp_replace(_phone, '\D', '', 'g')), 5, interval '1 hour') then raise exception 'Too many requests. Please try later.'; end if;
  insert into public.support_tickets (business_id, name, email, phone, subject, description, channel, created_by)
  values (_business_id, left(btrim(_name), 120), left(coalesce(_email, ''), 200), left(coalesce(_phone, ''), 30), left(btrim(_subject), 200), left(coalesce(_description, ''), 5000), 'portal', null)
  returning portal_token into tok;
  return tok;
end $$;
grant execute on function public.create_support_ticket(text, text, text, text, text, text) to anon, authenticated;

create or replace function public.ticket_portal(_token text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('business', b.name, 'number', t.number, 'subject', t.subject, 'description', t.description, 'status', t.status,
    'priority', t.priority, 'created_at', t.created_at, 'csat', t.csat,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('author', m.author_kind, 'name', case when m.author_kind = 'staff' then b.name else m.author_name end, 'body', m.body, 'at', m.created_at) order by m.created_at)
      from public.ticket_messages m where m.ticket_id = t.id and not m.internal), '[]'::jsonb))
  from public.support_tickets t join public.businesses b on b.id = t.business_id where t.portal_token = _token and length(_token) >= 20
$$;
grant execute on function public.ticket_portal(text) to anon, authenticated;

create or replace function public.ticket_portal_reply(_token text, _body text) returns void language plpgsql security definer set search_path = public as $$
declare t public.support_tickets;
begin
  select * into t from public.support_tickets where portal_token = _token and length(_token) >= 20;
  if not found then raise exception 'Ticket not found'; end if;
  if t.status = 'closed' then raise exception 'This ticket is closed'; end if;
  if coalesce(btrim(_body), '') = '' then raise exception 'Write a message'; end if;
  if not public.public_flood_ok(t.business_id, 'ticket_reply', _token, 20, interval '1 hour') then raise exception 'Too many messages. Please wait.'; end if;
  insert into public.ticket_messages (business_id, ticket_id, author_kind, author_name, body, created_by) values (t.business_id, t.id, 'customer', t.name, left(_body, 5000), null);
end $$;
grant execute on function public.ticket_portal_reply(text, text) to anon, authenticated;

create or replace function public.ticket_portal_rate(_token text, _csat int, _comment text) returns void language plpgsql security definer set search_path = public as $$
begin
  if _csat not between 1 and 5 then raise exception 'Rating must be 1 to 5'; end if;
  update public.support_tickets set csat = _csat, csat_comment = left(coalesce(_comment, ''), 1000)
  where portal_token = _token and length(_token) >= 20 and status in ('resolved','closed');
  if not found then raise exception 'You can rate once the ticket is resolved'; end if;
end $$;
grant execute on function public.ticket_portal_rate(text, int, text) to anon, authenticated;

create or replace function public.public_kb(_business_id text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.business_open_for_public(_business_id) then jsonb_build_object('business', (select name from public.businesses where id = _business_id),
    'articles', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'category', a.category, 'body', a.body) order by a.position, a.title)
      from public.kb_articles a where a.business_id = _business_id and a.published), '[]'::jsonb)) else null end
$$;
grant execute on function public.public_kb(text) to anon, authenticated;

-- ===== Loyalty =====
create table public.loyalty_settings (
  business_id text primary key references public.businesses(id) on delete cascade,
  enabled boolean not null default false,
  points_per_100 numeric not null default 1 check (points_per_100 >= 0 and points_per_100 <= 100),
  point_value numeric not null default 1 check (point_value >= 0),
  referral_points int not null default 100 check (referral_points between 0 and 100000),
  tiers jsonb not null default '[{"name":"Silver","min":0},{"name":"Gold","min":500},{"name":"Platinum","min":2000}]'::jsonb,
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.loyalty_settings to authenticated;
grant all on public.loyalty_settings to service_role;
alter table public.loyalty_settings enable row level security;
create policy "loyalty_settings read" on public.loyalty_settings for select to authenticated using (public.has_any_business_permission(business_id, array['loyalty.manage','crm.view','crm.manage']));
create policy "loyalty_settings write" on public.loyalty_settings for all to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  points int not null check (points <> 0 and abs(points) <= 10000000),
  reason text not null default 'adjust' check (reason in ('earn','redeem','adjust','referral','expire','signup')),
  reference text not null default '' check (char_length(reference) <= 120),
  note text not null default '' check (char_length(note) <= 300),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index loyalty_ledger_business_idx on public.loyalty_ledger(business_id);
create index loyalty_ledger_customer_idx on public.loyalty_ledger(customer_id);
grant select, insert on public.loyalty_ledger to authenticated;
grant all on public.loyalty_ledger to service_role;
alter table public.loyalty_ledger enable row level security;
create policy "loyalty read" on public.loyalty_ledger for select to authenticated using (public.has_any_business_permission(business_id, array['loyalty.manage','crm.view','crm.manage']));
create policy "loyalty add" on public.loyalty_ledger for insert to authenticated with check (public.has_business_permission(business_id, 'loyalty.manage'));
create trigger loyalty_ledger_audit after insert on public.loyalty_ledger for each row execute function public.log_module_change();

create or replace function public.loyalty_ledger_check() returns trigger language plpgsql security definer set search_path = public as $$
declare bal int;
begin
  if not exists (select 1 from public.customers where id = new.customer_id and business_id = new.business_id) then raise exception 'Customer belongs to another business'; end if;
  perform pg_advisory_xact_lock(hashtext(new.customer_id::text));
  select coalesce(sum(points), 0) into bal from public.loyalty_ledger where customer_id = new.customer_id;
  if bal + new.points < 0 then raise exception 'Not enough points (balance %)', bal; end if;
  return new;
end $$;
create trigger loyalty_ledger_check before insert on public.loyalty_ledger for each row execute function public.loyalty_ledger_check();

create view public.customer_points with (security_invoker = true) as
  select business_id, customer_id, sum(points)::int as balance, sum(greatest(points, 0))::int as lifetime from public.loyalty_ledger group by business_id, customer_id;
grant select on public.customer_points to authenticated;

create or replace function public.invoices_loyalty() returns trigger language plpgsql security definer set search_path = public as $$
declare s public.loyalty_settings; pts int;
begin
  if new.status = 'paid' and old.status <> 'paid' and new.kind = 'invoice' and new.customer_id is not null then
    select * into s from public.loyalty_settings where business_id = new.business_id and enabled;
    if found then
      pts := floor(new.total / 100 * s.points_per_100);
      if pts > 0 and not exists (select 1 from public.loyalty_ledger where customer_id = new.customer_id and reference = new.number and reason = 'earn') then
        insert into public.loyalty_ledger (business_id, customer_id, points, reason, reference, created_by) values (new.business_id, new.customer_id, pts, 'earn', new.number, null);
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger invoices_loyalty after update of status on public.invoices for each row execute function public.invoices_loyalty();

create table public.vouchers (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9-]{3,30}$'),
  description text not null default '' check (char_length(description) <= 300),
  discount_type text not null default 'percent' check (discount_type in ('percent','amount')),
  value numeric not null check (value > 0),
  min_order numeric not null default 0 check (min_order >= 0),
  valid_from date, valid_until date,
  max_uses int check (max_uses is null or max_uses > 0),
  used_count int not null default 0 check (used_count >= 0),
  active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, code),
  check (discount_type <> 'percent' or value <= 100)
);
select public.setup_module_table('vouchers', null, 'loyalty.manage');
create policy "vouchers shop read" on public.vouchers for select to authenticated using (public.has_business_permission(business_id, 'shop.manage'));

create or replace function public.voucher_discount(_business_id text, _code text, _order numeric) returns numeric language plpgsql stable security definer set search_path = public as $$
declare v public.vouchers;
begin
  select * into v from public.vouchers where business_id = _business_id and code = upper(btrim(_code)) and active;
  if not found then raise exception 'Voucher not found'; end if;
  if v.valid_from is not null and current_date < v.valid_from then raise exception 'Voucher is not active yet'; end if;
  if v.valid_until is not null and current_date > v.valid_until then raise exception 'Voucher has expired'; end if;
  if v.max_uses is not null and v.used_count >= v.max_uses then raise exception 'Voucher has been used up'; end if;
  if _order < v.min_order then raise exception 'Minimum order for this voucher is %', v.min_order; end if;
  return least(_order, round(case when v.discount_type = 'percent' then _order * v.value / 100 else v.value end, 2));
end $$;
revoke execute on function public.voucher_discount(text, text, numeric) from public, anon;
grant execute on function public.voucher_discount(text, text, numeric) to authenticated;

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  referrer_customer_id uuid not null references public.customers(id) on delete cascade,
  referred_name text not null check (char_length(referred_name) between 1 and 120),
  referred_phone text not null default '' check (char_length(referred_phone) <= 30),
  converted_customer_id uuid references public.customers(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','converted','rewarded','cancelled')),
  reward_points int not null default 0 check (reward_points >= 0),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('referrals', 'crm.view', 'loyalty.manage');

create or replace function public.referrals_reward() returns trigger language plpgsql security definer set search_path = public as $$
declare pts int;
begin
  if new.status = 'rewarded' and (tg_op = 'INSERT' or old.status <> 'rewarded') then
    pts := coalesce(nullif(new.reward_points, 0), (select referral_points from public.loyalty_settings where business_id = new.business_id), 100);
    insert into public.loyalty_ledger (business_id, customer_id, points, reason, reference, created_by) values (new.business_id, new.referrer_customer_id, pts, 'referral', left('Referral: ' || new.referred_name, 120), auth.uid());
  end if;
  return new;
end $$;
create trigger referrals_reward after insert or update of status on public.referrals for each row execute function public.referrals_reward();

-- ===== Shop =====
create table public.shop_settings (
  business_id text primary key references public.businesses(id) on delete cascade,
  enabled boolean not null default false,
  accept_cod boolean not null default true,
  allow_pickup boolean not null default true,
  min_order numeric not null default 0 check (min_order >= 0),
  delivery_note text not null default '' check (char_length(delivery_note) <= 500),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.shop_settings to authenticated;
grant all on public.shop_settings to service_role;
alter table public.shop_settings enable row level security;
create policy "shop_settings read" on public.shop_settings for select to authenticated using (public.has_business_permission(business_id, 'shop.manage'));
create policy "shop_settings write" on public.shop_settings for all to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  number text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  phone text not null default '' check (char_length(phone) <= 30),
  email text not null default '' check (char_length(email) <= 200),
  address text not null default '' check (char_length(address) <= 500),
  items jsonb not null default '[]'::jsonb,
  subtotal numeric not null default 0, tax_total numeric not null default 0, discount numeric not null default 0, total numeric not null default 0,
  voucher_code text not null default '',
  fulfilment text not null default 'delivery' check (fulfilment in ('delivery','pickup')),
  payment_method text not null default 'cod' check (payment_method in ('cod','pickup','online','other')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded')),
  status text not null default 'new' check (status in ('new','confirmed','packed','shipped','delivered','cancelled')),
  stock_taken boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('shop_orders', null, 'shop.manage', 'shop_order', 'ORD');

create or replace function public.shop_orders_stock() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('confirmed','packed','shipped','delivered') and not new.stock_taken then
    perform public.stock_for_items(new.business_id, new.items, null, -1, 'sale', new.number);
    new.stock_taken := true;
  elsif new.status = 'cancelled' and new.stock_taken then
    perform public.stock_for_items(new.business_id, new.items, null, 1, 'return', new.number || ' cancelled');
    new.stock_taken := false;
  end if;
  if tg_op = 'UPDATE' and new.items is distinct from old.items then raise exception 'Order items cannot be changed'; end if;
  return new;
end $$;
create trigger shop_orders_stock before update on public.shop_orders for each row execute function public.shop_orders_stock();

create or replace function public.shop_page(_business_id text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when s.enabled and public.business_open_for_public(_business_id) then jsonb_build_object(
    'name', b.name, 'logo', b.logo_url, 'accept_cod', s.accept_cod, 'allow_pickup', s.allow_pickup, 'min_order', s.min_order, 'delivery_note', s.delivery_note,
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'price', p.price, 'tax', p.tax_rate,
        'unit', p.unit, 'image', p.image_url, 'category', p.category, 'in_stock', (not p.track_stock or p.stock_qty > 0)) order by p.category, p.name)
      from public.products p where p.business_id = _business_id and p.active and p.show_in_shop), '[]'::jsonb))
  else null end
  from public.businesses b join public.shop_settings s on s.business_id = b.id where b.id = _business_id
$$;
grant execute on function public.shop_page(text) to anon, authenticated;

create or replace function public.place_shop_order(_business_id text, _items jsonb, _name text, _phone text, _email text, _address text, _fulfilment text, _notes text)
returns text language plpgsql security definer set search_path = public as $$
declare s public.shop_settings; it jsonb; p public.products; q numeric; lines jsonb := '[]'::jsonb; c record; num text;
begin
  select * into s from public.shop_settings where business_id = _business_id;
  if not found or not s.enabled or not public.business_open_for_public(_business_id) then raise exception 'This shop is not open'; end if;
  if coalesce(btrim(_name), '') = '' then raise exception 'Please enter your name'; end if;
  if regexp_replace(coalesce(_phone, ''), '\D', '', 'g') !~ '^\d{8,15}$' then raise exception 'Please enter a valid phone number'; end if;
  if _fulfilment not in ('delivery','pickup') or (_fulfilment = 'pickup' and not s.allow_pickup) or (_fulfilment = 'delivery' and not s.accept_cod) then raise exception 'Choose an available delivery option'; end if;
  if _fulfilment = 'delivery' and coalesce(btrim(_address), '') = '' then raise exception 'Please enter a delivery address'; end if;
  if jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 or jsonb_array_length(_items) > 50 then raise exception 'Your cart is empty'; end if;
  if not public.public_flood_ok(_business_id, 'shop', regexp_replace(_phone, '\D', '', 'g'), 5, interval '1 hour') then raise exception 'Too many orders. Please call the business.'; end if;
  for it in select * from jsonb_array_elements(_items) loop
    begin q := (it->>'qty')::numeric; exception when others then raise exception 'Invalid quantity'; end;
    if q is null or q <= 0 or q > 1000 then raise exception 'Invalid quantity'; end if;
    select * into p from public.products where id = (it->>'product_id')::uuid and business_id = _business_id and active and show_in_shop;
    if not found then raise exception 'A product in your cart is no longer available'; end if;
    if p.track_stock and p.stock_qty < q then raise exception 'Only % of % left', p.stock_qty, p.name; end if;
    lines := lines || jsonb_build_object('product_id', p.id, 'name', p.name, 'qty', q, 'price', p.price, 'tax', p.tax_rate);
  end loop;
  c := public.calc_line_items(lines);
  if c.subtotal + c.tax < s.min_order then raise exception 'Minimum order is %', s.min_order; end if;
  insert into public.shop_orders (business_id, customer_name, phone, email, address, items, subtotal, tax_total, total, fulfilment, payment_method, notes, created_by)
  values (_business_id, left(btrim(_name), 120), left(_phone, 30), left(coalesce(_email, ''), 200), left(coalesce(_address, ''), 500), c.items, c.subtotal, c.tax, c.subtotal + c.tax,
    _fulfilment, case when _fulfilment = 'pickup' then 'pickup' else 'cod' end, left(coalesce(_notes, ''), 1000), null)
  returning number into num;
  perform public.notify_users(_business_id, array['shop.manage'], 'order', 'New shop order ' || num, left(btrim(_name), 120) || ' · ' || (c.subtotal + c.tax)::text, '/manage/' || _business_id || '?tab=shop');
  return num;
end $$;
grant execute on function public.place_shop_order(text, jsonb, text, text, text, text, text, text) to anon, authenticated;
