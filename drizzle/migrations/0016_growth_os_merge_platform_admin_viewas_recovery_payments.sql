alter table public.businesses
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid,
  add column if not exists delete_reason text not null default '' check (char_length(delete_reason) <= 300),
  add column if not exists status_before_delete text,
  add column if not exists paid_until timestamptz;

create table public.retired_business_ids (
  id text primary key,
  retired_at timestamptz not null default now()
);
grant all on public.retired_business_ids to service_role;
alter table public.retired_business_ids enable row level security;

insert into public.retired_business_ids (id)
select distinct a.business_id from public.audit_logs a
where a.action = 'business.deleted' and a.business_id ~ '^[0-9]{6}$'
  and not exists (select 1 from public.businesses b where b.id = a.business_id)
on conflict do nothing;

create or replace function public.block_retired_business_id()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.retired_business_ids where id = new.id) then
    raise exception 'This business ID was used before and cannot be reused';
  end if;
  return new;
end $$;
revoke execute on function public.block_retired_business_id() from public, anon, authenticated;
create trigger businesses_block_retired_id before insert on public.businesses
  for each row execute function public.block_retired_business_id();

create or replace function public.retire_business_id_on_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.retired_business_ids (id) values (old.id) on conflict do nothing;
  return old;
end $$;
revoke execute on function public.retire_business_id_on_delete() from public, anon, authenticated;
create trigger businesses_retire_id after delete on public.businesses
  for each row execute function public.retire_business_id_on_delete();

create or replace function public.protect_business_admin_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') and coalesce(auth.role(), '') <> 'service_role' then
    new.subscription_status := old.subscription_status;
    new.demo_end_date := old.demo_end_date;
    new.account_status := old.account_status;
    new.paid_until := old.paid_until;
    new.deleted_at := old.deleted_at;
    new.deleted_by := old.deleted_by;
    new.delete_reason := old.delete_reason;
    new.status_before_delete := old.status_before_delete;
  end if;
  if new.deleted_at is not null and old.deleted_at is not null then
    new.account_status := 'archived';
  end if;
  new.id := old.id;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.protect_business_admin_fields() from public, anon, authenticated;

create policy "Delete only from recovery" on public.businesses as restrictive for delete to authenticated
  using (deleted_at is not null);

