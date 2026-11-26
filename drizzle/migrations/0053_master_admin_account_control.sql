create table public.account_controls (
  user_id uuid primary key,
  status text not null default 'active' check (status in ('active','deactivated','suspended','blocked')),
  reason text not null default '' check (char_length(reason) <= 500),
  changed_by uuid,
  changed_at timestamptz not null default now()
);
grant select on public.account_controls to authenticated;
grant all on public.account_controls to service_role;
alter table public.account_controls enable row level security;
create policy "platform admins read account controls" on public.account_controls for select to authenticated
  using (public.has_platform_permission('businesses.view') or user_id = auth.uid());

create table public.admin_access_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null,
  target_type text not null check (target_type in ('business','organization')),
  target_id text not null check (char_length(target_id) between 1 and 60),
  target_label text not null default '',
  reason text not null check (char_length(trim(reason)) between 5 and 500),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  end_reason text not null default '',
  ip text not null default '',
  user_agent text not null default ''
);
create index admin_access_sessions_open_idx on public.admin_access_sessions (admin_id) where ended_at is null;
create index admin_access_sessions_target_idx on public.admin_access_sessions (target_type, target_id);
grant select on public.admin_access_sessions to authenticated;
grant all on public.admin_access_sessions to service_role;
alter table public.admin_access_sessions enable row level security;
create policy "admins read admin access sessions" on public.admin_access_sessions for select to authenticated
  using (admin_id = auth.uid() or public.has_platform_permission('activity.view'));

create table public.admin_access_actions (
  id bigserial primary key,
  session_id uuid not null references public.admin_access_sessions(id) on delete cascade,
  admin_id uuid not null,
  target_type text not null,
  target_id text not null,
  table_name text not null,
  operation text not null,
  row_ref text not null default '',
  created_at timestamptz not null default now()
);
create index admin_access_actions_session_idx on public.admin_access_actions (session_id, created_at desc);
grant select on public.admin_access_actions to authenticated;
grant all on public.admin_access_actions to service_role;
grant usage on sequence public.admin_access_actions_id_seq to service_role;
alter table public.admin_access_actions enable row level security;
create policy "admins read admin access actions" on public.admin_access_actions for select to authenticated
  using (admin_id = auth.uid() or public.has_platform_permission('activity.view'));

create or replace function public.admin_access_active(_type text, _id text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and exists (
    select 1 from public.admin_access_sessions s
    where s.admin_id = auth.uid() and s.ended_at is null and s.expires_at > now()
      and s.target_type = _type and s.target_id = _id)
    and public.has_platform_permission_for(auth.uid(), 'accounts.access'), false)
$$;
revoke execute on function public.admin_access_active(text, text) from public, anon;
grant execute on function public.admin_access_active(text, text) to authenticated;

