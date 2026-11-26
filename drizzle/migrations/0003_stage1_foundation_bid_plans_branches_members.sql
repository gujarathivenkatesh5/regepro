-- Stage 1 foundation: permanent public Business ID (BID), plans + limits, branches,
-- departments, business memberships, portfolio stats and owner-readable activity.

-- ---------- 1. BID ----------
create or replace function public.random_bid()
returns text language plpgsql volatile set search_path = public as $$
declare alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text := 'BIZ-'; i int;
begin
  for i in 1..8 loop c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1); end loop;
  return c;
end $$;

create table public.retired_bids (
  bid text primary key,
  retired_at timestamptz not null default now()
);
grant all on public.retired_bids to service_role;
alter table public.retired_bids enable row level security;

alter table public.businesses add column bid text;
update public.businesses set bid = public.random_bid() where bid is null;
alter table public.businesses alter column bid set default public.random_bid();
alter table public.businesses alter column bid set not null;
alter table public.businesses add constraint businesses_bid_format check (bid ~ '^BIZ-[A-HJ-NP-Z2-9]{8}$');
create unique index businesses_bid_key on public.businesses (bid);

create or replace function public.assign_business_bid()
returns trigger language plpgsql security definer set search_path = public as $$
declare tries int := 0;
begin
  if tg_op = 'UPDATE' then
    if new.bid is distinct from old.bid then
      raise exception 'The business ID (BID) is permanent and cannot be changed';
    end if;
    return new;
  end if;
  new.bid := public.random_bid();
  while exists (select 1 from public.businesses where bid = new.bid)
     or exists (select 1 from public.retired_bids where bid = new.bid) loop
    tries := tries + 1;
    if tries > 20 then raise exception 'Could not generate a unique business ID'; end if;
    new.bid := public.random_bid();
  end loop;
  return new;
end $$;
revoke execute on function public.assign_business_bid() from public, anon, authenticated;
create trigger businesses_bid before insert or update of bid on public.businesses
  for each row execute function public.assign_business_bid();

create or replace function public.retire_business_bid()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.retired_bids (bid) values (old.bid) on conflict do nothing;
  return old;
end $$;
revoke execute on function public.retire_business_bid() from public, anon, authenticated;
create trigger businesses_retire_bid after delete on public.businesses
  for each row execute function public.retire_business_bid();