create table public.platform_admin_roles (
  id uuid primary key default gen_random_uuid(),
  key text unique,
  name text not null check (length(trim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  permissions text[] not null default '{}',
  is_system boolean not null default false,
  read_only boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.platform_admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  email text not null default '',
  role_id uuid not null references public.platform_admin_roles(id) on delete restrict,
  active boolean not null default true,
  note text not null default '' check (char_length(note) <= 300),
  granted_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.platform_admin_roles to authenticated;
grant select on public.platform_admins to authenticated;
grant all on public.platform_admin_roles to service_role;
grant all on public.platform_admins to service_role;
alter table public.platform_admin_roles enable row level security;
alter table public.platform_admins enable row level security;

create or replace function public.platform_permission_ok(_perm text)
returns boolean language sql immutable set search_path = public as $$
  select _perm in ('businesses.view','businesses.manage','activity.view','payments.view','payments.manage',
    'support.view','security.manage','templates.manage','ai.manage','smart_connect.manage',
    'viewas.start','viewas.assist','admins.manage')
$$;

create or replace function public.platform_permission_is_read(_perm text)
returns boolean language sql immutable set search_path = public as $$
  select _perm in ('businesses.view','activity.view','payments.view','support.view')
$$;

create or replace function public.has_platform_permission_for(_uid uuid, _perm text)
returns boolean language sql stable security definer set search_path = public as $$
  select _uid is not null and (public.has_role(_uid, 'admin') or exists (
    select 1 from public.platform_admins a join public.platform_admin_roles r on r.id = a.role_id
    where a.user_id = _uid and a.active and r.active and _perm = any(r.permissions)))
$$;
revoke execute on function public.has_platform_permission_for(uuid, text) from public, anon;
grant execute on function public.has_platform_permission_for(uuid, text) to authenticated, service_role;

create or replace function public.has_platform_permission(_perm text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_platform_permission_for(auth.uid(), _perm)
$$;
revoke execute on function public.has_platform_permission(text) from public, anon;
grant execute on function public.has_platform_permission(text) to authenticated;

create or replace function public.is_super_admin_role(_role_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admin_roles where id = _role_id and 'admins.manage' = any(permissions))
$$;
revoke execute on function public.is_super_admin_role(uuid) from public, anon;
grant execute on function public.is_super_admin_role(uuid) to authenticated;

create policy "Admins read admin roles" on public.platform_admin_roles for select to authenticated
  using (public.has_platform_permission('admins.manage') or public.has_platform_permission('activity.view')
    or exists (select 1 from public.platform_admins a where a.user_id = auth.uid() and a.role_id = platform_admin_roles.id));
create policy "Admins read admin team" on public.platform_admins for select to authenticated
  using (user_id = auth.uid() or public.has_platform_permission('admins.manage') or public.has_platform_permission('activity.view'));

create or replace function public.my_platform_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)
  when public.has_role(auth.uid(), 'admin') then jsonb_build_object('master', true, 'role', 'Main admin', 'role_key', 'master',
    'permissions', to_jsonb(array['businesses.view','businesses.manage','activity.view','payments.view','payments.manage',
      'support.view','security.manage','templates.manage','ai.manage','smart_connect.manage','viewas.start','viewas.assist','admins.manage']))
  else coalesce((select jsonb_build_object('master', false, 'role', r.name, 'role_key', r.key, 'permissions', to_jsonb(r.permissions))
    from public.platform_admins a join public.platform_admin_roles r on r.id = a.role_id
    where a.user_id = auth.uid() and a.active and r.active),
    jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)) end
$$;
revoke execute on function public.my_platform_access() from public, anon;
grant execute on function public.my_platform_access() to authenticated;

create or replace function public.platform_role_save(_id uuid, _name text, _description text, _permissions text[], _active boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid; bad text; perms text[]; r public.platform_admin_roles;
begin
  if not public.has_platform_permission('admins.manage') then raise exception 'Only a Super Admin can change admin roles'; end if;
  select p into bad from unnest(coalesce(_permissions, '{}')) p where not public.platform_permission_ok(p) limit 1;
  if bad is not null then raise exception 'Unknown permission: %', bad; end if;
  perms := (select coalesce(array_agg(distinct p order by p), '{}') from unnest(coalesce(_permissions, '{}')) p);
  if 'admins.manage' = any(perms) and not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only the main admin can create or change roles that manage the admin team';
  end if;
  if _id is null then
    insert into public.platform_admin_roles (name, description, permissions, active)
    values (trim(_name), coalesce(_description, ''), perms, coalesce(_active, true)) returning id into rid;
  else
    select * into r from public.platform_admin_roles where id = _id for update;
    if not found then raise exception 'Role not found'; end if;
    if r.is_system and not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can change built-in roles'; end if;
    if 'admins.manage' = any(r.permissions) and not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can change the Super Admin role'; end if;
    if r.read_only and exists (select 1 from unnest(perms) p where not public.platform_permission_is_read(p)) then
      raise exception 'This role is read-only and can only hold view permissions';
    end if;
    update public.platform_admin_roles set name = trim(_name), description = coalesce(_description, ''), permissions = perms,
      active = coalesce(_active, true), updated_at = now() where id = _id returning id into rid;
  end if;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), null, 'platform_role.saved', jsonb_build_object('role', rid, 'name', trim(_name), 'permissions', perms, 'active', _active));
  return rid;
end $$;

create or replace function public.platform_role_delete(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.platform_admin_roles;
begin
  if not public.has_platform_permission('admins.manage') then raise exception 'Only a Super Admin can change admin roles'; end if;
  select * into r from public.platform_admin_roles where id = _id;
  if not found then raise exception 'Role not found'; end if;
  if r.is_system then raise exception 'Built-in roles can be switched off but not deleted'; end if;
  if exists (select 1 from public.platform_admins where role_id = _id) then raise exception 'Move the admins using this role to another role first'; end if;
  delete from public.platform_admin_roles where id = _id;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), null, 'platform_role.deleted', jsonb_build_object('name', r.name));