create or replace function public.org_role(_group_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when public.admin_access_active('organization', _group_id::text) then 'owner'
    when exists (select 1 from public.business_groups g where g.id = _group_id and g.owner_user_id = auth.uid()) then 'owner'
    else (select m.role from public.organization_members m join public.business_groups g on g.id = m.group_id
          left join auth.users u on u.id = auth.uid()
          where m.group_id = _group_id and m.status = 'active' and g.status = 'active'
            and (m.user_id = auth.uid() or (m.user_id is null and u.email_confirmed_at is not null and lower(m.email) = lower(u.email)))
          limit 1)
  end
$$;

create or replace function public.can_manage_business(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select not public.view_as_active_for(_business_id) and (public.has_role(auth.uid(), 'admin')
    or public.admin_access_active('business', _business_id)
    or exists (
    select 1 from public.businesses b
    where b.id = _business_id
      and b.deleted_at is null
      and b.account_status not in ('suspended','archived')
      and (
        exists (
          select 1 from public.business_owners o
          join auth.users u on u.id = auth.uid()
          where o.business_id = b.id and lower(o.email) = lower(u.email) and u.email_confirmed_at is not null
        )
        or exists (
          select 1 from public.business_members m
          where m.business_id = b.id and m.user_id = auth.uid()
            and m.status = 'active' and m.role in ('owner','manager')
        )
        or public.org_can_manage_business(b.id)
      )
  ))
$$;

create or replace function public.admin_access_start(_admin uuid, _type text, _id text, _reason text, _minutes int, _ip text, _user_agent text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; lbl text;
begin
  if not public.has_platform_permission_for(_admin, 'accounts.access') then raise exception 'Your admin role cannot use Admin Account Access'; end if;
  if length(trim(coalesce(_reason, ''))) < 5 then raise exception 'Write the reason (at least 5 characters)'; end if;
  if _minutes is null or _minutes < 5 or _minutes > 240 then raise exception 'Choose between 5 and 240 minutes'; end if;
  if _type = 'business' then
    select name into lbl from public.businesses where id = _id;
  elsif _type = 'organization' then
    select name into lbl from public.business_groups where id::text = _id and kind in ('agency','enterprise','group');
  else raise exception 'Unknown account type'; end if;
  if lbl is null then raise exception 'Account not found'; end if;
  update public.admin_access_sessions set ended_at = now(), end_reason = 'Replaced by a new session' where admin_id = _admin and ended_at is null;
  update public.view_as_sessions set ended_at = least(now(), expires_at), end_reason = 'Admin Access started', ended_by = _admin where admin_id = _admin and ended_at is null;
  insert into public.admin_access_sessions (admin_id, target_type, target_id, target_label, reason, expires_at, ip, user_agent)
  values (_admin, _type, _id, coalesce(lbl, ''), trim(_reason), now() + make_interval(mins => _minutes), left(coalesce(_ip, ''), 80), left(coalesce(_user_agent, ''), 300))
  returning id into sid;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (_admin, case when _type = 'business' then _id else null end, 'admin_access.started',
    jsonb_build_object('session', sid, 'target_type', _type, 'target', _id, 'label', lbl, 'minutes', _minutes, 'reason', trim(_reason), 'ip', left(coalesce(_ip, ''), 80)));
  return sid;
end $$;
revoke execute on function public.admin_access_start(uuid, text, text, text, int, text, text) from public, anon, authenticated;
grant execute on function public.admin_access_start(uuid, text, text, text, int, text, text) to service_role;

create or replace function public.admin_access_end(_session_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare s public.admin_access_sessions;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  for s in select * from public.admin_access_sessions where ended_at is null
      and (id = _session_id or (_session_id is null and admin_id = auth.uid())) for update loop
    if s.admin_id <> auth.uid() and not (public.has_role(auth.uid(), 'admin') or public.has_platform_permission('admins.manage')) then
      raise exception 'Only the admin who opened it or a Super Admin can end this session';
    end if;
    update public.admin_access_sessions set ended_at = now(), end_reason = case when s.admin_id = auth.uid() then 'Exited' else 'Ended by Super Admin' end where id = s.id;
    insert into public.audit_logs (actor_id, business_id, action, details)
    values (auth.uid(), case when s.target_type = 'business' then s.target_id else null end, 'admin_access.ended',
      jsonb_build_object('session', s.id, 'target_type', s.target_type, 'target', s.target_id,
        'actions', (select count(*) from public.admin_access_actions a where a.session_id = s.id)));
  end loop;
end $$;
revoke execute on function public.admin_access_end(uuid) from public, anon;
grant execute on function public.admin_access_end(uuid) to authenticated;

create or replace function public.my_admin_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(x) from (
    select s.id, s.target_type, s.target_id, s.target_label, s.reason, s.started_at, s.expires_at,
      (select count(*) from public.admin_access_actions a where a.session_id = s.id) as actions
    from public.admin_access_sessions s
    where s.admin_id = auth.uid() and s.ended_at is null and s.expires_at > now()
    order by s.started_at desc limit 1) x
$$;
revoke execute on function public.my_admin_access() from public, anon;
grant execute on function public.my_admin_access() to authenticated;

create or replace function public.log_admin_access_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare s public.admin_access_sessions; r jsonb;
begin
  if auth.uid() is null then return null; end if;
  select * into s from public.admin_access_sessions
    where admin_id = auth.uid() and ended_at is null and expires_at > now() order by started_at desc limit 1;
  if not found then return null; end if;
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.admin_access_actions (session_id, admin_id, target_type, target_id, table_name, operation, row_ref)
  values (s.id, s.admin_id, s.target_type, s.target_id, tg_table_name, lower(tg_op), left(coalesce(r->>'id', r->>'key', r->>'business_id', ''), 80));
  return null;
end $$;
revoke execute on function public.log_admin_access_write() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['businesses','business_team','business_services','branches','departments','staff_members','business_members',
    'business_owners','business_overrides','business_review_settings','review_journeys','review_platforms','review_qr_codes','landing_pages',
    'smart_codes','customers','leads','business_groups','business_group_members','organization_members','organization_departments',
    'organization_permissions','user_permission_overrides','integration_credentials','place_id_records','business_ai_task_settings',
    'marketing_campaigns','products','invoices','quotations','appreciation_settings','booking_settings','shop_settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists admin_access_log on public.%I', t);
      execute format('create trigger admin_access_log after insert or update or delete on public.%I for each row execute function public.log_admin_access_write()', t);
    end if;
  end loop;
end $$;

create or replace function public.admin_people()
returns table (user_id uuid, account_type text, name text, email text, phone text, registered_at timestamptz, last_login timestamptz,
  status text, businesses int, parent text)
language sql stable security definer set search_path = public as $$
  select u.id,
    case
      when exists (select 1 from public.user_roles r where r.user_id = u.id and r.role = 'admin')
        or exists (select 1 from public.platform_admins a where a.user_id = u.id and a.active) then 'platform_admin'
      when exists (select 1 from public.business_groups g where g.owner_user_id = u.id and g.kind = 'enterprise' and g.deleted_at is null) then 'enterprise'
      when exists (select 1 from public.business_groups g where g.owner_user_id = u.id and g.kind = 'agency' and g.deleted_at is null) then 'agency'
      when exists (select 1 from public.owner_accounts o where o.user_id = u.id)
        or exists (select 1 from public.business_members m where m.user_id = u.id and m.role = 'owner' and m.status = 'active')
        or exists (select 1 from public.business_owners bo where lower(bo.email) = lower(u.email) and u.email_confirmed_at is not null) then 'business_owner'
      when exists (select 1 from public.staff_members s where s.user_id = u.id and s.deleted_at is null) then 'staff'
      when exists (select 1 from public.organization_members om where (om.user_id = u.id or lower(om.email) = lower(u.email)) and om.status = 'active')
        or exists (select 1 from public.business_members m where m.user_id = u.id and m.status = 'active') then 'team_member'
      else 'individual' end,
    coalesce(nullif((select o.full_name from public.owner_accounts o where o.user_id = u.id limit 1), ''),
      nullif((select s.full_name from public.staff_members s where s.user_id = u.id and s.deleted_at is null limit 1), ''),
      nullif(u.raw_user_meta_data->>'full_name', ''), nullif(u.raw_user_meta_data->>'name', ''), split_part(coalesce(u.email, ''), '@', 1)),
    coalesce(u.email, ''),
    coalesce(nullif(u.phone, ''), (select o.mobile from public.owner_accounts o where o.user_id = u.id and o.mobile is not null limit 1), ''),
    u.created_at, u.last_sign_in_at,
    coalesce(c.status, case when u.banned_until is not null and u.banned_until > now() then 'blocked' else 'active' end),
    (select count(distinct x.b)::int from (
        select o.business_id b from public.owner_accounts o where o.user_id = u.id
        union select m.business_id from public.business_members m where m.user_id = u.id and m.status = 'active'
        union select bo.business_id from public.business_owners bo where lower(bo.email) = lower(u.email) and u.email_confirmed_at is not null) x),
    coalesce((select g.name from public.organization_members om join public.business_groups g on g.id = om.group_id
        where om.user_id = u.id and om.status = 'active' limit 1), '')
  from auth.users u
  left join public.account_controls c on c.user_id = u.id
$$;
revoke execute on function public.admin_people() from public, anon, authenticated;

create or replace function public.admin_accounts(_type text default '', _status text default '', _q text default '', _limit int default 50, _offset int default 0)
returns table (kind text, account_type text, ref text, account_id text, name text, email text, phone text, status text,
  registered_at timestamptz, last_login timestamptz, plan text, businesses int, parent text, total bigint)
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(_q, '')); pat text; nq text;
begin
  if not (public.has_platform_permission('businesses.view') or public.has_platform_permission('accounts.manage')) then raise exception 'Not allowed'; end if;
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  nq := public.normalise_public_id(q);
  return query
  with rows as (
    select 'person'::text k, p.account_type t, p.user_id::text r,
      (select e.public_id from public.entity_ids e where e.entity_type = 'user' and e.entity_key = p.user_id::text) aid,
      p.name n, p.email em, p.phone ph, p.status st, p.registered_at reg, p.last_login ll, ''::text pl, p.businesses bz, p.parent pa
    from public.admin_people() p
    union all
    select 'organization', g.kind, g.id::text,
      coalesce((select e.public_id from public.entity_ids e where e.entity_type = g.kind and e.entity_key = g.id::text), g.public_id),
      g.name, coalesce(g.contact_email, ''), coalesce(g.phone, ''), case when g.deleted_at is not null then 'deleted' else g.status end,
      g.created_at, (select u.last_sign_in_at from auth.users u where u.id = g.owner_user_id), coalesce(g.plan_id, ''),
      (select count(*)::int from public.business_group_members l where l.group_id = g.id and l.status = 'active'), ''
    from public.business_groups g where g.kind in ('agency','enterprise')
    union all
    select 'business', 'business', b.id,
      coalesce((select e.public_id from public.entity_ids e where e.entity_type = 'business' and e.entity_key = b.id), b.bid),
      b.name, coalesce(b.business_email, ''), coalesce(b.phone, ''), case when b.deleted_at is not null then 'deleted' else b.account_status end,
      b.created_at, null::timestamptz, coalesce(public.business_plan_id(b.id), ''), 1,
      coalesce((select g.name from public.business_group_members l join public.business_groups g on g.id = l.group_id
        where l.business_id = b.id and l.status = 'active' limit 1), '')
    from public.businesses b
  )
  select k, t, r, aid, n, em, ph, st, reg, ll, pl, bz, pa, count(*) over ()
  from rows
  where (coalesce(_type, '') = '' or t = _type)
    and (coalesce(_status, '') = '' or st = _status)
    and (q = '' or n ilike pat or em ilike pat or ph ilike pat or coalesce(aid, '') ilike pat or r = q
         or (nq <> '' and coalesce(aid, '') = nq)
         or (k = 'business' and exists (select 1 from public.businesses b2 where b2.id = r and upper(replace(b2.bid, '-', '')) = nq)))
  order by reg desc nulls last
  limit least(greatest(coalesce(_limit, 50), 1), 500) offset greatest(coalesce(_offset, 0), 0);
end $$;
revoke execute on function public.admin_accounts(text, text, text, int, int) from public, anon;
grant execute on function public.admin_accounts(text, text, text, int, int) to authenticated;

create or replace function public.admin_global_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; util jsonb := '{}'::jsonb; t text; n bigint; storage_bytes bigint := null;
begin
  if not public.has_platform_permission('businesses.view') then raise exception 'Not allowed'; end if;
  foreach t in array array['review_qr_codes','smart_codes','landing_pages','staff_members','customers','review_drafts','invoices','appointments','products','leads'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select count(distinct business_id) from public.%I', t) into n;
      util := util || jsonb_build_object(t, n);
    end if;
  end loop;
  begin
    select sum(coalesce((metadata->>'size')::bigint, 0)) into storage_bytes from storage.objects;
  exception when others then storage_bytes := null;
  end;
  select jsonb_build_object(
    'people', (select coalesce(jsonb_object_agg(account_type, c), '{}'::jsonb) from (select account_type, count(*) c from public.admin_people() group by 1) x),
    'people_status', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) from (select status, count(*) c from public.admin_people() group by 1) x),
    'people_total', (select count(*) from auth.users),
    'businesses', (select count(*) from public.businesses where deleted_at is null),
    'businesses_active', (select count(*) from public.businesses where deleted_at is null and account_status = 'active'),
    'businesses_suspended', (select count(*) from public.businesses where deleted_at is null and account_status = 'suspended'),
    'businesses_inactive', (select count(*) from public.businesses where deleted_at is null and account_status not in ('active','suspended')),
    'agencies', (select count(*) from public.business_groups where kind = 'agency' and deleted_at is null),
    'enterprises', (select count(*) from public.business_groups where kind = 'enterprise' and deleted_at is null),
    'orgs_suspended', (select count(*) from public.business_groups where kind in ('agency','enterprise') and deleted_at is null and status = 'suspended'),
    'employees', (select count(*) from public.staff_members where deleted_at is null),
    'org_members', (select count(*) from public.organization_members where status = 'active'),
    'subs_active', (select count(*) from public.businesses where deleted_at is null and subscription_status = 'active' and (paid_until is null or paid_until >= current_date)),
    'subs_trial', (select count(*) from public.businesses where deleted_at is null and subscription_status = 'demo'),
    'subs_expired', (select count(*) from public.businesses where deleted_at is null and (subscription_status in ('expired','inactive') or (subscription_status = 'active' and paid_until < current_date))),
    'revenue_paise', (select coalesce(sum(amount_paise - coalesce(refunded_paise, 0)), 0) from public.subscription_payments where status = 'paid'),
    'revenue_30d_paise', (select coalesce(sum(amount_paise - coalesce(refunded_paise, 0)), 0) from public.subscription_payments where status = 'paid' and paid_at > now() - interval '30 days'),
    'top_revenue', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select business_id, max(business_name) as name, sum(amount_paise - coalesce(refunded_paise, 0)) as paise
        from public.subscription_payments where status = 'paid' group by business_id order by 3 desc limit 5) x),
    'ai_calls_30d', (select count(*) from public.ai_call_logs where created_at > now() - interval '30 days' and not coalesce(is_test, false)),
    'ai_cost_30d', (select coalesce(sum(est_cost), 0) from public.ai_call_logs where created_at > now() - interval '30 days'),
    'utilization', util,
    'storage_bytes', storage_bytes,
    'admin_access_open', (select count(*) from public.admin_access_sessions where ended_at is null and expires_at > now()),
    'recent_registrations', (select coalesce(jsonb_agg(x order by x.at desc), '[]'::jsonb) from (
        (select 'business' as kind, name, created_at as at from public.businesses order by created_at desc limit 8)
        union all (select kind, name, created_at from public.business_groups where kind in ('agency','enterprise') order by created_at desc limit 8)
        union all (select 'person', coalesce(email, ''), created_at from auth.users order by created_at desc limit 8)
        order by at desc limit 10) x),
    'recent_admin', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
        select l.action, l.created_at, l.business_id, coalesce(u.email, '') as actor
        from public.audit_logs l left join auth.users u on u.id = l.actor_id
        where l.actor_id in (select user_id from public.user_roles where role = 'admin' union select user_id from public.platform_admins where active)
        order by l.created_at desc limit 10) x)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_global_overview() from public, anon;
