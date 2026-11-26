-- Stage 2: roles & permissions, staff with own logins, geofenced attendance, corrections, leave and shifts.

-- ---------- 1. Permission catalogue ----------
create table public.permission_catalog (
  key text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module text not null,
  label text not null,
  position int not null default 0
);
grant select on public.permission_catalog to authenticated;
grant all on public.permission_catalog to service_role;
alter table public.permission_catalog enable row level security;
create policy "Signed-in users view permissions" on public.permission_catalog for select to authenticated using (true);
insert into public.permission_catalog (key, module, label, position) values
  ('staff.view', 'People', 'See the staff directory', 1),
  ('staff.manage', 'People', 'Add, edit and remove staff, create their logins', 2),
  ('attendance.view', 'Attendance', 'See everyone''s attendance', 3),
  ('attendance.approve', 'Attendance', 'Review flagged attendance and correction requests', 4),
  ('leave.approve', 'Attendance', 'Approve or reject leave requests', 5),
  ('shifts.manage', 'Attendance', 'Plan shifts', 6);

-- ---------- 2. Branch geofence + business time zone ----------
alter table public.branches add column latitude double precision check (latitude is null or latitude between -90 and 90);
alter table public.branches add column longitude double precision check (longitude is null or longitude between -180 and 180);
alter table public.branches add column geofence_m int not null default 200 check (geofence_m between 25 and 5000);
alter table public.businesses add column timezone text not null default 'Asia/Kolkata' check (char_length(timezone) between 1 and 60);

create or replace function public.validate_business_timezone()
returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone;
  end if;
  return new;
end $$;
revoke execute on function public.validate_business_timezone() from public, anon, authenticated;
create trigger businesses_timezone_check before insert or update of timezone on public.businesses
  for each row execute function public.validate_business_timezone();

create or replace function public.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable set search_path = public as $$
  select 2 * 6371000 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )))
$$;

-- ---------- 3. Roles ----------
create table public.business_roles (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 200),
  permissions text[] not null default '{}',
  scope text not null default 'business' check (scope in ('business','branch')),
  preset_key text check (preset_key is null or preset_key ~ '^[a-z_]{2,30}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, name)
);
create index business_roles_business_idx on public.business_roles (business_id);
grant select, insert, update, delete on public.business_roles to authenticated;
grant all on public.business_roles to service_role;
alter table public.business_roles enable row level security;
create trigger business_roles_touch before update on public.business_roles for each row execute function public.touch_updated_at();

create or replace function public.validate_business_role()
returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from unnest(new.permissions) p where not exists (select 1 from public.permission_catalog c where c.key = p)) then
    raise exception 'Unknown permission in role';
  end if;
  new.permissions := array(select distinct p from unnest(new.permissions) p order by 1);
  if tg_op = 'UPDATE' then
    new.preset_key := old.preset_key;
    new.business_id := old.business_id;
  elsif current_user in ('authenticated','anon') then
    new.preset_key := null;
  end if;
  return new;
end $$;
revoke execute on function public.validate_business_role() from public, anon, authenticated;
create trigger business_roles_validate before insert or update on public.business_roles
  for each row execute function public.validate_business_role();

create or replace function public.seed_preset_roles(_business_id text)
returns void language sql security definer set search_path = public as $$
  insert into public.business_roles (business_id, name, description, permissions, scope, preset_key) values
    (_business_id, 'Manager', 'Runs people, attendance and leave for the whole business',
      array['attendance.approve','attendance.view','leave.approve','shifts.manage','staff.manage','staff.view'], 'business', 'manager'),
    (_business_id, 'Branch manager', 'Same as Manager, but only for their own branch',
      array['attendance.approve','attendance.view','leave.approve','shifts.manage','staff.manage','staff.view'], 'branch', 'branch_manager'),
    (_business_id, 'HR', 'Staff records, attendance, leave and shifts',
      array['attendance.approve','attendance.view','leave.approve','shifts.manage','staff.manage','staff.view'], 'business', 'hr'),
    (_business_id, 'Accountant', 'Sees staff and attendance (for pay)', array['attendance.view','staff.view'], 'business', 'accountant'),
    (_business_id, 'Sales', 'Own attendance and leave', '{}', 'business', 'sales'),
    (_business_id, 'Receptionist', 'Sees the staff directory', array['staff.view'], 'business', 'receptionist'),
    (_business_id, 'Staff', 'Own attendance, leave and shift only', '{}', 'business', 'staff')
  on conflict (business_id, name) do nothing