-- ---------- 2. Plans and limits (null = unlimited) ----------
create table public.plans (
  id text primary key check (id ~ '^[a-z_]{2,30}$'),
  name text not null check (char_length(name) between 1 and 60),
  position int not null default 0,
  max_branches int check (max_branches is null or max_branches >= 0),
  max_departments int check (max_departments is null or max_departments >= 0),
  max_staff int check (max_staff is null or max_staff >= 0),
  max_ai_drafts_month int check (max_ai_drafts_month is null or max_ai_drafts_month >= 0),
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.plans to authenticated;
grant all on public.plans to service_role;
alter table public.plans enable row level security;
create policy "Signed-in users view plans" on public.plans for select to authenticated using (true);
create policy "Admins manage plans" on public.plans for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

insert into public.plans (id, name, position, max_branches, max_departments, max_staff, max_ai_drafts_month) values
  ('trial', 'Free trial', 0, 1, 5, 5, 300),
  ('starter', 'Starter', 1, 2, 10, 15, 1000),
  ('growth', 'Growth', 2, 5, 30, 50, 3000),
  ('pro', 'Pro', 3, 20, 100, 200, 10000),
  ('enterprise', 'Enterprise', 4, null, null, null, null);

create table public.business_plans (
  business_id text primary key references public.businesses(id) on delete cascade,
  plan_id text not null references public.plans(id),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.business_plans to authenticated;
grant all on public.business_plans to service_role;
alter table public.business_plans enable row level security;
create policy "Managers view their plan" on public.business_plans for select to authenticated
  using (public.can_manage_business(business_id));
create policy "Admins set plans" on public.business_plans for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create or replace function public.business_plan_id(_business_id text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select plan_id from public.business_plans where business_id = _business_id), 'trial')
$$;
revoke execute on function public.business_plan_id(text) from public, anon;
grant execute on function public.business_plan_id(text) to authenticated;

-- Customers may call this: it only answers yes/no for the monthly AI draft allowance.
create or replace function public.ai_quota_ok(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p.max_ai_drafts_month is null or (
    select count(*) from public.review_drafts d
    where d.business_id = _business_id and d.created_at >= date_trunc('month', now())
  ) < p.max_ai_drafts_month, true)
  from public.plans p where p.id = public.business_plan_id(_business_id)
$$;
revoke execute on function public.ai_quota_ok(text) from public;
grant execute on function public.ai_quota_ok(text) to anon, authenticated;

-- ---------- 3. Branches and departments ----------
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  address text not null default '' check (char_length(address) <= 300),
  city text not null default '' check (char_length(city) <= 80),
  phone text not null default '' check (char_length(phone) <= 20),
  maps_link text not null default '' check (char_length(maps_link) <= 500),
  opening_hours text not null default '' check (char_length(opening_hours) <= 300),
  is_active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index branches_business_idx on public.branches (business_id, position);
grant select, insert, update, delete on public.branches to authenticated;
grant all on public.branches to service_role;
alter table public.branches enable row level security;
create policy "Managers manage branches" on public.branches for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create trigger branches_touch before update on public.branches for each row execute function public.touch_updated_at();

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  head_name text not null default '' check (char_length(head_name) <= 120),
  is_active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index departments_business_idx on public.departments (business_id, branch_id, position);
grant select, insert, update, delete on public.departments to authenticated;
grant all on public.departments to service_role;
alter table public.departments enable row level security;
create policy "Managers manage departments" on public.departments for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create trigger departments_touch before update on public.departments for each row execute function public.touch_updated_at();

create or replace function public.check_department_branch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.branch_id is not null and not exists (
    select 1 from public.branches where id = new.branch_id and business_id = new.business_id
  ) then
    raise exception 'That branch belongs to a different business';
  end if;
  return new;
end $$;
revoke execute on function public.check_department_branch() from public, anon, authenticated;
create trigger departments_branch_check before insert or update on public.departments
  for each row execute function public.check_department_branch();

create or replace function public.enforce_plan_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare lim int; cnt int; what text;
begin
  if tg_table_name = 'branches' then
    select max_branches into lim from public.plans where id = public.business_plan_id(new.business_id);
    select count(*) into cnt from public.branches where business_id = new.business_id;
    what := 'branches';
  else
    select max_departments into lim from public.plans where id = public.business_plan_id(new.business_id);
    select count(*) into cnt from public.departments where business_id = new.business_id;
    what := 'departments';
  end if;
  if lim is not null and cnt >= lim then
    raise exception 'Plan limit reached: your plan allows % %. Ask your admin to upgrade.', lim, what;
  end if;
  return new;
end $$;
revoke execute on function public.enforce_plan_limit() from public, anon, authenticated;
create trigger branches_plan_limit before insert on public.branches
  for each row execute function public.enforce_plan_limit();
create trigger departments_plan_limit before insert on public.departments
  for each row execute function public.enforce_plan_limit();

-- ---------- 4. Business memberships (one login, many businesses) ----------
create table public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'owner' check (role in ('owner','manager')),
  status text not null default 'active' check (status in ('active','revoked')),
  branch_id uuid references public.branches(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id)
);
create index business_members_user_idx on public.business_members (user_id);
grant select, insert, update, delete on public.business_members to authenticated;
grant all on public.business_members to service_role;
alter table public.business_members enable row level security;
create trigger business_members_touch before update on public.business_members for each row execute function public.touch_updated_at();

-- Existing confirmed owners become owner members.
insert into public.business_members (business_id, user_id, role, status)
select o.business_id, u.id, 'owner', 'active'
from public.business_owners o
join auth.users u on lower(u.email) = lower(o.email)
where u.email_confirmed_at is not null
on conflict (business_id, user_id) do nothing;

