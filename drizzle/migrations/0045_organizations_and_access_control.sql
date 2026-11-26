create or replace function public.random_public_id(_prefix text)
returns text language plpgsql volatile set search_path = public as $$
declare alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; raw bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()); c text := _prefix || '-'; i int;
begin
  for i in 0..7 loop c := c || substr(alphabet, 1 + (get_byte(raw, i) % 32), 1); end loop;
  return c;
end $$;
create or replace function public.random_bid()
returns text language sql volatile set search_path = public as $$ select public.random_public_id('BIZ') $$;

alter table public.business_groups drop constraint business_groups_kind_check;
alter table public.business_groups add constraint business_groups_kind_check check (kind in ('agency','enterprise','franchise','group'));
alter table public.business_groups add column if not exists public_id text;
alter table public.business_groups add column if not exists status text not null default 'active';
alter table public.business_groups add column if not exists plan_id text references public.plans(id) on delete set null;
alter table public.business_groups add column if not exists contact_email text not null default '';
alter table public.business_groups add column if not exists phone text not null default '';
alter table public.business_groups add constraint business_groups_status_check check (status in ('active','suspended','archived'));
alter table public.business_groups add constraint business_groups_contact_check check (char_length(contact_email) <= 255 and char_length(phone) <= 30);

create table public.retired_org_ids (public_id text primary key, retired_at timestamptz not null default now());
grant all on public.retired_org_ids to service_role;
alter table public.retired_org_ids enable row level security;

create or replace function public.org_prefix(_kind text) returns text language sql immutable set search_path = public as $$
  select case _kind when 'agency' then 'AGY' when 'enterprise' then 'ENT' else 'GRP' end $$;

create or replace function public.assign_org_public_id()
returns trigger language plpgsql security definer set search_path = public as $$
declare tries int := 0;
begin
  if tg_op = 'UPDATE' then
    if new.public_id is distinct from old.public_id then raise exception 'The organization ID is permanent and cannot be changed'; end if;
    if new.kind is distinct from old.kind and (old.kind in ('agency','enterprise') or new.kind in ('agency','enterprise')) then
      raise exception 'The organization type cannot be changed after creation';
    end if;
    if new.status is distinct from old.status and auth.uid() is not null and not public.has_role(auth.uid(), 'admin') and not public.has_platform_permission('access.manage') then
      raise exception 'Only the platform admin can change an organization''s status';
    end if;
    if new.plan_id is distinct from old.plan_id and auth.uid() is not null and not public.has_role(auth.uid(), 'admin') and not public.has_platform_permission('access.manage') then
      raise exception 'Only the platform admin can change an organization''s plan';
    end if;
    return new;
  end if;
  new.status := 'active';
  if not public.has_role(auth.uid(), 'admin') then new.plan_id := null; end if;
  new.public_id := public.random_public_id(public.org_prefix(new.kind));
  while exists (select 1 from public.business_groups where public_id = new.public_id) or exists (select 1 from public.retired_org_ids where public_id = new.public_id) loop
    tries := tries + 1;
    if tries > 20 then raise exception 'Could not generate a unique organization ID'; end if;
    new.public_id := public.random_public_id(public.org_prefix(new.kind));
  end loop;
  return new;
end $$;
revoke execute on function public.assign_org_public_id() from public, anon, authenticated;
update public.business_groups set public_id = public.random_public_id(public.org_prefix(kind)) where public_id is null;
alter table public.business_groups alter column public_id set not null;
alter table public.business_groups add constraint business_groups_public_id_format check (public_id ~ '^(AGY|ENT|GRP)-[A-HJ-NP-Z2-9]{8}$');
create unique index business_groups_public_id_key on public.business_groups (upper(public_id));
create trigger business_groups_public_id before insert or update on public.business_groups for each row execute function public.assign_org_public_id();

