
alter table public.booking_settings
  add column if not exists capacity_mode text not null default 'resource' check (capacity_mode in ('resource','guests')),
  add column if not exists venue_capacity int check (venue_capacity is null or venue_capacity between 1 and 100000),
  add column if not exists slot_capacity jsonb not null default '{}'::jsonb,
  add column if not exists max_guests_per_booking int not null default 20 check (max_guests_per_booking between 1 and 1000),
  add column if not exists buffer_minutes int not null default 0 check (buffer_minutes between 0 and 240);

alter table public.appointments
  add column if not exists guests int not null default 1 check (guests between 1 and 1000),
  add column if not exists capacity_override boolean not null default false,
  add column if not exists override_reason text not null default '' check (char_length(override_reason) <= 300),
  add column if not exists override_by uuid,
  add column if not exists cancel_token text unique default encode(gen_random_bytes(16), 'hex');

create table public.booking_blocks (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default '' check (char_length(reason) <= 200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '62 days')
);
create index booking_blocks_biz_idx on public.booking_blocks (business_id, starts_at);
grant select, insert, update, delete on public.booking_blocks to authenticated;
grant all on public.booking_blocks to service_role;
alter table public.booking_blocks enable row level security;
create policy "blocks managers" on public.booking_blocks for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.booking_special_days (
  business_id text not null references public.businesses(id) on delete cascade,
  day date not null,
  closed boolean not null default false,
  open_time text check (open_time is null or open_time ~ '^\d{2}:\d{2}$'),
  close_time text check (close_time is null or close_time ~ '^\d{2}:\d{2}$'),
  capacity int check (capacity is null or capacity between 0 and 100000),
  note text not null default '' check (char_length(note) <= 200),
  primary key (business_id, day)
);
grant select, insert, update, delete on public.booking_special_days to authenticated;
grant all on public.booking_special_days to service_role;
alter table public.booking_special_days enable row level security;
create policy "special days managers" on public.booking_special_days for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

select public.apply_view_as_policies(t, true) from unnest(array['booking_blocks','booking_special_days']) t;

-- Guest capacity for the slot starting at _starts: special day > per-time limit > venue capacity. NULL = no limit.
create or replace function public.slot_capacity_for(_business_id text, _starts timestamptz) returns int
language plpgsql stable security definer set search_path = public as $$
declare s public.booking_settings; tz text; lt timestamp; sd public.booking_special_days; v text;
begin
  select * into s from public.booking_settings where business_id = _business_id;
  if not found then return null; end if;
  select coalesce(timezone, 'Asia/Kolkata') into tz from public.businesses where id = _business_id;
  lt := _starts at time zone tz;
  select * into sd from public.booking_special_days where business_id = _business_id and day = lt::date;
  if found and sd.capacity is not null then return sd.capacity; end if;
  v := s.slot_capacity ->> to_char(lt, 'HH24:MI');
  if v ~ '^\d{1,6}$' then return v::int; end if;
  return s.venue_capacity;
end $$;

