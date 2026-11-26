alter table public.staff_appreciations
  add column if not exists service_quality smallint check (service_quality between 1 and 5),
  add column if not exists qr_code_id uuid,
  add column if not exists moderation_reason text not null default '' check (char_length(moderation_reason) <= 300),
  add column if not exists moderated_by uuid,
  add column if not exists moderated_at timestamptz;
alter table public.staff_appreciations drop constraint if exists staff_appreciations_status_check;
alter table public.staff_appreciations add constraint staff_appreciations_status_check check (status in ('new','seen','hidden'));

create table public.staff_qr_codes (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid references public.staff_members(id) on delete set null,
  code text not null unique check (code ~ '^[a-f0-9]{12}$'),
  status text not null default 'active' check (status in ('active','retired')),
  created_at timestamptz not null default now(),
  created_by uuid,
  retired_at timestamptz,
  retired_by uuid
);
create unique index staff_qr_codes_one_active on public.staff_qr_codes (staff_id) where status = 'active';
create index staff_qr_codes_business_idx on public.staff_qr_codes (business_id, created_at desc);
grant select on public.staff_qr_codes to authenticated;
grant all on public.staff_qr_codes to service_role;
alter table public.staff_qr_codes enable row level security;
create policy "QR viewers read code history" on public.staff_qr_codes for select to authenticated
  using (public.has_any_business_permission(business_id, array['appreciation.view','appreciation.manage','staff.manage'], null));

insert into public.staff_qr_codes (business_id, staff_id, code)
select business_id, id, appreciation_code from public.staff_members
on conflict (code) do nothing;

update public.staff_appreciations a set qr_code_id = q.id
  from public.staff_qr_codes q
 where a.qr_code <> '' and q.code = a.qr_code and a.qr_code_id is null;
alter table public.staff_appreciations
  add constraint staff_appreciations_qr_code_id_fkey foreign key (qr_code_id) references public.staff_qr_codes(id) on delete set null;
create index if not exists staff_appreciations_qr_idx on public.staff_appreciations (qr_code_id);

-- QR codes change only through set_appreciation_qr and are never reused.
create or replace function public.staff_qr_code_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    while exists (select 1 from public.staff_qr_codes where code = new.appreciation_code)
       or exists (select 1 from public.staff_members where appreciation_code = new.appreciation_code) loop
      new.appreciation_code := public.new_appreciation_code();
    end loop;
    return new;
  end if;
  if new.appreciation_code is distinct from old.appreciation_code then
    if coalesce(current_setting('app.staff_qr_change', true), '') <> 'on' then
      raise exception 'QR codes can only be replaced with the New code action';
    end if;
    if exists (select 1 from public.staff_qr_codes where code = new.appreciation_code) then
      raise exception 'This QR code was used before and can''t be assigned again';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.staff_qr_code_guard() from public, anon, authenticated;
create trigger staff_qr_code_guard before insert or update of appreciation_code on public.staff_members
  for each row execute function public.staff_qr_code_guard();

create or replace function public.staff_qr_code_record()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.appreciation_code is not distinct from old.appreciation_code then return new; end if;
    update public.staff_qr_codes set status = 'retired', retired_at = now(), retired_by = auth.uid()
     where code = old.appreciation_code and status = 'active';
  end if;
  insert into public.staff_qr_codes (business_id, staff_id, code, created_by)
  values (new.business_id, new.id, new.appreciation_code, auth.uid())
  on conflict (code) do nothing;
  return new;
end $$;
revoke execute on function public.staff_qr_code_record() from public, anon, authenticated;
create trigger staff_qr_code_record after insert or update of appreciation_code on public.staff_members
  for each row execute function public.staff_qr_code_record();