end $$;

create or replace function public.platform_admin_add(_email text, _role_id uuid, _note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid; em text := lower(trim(coalesce(_email, ''))); aid uuid; existing public.platform_admins;
begin
  if not public.has_platform_permission('admins.manage') then raise exception 'Only a Super Admin can add admins'; end if;
  if not exists (select 1 from public.platform_admin_roles where id = _role_id) then raise exception 'Role not found'; end if;
  if public.is_super_admin_role(_role_id) and not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only the main admin can grant Super Admin';
  end if;
  select id into uid from auth.users where lower(email) = em and email_confirmed_at is not null;
  if uid is null then raise exception 'No confirmed account with this email. Ask them to sign up and confirm their email first.'; end if;
  if uid = auth.uid() then raise exception 'You cannot change your own admin access'; end if;
  if public.has_role(uid, 'admin') then raise exception 'This person is already the main admin'; end if;
  select * into existing from public.platform_admins where user_id = uid;
  if found and public.is_super_admin_role(existing.role_id) and not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only the main admin can change a Super Admin';
  end if;
  insert into public.platform_admins (user_id, email, role_id, note, granted_by)
  values (uid, em, _role_id, left(coalesce(_note, ''), 300), auth.uid())
  on conflict (user_id) do update set role_id = excluded.role_id, note = excluded.note, active = true, granted_by = auth.uid(), updated_at = now()
  returning id into aid;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), null, 'platform_admin.added', jsonb_build_object('email', em, 'role', _role_id));
  return aid;
end $$;

create or replace function public.platform_admin_update(_id uuid, _role_id uuid, _active boolean, _remove boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare a public.platform_admins;
begin
  if not public.has_platform_permission('admins.manage') then raise exception 'Only a Super Admin can change admins'; end if;
  select * into a from public.platform_admins where id = _id for update;
  if not found then raise exception 'Admin not found'; end if;
  if a.user_id = auth.uid() then raise exception 'You cannot change your own admin access'; end if;
  if not public.has_role(auth.uid(), 'admin') and (public.is_super_admin_role(a.role_id) or (_role_id is not null and public.is_super_admin_role(_role_id))) then
    raise exception 'Only the main admin can change a Super Admin';
  end if;
  if _remove then
    delete from public.platform_admins where id = _id;
  else
    update public.platform_admins set role_id = coalesce(_role_id, role_id), active = coalesce(_active, active), updated_at = now() where id = _id;
  end if;
  if _remove or _active = false then
    update public.view_as_sessions set ended_at = now(), end_reason = 'Admin access removed', ended_by = auth.uid(), revoked = true
      where admin_id = a.user_id and ended_at is null;
  end if;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), null, case when _remove then 'platform_admin.removed' else 'platform_admin.updated' end,
    jsonb_build_object('email', a.email, 'role', coalesce(_role_id, a.role_id), 'active', _active));
end $$;

create table public.view_as_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null,
  admin_email text not null default '',
  admin_role text not null default '',
  business_id text not null,
  business_name text not null default '',
  owner_email text not null default '',
  reason text not null check (char_length(reason) between 5 and 500),
  mode text not null default 'read_only' check (mode in ('read_only','assist')),
  allowed_actions text[] not null default '{}',
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  end_reason text not null default '',
  ended_by uuid,
  revoked boolean not null default false,
  ip text not null default '',
  user_agent text not null default ''
);
create index view_as_sessions_open_idx on public.view_as_sessions (admin_id, business_id) where ended_at is null;
create index view_as_sessions_started_idx on public.view_as_sessions (started_at desc);
grant select on public.view_as_sessions to authenticated;
grant all on public.view_as_sessions to service_role;
alter table public.view_as_sessions enable row level security;
create policy "Admins read view-as sessions" on public.view_as_sessions for select to authenticated
  using (admin_id = auth.uid() or public.has_platform_permission('activity.view'));