create or replace function public.can_manage_business(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(auth.uid(), 'admin') or exists (
    select 1 from public.businesses b
    where b.id = _business_id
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
  )
$$;
revoke execute on function public.can_manage_business(text) from public, anon;
grant execute on function public.can_manage_business(text) to authenticated;

create policy "Members view memberships" on public.business_members for select to authenticated
  using (user_id = auth.uid() or public.can_manage_business(business_id));
create policy "Admins manage memberships" on public.business_members for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- Keep owner memberships in step with the owner email set by the admin.
create or replace function public.sync_owner_membership()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') then
    delete from public.business_members m using auth.users u
    where m.business_id = old.business_id and m.user_id = u.id and m.role = 'owner'
      and lower(u.email) = lower(old.email);
  end if;
  if tg_op in ('INSERT','UPDATE') then
    insert into public.business_members (business_id, user_id, role, status)
    select new.business_id, u.id, 'owner', 'active' from auth.users u
    where lower(u.email) = lower(new.email) and u.email_confirmed_at is not null
    on conflict (business_id, user_id) do update set role = 'owner', status = 'active';
    return new;
  end if;
  return old;
end $$;
revoke execute on function public.sync_owner_membership() from public, anon, authenticated;
create trigger business_owners_membership after insert or update or delete on public.business_owners
  for each row execute function public.sync_owner_membership();

create or replace function public.link_owner_memberships()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null and new.email is not null then
    insert into public.business_members (business_id, user_id, role, status)
    select o.business_id, new.id, 'owner', 'active' from public.business_owners o
    where lower(o.email) = lower(new.email)
    on conflict (business_id, user_id) do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.link_owner_memberships() from public, anon, authenticated;
create trigger on_auth_user_link_memberships
  after insert or update of email_confirmed_at, email on auth.users
  for each row execute function public.link_owner_memberships();

-- ---------- 5. Activity log for organisation changes ----------
create or replace function public.log_org_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare kind text; rec jsonb; verb text;
begin
  kind := case tg_table_name when 'branches' then 'branch' when 'departments' then 'department'
                             when 'business_members' then 'member' else 'plan' end;
  verb := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
  rec := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), rec->>'business_id', kind || '.' || verb,
          jsonb_strip_nulls(jsonb_build_object('name', rec->>'name', 'role', rec->>'role',
            'status', rec->>'status', 'plan', rec->>'plan_id', 'active', rec->'is_active')));
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function public.log_org_change() from public, anon, authenticated;
create trigger branches_audit after insert or update or delete on public.branches
  for each row execute function public.log_org_change();
create trigger departments_audit after insert or update or delete on public.departments
  for each row execute function public.log_org_change();
create trigger business_members_audit after insert or update or delete on public.business_members
  for each row execute function public.log_org_change();
create trigger business_plans_audit after insert or update or delete on public.business_plans
  for each row execute function public.log_org_change();

create policy "Managers read their business activity" on public.audit_logs for select to authenticated
  using (business_id is not null and public.can_manage_business(business_id));

-- ---------- 6. Portfolio (all businesses of the signed-in user, real counts) ----------
create or replace function public.portfolio_stats()
returns table (
  id text, bid text, name text, location text, business_type text, setup_completed boolean,
  subscription_status text, account_status text, my_role text, plan_name text,
  feedback_total bigint, feedback_new bigint, drafts_total bigint, avg_rating numeric,
  leads_open bigint, branches bigint
)
language sql stable security definer set search_path = public as $$
  with mine as (
    select b.*, (
      select m.role from public.business_members m
      where m.business_id = b.id and m.user_id = auth.uid() and m.status = 'active'
    ) as member_role,
    exists (
      select 1 from public.business_owners o join auth.users u on u.id = auth.uid()
      where o.business_id = b.id and lower(o.email) = lower(u.email) and u.email_confirmed_at is not null
    ) as email_owner
    from public.businesses b
  )
  select b.id, b.bid, b.name, b.location, b.business_type, b.setup_completed,
    b.subscription_status::text, b.account_status,
    coalesce(b.member_role, case when b.email_owner then 'owner' else 'admin' end),
    (select p.name from public.plans p where p.id = public.business_plan_id(b.id)),
    (select count(*) from public.feedback f where f.business_id = b.id),
    (select count(*) from public.feedback f where f.business_id = b.id and f.status = 'new'),
    (select count(*) from public.review_drafts d where d.business_id = b.id),
    (select round(avg(r), 1) from (
       select rating as r from public.feedback where business_id = b.id
       union all select rating from public.review_drafts where business_id = b.id
     ) x),
    (select count(*) from public.leads l where l.business_id = b.id and l.status in ('new','contacted','qualified')),
    (select count(*) from public.branches br where br.business_id = b.id)
  from mine b
  where auth.uid() is not null
    and (b.member_role is not null or b.email_owner or public.has_role(auth.uid(), 'admin'))
  order by b.created_at desc