create or replace function public.appointments_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare s public.booking_settings; buf interval; cap int; used int; active boolean;
begin
  active := new.status in ('requested','confirmed','checked_in');
  if not active then return new; end if;
  if tg_op = 'UPDATE' and old.status in ('requested','confirmed','checked_in') and old.starts_at = new.starts_at and old.ends_at = new.ends_at
     and old.guests >= new.guests and old.resource_id is not distinct from new.resource_id then return new; end if;
  select * into s from public.booking_settings where business_id = new.business_id;
  buf := make_interval(mins => coalesce(s.buffer_minutes, 0));

  if new.capacity_override then
    if not public.can_manage_business(new.business_id) then raise exception 'Only a manager can override booking limits'; end if;
    if coalesce(btrim(new.override_reason), '') = '' then raise exception 'Please give a reason for going over the limit'; end if;
    new.override_by := auth.uid();
    insert into public.audit_logs (actor_id, business_id, action, details)
      values (auth.uid(), new.business_id, 'booking.capacity_override', jsonb_build_object('starts_at', new.starts_at, 'guests', new.guests, 'reason', new.override_reason));
    return new;
  end if;

  if exists (select 1 from public.booking_blocks b where b.business_id = new.business_id and tstzrange(b.starts_at, b.ends_at) && tstzrange(new.starts_at, new.ends_at)) then
    raise exception 'That time is blocked by the business';
  end if;
  if s.business_id is not null and new.guests > s.max_guests_per_booking then
    raise exception 'A booking can be for at most % guests. Please call the business for larger groups.', s.max_guests_per_booking;
  end if;

  if new.resource_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('appt-res:' || new.resource_id::text, 0));
    if exists (select 1 from public.appointments a where a.resource_id = new.resource_id and a.id <> new.id
        and a.status in ('requested','confirmed','checked_in') and tstzrange(a.starts_at - buf, a.ends_at + buf) && tstzrange(new.starts_at, new.ends_at)) then
      raise exception 'This calendar is already booked at that time';
    end if;
  end if;

  if s.capacity_mode = 'guests' or s.venue_capacity is not null then
    perform pg_advisory_xact_lock(hashtextextended('appt-biz:' || new.business_id, 0));
    cap := public.slot_capacity_for(new.business_id, new.starts_at);
    if cap is not null then
      select coalesce(sum(a.guests), 0) into used from public.appointments a
        where a.business_id = new.business_id and a.id <> new.id and a.status in ('requested','confirmed','checked_in')
          and tstzrange(a.starts_at - buf, a.ends_at + buf) && tstzrange(new.starts_at, new.ends_at);
      if used + new.guests > cap then
        raise exception 'Not enough space at that time: % of % places left.', greatest(cap - used, 0), cap;
      end if;
    end if;
  end if;
  return new;
end $$;

drop function if exists public.book_appointment(text, uuid, timestamptz, text, text, text, text, text);
create or replace function public.book_appointment(_business_id text, _resource uuid, _starts timestamptz, _service text, _name text, _phone text, _email text, _notes text, _guests int default 1)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.booking_settings; tz text; mins int := 0; local_ts timestamp; dow text; hrs jsonb; svc jsonb; num text; tok text; e timestamptz; sd public.booking_special_days; o text; c text;
begin
  select * into s from public.booking_settings where business_id = _business_id;
  if not found or not s.enabled or not public.business_open_for_public(_business_id) then raise exception 'Online booking is not available'; end if;
  if coalesce(btrim(_name), '') = '' or char_length(_name) > 120 then raise exception 'Please enter your name'; end if;
  if regexp_replace(coalesce(_phone, ''), '\D', '', 'g') !~ '^\d{8,15}$' then raise exception 'Please enter a valid phone number'; end if;
  if _guests is null or _guests < 1 or _guests > s.max_guests_per_booking then raise exception 'Please choose between 1 and % guests', s.max_guests_per_booking; end if;
  if not public.public_flood_ok(_business_id, 'booking', regexp_replace(_phone, '\D', '', 'g'), 3, interval '1 hour') then raise exception 'Too many bookings from this number. Please call the business.'; end if;
  if _starts < now() + interval '15 minutes' or _starts > now() + make_interval(days => s.days_ahead) then raise exception 'Please pick a time within the booking window'; end if;
  select timezone into tz from public.businesses where id = _business_id;
  tz := coalesce(tz, 'Asia/Kolkata');
  for svc in select * from jsonb_array_elements(s.services) loop
    if svc->>'name' = _service and (svc->>'minutes') ~ '^\d{1,3}$' then mins := (svc->>'minutes')::int; end if;
  end loop;
  if mins = 0 then mins := s.slot_minutes; end if;
  e := _starts + make_interval(mins => mins);
  local_ts := _starts at time zone tz;
  select * into sd from public.booking_special_days where business_id = _business_id and day = local_ts::date;
  if found then
    if sd.closed then raise exception 'The business is closed that day'; end if;
    o := sd.open_time; c := sd.close_time;
  end if;
  if o is null or c is null then
    dow := extract(dow from local_ts)::text;
    hrs := s.open_hours -> dow;
    if hrs is null or jsonb_typeof(hrs) <> 'array' then raise exception 'The business is closed at that time'; end if;
    o := hrs->>0; c := hrs->>1;
  end if;
  if to_char(local_ts, 'HH24:MI') < o or to_char(e at time zone tz, 'HH24:MI') > c or (e at time zone tz)::date <> local_ts::date then
    raise exception 'The business is closed at that time';
  end if;
  if _resource is not null and not exists (select 1 from public.resources where id = _resource and business_id = _business_id and active and bookable_online) then raise exception 'Unknown calendar'; end if;
  insert into public.appointments (business_id, customer_name, customer_phone, customer_email, service_name, resource_id, starts_at, ends_at, status, notes, source, created_by, guests)
  values (_business_id, left(btrim(_name), 120), left(_phone, 30), left(coalesce(_email, ''), 200), left(coalesce(_service, ''), 160), _resource, _starts, e,
    case when s.require_confirmation then 'requested' else 'confirmed' end, left(coalesce(_notes, ''), 1000), 'online', null, _guests)
  returning number, cancel_token into num, tok;
  return jsonb_build_object('number', num, 'cancel_token', tok);