create or replace function public.retire_org_id() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.retired_org_ids (public_id) values (old.public_id) on conflict do nothing; return old; end $$;
revoke execute on function public.retire_org_id() from public, anon, authenticated;
create trigger business_groups_retire_id after delete on public.business_groups for each row execute function public.retire_org_id();

create table public.organization_departments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.business_groups(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  region text not null default '' check (char_length(region) <= 80),
  parent_id uuid references public.organization_departments(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.organization_departments (group_id);

create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.business_groups(id) on delete cascade,
  user_id uuid,
  email text not null check (char_length(email) between 3 and 255),
  role text not null check (role in ('owner','admin','manager','staff')),
  department_id uuid references public.organization_departments(id) on delete set null,
  business_ids text[] not null default '{}',
  status text not null default 'invited' check (status in ('invited','active','removed')),
  invited_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index organization_members_email_key on public.organization_members (group_id, lower(email));
create index on public.organization_members (user_id);

alter table public.business_group_members add column if not exists status text not null default 'active';
alter table public.business_group_members add column if not exists department_id uuid references public.organization_departments(id) on delete set null;
alter table public.business_group_members add column if not exists access_level text not null default 'manage';
alter table public.business_group_members add column if not exists requested_by uuid;
alter table public.business_group_members add column if not exists decided_by uuid;
alter table public.business_group_members add column if not exists decided_at timestamptz;
alter table public.business_group_members add constraint bgm_status_check check (status in ('pending','active','declined','revoked'));
alter table public.business_group_members add constraint bgm_access_check check (access_level in ('view','manage'));

create or replace function public.owns_business_directly(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_owners o join auth.users u on u.id = auth.uid()
                 where o.business_id = _business_id and lower(o.email) = lower(u.email) and u.email_confirmed_at is not null)
      or exists (select 1 from public.business_members m where m.business_id = _business_id and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner','manager'))
$$;

create or replace function public.org_role(_group_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.business_groups g where g.id = _group_id and g.owner_user_id = auth.uid()) then 'owner'
    else (select m.role from public.organization_members m join public.business_groups g on g.id = m.group_id
          left join auth.users u on u.id = auth.uid()
          where m.group_id = _group_id and m.status = 'active' and g.status = 'active'
            and (m.user_id = auth.uid() or (m.user_id is null and u.email_confirmed_at is not null and lower(m.email) = lower(u.email)))
          limit 1)
  end
$$;

create or replace function public.org_can_manage_business(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_group_members l
    join public.business_groups g on g.id = l.group_id and g.status = 'active' and g.kind in ('agency','enterprise')
    left join public.organization_members m on m.group_id = g.id and m.status = 'active'
      and (m.user_id = auth.uid() or (m.user_id is null and lower(m.email) = lower((select email from auth.users where id = auth.uid() and email_confirmed_at is not null))))
    where l.business_id = _business_id and l.status = 'active' and l.access_level = 'manage'
      and (
        g.owner_user_id = auth.uid()
        or m.role = 'admin'
        or (m.role = 'manager' and (m.department_id is null or m.department_id = l.department_id) and (cardinality(m.business_ids) = 0 or _business_id = any(m.business_ids)))
      )
  )
$$;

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
        or public.org_can_manage_business(b.id)
      )
  ))
$$;

grant select, insert, update, delete on public.organization_departments to authenticated;
grant all on public.organization_departments to service_role;
alter table public.organization_departments enable row level security;
create policy "org departments read" on public.organization_departments for select to authenticated
  using (public.org_role(group_id) is not null or public.has_platform_permission('businesses.view'));
create policy "org departments write" on public.organization_departments for all to authenticated
  using (public.org_role(group_id) in ('owner','admin')) with check (public.org_role(group_id) in ('owner','admin'));

grant select on public.organization_members to authenticated;
grant all on public.organization_members to service_role;
alter table public.organization_members enable row level security;
create policy "org members read" on public.organization_members for select to authenticated
  using (public.org_role(group_id) is not null or public.has_platform_permission('businesses.view'));