create table public.view_as_actions (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.view_as_sessions(id) on delete cascade,
  admin_id uuid not null,
  business_id text not null,
  action text not null check (char_length(action) <= 80),
  before jsonb not null default '{}'::jsonb,
  after jsonb not null default '{}'::jsonb,
  ip text not null default '',
  created_at timestamptz not null default now()
);
create index view_as_actions_session_idx on public.view_as_actions (session_id, created_at);
grant select on public.view_as_actions to authenticated;
grant all on public.view_as_actions to service_role;
alter table public.view_as_actions enable row level security;
create policy "Admins read view-as actions" on public.view_as_actions for select to authenticated
  using (admin_id = auth.uid() or public.has_platform_permission('activity.view'));

create or replace function public.view_as_active_for(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.view_as_sessions v
    where v.admin_id = auth.uid() and v.business_id = _business_id and v.ended_at is null and v.expires_at > now()
      and public.has_platform_permission_for(v.admin_id, 'viewas.start'))
$$;
revoke execute on function public.view_as_active_for(text) from public, anon;
grant execute on function public.view_as_active_for(text) to authenticated;

create or replace function public.can_manage_business(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select not public.view_as_active_for(_business_id) and (public.has_role(auth.uid(), 'admin') or exists (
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
      )
  ))
$$;
revoke execute on function public.can_manage_business(text) from public, anon;
grant execute on function public.can_manage_business(text) to authenticated;

create or replace function public.business_usage(_business_id text)
returns table (plan_id text, plan_name text, branches bigint, max_branches int, departments bigint,
  max_departments int, max_staff int, ai_drafts_month bigint, max_ai_drafts_month int)
language sql stable security definer set search_path = public as $$
  select p.id, p.name,
    (select count(*) from public.branches where business_id = _business_id), p.max_branches,
    (select count(*) from public.departments where business_id = _business_id), p.max_departments,
    p.max_staff,
    (select count(*) from public.review_drafts where business_id = _business_id and created_at >= date_trunc('month', now())),
    p.max_ai_drafts_month
  from public.plans p
  where p.id = public.business_plan_id(_business_id) and (public.can_manage_business(_business_id) or public.view_as_active_for(_business_id))
$$;
revoke execute on function public.business_usage(text) from public, anon;
grant execute on function public.business_usage(text) to authenticated;