$$;
revoke execute on function public.portfolio_stats() from public, anon;
grant execute on function public.portfolio_stats() to authenticated;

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
  where p.id = public.business_plan_id(_business_id) and public.can_manage_business(_business_id)
$$;
revoke execute on function public.business_usage(text) from public, anon;
grant execute on function public.business_usage(text) to authenticated;

-- ---------- 7. Self sign-up: a confirmed user registers their own business (trial) ----------
create or replace function public.register_business(_name text, _city text, _phone text, _business_type text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare uid uuid := auth.uid(); mail text; confirmed timestamptz; owned int; candidate text; tries int := 0;
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  select email, email_confirmed_at into mail, confirmed from auth.users where id = uid;
  if mail is null or confirmed is null then raise exception 'Please confirm your email address first'; end if;
  if char_length(trim(coalesce(_name, ''))) < 2 or char_length(_name) > 200 then raise exception 'Enter your business name'; end if;
  if char_length(coalesce(_city, '')) > 100 or char_length(coalesce(_phone, '')) > 30 then raise exception 'Details are too long'; end if;
  if coalesce(_business_type, '') !~ '^[a-z0-9_-]{1,60}$' then raise exception 'Choose a business category'; end if;
  select count(*) into owned from public.business_members where user_id = uid and role = 'owner';
  if owned >= 5 and not public.has_role(uid, 'admin') then
    raise exception 'You can register up to 5 businesses yourself. Contact the admin for more.';
  end if;
  loop
    candidate := lpad((1 + floor(random() * 999999))::int::text, 6, '0');
    exit when not exists (select 1 from public.businesses where id = candidate);
    tries := tries + 1;
    if tries > 100 then raise exception 'Could not create a business ID'; end if;
  end loop;
  insert into public.businesses (id, name, location, city, phone, business_type, subscription_status, demo_end_date, account_status)
  values (candidate, trim(_name), trim(coalesce(_city, '')), trim(coalesce(_city, '')), trim(coalesce(_phone, '')),
          _business_type, 'demo', current_date + 7, 'active');
  insert into public.business_owners (business_id, email) values (candidate, lower(mail));
  insert into public.business_members (business_id, user_id, role, status)
  values (candidate, uid, 'owner', 'active') on conflict (business_id, user_id) do nothing;
  insert into public.business_plans (business_id, plan_id, updated_by) values (candidate, 'trial', uid);
  return candidate;
end $$;
revoke execute on function public.register_business(text, text, text, text) from public, anon;
grant execute on function public.register_business(text, text, text, text) to authenticated;

create or replace function public.enforce_plan_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare lim int; cnt int; what text;
begin
  if tg_table_name = 'branches' then
    select max_branches into lim from public.plans where id = public.business_plan_id(new.business_id);
    select count(*) into cnt from public.branches where business_id = new.business_id;
    what := 'branches';
  else
    select max_departments into lim from public.plans where id = public.business_plan_id(new.business_id);
    select count(*) into cnt from public.departments where business_id = new.business_id;
    what := 'departments';
  end if;
  if lim is not null and cnt >= lim then
    raise exception 'Plan limit reached for %: your plan allows %. Ask your admin to upgrade.', what, lim;
  end if;
  return new;
end $$;
revoke execute on function public.enforce_plan_limit() from public, anon, authenticated;