create policy "groups org member read" on public.business_groups for select to authenticated
  using (public.org_role(id) is not null or public.has_platform_permission('businesses.view'));
create policy "group links org read" on public.business_group_members for select to authenticated
  using (public.org_role(group_id) is not null or public.has_platform_permission('businesses.view'));

create or replace function public.create_organization(_name text, _kind text, _contact_email text default '', _phone text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); mail text; confirmed timestamptz; n int; g public.business_groups;
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  if _kind not in ('agency','enterprise') then raise exception 'Choose agency or enterprise'; end if;
  if char_length(trim(coalesce(_name,''))) < 2 or char_length(_name) > 120 then raise exception 'Enter the organization name'; end if;
  select email, email_confirmed_at into mail, confirmed from auth.users where id = uid;
  if confirmed is null then raise exception 'Please confirm your email address first'; end if;
  select count(*) into n from public.business_groups where owner_user_id = uid and kind in ('agency','enterprise');
  if n >= 3 and not public.has_role(uid, 'admin') then raise exception 'You can create up to 3 organizations yourself. Contact the admin for more.'; end if;
  insert into public.business_groups (name, kind, owner_user_id, contact_email, phone)
    values (trim(_name), _kind, uid, left(coalesce(nullif(trim(_contact_email),''), mail), 255), left(coalesce(_phone,''), 30)) returning * into g;
  insert into public.organization_members (group_id, user_id, email, role, status, invited_by) values (g.id, uid, lower(mail), 'owner', 'active', uid);
  insert into public.audit_logs (actor_id, action, details) values (uid, 'org.created', jsonb_build_object('public_id', g.public_id, 'kind', g.kind, 'name', g.name));
  return jsonb_build_object('id', g.id, 'public_id', g.public_id);
end $$;