create or replace function public.apply_view_as_policies(_table text, _readable boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if _readable then
    execute format('create policy "View-as read" on public.%I for select to authenticated using (public.view_as_active_for(business_id))', _table);
  end if;
  execute format('create policy "View-as no inserts" on public.%I as restrictive for insert to authenticated with check (not public.view_as_active_for(business_id))', _table);
  execute format('create policy "View-as no updates" on public.%I as restrictive for update to authenticated using (not public.view_as_active_for(business_id))', _table);
  execute format('create policy "View-as no deletes" on public.%I as restrictive for delete to authenticated using (not public.view_as_active_for(business_id))', _table);
end $$;
revoke execute on function public.apply_view_as_policies(text, boolean) from public, anon, authenticated;

do $$
declare t text;
  hidden text[] := array['ai_call_logs','ai_requests','audit_logs','business_api_keys','owner_accounts','payroll_items','payroll_runs',
    'staff_pay_profiles','staff_documents','staff_advances','crm_ai_requests','studio_ai_requests','webhook_endpoints','webhook_deliveries',
    'notifications','public_actions','view_as_sessions','view_as_actions'];
begin
  for t in
    select c.table_name from information_schema.columns c join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'business_id' and c.data_type = 'text' and tb.table_type = 'BASE TABLE'
      and c.table_name not in ('view_as_sessions','view_as_actions','audit_logs')
  loop
    perform public.apply_view_as_policies(t, not (t = any(hidden)));
  end loop;
end $$;
create policy "View-as read" on public.businesses for select to authenticated using (public.view_as_active_for(id));
create policy "View-as no updates" on public.businesses as restrictive for update to authenticated using (not public.view_as_active_for(id));
create policy "View-as no deletes" on public.businesses as restrictive for delete to authenticated using (not public.view_as_active_for(id));

create or replace function public.view_as_start(_admin uuid, _business_id text, _reason text, _minutes integer, _mode text,
  _actions text[], _ip text, _user_agent text)
returns uuid language plpgsql security definer set search_path = public as $$
declare b public.businesses; sid uuid; me text; role_name text; owner text; acts text[];
begin
  if not public.has_platform_permission_for(_admin, 'viewas.start') or not public.has_platform_permission_for(_admin, 'businesses.view') then
    raise exception 'Your admin role cannot open View-As sessions';
  end if;
  if _mode not in ('read_only','assist') then raise exception 'Unknown mode'; end if;
  if _mode = 'assist' and not public.has_platform_permission_for(_admin, 'viewas.assist') then
    raise exception 'Your admin role cannot use Support Assistance';
  end if;
  acts := case when _mode = 'assist' then (select coalesce(array_agg(distinct a order by a), '{}') from unnest(coalesce(_actions, '{}')) a
    where a in ('profile.update','setup.complete','qr_message.update','owner.reset_password')) else '{}' end;
  if _mode = 'assist' and cardinality(acts) = 0 then raise exception 'Pick at least one action to allow'; end if;
  if length(trim(coalesce(_reason, ''))) < 5 then raise exception 'Write the reason for viewing this business (at least 5 characters)'; end if;
  if _minutes is null or _minutes < 5 or _minutes > 60 then raise exception 'Choose between 5 and 60 minutes'; end if;
  select * into b from public.businesses where id = _business_id and deleted_at is null;
  if not found then raise exception 'Business not found'; end if;
  perform pg_advisory_xact_lock(hashtext('view_as:' || _admin::text));
  select email into me from auth.users where id = _admin;
  select coalesce(r.name, case when public.has_role(_admin, 'admin') then 'Main admin' else '' end) into role_name
    from (select 1) x left join public.platform_admins a on a.user_id = _admin and a.active left join public.platform_admin_roles r on r.id = a.role_id;
  select coalesce((select o.email from public.business_owners o where o.business_id = b.id limit 1), '') into owner;
  update public.view_as_sessions set ended_at = least(now(), expires_at), end_reason = 'Replaced by a new session', ended_by = _admin
    where admin_id = _admin and ended_at is null;
  insert into public.view_as_sessions (admin_id, admin_email, admin_role, business_id, business_name, owner_email, reason, mode, allowed_actions, expires_at, ip, user_agent)
  values (_admin, coalesce(me, ''), coalesce(role_name, ''), b.id, coalesce(b.name, ''), owner, left(trim(_reason), 500), _mode, acts,
    now() + make_interval(mins => _minutes), left(coalesce(_ip, ''), 80), left(coalesce(_user_agent, ''), 300))
  returning id into sid;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (_admin, b.id, 'view_as.started', jsonb_build_object('session', sid, 'admin', me, 'role', role_name, 'reason', trim(_reason),
    'minutes', _minutes, 'mode', _mode, 'actions', acts, 'ip', _ip));
  return sid;
end $$;
revoke execute on function public.view_as_start(uuid, text, text, integer, text, text[], text, text) from public, anon, authenticated;
grant execute on function public.view_as_start(uuid, text, text, integer, text, text[], text, text) to service_role;

create or replace function public.view_as_end(_session_id uuid, _reason text default 'Ended by admin')
returns void language plpgsql security definer set search_path = public as $$
declare v public.view_as_sessions; is_revoke boolean;
begin
  select * into v from public.view_as_sessions where id = _session_id for update;
  if not found then raise exception 'Session not found'; end if;
  is_revoke := v.admin_id <> auth.uid();
  if is_revoke and not (public.has_role(auth.uid(), 'admin') or public.has_platform_permission('admins.manage')) then
    raise exception 'Only the admin who opened it or a Super Admin can end this session';
  end if;
  if v.ended_at is not null then return; end if;
  update public.view_as_sessions set ended_at = least(now(), expires_at), end_reason = left(coalesce(_reason, ''), 200),
    ended_by = auth.uid(), revoked = is_revoke where id = _session_id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), v.business_id, case when is_revoke then 'view_as.revoked' else 'view_as.ended' end,
    jsonb_build_object('session', v.id, 'admin', v.admin_email, 'reason', _reason, 'expired', v.expires_at <= now()));