create or replace function public.set_appreciation_qr(_staff_id uuid, _enabled boolean, _regenerate boolean)
returns text language plpgsql security definer set search_path = public as $$
declare r record; v_code text; v_regen boolean := coalesce(_regenerate, false); v_enabled boolean := coalesce(_enabled, true);
begin
  select business_id, branch_id, appreciation_code, appreciation_enabled, coalesce(nullif(display_name, ''), full_name) as name
    into r from public.staff_members where id = _staff_id;
  if not found or not public.has_any_business_permission(r.business_id, array['appreciation.manage','staff.manage'], r.branch_id) then
    raise exception 'You can''t change this QR code';
  end if;
  v_code := r.appreciation_code;
  if v_regen then
    loop
      v_code := public.new_appreciation_code();
      exit when not exists (select 1 from public.staff_qr_codes where code = v_code)
            and not exists (select 1 from public.staff_members where appreciation_code = v_code);
    end loop;
    perform set_config('app.staff_qr_change', 'on', true);
  end if;
  update public.staff_members set appreciation_enabled = v_enabled, appreciation_code = v_code where id = _staff_id;
  perform set_config('app.staff_qr_change', 'off', true);
  if v_regen or v_enabled is distinct from r.appreciation_enabled then
    insert into public.audit_logs (actor_id, business_id, action, details)
    values (auth.uid(), r.business_id,
      case when v_regen then 'staff_qr.regenerated' when v_enabled then 'staff_qr.enabled' else 'staff_qr.disabled' end,
      jsonb_build_object('staff_id', _staff_id, 'name', r.name));
  end if;
  return v_code;
end $$;
revoke execute on function public.set_appreciation_qr(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_appreciation_qr(uuid, boolean, boolean) to authenticated;

-- Moderation: hide/unhide with a reason, never self-moderate, always logged.
create or replace function public.moderate_appreciation(_id uuid, _status text, _note text, _reason text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare r record; v_reason text := btrim(coalesce(_reason, ''));
begin
  select business_id, branch_id, staff_id, staff_name, status into r from public.staff_appreciations where id = _id;
  if not found or not public.has_business_permission(r.business_id, 'appreciation.manage', r.branch_id) then
    raise exception 'You can''t change this appreciation';
  end if;
  if exists (select 1 from public.staff_members where id = r.staff_id and user_id = auth.uid()) then
    raise exception 'You can''t moderate reviews about yourself';
  end if;
  if _status not in ('new','seen','hidden') or char_length(coalesce(_note, '')) > 1000 or char_length(v_reason) > 300 then
    raise exception 'Invalid values';
  end if;
  if _status = 'hidden' and char_length(v_reason) < 3 then raise exception 'Give a reason for hiding this review'; end if;
  update public.staff_appreciations
     set status = _status,
         internal_note = btrim(coalesce(_note, '')),
         moderation_reason = case when _status = 'hidden' then v_reason when r.status = 'hidden' then '' else moderation_reason end,
         moderated_by = case when _status = 'hidden' or r.status = 'hidden' then auth.uid() else moderated_by end,
         moderated_at = case when _status = 'hidden' or r.status = 'hidden' then now() else moderated_at end
   where id = _id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), r.business_id,
    case when _status = 'hidden' and r.status <> 'hidden' then 'appreciation.hidden'
         when r.status = 'hidden' and _status <> 'hidden' then 'appreciation.unhidden'
         else 'appreciation.updated' end,
    jsonb_build_object('appreciation_id', _id, 'staff_id', r.staff_id, 'name', r.staff_name, 'from', r.status, 'to', _status, 'reason', v_reason));
end $$;
revoke execute on function public.moderate_appreciation(uuid, text, text, text) from public, anon;
grant execute on function public.moderate_appreciation(uuid, text, text, text) to authenticated;

create or replace function public.mark_appreciation(_id uuid, _status text, _note text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if _status not in ('new','seen') then raise exception 'Invalid values'; end if;
  perform public.moderate_appreciation(_id, _status, _note, '');
end $$;
revoke execute on function public.mark_appreciation(uuid, text, text) from public, anon;
grant execute on function public.mark_appreciation(uuid, text, text) to authenticated;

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
           'service_quality', x.service_quality,
           'professionalism', x.professionalism, 'communication', x.communication, 'satisfaction', x.satisfaction,
           'message', x.message, 'service_comment', x.service_comment, 'designation', x.designation,
           'customer_name', case when v_names then x.customer_name else '' end) order by x.created_at desc), '[]'::jsonb)
    into rows
    from (select * from public.staff_appreciations
           where staff_id = _staff_id and business_id = v_business and status <> 'hidden'
           order by created_at desc limit 500) x;
  return jsonb_build_object('allowed', true, 'rows', rows);