create or replace function public.org_invite_member(_group_id uuid, _email text, _role text, _department_id uuid default null, _business_ids text[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare me text := public.org_role(_group_id); uid uuid; rid uuid; clean text := lower(trim(coalesce(_email,'')));
begin
  if me is null or me not in ('owner','admin') then raise exception 'Only the organization owner or an admin can invite people'; end if;
  if _role not in ('admin','manager','staff') then raise exception 'Choose admin, manager or staff'; end if;
  if _role = 'admin' and me <> 'owner' then raise exception 'Only the owner can add admins'; end if;
  if clean !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if _department_id is not null and not exists (select 1 from public.organization_departments where id = _department_id and group_id = _group_id) then raise exception 'Unknown department'; end if;
  if exists (select 1 from unnest(coalesce(_business_ids,'{}')) b where not exists (select 1 from public.business_group_members l where l.group_id = _group_id and l.business_id = b and l.status = 'active')) then
    raise exception 'Only approved client businesses can be assigned';
  end if;
  select id into uid from auth.users where lower(email) = clean and email_confirmed_at is not null;
  insert into public.organization_members (group_id, user_id, email, role, department_id, business_ids, status, invited_by)
  values (_group_id, uid, clean, _role, _department_id, coalesce(_business_ids,'{}'), case when uid is null then 'invited' else 'active' end, auth.uid())
  on conflict (group_id, lower(email)) do update set role = excluded.role, department_id = excluded.department_id, business_ids = excluded.business_ids,
    status = excluded.status, updated_at = now()
  where public.organization_members.role <> 'owner'
  returning id into rid;
  if rid is null then raise exception 'The owner''s membership cannot be changed'; end if;
  insert into public.audit_logs (actor_id, action, details) values (auth.uid(), 'org.member_saved', jsonb_build_object('group', _group_id, 'email', clean, 'role', _role));
  return rid;
end $$;

create or replace function public.org_remove_member(_member_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.organization_members; me text;
begin
  select * into m from public.organization_members where id = _member_id;
  if not found then raise exception 'Member not found'; end if;
  me := public.org_role(m.group_id);
  if me is null or me not in ('owner','admin') then raise exception 'Not allowed'; end if;
  if m.role = 'owner' then raise exception 'The owner cannot be removed'; end if;
  if m.role = 'admin' and me <> 'owner' then raise exception 'Only the owner can remove admins'; end if;
  update public.organization_members set status = 'removed', updated_at = now() where id = _member_id;
  insert into public.audit_logs (actor_id, action, details) values (auth.uid(), 'org.member_removed', jsonb_build_object('group', m.group_id, 'email', m.email));
end $$;

create or replace function public.accept_org_invites()
returns int language plpgsql security definer set search_path = public as $$
declare mail text; n int;
begin
  select email into mail from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if mail is null then return 0; end if;
  update public.organization_members set user_id = auth.uid(), status = 'active', updated_at = now()
   where status = 'invited' and user_id is null and lower(email) = lower(mail);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.org_request_client(_group_id uuid, _bid text, _department_id uuid default null, _access text default 'manage')
returns text language plpgsql security definer set search_path = public as $$
declare me text := public.org_role(_group_id); b record; st text;
begin
  if me is null or me not in ('owner','admin') then raise exception 'Only the organization owner or an admin can add businesses'; end if;
  if not exists (select 1 from public.business_groups where id = _group_id and kind in ('agency','enterprise') and status = 'active') then raise exception 'This organization is not active'; end if;
  if _access not in ('view','manage') then raise exception 'Choose view or manage access'; end if;
  select id, name into b from public.businesses where upper(bid) = upper(trim(coalesce(_bid,''))) and deleted_at is null;
  if not found then raise exception 'No business with that ID'; end if;
  if _department_id is not null and not exists (select 1 from public.organization_departments where id = _department_id and group_id = _group_id) then raise exception 'Unknown department'; end if;
  st := case when public.owns_business_directly(b.id) then 'active' else 'pending' end;
  insert into public.business_group_members (group_id, business_id, department_id, access_level, status, requested_by, decided_by, decided_at)
  values (_group_id, b.id, _department_id, _access, st, auth.uid(), case when st = 'active' then auth.uid() end, case when st = 'active' then now() end)
  on conflict (group_id, business_id) do update set department_id = excluded.department_id, access_level = excluded.access_level,
    status = case when public.business_group_members.status = 'active' and excluded.access_level = public.business_group_members.access_level then 'active' else excluded.status end,
    requested_by = excluded.requested_by;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), b.id, 'org.client_requested', jsonb_build_object('group', _group_id, 'status', st, 'access', _access));
  return st;
end $$;

create or replace function public.org_decide_client(_group_id uuid, _business_id text, _approve boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.owns_business_directly(_business_id) or public.has_role(auth.uid(), 'admin')) then raise exception 'Only this business''s owner can decide'; end if;
  update public.business_group_members set status = case when _approve then 'active' else 'declined' end, decided_by = auth.uid(), decided_at = now()
   where group_id = _group_id and business_id = _business_id and status in ('pending','active');
  if not found then raise exception 'Request not found'; end if;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, case when _approve then 'org.client_approved' else 'org.client_declined' end, jsonb_build_object('group', _group_id));
end $$;

create or replace function public.org_revoke_client(_group_id uuid, _business_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.owns_business_directly(_business_id) or coalesce(public.org_role(_group_id), '') in ('owner','admin') or public.has_role(auth.uid(), 'admin')) then raise exception 'Not allowed'; end if;
  update public.business_group_members set status = 'revoked', decided_by = auth.uid(), decided_at = now() where group_id = _group_id and business_id = _business_id;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, 'org.client_revoked', jsonb_build_object('group', _group_id));
end $$;