end $$;
revoke execute on function public.view_as_end(uuid, text) from public, anon;
grant execute on function public.view_as_end(uuid, text) to authenticated;

create or replace function public.my_view_as()
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(x) from (select v.id, v.business_id, v.business_name, v.owner_email, v.admin_role, v.reason, v.mode, v.allowed_actions, v.started_at, v.expires_at
    from public.view_as_sessions v where v.admin_id = auth.uid() and v.ended_at is null and v.expires_at > now()
    order by v.started_at desc limit 1) x
$$;
revoke execute on function public.my_view_as() from public, anon;
grant execute on function public.my_view_as() to authenticated;

create or replace function public.platform_business_directory(_search text default '', _status text default 'all', _limit integer default 50, _offset integer default 0)
returns table (id text, bid text, name text, city text, business_type text, setup_completed boolean, subscription_status text, account_status text,
  plan_id text, paid_until timestamptz, demo_end_date date, created_at timestamptz, last_activity timestamptz, owner_email text,
  owner_name text, owner_mobile text, branches bigint, staff bigint, feedback_count bigint, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(trim(coalesce(_search, '')));
begin
  if not public.has_platform_permission('businesses.view') then raise exception 'Not allowed'; end if;
  return query
  with base as (
    select b.* from public.businesses b
    where b.deleted_at is null
      and (_status = 'all' or b.account_status = _status or b.subscription_status::text = _status)
      and (q = '' or lower(b.name) like '%' || q || '%' or b.id = q or lower(coalesce(b.bid, '')) = q or lower(coalesce(b.city, '')) like '%' || q || '%'
        or exists (select 1 from public.business_owners o where o.business_id = b.id and lower(o.email) like '%' || q || '%'))
  )
  select b.id, b.bid, b.name, b.city, b.business_type, b.setup_completed, b.subscription_status::text, b.account_status,
    public.business_plan_id(b.id), b.paid_until, b.demo_end_date, b.created_at,
    greatest(b.updated_at, (select max(a.created_at) from public.audit_logs a where a.business_id = b.id)),
    coalesce((select o.email from public.business_owners o where o.business_id = b.id limit 1), ''),
    coalesce((select oa.full_name from public.owner_accounts oa where oa.business_id = b.id limit 1), b.owner_name, ''),
    coalesce((select oa.mobile from public.owner_accounts oa where oa.business_id = b.id limit 1), ''),
    (select count(*) from public.branches br where br.business_id = b.id),
    (select count(*) from public.staff_members s where s.business_id = b.id),
    (select count(*) from public.feedback f where f.business_id = b.id),
    count(*) over ()
  from base b order by b.created_at desc
  limit greatest(1, least(coalesce(_limit, 50), 200)) offset greatest(0, coalesce(_offset, 0));
end $$;
revoke execute on function public.platform_business_directory(text, text, integer, integer) from public, anon;
grant execute on function public.platform_business_directory(text, text, integer, integer) to authenticated;

create or replace function public.platform_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb := '{}'::jsonb;
begin
  if not (public.has_platform_permission('businesses.view') or public.has_platform_permission('payments.view') or public.has_platform_permission('activity.view')) then
    raise exception 'Not allowed';
  end if;
  if public.has_platform_permission('businesses.view') then
    r := r || jsonb_build_object(
      'businesses', (select count(*) from public.businesses where deleted_at is null),
      'active', (select count(*) from public.businesses where deleted_at is null and account_status = 'active'),
      'suspended', (select count(*) from public.businesses where deleted_at is null and account_status = 'suspended'),
      'new_30d', (select count(*) from public.businesses where deleted_at is null and created_at > now() - interval '30 days'),
      'deleted', (select count(*) from public.businesses where deleted_at is not null));
  end if;
  if public.has_platform_permission('activity.view') then
    r := r || jsonb_build_object('view_as_open', (select count(*) from public.view_as_sessions where ended_at is null and expires_at > now()),
      'events_24h', (select count(*) from public.audit_logs where created_at > now() - interval '24 hours'));
  end if;
  return r;
end $$;
revoke execute on function public.platform_overview() from public, anon;
grant execute on function public.platform_overview() to authenticated;

create policy "Delegated admins read activity" on public.audit_logs for select to authenticated using (public.has_platform_permission('activity.view'));
create policy "Delegated admins manage templates" on public.checklist_templates for all to authenticated
  using (public.has_platform_permission('templates.manage')) with check (public.has_platform_permission('templates.manage'));
create policy "Finance admins read bills" on public.billing_records for select to authenticated using (public.has_platform_permission('payments.view'));
create policy "Finance admins manage bills" on public.billing_records for all to authenticated
  using (public.has_platform_permission('payments.manage')) with check (public.has_platform_permission('payments.manage'));

create or replace function public.business_dependency_report(_business_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  return jsonb_build_object(
    'owners', (select count(*) from public.business_members where business_id = _business_id and role = 'owner'),
    'branches', (select count(*) from public.branches where business_id = _business_id),
    'staff', (select count(*) from public.staff_members where business_id = _business_id),
    'customers', (select count(*) from public.customers where business_id = _business_id),
    'leads', (select count(*) from public.leads where business_id = _business_id),
    'quotations', (select count(*) from public.quotations where business_id = _business_id),
    'invoices', (select count(*) from public.invoices where business_id = _business_id),
    'appointments', (select count(*) from public.appointments where business_id = _business_id),
    'feedback', (select count(*) from public.feedback where business_id = _business_id),
    'review_drafts', (select count(*) from public.review_drafts where business_id = _business_id),
    'landing_pages', (select count(*) from public.landing_pages where business_id = _business_id),
    'hr_files', (select count(*) from public.staff_documents where business_id = _business_id),
    'payroll_runs', (select count(*) from public.payroll_runs where business_id = _business_id));
end $$;

create or replace function public.soft_delete_business(_business_id text, _reason text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.businesses;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if b.deleted_at is not null then raise exception 'This business is already in Deleted items'; end if;
  update public.businesses set status_before_delete = b.account_status, account_status = 'archived',
    deleted_at = now(), deleted_by = auth.uid(), delete_reason = left(trim(coalesce(_reason, '')), 300)
  where id = _business_id;
  update public.view_as_sessions set ended_at = now(), end_reason = 'Business moved to Deleted items', ended_by = auth.uid(), revoked = true
    where business_id = _business_id and ended_at is null;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), _business_id, 'business.soft_deleted', jsonb_build_object('name', b.name, 'reason', left(trim(coalesce(_reason, '')), 300)));
end $$;

create or replace function public.restore_business(_business_id text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.businesses;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if b.deleted_at is null then raise exception 'This business is not in Deleted items'; end if;
  update public.businesses set deleted_at = null, deleted_by = null, delete_reason = '',
    account_status = coalesce(nullif(b.status_before_delete, ''), 'active'), status_before_delete = null
  where id = _business_id;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, 'business.restored', jsonb_build_object('name', b.name));
end $$;

create or replace function public.purge_business(_business_id text, _typed_id text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.businesses;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if b.deleted_at is null then raise exception 'Move the business to Deleted items first'; end if;
  if trim(coalesce(_typed_id, '')) <> b.id then raise exception 'Type the business ID exactly to confirm'; end if;
  insert into public.retired_business_ids (id) values (b.id) on conflict do nothing;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), b.id, 'business.purged', jsonb_build_object('name', b.name, 'bid', b.bid, 'deleted_at', b.deleted_at));
  delete from public.businesses where id = b.id;
