-- Staff appreciation reviews & employee recognition

insert into public.permission_catalog (key, module, label, position) values
  ('appreciation.view', 'Staff appreciation', 'See all staff appreciation reviews and reports', 11),
  ('appreciation.manage', 'Staff appreciation', 'Manage employee QR codes, appreciation settings and awards', 12)
on conflict (key) do nothing;

create or replace function public.new_appreciation_code()
returns text language sql volatile set search_path = public as $$
  select substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)
$$;

alter table public.staff_members
  add column designation text not null default '' check (char_length(designation) <= 80),
  add column display_name text not null default '' check (char_length(display_name) <= 80),
  add column team_name text not null default '' check (char_length(team_name) <= 80),
  add column reports_to uuid references public.staff_members(id) on delete set null,
  add column photo_url text not null default '' check (
    char_length(photo_url) <= 300000 and (photo_url = '' or photo_url ~ '^https://' or photo_url ~ '^data:image/(png|jpeg|webp);base64,')),
  add column show_photo boolean not null default false,
  add column appreciation_enabled boolean not null default true,
  add column appreciation_code text not null default public.new_appreciation_code();
create unique index staff_members_appreciation_code_key on public.staff_members (appreciation_code);

-- ---------- Settings ----------
create table public.appreciation_settings (
  business_id text primary key references public.businesses(id) on delete cascade,
  enabled boolean not null default true,
  staff_can_view boolean not null default true,
  staff_see_customer_name boolean not null default false,
  allow_multiple boolean not null default true,
  intro_text text not null default '' check (char_length(intro_text) <= 300),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.appreciation_settings to authenticated;
grant all on public.appreciation_settings to service_role;
alter table public.appreciation_settings enable row level security;
create policy "Appreciation viewers read settings" on public.appreciation_settings for select to authenticated
  using (public.has_any_business_permission(business_id, array['appreciation.view','appreciation.manage'], null));
create policy "Appreciation managers add settings" on public.appreciation_settings for insert to authenticated
  with check (public.has_business_permission(business_id, 'appreciation.manage', null));
create policy "Appreciation managers edit settings" on public.appreciation_settings for update to authenticated
  using (public.has_business_permission(business_id, 'appreciation.manage', null))
  with check (public.has_business_permission(business_id, 'appreciation.manage', null));
create trigger appreciation_settings_touch before update on public.appreciation_settings
  for each row execute function public.touch_updated_at();

-- ---------- Appreciation reviews ----------
create table public.staff_appreciations (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid references public.staff_members(id) on delete set null,
  experience_id uuid not null,
  is_primary boolean not null default true,
  branch_id uuid references public.branches(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  staff_name text not null default '',
  designation text not null default '',
  job_title text not null default '',
  branch_name text not null default '',
  department_name text not null default '',
  qr_code text not null default '',
  rating smallint not null check (rating between 1 and 5),
  helpfulness smallint check (helpfulness between 1 and 5),
  professionalism smallint check (professionalism between 1 and 5),
  communication smallint check (communication between 1 and 5),
  satisfaction smallint check (satisfaction between 1 and 5),
  message text not null default '' check (char_length(message) <= 2000),
  service_comment text not null default '' check (char_length(service_comment) <= 1000),
  service_reference text not null default '' check (char_length(service_reference) <= 80),
  customer_name text not null default '' check (char_length(customer_name) <= 120),
  customer_phone text not null default '' check (char_length(customer_phone) <= 30),
  customer_email text not null default '' check (char_length(customer_email) <= 255),
  contact_consent boolean not null default false,
  share_consent boolean not null default false,
  ai_polished boolean not null default false,
  status text not null default 'new' check (status in ('new','seen')),
  internal_note text not null default '' check (char_length(internal_note) <= 1000),
  visitor_hash text not null default '',
  created_at timestamptz not null default now()
);
create index staff_appreciations_business_idx on public.staff_appreciations (business_id, created_at desc);
create index staff_appreciations_staff_idx on public.staff_appreciations (staff_id, created_at desc);
create index staff_appreciations_visitor_idx on public.staff_appreciations (business_id, visitor_hash, created_at desc);
grant select on public.staff_appreciations to authenticated;
grant all on public.staff_appreciations to service_role;
alter table public.staff_appreciations enable row level security;
create policy "Appreciation viewers read reviews" on public.staff_appreciations for select to authenticated
  using (public.has_any_business_permission(business_id, array['appreciation.view','appreciation.manage'], branch_id));

-- ---------- QR scan counts ----------
create table public.appreciation_qr_stats (
  staff_id uuid primary key references public.staff_members(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  scans int not null default 0,
  last_scan_at timestamptz
);
grant select on public.appreciation_qr_stats to authenticated;
grant all on public.appreciation_qr_stats to service_role;
alter table public.appreciation_qr_stats enable row level security;
create policy "Appreciation viewers read scan counts" on public.appreciation_qr_stats for select to authenticated
  using (public.has_any_business_permission(business_id, array['appreciation.view','appreciation.manage','staff.manage'], null));

-- ---------- Awards ----------
create table public.staff_awards (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  award_type text not null check (award_type in ('employee_of_month','employee_of_quarter','employee_of_year','customer_appreciation','service_excellence','team_recognition','other')),
  title text not null default '' check (char_length(title) <= 80),
  period_label text not null default '' check (char_length(period_label) <= 40),
  reason text not null check (char_length(reason) between 3 and 600),
  points int not null default 0 check (points between 0 and 10000),
  staff_name text not null default '',
  designation text not null default '',
  awarded_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index staff_awards_business_idx on public.staff_awards (business_id, created_at desc);
create index staff_awards_staff_idx on public.staff_awards (staff_id);
grant select, insert, delete on public.staff_awards to authenticated;
grant all on public.staff_awards to service_role;
alter table public.staff_awards enable row level security;
create policy "Managers and the winner see awards" on public.staff_awards for select to authenticated
  using (public.is_my_staff(staff_id) or public.has_any_business_permission(business_id, array['appreciation.view','appreciation.manage'], null));
create policy "Appreciation managers give awards" on public.staff_awards for insert to authenticated
  with check (public.has_business_permission(business_id, 'appreciation.manage', null));
create policy "Appreciation managers remove awards" on public.staff_awards for delete to authenticated
  using (public.has_business_permission(business_id, 'appreciation.manage', null));

create or replace function public.staff_awards_fill()
returns trigger language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select full_name, display_name, designation, job_title, business_id into m from public.staff_members where id = new.staff_id;
  if not found or m.business_id <> new.business_id then raise exception 'This employee is not part of this business'; end if;
  new.staff_name := coalesce(nullif(m.display_name, ''), m.full_name);
  new.designation := coalesce(nullif(m.designation, ''), m.job_title);
  new.awarded_by := auth.uid();
  return new;
end $$;
revoke execute on function public.staff_awards_fill() from public, anon, authenticated;
create trigger staff_awards_fill before insert on public.staff_awards for each row execute function public.staff_awards_fill();

create or replace function public.log_award_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare rec public.staff_awards;
begin
  rec := case when tg_op = 'DELETE' then old else new end;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), rec.business_id, case when tg_op = 'DELETE' then 'award.deleted' else 'award.created' end,
    jsonb_build_object('name', rec.staff_name, 'award', rec.award_type, 'period', rec.period_label, 'points', rec.points));
  return rec;
end $$;
revoke execute on function public.log_award_change() from public, anon, authenticated;
create trigger staff_awards_audit after insert or delete on public.staff_awards for each row execute function public.log_award_change();

-- ---------- Public page data (visitors) ----------
create or replace function public.appreciation_page(_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s record; v_enabled boolean := true; v_multi boolean := true; v_intro text := ''; others jsonb := '[]'::jsonb;
begin
  if _code is null or _code !~ '^[a-f0-9]{12}$' then return null; end if;
  select m.id, m.business_id, m.full_name, m.display_name, m.designation, m.job_title, m.status, m.appreciation_enabled,
         m.show_photo, m.photo_url, b.name as business_name, b.logo_url, b.account_status,
         coalesce(br.name, '') as branch_name, coalesce(d.name, '') as department_name
    into s
    from public.staff_members m
    join public.businesses b on b.id = m.business_id
    left join public.branches br on br.id = m.branch_id
    left join public.departments d on d.id = m.department_id
   where m.appreciation_code = _code;
  if not found or s.status not in ('active','invited') or not s.appreciation_enabled or s.account_status in ('suspended','archived') then
    return null;
  end if;
  select a.enabled, a.allow_multiple, a.intro_text into v_enabled, v_multi, v_intro
    from public.appreciation_settings a where a.business_id = s.business_id;
  if not found then v_enabled := true; v_multi := true; v_intro := ''; end if;
  if not v_enabled then return null; end if;
  if v_multi then
    select coalesce(jsonb_agg(jsonb_build_object(
             'code', o.appreciation_code,
             'name', coalesce(nullif(o.display_name, ''), o.full_name),
             'designation', coalesce(nullif(o.designation, ''), o.job_title)) order by coalesce(nullif(o.display_name, ''), o.full_name)), '[]'::jsonb)
      into others
      from (select * from public.staff_members
             where business_id = s.business_id and id <> s.id and status in ('active','invited') and appreciation_enabled
             order by full_name limit 80) o;
  end if;
  return jsonb_build_object(
    'business_id', s.business_id,
    'business_name', s.business_name,
    'logo_url', s.logo_url,
    'branch_name', s.branch_name,
    'intro_text', coalesce(v_intro, ''),
    'allow_multiple', v_multi,
    'staff', jsonb_build_object(
      'code', _code,
      'name', coalesce(nullif(s.display_name, ''), s.full_name),
      'designation', s.designation,
      'job_title', s.job_title,
      'department', s.department_name,
      'photo', case when s.show_photo then s.photo_url else '' end),
    'others', others);
end $$;
revoke execute on function public.appreciation_page(text) from public;
grant execute on function public.appreciation_page(text) to anon, authenticated;

create or replace function public.record_appreciation_scan(_code text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if _code is null or _code !~ '^[a-f0-9]{12}$' then return; end if;
  insert into public.appreciation_qr_stats (staff_id, business_id, scans, last_scan_at)
  select id, business_id, 1, now() from public.staff_members where appreciation_code = _code and appreciation_enabled
  on conflict (staff_id) do update set scans = public.appreciation_qr_stats.scans + 1, last_scan_at = now();
end $$;
revoke execute on function public.record_appreciation_scan(text) from public;
grant execute on function public.record_appreciation_scan(text) to anon, authenticated;

create or replace function public.submit_staff_appreciation(
  _code text, _entries jsonb, _customer_name text, _customer_phone text, _customer_email text,
  _contact_consent boolean, _share_consent boolean, _reference text, _ai_polished boolean, _visitor_hash text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  prim record; e jsonb; m record; exp_id uuid := gen_random_uuid(); n int := 0; recent int;
  v_enabled boolean := true; v_multi boolean := true; seen uuid[] := '{}'; k text;
  v_phone text := btrim(coalesce(_customer_phone, '')); v_email text := btrim(coalesce(_customer_email, ''));
begin
  select m2.id, m2.business_id, m2.status, m2.appreciation_enabled, b.account_status into prim
    from public.staff_members m2 join public.businesses b on b.id = m2.business_id
   where m2.appreciation_code = _code;
  if not found or prim.status not in ('active','invited') or not prim.appreciation_enabled or prim.account_status in ('suspended','archived') then
    return 'unavailable';
  end if;
  select a.enabled, a.allow_multiple into v_enabled, v_multi from public.appreciation_settings a where a.business_id = prim.business_id;
  if not found then v_enabled := true; v_multi := true; end if;
  if not v_enabled then return 'unavailable'; end if;

  if _entries is null or jsonb_typeof(_entries) <> 'array' or jsonb_array_length(_entries) < 1 or jsonb_array_length(_entries) > 5 then return 'invalid'; end if;
  if not v_multi and jsonb_array_length(_entries) > 1 then return 'invalid'; end if;
  if (_entries->0->>'code') is distinct from _code then return 'invalid'; end if;
  if char_length(btrim(coalesce(_entries->0->>'message', ''))) < 5 then return 'invalid'; end if;
  if (v_phone <> '' or v_email <> '') and not coalesce(_contact_consent, false) then return 'invalid'; end if;
  if char_length(coalesce(_customer_name, '')) > 120 or char_length(v_phone) > 30 or char_length(v_email) > 255
     or char_length(coalesce(_reference, '')) > 80 or char_length(coalesce(_visitor_hash, '')) > 128 then
    return 'invalid';
  end if;

  select count(distinct experience_id) into recent from public.staff_appreciations
   where business_id = prim.business_id and visitor_hash = coalesce(_visitor_hash, '') and created_at > now() - interval '10 minutes';
  if recent >= 5 then return 'limited'; end if;
  if exists (select 1 from public.staff_appreciations
              where staff_id = prim.id and visitor_hash = coalesce(_visitor_hash, '')
                and message = btrim(coalesce(_entries->0->>'message', '')) and created_at > now() - interval '24 hours') then
    return 'duplicate';
  end if;

  -- Validate every entry before saving anything.
  for e in select value from jsonb_array_elements(_entries) loop
    if jsonb_typeof(e) <> 'object' then return 'invalid'; end if;
    select id, status, appreciation_enabled into m from public.staff_members
     where appreciation_code = e->>'code' and business_id = prim.business_id;
    if not found or m.status not in ('active','invited') or not m.appreciation_enabled or m.id = any(seen) then return 'invalid'; end if;
    seen := seen || m.id;
    if coalesce(e->>'rating', '') !~ '^[1-5]$' then return 'invalid'; end if;
    foreach k in array array['helpfulness','professionalism','communication','satisfaction'] loop
      if (e->>k) is not null and (e->>k) !~ '^[1-5]$' then return 'invalid'; end if;
    end loop;
    if char_length(coalesce(e->>'message', '')) > 2000 or char_length(coalesce(e->>'service_comment', '')) > 1000 then return 'invalid'; end if;
  end loop;

  for e in select value from jsonb_array_elements(_entries) loop
    insert into public.staff_appreciations (
      business_id, staff_id, experience_id, is_primary, branch_id, department_id, staff_name, designation, job_title,
      branch_name, department_name, qr_code, rating, helpfulness, professionalism, communication, satisfaction,
      message, service_comment, service_reference, customer_name, customer_phone, customer_email,
      contact_consent, share_consent, ai_polished, visitor_hash)
    select sm.business_id, sm.id, exp_id, n = 0, sm.branch_id, sm.department_id,
      coalesce(nullif(sm.display_name, ''), sm.full_name), coalesce(nullif(sm.designation, ''), sm.job_title), sm.job_title,
      coalesce(br.name, ''), coalesce(d.name, ''), case when n = 0 then _code else '' end,
      (e->>'rating')::smallint, (e->>'helpfulness')::smallint, (e->>'professionalism')::smallint,
      (e->>'communication')::smallint, (e->>'satisfaction')::smallint,
      btrim(coalesce(e->>'message', '')), btrim(coalesce(e->>'service_comment', '')), btrim(coalesce(_reference, '')),
      btrim(coalesce(_customer_name, '')),
      case when coalesce(_contact_consent, false) then v_phone else '' end,
      case when coalesce(_contact_consent, false) then v_email else '' end,
      coalesce(_contact_consent, false) and (v_phone <> '' or v_email <> ''),
      coalesce(_share_consent, false), coalesce(_ai_polished, false), coalesce(_visitor_hash, '')
    from public.staff_members sm
    left join public.branches br on br.id = sm.branch_id
    left join public.departments d on d.id = sm.department_id
    where sm.appreciation_code = e->>'code' and sm.business_id = prim.business_id;
    n := n + 1;
  end loop;
  return 'ok';
end $$;
revoke execute on function public.submit_staff_appreciation(text, jsonb, text, text, text, boolean, boolean, text, boolean, text) from public;
grant execute on function public.submit_staff_appreciation(text, jsonb, text, text, text, boolean, boolean, text, boolean, text) to anon, authenticated;

-- ---------- Employee's own view ----------
create or replace function public.my_appreciations(_staff_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_business text; v_view boolean := true; v_names boolean := false; rows jsonb;
begin
  select business_id into v_business from public.staff_members where id = _staff_id and user_id = auth.uid() and status = 'active';
  if not found then return jsonb_build_object('allowed', false, 'rows', '[]'::jsonb); end if;
  select a.staff_can_view, a.staff_see_customer_name into v_view, v_names from public.appreciation_settings a where a.business_id = v_business;
  if not found then v_view := true; v_names := false; end if;
  if not v_view then return jsonb_build_object('allowed', false, 'rows', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'created_at', x.created_at, 'rating', x.rating, 'helpfulness', x.helpfulness,
           'professionalism', x.professionalism, 'communication', x.communication, 'satisfaction', x.satisfaction,
           'message', x.message, 'service_comment', x.service_comment, 'designation', x.designation,
           'customer_name', case when v_names then x.customer_name else '' end) order by x.created_at desc), '[]'::jsonb)
    into rows
    from (select * from public.staff_appreciations where staff_id = _staff_id order by created_at desc limit 500) x;
  return jsonb_build_object('allowed', true, 'rows', rows);
end $$;
revoke execute on function public.my_appreciations(uuid) from public, anon;
grant execute on function public.my_appreciations(uuid) to authenticated;

-- ---------- Manager actions ----------
create or replace function public.mark_appreciation(_id uuid, _status text, _note text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare r record;
begin
  select business_id, branch_id into r from public.staff_appreciations where id = _id;
  if not found or not public.has_business_permission(r.business_id, 'appreciation.manage', r.branch_id) then
    raise exception 'You can''t change this appreciation';
  end if;
  if _status not in ('new','seen') or char_length(coalesce(_note, '')) > 1000 then raise exception 'Invalid values'; end if;
  update public.staff_appreciations set status = _status, internal_note = btrim(coalesce(_note, '')) where id = _id;
end $$;
revoke execute on function public.mark_appreciation(uuid, text, text) from public, anon;
grant execute on function public.mark_appreciation(uuid, text, text) to authenticated;

create or replace function public.set_appreciation_qr(_staff_id uuid, _enabled boolean, _regenerate boolean)
returns text language plpgsql volatile security definer set search_path = public as $$
declare r record; v_code text;
begin
  select business_id, branch_id, appreciation_code into r from public.staff_members where id = _staff_id;
  if not found or not public.has_any_business_permission(r.business_id, array['appreciation.manage','staff.manage'], r.branch_id) then
    raise exception 'You can''t change this QR code';
  end if;
  v_code := case when coalesce(_regenerate, false) then public.new_appreciation_code() else r.appreciation_code end;
  update public.staff_members set appreciation_enabled = coalesce(_enabled, true), appreciation_code = v_code where id = _staff_id;
  return v_code;
end $$;
revoke execute on function public.set_appreciation_qr(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_appreciation_qr(uuid, boolean, boolean) to authenticated;

alter table public.businesses
  add column if not exists tool_overrides jsonb not null default '{}'::jsonb
  check (jsonb_typeof(tool_overrides) = 'object' and pg_column_size(tool_overrides) <= 4000);
comment on column public.businesses.tool_overrides is 'Owner menu choices: {"<tool id>": true|false} on top of the business-type defaults';

create or replace function public.staff_performance(_business_id text, _from date, _to date)
returns table (
  staff_id uuid, name text, designation text, status text,
  appreciations int, appreciation_avg numeric,
  review_drafts int, review_avg numeric,
  feedback_count int, feedback_avg numeric,
  days_present int, late_days int, flagged_days int
)
language plpgsql stable security definer set search_path = public as $$
declare
  see_all boolean;
  tz text;
begin
  if auth.uid() is null then return; end if;
  if _from is null or _to is null or _to < _from or _to - _from > 366 then
    raise exception 'Choose a date range of up to one year';
  end if;
  see_all := public.has_any_business_permission(_business_id, array['staff.view','staff.manage','appreciation.view','appreciation.manage']);
  select coalesce(nullif(b.timezone, ''), 'Asia/Kolkata') into tz from public.businesses b where b.id = _business_id;
  if tz is null then return; end if;

  return query
  with team as (
    select s.id, s.full_name, s.display_name, coalesce(nullif(s.designation, ''), s.job_title) as des, s.status as st
    from public.staff_members s
    where s.business_id = _business_id
      and s.status <> 'revoked'
      and (see_all or (s.user_id = auth.uid() and s.status = 'active'))
  ),
  names as (
    select t.id, lower(btrim(t.full_name)) as n from team t
    union select t.id, lower(btrim(t.display_name)) from team t where btrim(t.display_name) <> ''
  ),
  ap as (
    select a.staff_id as sid, count(*)::int as c, round(avg(a.rating)::numeric, 2) as av
    from public.staff_appreciations a
    where a.business_id = _business_id and a.staff_id in (select id from team)
      and (a.created_at at time zone tz)::date between _from and _to
    group by a.staff_id
  ),
  rd as (
    select nm.id as sid, count(distinct d.id)::int as c, round(avg(d.rating)::numeric, 2) as av
    from public.review_drafts d join names nm on nm.n = lower(btrim(d.staff_name))
    where d.business_id = _business_id and btrim(d.staff_name) <> ''
      and (d.created_at at time zone tz)::date between _from and _to
    group by nm.id
  ),
  fb as (
    select nm.id as sid, count(distinct f.id)::int as c, round(avg(f.rating)::numeric, 2) as av
    from public.feedback f join names nm on nm.n = lower(btrim(f.staff_name))
    where f.business_id = _business_id and btrim(f.staff_name) <> ''
      and (f.created_at at time zone tz)::date between _from and _to
    group by nm.id
  ),
  att as (
    select r.staff_id as sid,
      count(*) filter (where r.review_status <> 'rejected')::int as present,
      count(*) filter (where 'late' = any(r.flags) and r.review_status <> 'rejected')::int as late,
      count(*) filter (where r.review_status = 'flagged')::int as flagged
    from public.attendance_records r
    where r.business_id = _business_id and r.staff_id in (select id from team)
      and r.work_date between _from and _to
    group by r.staff_id
  )
  select t.id, coalesce(nullif(btrim(t.display_name), ''), t.full_name), t.des, t.st,
    coalesce(ap.c, 0), ap.av, coalesce(rd.c, 0), rd.av, coalesce(fb.c, 0), fb.av,
    coalesce(att.present, 0), coalesce(att.late, 0), coalesce(att.flagged, 0)
  from team t
  left join ap on ap.sid = t.id
  left join rd on rd.sid = t.id
  left join fb on fb.sid = t.id
  left join att on att.sid = t.id
  order by t.full_name;
end $$;
revoke execute on function public.staff_performance(text, date, date) from public, anon;
grant execute on function public.staff_performance(text, date, date) to authenticated;