create or replace function public.business_org_links(_business_id text)
returns table (group_id uuid, public_id text, name text, kind text, status text, access_level text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select g.id, g.public_id, g.name, g.kind, l.status, l.access_level, l.created_at
  from public.business_group_members l join public.business_groups g on g.id = l.group_id
  where l.business_id = _business_id and g.kind in ('agency','enterprise') and (public.owns_business_directly(_business_id) or public.has_role(auth.uid(), 'admin'))
  order by l.created_at desc
$$;

create or replace function public.my_organizations()
returns table (id uuid, public_id text, name text, kind text, status text, role text, clients int, members int)
language sql stable security definer set search_path = public as $$
  select g.id, g.public_id, g.name, g.kind, g.status, public.org_role(g.id),
    (select count(*) from public.business_group_members l where l.group_id = g.id and l.status = 'active')::int,
    (select count(*) from public.organization_members m where m.group_id = g.id and m.status <> 'removed')::int
  from public.business_groups g where g.kind in ('agency','enterprise') and public.org_role(g.id) is not null order by g.name
$$;

create or replace function public.org_portfolio(_group_id uuid)
returns table (business_id text, bid text, name text, account_status text, link_status text, access_level text, department_id uuid, plan_id text, feedback_30d int, drafts_30d int, avg_rating numeric)
language plpgsql stable security definer set search_path = public as $$
declare me text := public.org_role(_group_id); mem public.organization_members;
begin
  if me is null and not public.has_platform_permission('businesses.view') then raise exception 'Not allowed'; end if;
  select * into mem from public.organization_members m where m.group_id = _group_id and m.status = 'active' and m.user_id = auth.uid() limit 1;
  return query
  select b.id, b.bid, b.name, b.account_status, l.status, l.access_level, l.department_id, public.business_plan_id(b.id),
    case when l.status = 'active' then (select count(*)::int from public.feedback f where f.business_id = b.id and f.created_at > now() - interval '30 days') end,
    case when l.status = 'active' then (select count(*)::int from public.review_drafts d where d.business_id = b.id and d.created_at > now() - interval '30 days') end,
    case when l.status = 'active' then (select round(avg(f.rating)::numeric, 2) from public.feedback f where f.business_id = b.id and f.created_at > now() - interval '90 days') end
  from public.business_group_members l join public.businesses b on b.id = l.business_id
  where l.group_id = _group_id and b.deleted_at is null
    and (me in ('owner','admin') or me is null
         or (mem.id is not null and (mem.department_id is null or mem.department_id = l.department_id) and (cardinality(mem.business_ids) = 0 or b.id = any(mem.business_ids))))
  order by b.name;
end $$;

create table public.access_permissions (
  key text primary key check (key ~ '^[a-z0-9_]{2,60}$'),
  category text not null check (category in ('feature','ai','integration','organization','subscription')),
  label text not null check (char_length(label) <= 120),
  description text not null default '' check (char_length(description) <= 300),
  parent_feature text,
  plan_gated boolean not null default false,
  enforcement text not null default 'menu' check (enforcement in ('server','menu','setup')),
  position int not null default 0
);
grant select on public.access_permissions to authenticated;
grant all on public.access_permissions to service_role;
alter table public.access_permissions enable row level security;
create policy "permission catalogue read" on public.access_permissions for select to authenticated using (true);

alter table public.business_overrides add column if not exists mode text;
alter table public.business_overrides add constraint business_overrides_mode_check check (mode is null or mode in ('enable','disable','restrict'));
update public.business_overrides set mode = case when enabled then 'enable' else 'disable' end where kind = 'feature' and mode is null and enabled is not null;

create table public.user_permission_overrides (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  user_id uuid not null,
  key text not null references public.access_permissions(key) on delete cascade,
  mode text not null default 'restrict' check (mode = 'restrict'),
  reason text not null default '' check (char_length(reason) <= 300),
  expires_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (business_id, user_id, key)
);
grant select, insert, update, delete on public.user_permission_overrides to authenticated;
grant all on public.user_permission_overrides to service_role;
alter table public.user_permission_overrides enable row level security;
create policy "user overrides admin" on public.user_permission_overrides for all to authenticated
  using (public.has_platform_permission('access.manage')) with check (public.has_platform_permission('access.manage'));
create policy "user overrides read own business" on public.user_permission_overrides for select to authenticated
  using (user_id = auth.uid() or public.can_manage_business(business_id));

create table public.organization_permissions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.business_groups(id) on delete cascade,
  key text not null references public.access_permissions(key) on delete cascade,
  mode text not null check (mode in ('enable','disable','restrict')),
  set_by_org boolean not null default false,
  reason text not null default '' check (char_length(reason) <= 300),
  expires_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (group_id, key, set_by_org)
);
grant select, insert, update, delete on public.organization_permissions to authenticated;
grant all on public.organization_permissions to service_role;
alter table public.organization_permissions enable row level security;
create policy "org permissions admin" on public.organization_permissions for all to authenticated
  using (public.has_platform_permission('access.manage')) with check (public.has_platform_permission('access.manage'));