$$;
revoke execute on function public.seed_preset_roles(text) from public, anon, authenticated;

create or replace function public.seed_roles_for_new_business()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.seed_preset_roles(new.id);
  return new;
end $$;
revoke execute on function public.seed_roles_for_new_business() from public, anon, authenticated;
create trigger businesses_seed_roles after insert on public.businesses
  for each row execute function public.seed_roles_for_new_business();

select public.seed_preset_roles(id) from public.businesses;

-- ---------- 4. Shifts ----------
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  start_time time not null,
  end_time time not null,
  grace_minutes int not null default 10 check (grace_minutes between 0 and 180),
  weekdays int[] not null default '{1,2,3,4,5,6}' check (weekdays <@ array[0,1,2,3,4,5,6] and cardinality(weekdays) > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shifts_business_idx on public.shifts (business_id);
grant select, insert, update, delete on public.shifts to authenticated;
grant all on public.shifts to service_role;
alter table public.shifts enable row level security;
create trigger shifts_touch before update on public.shifts for each row execute function public.touch_updated_at();

-- ---------- 5. Staff ----------
create table public.staff_members (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  user_id uuid,
  full_name text not null check (char_length(full_name) between 1 and 120),
  email text not null default '' check (char_length(email) <= 255),
  phone text not null default '' check (char_length(phone) <= 20),
  job_title text not null default '' check (char_length(job_title) <= 80),
  employee_code text not null default '' check (char_length(employee_code) <= 30),
  branch_id uuid references public.branches(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  role_id uuid references public.business_roles(id) on delete set null,
  shift_id uuid references public.shifts(id) on delete set null,
  status text not null default 'invited' check (status in ('invited','active','inactive','revoked')),
  joined_on date,
  login_email text not null default '' check (char_length(login_email) <= 255),
  login_mobile text not null default '' check (char_length(login_mobile) <= 20),
  login_created_here boolean not null default false,
  must_change_password boolean not null default false,
  temp_password_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index staff_members_user_key on public.staff_members (business_id, user_id) where user_id is not null;
create unique index staff_members_email_key on public.staff_members (business_id, lower(email)) where email <> '';
create index staff_members_user_idx on public.staff_members (user_id);
create index staff_members_mobile_idx on public.staff_members (login_mobile) where login_mobile <> '';
grant select, insert, update, delete on public.staff_members to authenticated;
grant all on public.staff_members to service_role;
alter table public.staff_members enable row level security;
create trigger staff_members_touch before update on public.staff_members for each row execute function public.touch_updated_at();

-- ---------- 6. Permission checks ----------
create or replace function public.is_business_staff(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff_members s join public.businesses b on b.id = s.business_id
    where s.business_id = _business_id and s.user_id = auth.uid() and s.status = 'active'
      and b.account_status not in ('suspended','archived')
  )
$$;
revoke execute on function public.is_business_staff(text) from public, anon;
grant execute on function public.is_business_staff(text) to authenticated;

create or replace function public.is_my_staff(_staff_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_members where id = _staff_id and user_id = auth.uid())
$$;
revoke execute on function public.is_my_staff(uuid) from public, anon;
grant execute on function public.is_my_staff(uuid) to authenticated;

-- Owners/managers (can_manage_business) have every permission. Staff get their role's permissions; a branch-scoped
-- role only applies to rows of the staff member's own branch.
create or replace function public.has_any_business_permission(_business_id text, _permissions text[], _branch_id uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_business(_business_id) or exists (
    select 1 from public.staff_members s
    join public.business_roles r on r.id = s.role_id
    join public.businesses b on b.id = s.business_id
    where s.business_id = _business_id and s.user_id = auth.uid() and s.status = 'active'
      and b.account_status not in ('suspended','archived')
      and r.permissions && _permissions
      and (r.scope = 'business' or (s.branch_id is not null and s.branch_id = _branch_id))
  )
$$;
revoke execute on function public.has_any_business_permission(text, text[], uuid) from public, anon;
grant execute on function public.has_any_business_permission(text, text[], uuid) to authenticated;

create or replace function public.has_business_permission(_business_id text, _permission text, _branch_id uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_business_permission(_business_id, array[_permission], _branch_id)
$$;
revoke execute on function public.has_business_permission(text, text, uuid) from public, anon;
grant execute on function public.has_business_permission(text, text, uuid) to authenticated;

-- ---------- 7. Policies: roles, shifts, staff, and staff read access to their organisation ----------
create policy "Team views roles" on public.business_roles for select to authenticated
  using (public.can_manage_business(business_id) or public.is_business_staff(business_id));
create policy "Managers manage roles" on public.business_roles for insert to authenticated
  with check (public.can_manage_business(business_id));
create policy "Managers update roles" on public.business_roles for update to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create policy "Managers delete roles" on public.business_roles for delete to authenticated
  using (public.can_manage_business(business_id));

create policy "Team views shifts" on public.shifts for select to authenticated
  using (public.can_manage_business(business_id) or public.is_business_staff(business_id));
create policy "Shift planners add shifts" on public.shifts for insert to authenticated
  with check (public.has_business_permission(business_id, 'shifts.manage', branch_id));
create policy "Shift planners edit shifts" on public.shifts for update to authenticated
  using (public.has_business_permission(business_id, 'shifts.manage', branch_id))
  with check (public.has_business_permission(business_id, 'shifts.manage', branch_id));
create policy "Shift planners delete shifts" on public.shifts for delete to authenticated
  using (public.has_business_permission(business_id, 'shifts.manage', branch_id));

create policy "Staff view own row and permitted colleagues" on public.staff_members for select to authenticated
  using (user_id = auth.uid() or public.has_any_business_permission(business_id,
    array['staff.view','staff.manage','attendance.view','attendance.approve','leave.approve'], branch_id));
create policy "Staff managers add staff" on public.staff_members for insert to authenticated
  with check (public.has_business_permission(business_id, 'staff.manage', branch_id));
create policy "Staff managers edit staff" on public.staff_members for update to authenticated
  using (public.has_business_permission(business_id, 'staff.manage', branch_id))
  with check (public.has_business_permission(business_id, 'staff.manage', branch_id));
create policy "Staff managers remove staff" on public.staff_members for delete to authenticated
  using (public.has_business_permission(business_id, 'staff.manage', branch_id));

create policy "Staff view branches" on public.branches for select to authenticated
  using (public.is_business_staff(business_id));
create policy "Staff view departments" on public.departments for select to authenticated
  using (public.is_business_staff(business_id));

-- ---------- 8. Staff triggers: guard login fields, link by confirmed email, plan limit ----------
-- Runs as the caller: people cannot set logins themselves, change their own role/status/branch, or hand out a role
-- with permissions they do not hold (unless they own/manage the business).
create or replace function public.staff_members_guard()
returns trigger language plpgsql set search_path = public as $$
declare caller_perms text[]; role_perms text[];
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if tg_op = 'INSERT' then
    new.user_id := null; new.login_email := ''; new.login_mobile := ''; new.login_created_here := false;
    new.must_change_password := false; new.temp_password_expires_at := null;
    if new.status not in ('invited','inactive') then new.status := 'invited'; end if;
  else
    new.business_id := old.business_id; new.user_id := old.user_id;
    new.login_email := old.login_email; new.login_mobile := old.login_mobile; new.login_created_here := old.login_created_here;
    new.must_change_password := old.must_change_password; new.temp_password_expires_at := old.temp_password_expires_at;
  end if;
  if new.role_id is not null and not exists (select 1 from public.business_roles where id = new.role_id and business_id = new.business_id) then
    raise exception 'That role belongs to a different business';
  end if;
  if new.shift_id is not null and not exists (select 1 from public.shifts where id = new.shift_id and business_id = new.business_id) then
    raise exception 'That shift belongs to a different business';
  end if;
  if new.branch_id is not null and not exists (select 1 from public.branches where id = new.branch_id and business_id = new.business_id) then
    raise exception 'That branch belongs to a different business';
  end if;
  if new.department_id is not null and not exists (select 1 from public.departments where id = new.department_id and business_id = new.business_id) then
    raise exception 'That department belongs to a different business';
  end if;
  if not public.can_manage_business(new.business_id) then
    if tg_op = 'UPDATE' and old.user_id = auth.uid() and (new.role_id is distinct from old.role_id
        or new.status is distinct from old.status or new.branch_id is distinct from old.branch_id) then
      raise exception 'You cannot change your own role, status or branch';
    end if;
    if new.role_id is not null and (tg_op = 'INSERT' or new.role_id is distinct from old.role_id) then
      select permissions into role_perms from public.business_roles where id = new.role_id;
      select coalesce(array_agg(distinct p), '{}') into caller_perms
      from public.staff_members s join public.business_roles r on r.id = s.role_id, unnest(r.permissions) p
      where s.business_id = new.business_id and s.user_id = auth.uid() and s.status = 'active';
      if not (coalesce(role_perms, '{}') <@ caller_perms) then
        raise exception 'You can only give roles with permissions you have yourself';
      end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.staff_members_guard() from public, anon, authenticated;
create trigger staff_members_1_guard before insert or update on public.staff_members
  for each row execute function public.staff_members_guard();

create or replace function public.staff_members_link()
returns trigger language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  new.email := lower(trim(new.email));
  if new.user_id is null and new.email <> '' and new.status in ('invited','active') then
    select id into uid from auth.users where lower(email) = new.email and email_confirmed_at is not null limit 1;
    if uid is not null then new.user_id := uid; new.status := 'active'; end if;
  end if;
  if new.user_id is null and new.status = 'active' then new.status := 'invited'; end if;
  return new;
end $$;
revoke execute on function public.staff_members_link() from public, anon, authenticated;
create trigger staff_members_2_link before insert or update on public.staff_members
  for each row execute function public.staff_members_link();

create or replace function public.enforce_staff_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  select max_staff into lim from public.plans where id = public.business_plan_id(new.business_id);
  select count(*) into cnt from public.staff_members where business_id = new.business_id and status <> 'revoked';
  if lim is not null and cnt >= lim then
    raise exception 'Plan limit reached for staff: your plan allows %. Ask your admin to upgrade.', lim;
  end if;
  return new;
end $$;
revoke execute on function public.enforce_staff_limit() from public, anon, authenticated;
create trigger staff_members_plan_limit before insert on public.staff_members
  for each row execute function public.enforce_staff_limit();

create or replace function public.link_staff_on_confirm()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null and new.email is not null then
    update public.staff_members set user_id = new.id, status = 'active'
    where user_id is null and status = 'invited' and email = lower(new.email);
  end if;
  return new;
end $$;
revoke execute on function public.link_staff_on_confirm() from public, anon, authenticated;
create trigger on_auth_user_link_staff
  after insert or update of email_confirmed_at, email on auth.users
  for each row execute function public.link_staff_on_confirm();

-- ---------- 9. Attendance ----------
create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  work_date date not null,
  check_in_at timestamptz not null default now(),
  check_out_at timestamptz,
  in_lat double precision, in_lng double precision, in_accuracy_m double precision, in_distance_m int,
  out_lat double precision, out_lng double precision, out_accuracy_m double precision, out_distance_m int,
  flags text[] not null default '{}',
  review_status text not null default 'ok' check (review_status in ('ok','flagged','approved','rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text not null default '' check (char_length(review_note) <= 300),
  source text not null default 'self' check (source in ('self','correction')),
  created_at timestamptz not null default now(),
  unique (staff_id, work_date),
  check (check_out_at is null or check_out_at > check_in_at)
);
create index attendance_business_date_idx on public.attendance_records (business_id, work_date);
grant select on public.attendance_records to authenticated;
grant all on public.attendance_records to service_role;
alter table public.attendance_records enable row level security;
create policy "Staff view own attendance; permitted people view team" on public.attendance_records for select to authenticated
  using (public.is_my_staff(staff_id) or public.has_business_permission(business_id, 'attendance.view', branch_id)
    or public.has_business_permission(business_id, 'attendance.approve', branch_id));

create or replace function public.attendance_local_now(_business_id text)
returns timestamp language sql stable security definer set search_path = public as $$
  select now() at time zone coalesce((select timezone from public.businesses where id = _business_id), 'Asia/Kolkata')
$$;
revoke execute on function public.attendance_local_now(text) from public, anon, authenticated;

create or replace function public.active_staff_for_me(_staff_id uuid)
returns public.staff_members language plpgsql stable security definer set search_path = public as $$
declare s public.staff_members;
begin
  select * into s from public.staff_members where id = _staff_id and user_id = auth.uid() and status = 'active';
  if not found then raise exception 'You are not an active staff member of this business'; end if;
  if exists (select 1 from public.businesses where id = s.business_id and account_status in ('suspended','archived')) then
    raise exception 'This business account is paused';
  end if;
  return s;
end $$;
revoke execute on function public.active_staff_for_me(uuid) from public, anon, authenticated;

create or replace function public.check_location_ok(_lat double precision, _lng double precision)
returns void language plpgsql immutable set search_path = public as $$
begin
  if (_lat is null) <> (_lng is null) or (_lat is not null and (_lat < -90 or _lat > 90 or _lng < -180 or _lng > 180)) then
    raise exception 'Invalid location';
  end if;
end $$;

-- Check-in time is the server's clock, never the phone's. Unusual entries are flagged for a manager, never punished.
create or replace function public.staff_check_in(_staff_id uuid, _lat double precision default null, _lng double precision default null, _accuracy double precision default null)
returns public.attendance_records language plpgsql security definer set search_path = public as $$
declare s public.staff_members; br public.branches; sh public.shifts; local_ts timestamp; d date;
  dist double precision; fl text[] := '{}'; rec public.attendance_records; mins int;
begin
  s := public.active_staff_for_me(_staff_id);
  perform public.check_location_ok(_lat, _lng);
  local_ts := public.attendance_local_now(s.business_id);
  d := local_ts::date;
  if exists (select 1 from public.attendance_records where staff_id = s.id and work_date = d) then
    raise exception 'You have already checked in today';
  end if;
  if s.branch_id is not null then select * into br from public.branches where id = s.branch_id; end if;
  if _lat is null then
    fl := fl || 'no_location'::text;
  else
    if _accuracy is not null and _accuracy > 150 then fl := fl || 'low_accuracy'::text; end if;
    if br.id is not null and br.latitude is not null and br.longitude is not null then
      dist := public.distance_m(_lat, _lng, br.latitude, br.longitude);
      if dist > br.geofence_m then fl := fl || 'outside_area'::text; end if;
    end if;
  end if;
  if s.shift_id is not null then
    select * into sh from public.shifts where id = s.shift_id and is_active;
    if sh.id is not null and extract(dow from local_ts)::int = any(sh.weekdays) then
      mins := extract(hour from local_ts)::int * 60 + extract(minute from local_ts)::int;
      if mins > extract(hour from sh.start_time)::int * 60 + extract(minute from sh.start_time)::int + sh.grace_minutes then
        fl := fl || 'late'::text;
      end if;
    end if;
  end if;
  insert into public.attendance_records (business_id, staff_id, branch_id, work_date, check_in_at,
    in_lat, in_lng, in_accuracy_m, in_distance_m, flags, review_status)
  values (s.business_id, s.id, s.branch_id, d, now(),
    round(_lat::numeric, 4)::double precision, round(_lng::numeric, 4)::double precision, _accuracy, round(dist)::int,
    fl, case when cardinality(fl) > 0 then 'flagged' else 'ok' end)
  returning * into rec;
  return rec;
end $$;
revoke execute on function public.staff_check_in(uuid, double precision, double precision, double precision) from public, anon;
grant execute on function public.staff_check_in(uuid, double precision, double precision, double precision) to authenticated;

create or replace function public.staff_check_out(_staff_id uuid, _lat double precision default null, _lng double precision default null, _accuracy double precision default null)
returns public.attendance_records language plpgsql security definer set search_path = public as $$
declare s public.staff_members; br public.branches; rec public.attendance_records; dist double precision; fl text[] := '{}';
begin
  s := public.active_staff_for_me(_staff_id);
  perform public.check_location_ok(_lat, _lng);
  select * into rec from public.attendance_records
  where staff_id = s.id and check_out_at is null and check_in_at > now() - interval '20 hours'
  order by check_in_at desc limit 1;
  if not found then raise exception 'You have not checked in yet'; end if;
  if s.branch_id is not null then select * into br from public.branches where id = s.branch_id; end if;
  if _lat is null then
    fl := fl || 'no_location_out'::text;
  elsif br.id is not null and br.latitude is not null and br.longitude is not null then
    dist := public.distance_m(_lat, _lng, br.latitude, br.longitude);
    if dist > br.geofence_m then fl := fl || 'outside_area_out'::text; end if;
  end if;
  update public.attendance_records set
    check_out_at = now(),
    out_lat = round(_lat::numeric, 4)::double precision, out_lng = round(_lng::numeric, 4)::double precision,
    out_accuracy_m = _accuracy, out_distance_m = round(dist)::int,
    flags = rec.flags || fl,
    review_status = case when rec.review_status = 'ok' and cardinality(fl) > 0 then 'flagged' else rec.review_status end
  where id = rec.id returning * into rec;
  return rec;
end $$;
revoke execute on function public.staff_check_out(uuid, double precision, double precision, double precision) from public, anon;
grant execute on function public.staff_check_out(uuid, double precision, double precision, double precision) to authenticated;

create or replace function public.review_attendance(_id uuid, _approve boolean, _note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare rec public.attendance_records;
begin
  select * into rec from public.attendance_records where id = _id;
  if not found or not public.has_business_permission(rec.business_id, 'attendance.approve', rec.branch_id) then
    raise exception 'You are not allowed to review this attendance';
  end if;
  if public.is_my_staff(rec.staff_id) and not public.can_manage_business(rec.business_id) then
    raise exception 'You cannot review your own attendance';
  end if;
  update public.attendance_records set review_status = case when _approve then 'approved' else 'rejected' end,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(coalesce(_note, ''), 300)
  where id = _id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), rec.business_id, case when _approve then 'attendance.approved' else 'attendance.rejected' end,
    jsonb_build_object('date', rec.work_date));
end $$;
revoke execute on function public.review_attendance(uuid, boolean, text) from public, anon;
grant execute on function public.review_attendance(uuid, boolean, text) to authenticated;

-- ---------- 10. Attendance corrections ----------
create table public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  work_date date not null,
  check_in_at timestamptz not null,
  check_out_at timestamptz,
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text not null default '' check (char_length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  check (check_out_at is null or check_out_at > check_in_at)
);
create index attendance_corrections_business_idx on public.attendance_corrections (business_id, status);
grant select on public.attendance_corrections to authenticated;
grant all on public.attendance_corrections to service_role;
alter table public.attendance_corrections enable row level security;
create policy "Staff view own corrections; approvers view team" on public.attendance_corrections for select to authenticated
  using (public.is_my_staff(staff_id) or public.has_business_permission(business_id, 'attendance.approve', branch_id)
    or public.has_business_permission(business_id, 'attendance.view', branch_id));

create or replace function public.request_attendance_correction(_staff_id uuid, _work_date date, _check_in timestamptz, _check_out timestamptz, _reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.staff_members; today date; new_id uuid;
begin
  s := public.active_staff_for_me(_staff_id);
  today := public.attendance_local_now(s.business_id)::date;
  if _work_date > today or _work_date < today - 31 then raise exception 'Pick a date within the last 31 days'; end if;
  if _check_out is not null and _check_out <= _check_in then raise exception 'Check-out must be after check-in'; end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then raise exception 'Please give a reason'; end if;
  if exists (select 1 from public.attendance_corrections where staff_id = s.id and work_date = _work_date and status = 'pending') then
    raise exception 'You already have a pending correction for that day';
  end if;
  insert into public.attendance_corrections (business_id, staff_id, branch_id, work_date, check_in_at, check_out_at, reason)
  values (s.business_id, s.id, s.branch_id, _work_date, _check_in, _check_out, left(trim(_reason), 500))
  returning id into new_id;
  return new_id;
end $$;
revoke execute on function public.request_attendance_correction(uuid, date, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.request_attendance_correction(uuid, date, timestamptz, timestamptz, text) to authenticated;

create or replace function public.decide_attendance_correction(_id uuid, _approve boolean, _note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare c public.attendance_corrections;
begin
  select * into c from public.attendance_corrections where id = _id;
  if not found or not public.has_business_permission(c.business_id, 'attendance.approve', c.branch_id) then
    raise exception 'You are not allowed to decide this request';
  end if;
  if c.status <> 'pending' then raise exception 'This request was already decided'; end if;
  if public.is_my_staff(c.staff_id) and not public.can_manage_business(c.business_id) then
    raise exception 'You cannot approve your own request';
  end if;
  update public.attendance_corrections set status = case when _approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = left(coalesce(_note, ''), 300)
  where id = _id;
  if _approve then
    insert into public.attendance_records (business_id, staff_id, branch_id, work_date, check_in_at, check_out_at,
      flags, review_status, reviewed_by, reviewed_at, review_note, source)
    values (c.business_id, c.staff_id, c.branch_id, c.work_date, c.check_in_at, c.check_out_at,
      '{}', 'approved', auth.uid(), now(), 'Corrected: ' || left(c.reason, 280), 'correction')
    on conflict (staff_id, work_date) do update set check_in_at = excluded.check_in_at, check_out_at = excluded.check_out_at,
      review_status = 'approved', reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at,
      review_note = excluded.review_note, source = 'correction';
  end if;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), c.business_id, case when _approve then 'correction.approved' else 'correction.rejected' end,
    jsonb_build_object('date', c.work_date));
end $$;
revoke execute on function public.decide_attendance_correction(uuid, boolean, text) from public, anon;
grant execute on function public.decide_attendance_correction(uuid, boolean, text) to authenticated;

-- ---------- 11. Leave ----------
create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  leave_type text not null check (leave_type in ('casual','sick','earned','unpaid','other')),
  start_date date not null,
  end_date date not null,
  half_day boolean not null default false,
  reason text not null default '' check (char_length(reason) <= 500),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text not null default '' check (char_length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (not half_day or start_date = end_date)
);
create index leave_requests_business_idx on public.leave_requests (business_id, status, start_date);
grant select on public.leave_requests to authenticated;
grant all on public.leave_requests to service_role;
alter table public.leave_requests enable row level security;
create policy "Staff view own leave; approvers view team" on public.leave_requests for select to authenticated
  using (public.is_my_staff(staff_id) or public.has_business_permission(business_id, 'leave.approve', branch_id)
    or public.has_business_permission(business_id, 'attendance.view', branch_id));

create or replace function public.request_leave(_staff_id uuid, _type text, _start date, _end date, _half_day boolean, _reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.staff_members; today date; new_id uuid;
begin
  s := public.active_staff_for_me(_staff_id);
  today := public.attendance_local_now(s.business_id)::date;
  if _end < _start then raise exception 'The end date must be on or after the start date'; end if;
  if _end - _start > 60 then raise exception 'Leave can be at most 61 days in one request'; end if;
  if _start < today - 31 then raise exception 'The start date is too far in the past'; end if;
  if coalesce(_half_day, false) and _start <> _end then raise exception 'Half-day leave must be a single day'; end if;
  if exists (select 1 from public.leave_requests where staff_id = s.id and status in ('pending','approved')
             and start_date <= _end and end_date >= _start) then
    raise exception 'You already have leave on some of these days';
  end if;
  insert into public.leave_requests (business_id, staff_id, branch_id, leave_type, start_date, end_date, half_day, reason)
  values (s.business_id, s.id, s.branch_id, _type, _start, _end, coalesce(_half_day, false), left(trim(coalesce(_reason, '')), 500))
  returning id into new_id;
  return new_id;
end $$;
revoke execute on function public.request_leave(uuid, text, date, date, boolean, text) from public, anon;
grant execute on function public.request_leave(uuid, text, date, date, boolean, text) to authenticated;

create or replace function public.cancel_leave(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.leave_requests set status = 'cancelled'
  where id = _id and status = 'pending' and public.is_my_staff(staff_id);
  if not found then raise exception 'Only your own pending leave can be cancelled'; end if;
end $$;
revoke execute on function public.cancel_leave(uuid) from public, anon;
grant execute on function public.cancel_leave(uuid) to authenticated;

create or replace function public.decide_leave(_id uuid, _approve boolean, _note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare l public.leave_requests;
begin
  select * into l from public.leave_requests where id = _id;
  if not found or not public.has_business_permission(l.business_id, 'leave.approve', l.branch_id) then
    raise exception 'You are not allowed to decide this leave';
  end if;
  if l.status <> 'pending' then raise exception 'This leave was already decided'; end if;
  if public.is_my_staff(l.staff_id) and not public.can_manage_business(l.business_id) then
    raise exception 'You cannot approve your own leave';
  end if;
  update public.leave_requests set status = case when _approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = left(coalesce(_note, ''), 300)
  where id = _id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), l.business_id, case when _approve then 'leave.approved' else 'leave.rejected' end,
    jsonb_build_object('from', l.start_date, 'to', l.end_date, 'type', l.leave_type));
end $$;
revoke execute on function public.decide_leave(uuid, boolean, text) from public, anon;
grant execute on function public.decide_leave(uuid, boolean, text) to authenticated;

-- ---------- 12. Staff workspace list ----------
create or replace function public.my_workplaces()
returns table (
  staff_id uuid, business_id text, business_name text, bid text, full_name text, job_title text,
  role_name text, permissions text[], role_scope text, branch_id uuid, branch_name text,
  shift_name text, shift_start time, shift_end time, timezone text, must_change_password boolean
)
language sql stable security definer set search_path = public as $$
  select s.id, b.id, b.name, b.bid, s.full_name, s.job_title, r.name, coalesce(r.permissions, '{}'),
    coalesce(r.scope, 'business'), s.branch_id, br.name, sh.name, sh.start_time, sh.end_time, b.timezone, s.must_change_password
  from public.staff_members s
  join public.businesses b on b.id = s.business_id
  left join public.business_roles r on r.id = s.role_id
  left join public.branches br on br.id = s.branch_id
  left join public.shifts sh on sh.id = s.shift_id and sh.is_active
  where s.user_id = auth.uid() and s.status = 'active' and b.account_status not in ('suspended','archived')
  order by b.name
$$;
revoke execute on function public.my_workplaces() from public, anon;
grant execute on function public.my_workplaces() to authenticated;

-- ---------- 13. Activity log ----------
create or replace function public.log_people_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare kind text; rec jsonb; verb text;
begin
  kind := case tg_table_name when 'staff_members' then 'staff' when 'business_roles' then 'role' else 'shift' end;
  verb := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
  rec := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), rec->>'business_id', kind || '.' || verb,
    jsonb_strip_nulls(jsonb_build_object('name', coalesce(rec->>'full_name', rec->>'name'), 'status', rec->>'status')));
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function public.log_people_change() from public, anon, authenticated;
create trigger staff_members_audit after insert or update or delete on public.staff_members
  for each row execute function public.log_people_change();
create trigger business_roles_audit after insert or update or delete on public.business_roles
  for each row execute function public.log_people_change();
create trigger shifts_audit after insert or update or delete on public.shifts
  for each row execute function public.log_people_change();