end $$;

revoke execute on function public.business_dependency_report(text), public.soft_delete_business(text, text), public.restore_business(text), public.purge_business(text, text) from public, anon;
grant execute on function public.business_dependency_report(text), public.soft_delete_business(text, text), public.restore_business(text), public.purge_business(text, text) to authenticated;
revoke execute on function public.platform_role_save(uuid, text, text, text[], boolean), public.platform_role_delete(uuid), public.platform_admin_add(text, uuid, text), public.platform_admin_update(uuid, uuid, boolean, boolean) from public, anon;
grant execute on function public.platform_role_save(uuid, text, text, text[], boolean), public.platform_role_delete(uuid), public.platform_admin_add(text, uuid, text), public.platform_admin_update(uuid, uuid, boolean, boolean) to authenticated;

create table public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  business_id text not null,
  business_name text not null default '',
  plan_id text not null check (plan_id in ('starter','growth','pro')),
  months integer not null check (months in (1, 12)),
  amount_paise integer not null check (amount_paise >= 100),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  rzp_order_id text unique,
  rzp_payment_id text,
  created_by uuid,
  period_start timestamptz,
  period_end timestamptz,
  paid_at timestamptz,
  failure_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index subscription_payments_business_idx on public.subscription_payments (business_id, created_at desc);