end $$;
revoke execute on function public.my_appreciations(uuid) from public, anon;
grant execute on function public.my_appreciations(uuid) to authenticated;

create or replace function public.submit_staff_appreciation(
  _code text, _entries jsonb, _customer_name text, _customer_phone text, _customer_email text,
  _contact_consent boolean, _share_consent boolean, _reference text, _ai_polished boolean, _visitor_hash text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  prim record; e jsonb; m record; exp_id uuid := gen_random_uuid(); n int := 0; recent int;
  v_enabled boolean := true; v_multi boolean := true; seen uuid[] := '{}'; k text; v_qr uuid;
  v_phone text := btrim(coalesce(_customer_phone, '')); v_email text := btrim(coalesce(_customer_email, ''));
begin
  if _code is null or _code !~ '^[a-f0-9]{12}$' then return 'unavailable'; end if;
  select m2.id, m2.business_id, m2.status, m2.appreciation_enabled, b.account_status into prim
    from public.staff_members m2 join public.businesses b on b.id = m2.business_id
   where m2.appreciation_code = _code;
  if not found or prim.status not in ('active','invited') or not prim.appreciation_enabled or prim.account_status in ('suspended','archived') then
    return 'unavailable';
  end if;
  select q.id into v_qr from public.staff_qr_codes q where q.code = _code and q.staff_id = prim.id and q.status = 'active';
  if v_qr is null then return 'unavailable'; end if;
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

  for e in select value from jsonb_array_elements(_entries) loop
    if jsonb_typeof(e) <> 'object' then return 'invalid'; end if;
    select id, status, appreciation_enabled into m from public.staff_members
     where appreciation_code = e->>'code' and business_id = prim.business_id;
    if not found or m.status not in ('active','invited') or not m.appreciation_enabled or m.id = any(seen) then return 'invalid'; end if;
    seen := seen || m.id;
    if coalesce(e->>'rating', '') !~ '^[1-5]$' then return 'invalid'; end if;
    foreach k in array array['helpfulness','service_quality','professionalism','communication','satisfaction'] loop
      if (e->>k) is not null and (e->>k) !~ '^[1-5]$' then return 'invalid'; end if;
    end loop;
    if char_length(coalesce(e->>'message', '')) > 2000 or char_length(coalesce(e->>'service_comment', '')) > 1000 then return 'invalid'; end if;
  end loop;

  for e in select value from jsonb_array_elements(_entries) loop
    insert into public.staff_appreciations (
      business_id, staff_id, experience_id, is_primary, branch_id, department_id, staff_name, designation, job_title,
      branch_name, department_name, qr_code, qr_code_id, rating, helpfulness, service_quality, professionalism, communication, satisfaction,
      message, service_comment, service_reference, customer_name, customer_phone, customer_email,
      contact_consent, share_consent, ai_polished, visitor_hash)
    select sm.business_id, sm.id, exp_id, n = 0, sm.branch_id, sm.department_id,
      coalesce(nullif(sm.display_name, ''), sm.full_name), coalesce(nullif(sm.designation, ''), sm.job_title), sm.job_title,
      coalesce(br.name, ''), coalesce(d.name, ''), case when n = 0 then _code else '' end, case when n = 0 then v_qr else null end,
      (e->>'rating')::smallint, (e->>'helpfulness')::smallint, (e->>'service_quality')::smallint, (e->>'professionalism')::smallint,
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
    where a.business_id = _business_id and a.staff_id in (select id from team) and a.status <> 'hidden'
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

select public.apply_view_as_policies('staff_qr_codes', true);
create trigger admin_access_log after insert or update or delete on public.staff_qr_codes
  for each row execute function public.log_admin_access_write();