create policy "org permissions own policy" on public.organization_permissions for all to authenticated
  using (set_by_org and coalesce(public.org_role(group_id), '') in ('owner','admin'))
  with check (set_by_org and mode = 'disable' and coalesce(public.org_role(group_id), '') in ('owner','admin'));
create policy "org permissions member read" on public.organization_permissions for select to authenticated
  using (public.org_role(group_id) is not null);

drop policy if exists "overrides admin all" on public.business_overrides;
create policy "overrides admin all" on public.business_overrides for all to authenticated
  using (public.has_platform_permission('businesses.manage') or public.has_platform_permission('access.manage'))
  with check (public.has_platform_permission('businesses.manage') or public.has_platform_permission('access.manage'));

create or replace function public.has_feature_for(_business_id text, _key text, _user uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare st text; o public.business_overrides; f text[]; flag boolean; cat public.access_permissions; om text; parent text;
begin
  select account_status into st from public.businesses where id = _business_id;
  if st is null or st in ('suspended','archived') then return false; end if;
  select * into cat from public.access_permissions where key = _key;
  parent := coalesce(cat.parent_feature, _key);
  select enabled into flag from public.feature_flags where key = 'module.' || parent;
  if flag = false then return false; end if;
  if parent <> _key then
    flag := null;
    select enabled into flag from public.feature_flags where key = 'module.' || _key;
    if flag = false then return false; end if;
  end if;
  if exists (select 1 from public.business_overrides where business_id = _business_id and kind = 'feature' and key = _key and mode = 'restrict' and (expires_at is null or expires_at > now())) then return false; end if;
  if exists (select 1 from public.organization_permissions p join public.business_group_members l on l.group_id = p.group_id and l.status = 'active'
             join public.business_groups g on g.id = p.group_id and g.status = 'active'
             where l.business_id = _business_id and p.key = _key and p.mode = 'restrict' and (p.expires_at is null or p.expires_at > now())) then return false; end if;
  if _user is not null and not public.has_role(_user, 'admin') and exists (select 1 from public.user_permission_overrides u where u.business_id = _business_id and u.user_id = _user and u.key = _key and (u.expires_at is null or u.expires_at > now())) then return false; end if;
  select * into o from public.business_overrides where business_id = _business_id and kind = 'feature' and key = _key and (expires_at is null or expires_at > now());
  if found and o.mode in ('enable','disable') then return o.mode = 'enable'; end if;
  if found and o.mode is null and o.enabled is not null then return o.enabled; end if;
  select case when bool_or(p.mode = 'disable') then 'disable' when bool_or(p.mode = 'enable') then 'enable' end into om
    from public.organization_permissions p join public.business_group_members l on l.group_id = p.group_id and l.status = 'active'
    join public.business_groups g on g.id = p.group_id and g.status = 'active'
    where l.business_id = _business_id and p.key = _key and (p.expires_at is null or p.expires_at > now());
  if om is not null then return om = 'enable'; end if;
  if cat.key is not null and not cat.plan_gated then return true; end if;
  select features into f from public.plans where id = public.business_plan_id(_business_id);
  return f is null or parent = any(f);
end $$;

create or replace function public.has_feature(_business_id text, _key text)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  return public.has_feature_for(_business_id, _key, auth.uid());
end $$;
revoke execute on function public.has_feature_for(text, text, uuid) from public, anon;
grant execute on function public.has_feature_for(text, text, uuid) to authenticated, service_role;

create or replace function public.business_permissions(_business_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb := '{}'::jsonb; k text;
begin
  if not (public.can_manage_business(_business_id) or public.is_business_staff(_business_id) or public.view_as_active_for(_business_id) or public.has_platform_permission('businesses.view') or public.has_platform_permission('access.manage')) then
    raise exception 'Not allowed';
  end if;
  for k in select key from public.access_permissions order by category, position loop
    res := res || jsonb_build_object(k, public.has_feature(_business_id, k));
  end loop;
  return res;
end $$;

create table public.permission_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  target_type text not null check (target_type in ('business','organization','user','ai_access')),
  target_id text not null,
  key text not null default '',
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index on public.permission_audit_logs (target_type, target_id, created_at desc);
grant select on public.permission_audit_logs to authenticated;
grant all on public.permission_audit_logs to service_role;
alter table public.permission_audit_logs enable row level security;
create policy "permission history admin read" on public.permission_audit_logs for select to authenticated
  using (public.has_platform_permission('access.manage') or public.has_platform_permission('activity.view'));

create or replace function public.log_permission_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare tt text; tid text; k text := ''; b jsonb; a jsonb; r jsonb;
begin
  if tg_op <> 'INSERT' then b := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then a := to_jsonb(new); end if;
  r := coalesce(a, b);
  if tg_table_name = 'business_overrides' then tt := 'business'; tid := r->>'business_id'; k := (r->>'kind') || ':' || (r->>'key');
  elsif tg_table_name = 'user_permission_overrides' then tt := 'user'; tid := (r->>'business_id') || ':' || (r->>'user_id'); k := r->>'key';
  elsif tg_table_name = 'organization_permissions' then tt := 'organization'; tid := r->>'group_id'; k := r->>'key';
  else tt := 'ai_access'; tid := r->>'business_id'; k := 'ai_access'; end if;
  insert into public.permission_audit_logs (actor_id, target_type, target_id, key, before, after) values (auth.uid(), tt, tid, k, b, a);
  return null;
end $$;
revoke execute on function public.log_permission_change() from public, anon, authenticated;
create trigger business_overrides_history after insert or update or delete on public.business_overrides for each row execute function public.log_permission_change();
create trigger user_permission_overrides_history after insert or update or delete on public.user_permission_overrides for each row execute function public.log_permission_change();
create trigger organization_permissions_history after insert or update or delete on public.organization_permissions for each row execute function public.log_permission_change();
create trigger business_ai_access_history after insert or update or delete on public.business_ai_access for each row execute function public.log_permission_change();

revoke execute on function public.org_can_manage_business(text) from anon;
revoke execute on function public.owns_business_directly(text) from anon;
revoke execute on function public.org_role(uuid) from anon;
revoke execute on function public.create_organization(text, text, text, text) from anon;
revoke execute on function public.org_invite_member(uuid, text, text, uuid, text[]) from anon;
revoke execute on function public.org_remove_member(uuid) from anon;
revoke execute on function public.accept_org_invites() from anon;
revoke execute on function public.org_request_client(uuid, text, uuid, text) from anon;
revoke execute on function public.org_decide_client(uuid, text, boolean) from anon;
revoke execute on function public.org_revoke_client(uuid, text) from anon;
revoke execute on function public.business_org_links(text) from anon;
revoke execute on function public.my_organizations() from anon;
revoke execute on function public.org_portfolio(uuid) from anon;
revoke execute on function public.business_permissions(text) from anon;