comment on table public.subscription_payments is 'Plan payments via Razorpay. No FK to businesses on purpose: financial records outlive business deletion.';
grant select on public.subscription_payments to authenticated;
grant all on public.subscription_payments to service_role;
alter table public.subscription_payments enable row level security;
create policy "Managers and finance read plan payments" on public.subscription_payments for select to authenticated
  using (public.has_platform_permission('payments.view') or public.can_manage_business(business_id));

create or replace function public.apply_subscription_payment(_payment_id uuid, _rzp_payment_id text)
returns boolean language plpgsql security definer set search_path = public as $$
declare p public.subscription_payments; start_at timestamptz; end_at timestamptz; current_until timestamptz;
begin
  select * into p from public.subscription_payments where id = _payment_id for update;
  if not found or p.status <> 'pending' then return false; end if;
  select paid_until into current_until from public.businesses where id = p.business_id for update;
  start_at := greatest(now(), coalesce(current_until, now()));
  end_at := start_at + make_interval(months => p.months);
  update public.subscription_payments set status = 'paid', paid_at = now(), rzp_payment_id = left(coalesce(_rzp_payment_id, ''), 60),
    period_start = start_at, period_end = end_at, updated_at = now()
  where id = p.id and status = 'pending';
  if not found then return false; end if;
  update public.businesses set paid_until = end_at, subscription_status = 'active' where id = p.business_id;
  insert into public.business_plans (business_id, plan_id) values (p.business_id, p.plan_id)
    on conflict (business_id) do update set plan_id = excluded.plan_id, updated_at = now();
  insert into public.billing_records (business_id, period, description, amount, tax, status, method, reference, paid_on)
    values (p.business_id, to_char(start_at, 'YYYY-MM'), p.plan_id || ' plan, ' || p.months || ' month(s)', p.amount_paise / 100.0, 0, 'paid', 'razorpay', left(coalesce(_rzp_payment_id, ''), 60), current_date);
  insert into public.audit_logs (actor_id, business_id, action, details)
    values (p.created_by, p.business_id, 'billing.payment_received', jsonb_build_object('plan', p.plan_id, 'months', p.months, 'amount_inr', p.amount_paise / 100.0, 'until', end_at));
  return true;
end $$;
revoke all on function public.apply_subscription_payment(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_subscription_payment(uuid, text) to service_role;

insert into public.platform_admin_roles (key, name, description, permissions, is_system, read_only) values
 ('super_admin','Super Admin','Full platform control, including the admin team (only the main admin can grant it)',
  '{activity.view,admins.manage,ai.manage,businesses.manage,businesses.view,payments.manage,payments.view,security.manage,smart_connect.manage,support.view,templates.manage,viewas.assist,viewas.start}', true, false),
 ('finance_admin','Finance Admin','Plans, payments, bills and renewals. No HR files, staff documents or security settings',
  '{businesses.view,payments.view}', true, false),
 ('support_admin','Support Admin','Helps business owners: directory, read-only View-As and support history',
  '{businesses.view,support.view,viewas.start}', true, false),
 ('auditor','Auditor','Read-only: businesses, activity, payments and session history. Cannot change anything or open View-As',
  '{activity.view,businesses.view,payments.view,support.view}', true, true)
on conflict (key) do nothing;