grant execute on function public.admin_global_overview() to authenticated;

create or replace function public.admin_assign_business(_group_id uuid, _business_id text, _access text default 'manage')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_platform_permission('accounts.manage') then raise exception 'Not allowed'; end if;
  if _access not in ('view','manage') then raise exception 'Unknown access level'; end if;
  if not exists (select 1 from public.business_groups where id = _group_id and kind in ('agency','enterprise') and deleted_at is null) then raise exception 'Organization not found'; end if;
  if not exists (select 1 from public.businesses where id = _business_id and deleted_at is null) then raise exception 'Business not found'; end if;
  insert into public.business_group_members (group_id, business_id, status, access_level, requested_by, decided_by, decided_at)
  values (_group_id, _business_id, 'active', _access, auth.uid(), auth.uid(), now())
  on conflict (group_id, business_id) do update set status = 'active', access_level = excluded.access_level, decided_by = auth.uid(), decided_at = now();
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), _business_id, 'account.assigned_to_org', jsonb_build_object('group', _group_id, 'access', _access));
end $$;
revoke execute on function public.admin_assign_business(uuid, text, text) from public, anon;
grant execute on function public.admin_assign_business(uuid, text, text) to authenticated;

create or replace function public.admin_bulk_access(_scope text, _scope_id text, _business_id text, _keys text[], _mode text, _reason text, _expires timestamptz default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; k text; uids uuid[];
begin
  if not public.has_platform_permission('access.manage') then raise exception 'Not allowed'; end if;
  if _mode not in ('enable','disable','restrict','inherit') then raise exception 'Unknown mode'; end if;
  if _mode <> 'inherit' and length(trim(coalesce(_reason, ''))) < 3 then raise exception 'Add a short reason'; end if;
  if coalesce(cardinality(_keys), 0) = 0 or exists (select 1 from unnest(_keys) x where x not in (select key from public.access_permissions)) then
    raise exception 'Pick permissions from the list'; end if;
  if _scope in ('all_agencies','all_enterprises') then
    foreach k in array _keys loop
      delete from public.organization_permissions p using public.business_groups g
        where p.group_id = g.id and g.kind = case when _scope = 'all_agencies' then 'agency' else 'enterprise' end and g.deleted_at is null
          and p.key = k and not p.set_by_org;
      if _mode <> 'inherit' then
        insert into public.organization_permissions (group_id, key, mode, set_by_org, reason, expires_at, created_by)
        select g.id, k, _mode, false, left(trim(_reason), 300), _expires, auth.uid() from public.business_groups g
        where g.kind = case when _scope = 'all_agencies' then 'agency' else 'enterprise' end and g.deleted_at is null;
      end if;
    end loop;
    select count(*) into n from public.business_groups where kind = case when _scope = 'all_agencies' then 'agency' else 'enterprise' end and deleted_at is null;
  elsif _scope = 'all_businesses' then
    if _mode = 'inherit' then
      delete from public.business_overrides where kind = 'feature' and key = any(_keys);
    else
      insert into public.business_overrides (business_id, kind, key, mode, enabled, reason, expires_at, created_by)
      select b.id, 'feature', k, _mode, _mode = 'enable', left(trim(_reason), 300), _expires, auth.uid()
      from public.businesses b cross join unnest(_keys) k where b.deleted_at is null
      on conflict (business_id, kind, key) do update set mode = excluded.mode, enabled = excluded.enabled, reason = excluded.reason, expires_at = excluded.expires_at, created_by = excluded.created_by;
    end if;
    select count(*) into n from public.businesses where deleted_at is null;
  elsif _scope in ('branch','department','team') then
    if _business_id is null or not exists (select 1 from public.businesses where id = _business_id) then raise exception 'Choose the business'; end if;
    if _mode not in ('restrict','inherit') then raise exception 'Branches, departments and teams can only be restricted or cleared'; end if;
    select coalesce(array_agg(distinct s.user_id), '{}') into uids from public.staff_members s
      where s.business_id = _business_id and s.user_id is not null and s.deleted_at is null
        and case _scope when 'branch' then s.branch_id::text = _scope_id when 'department' then s.department_id::text = _scope_id else s.team_name = _scope_id end;
    if _mode = 'inherit' then
      delete from public.user_permission_overrides where business_id = _business_id and user_id = any(uids) and key = any(_keys);
    else
      insert into public.user_permission_overrides (business_id, user_id, key, mode, reason, expires_at, created_by)
      select _business_id, u, k, 'restrict', left(trim(_reason), 300), _expires, auth.uid() from unnest(uids) u cross join unnest(_keys) k
      on conflict (business_id, user_id, key) do update set reason = excluded.reason, expires_at = excluded.expires_at, created_by = excluded.created_by;
    end if;
    n := cardinality(uids);
  else raise exception 'Unknown scope'; end if;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), _business_id, 'access.bulk_changed', jsonb_build_object('scope', _scope, 'scope_id', _scope_id, 'keys', _keys, 'mode', _mode, 'reason', coalesce(_reason, ''), 'targets', n));
  return n;
end $$;
revoke execute on function public.admin_bulk_access(text, text, text, text[], text, text, timestamptz) from public, anon;
grant execute on function public.admin_bulk_access(text, text, text, text[], text, text, timestamptz) to authenticated;

create or replace function public.admin_backfill_user_ids()
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; u record;
begin
  if not public.has_platform_permission('businesses.view') then return 0; end if;
  for u in select id from auth.users au where not exists (select 1 from public.entity_ids e where e.entity_type = 'user' and e.entity_key = au.id::text) loop
    perform public.assign_entity_id('user', u.id::text, null, null, u.id); n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.admin_backfill_user_ids() from public, anon;
grant execute on function public.admin_backfill_user_ids() to authenticated;