end $$;
grant execute on function public.book_appointment(text, uuid, timestamptz, text, text, text, text, text, int) to anon, authenticated;

create or replace function public.cancel_booking(_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.appointments;
begin
  if _token !~ '^[0-9a-f]{32}$' then raise exception 'Booking not found'; end if;
  select * into a from public.appointments where cancel_token = _token for update;
  if not found then raise exception 'Booking not found'; end if;
  if a.status in ('cancelled','completed','no_show') then return jsonb_build_object('number', a.number, 'status', a.status, 'starts_at', a.starts_at); end if;
  if a.starts_at < now() then raise exception 'This booking has already started'; end if;
  update public.appointments set status = 'cancelled', updated_at = now() where id = a.id;
  return jsonb_build_object('number', a.number, 'status', 'cancelled', 'starts_at', a.starts_at);
end $$;
grant execute on function public.cancel_booking(text) to anon, authenticated;

create or replace function public.booking_lookup(_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('number', a.number, 'status', a.status, 'starts_at', a.starts_at, 'guests', a.guests, 'service', a.service_name, 'business', b.name, 'timezone', b.timezone)
  from public.appointments a join public.businesses b on b.id = a.business_id
  where _token ~ '^[0-9a-f]{32}$' and a.cancel_token = _token
$$;
grant execute on function public.booking_lookup(text) to anon, authenticated;

-- Guests already booked per overlapping booking (no names) for the public page.
create or replace function public.booking_guest_load(_business_id text, _from timestamptz, _to timestamptz)
returns table(starts_at timestamptz, ends_at timestamptz, guests int)
language sql stable security definer set search_path = public as $$
  select a.starts_at, a.ends_at, a.guests from public.appointments a
  join public.booking_settings s on s.business_id = a.business_id and s.enabled
  where a.business_id = _business_id and a.status in ('requested','confirmed','checked_in')
    and a.starts_at < _to and a.ends_at > _from and _to - _from <= interval '8 days'
$$;
grant execute on function public.booking_guest_load(text, timestamptz, timestamptz) to anon, authenticated;

create or replace function public.booking_page(_business_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when s.enabled and public.business_open_for_public(_business_id) then jsonb_build_object(
    'name', b.name, 'timezone', b.timezone, 'slot_minutes', s.slot_minutes, 'days_ahead', s.days_ahead, 'open_hours', s.open_hours,
    'services', s.services, 'note', s.note, 'deposit_note', s.deposit_note, 'require_confirmation', s.require_confirmation,
    'capacity_mode', s.capacity_mode, 'venue_capacity', s.venue_capacity, 'slot_capacity', s.slot_capacity,
    'max_guests', s.max_guests_per_booking, 'buffer_minutes', s.buffer_minutes,
    'special_days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'closed', d.closed, 'open', d.open_time, 'close', d.close_time, 'capacity', d.capacity))
       from public.booking_special_days d where d.business_id = _business_id and d.day between current_date and current_date + s.days_ahead), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('starts_at', k.starts_at, 'ends_at', k.ends_at))
       from public.booking_blocks k where k.business_id = _business_id and k.ends_at > now() and k.starts_at < now() + make_interval(days => s.days_ahead)), '[]'::jsonb),
    'resources', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'kind', r.kind) order by r.name) from public.resources r
       where r.business_id = _business_id and r.active and r.bookable_online), '[]'::jsonb))
  else null end
  from public.businesses b join public.booking_settings s on s.business_id = b.id where b.id = _business_id
$$;
