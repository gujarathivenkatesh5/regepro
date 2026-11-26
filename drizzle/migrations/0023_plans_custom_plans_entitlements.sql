
alter table public.plans
  add column if not exists description text not null default '',
  add column if not exists monthly_price numeric(12,2),
  add column if not exists annual_price numeric(12,2),
  add column if not exists trial_days int not null default 0 check (trial_days between 0 and 365),
  add column if not exists status text not null default 'active' check (status in ('active','inactive','archived')),
  add column if not exists features text[],
  add column if not exists max_bookings_month int check (max_bookings_month is null or max_bookings_month >= 0),
  add column if not exists max_quotations_month int check (max_quotations_month is null or max_quotations_month >= 0),
  add column if not exists max_storage_mb int check (max_storage_mb is null or max_storage_mb >= 0),
  add column if not exists max_ai_requests_month int check (max_ai_requests_month is null or max_ai_requests_month >= 0),
  add column if not exists is_custom boolean not null default false,
  add column if not exists custom_business_id text references public.businesses(id) on delete cascade,
  add column if not exists updated_at timestamptz not null default now();
comment on column public.plans.features is 'NULL = every feature; otherwise the list of feature keys included';
update public.plans set monthly_price = 499, annual_price = 5988 where id = 'starter' and monthly_price is null;
update public.plans set monthly_price = 999, annual_price = 11988 where id = 'growth' and monthly_price is null;
update public.plans set monthly_price = 1999, annual_price = 23988 where id = 'pro' and monthly_price is null;
update public.plans set monthly_price = 0, annual_price = 0 where id = 'trial' and monthly_price is null;

alter table public.business_plans
  add column if not exists expires_at timestamptz,
  add column if not exists billing_interval text not null default 'month' check (billing_interval in ('month','year','custom','none')),
  add column if not exists custom_price numeric(12,2),
  add column if not exists notes text not null default '',
  add column if not exists started_at timestamptz not null default now();

create or replace function public.business_plan_id(_business_id text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select bp.plan_id from public.business_plans bp
    where bp.business_id = _business_id and (bp.expires_at is null or bp.expires_at > now())), 'trial')
$$;

create table public.business_overrides (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('limit','feature')),
  key text not null check (char_length(key) between 1 and 60),
  value_int int check (value_int is null or value_int >= 0),
  unlimited boolean not null default false,
  enabled boolean,
  reason text not null default '' check (char_length(reason) <= 300),
  expires_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (business_id, kind, key)
);
grant select, insert, update, delete on public.business_overrides to authenticated;
grant all on public.business_overrides to service_role;
alter table public.business_overrides enable row level security;
create policy "overrides admin all" on public.business_overrides for all to authenticated
  using (public.has_platform_permission('businesses.manage')) with check (public.has_platform_permission('businesses.manage'));
create policy "overrides managers read" on public.business_overrides for select to authenticated
  using (public.can_manage_business(business_id) or public.has_platform_permission('businesses.view'));

create table public.subscription_history (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  action text not null,
  plan_id text,
  details jsonb not null default '{}'::jsonb,
  actor_id uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index subscription_history_biz_idx on public.subscription_history (business_id, created_at desc);
grant select, insert on public.subscription_history to authenticated;
grant all on public.subscription_history to service_role;
alter table public.subscription_history enable row level security;
create policy "subhist admin insert" on public.subscription_history for insert to authenticated
  with check (public.has_platform_permission('businesses.manage'));
create policy "subhist read" on public.subscription_history for select to authenticated
  using (public.can_manage_business(business_id) or public.has_platform_permission('businesses.view'));

create or replace function public.business_plans_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.subscription_history (business_id, action, plan_id, details) values (old.business_id, 'plan.removed', old.plan_id, '{}'::jsonb);
    return old;
  end if;
  insert into public.subscription_history (business_id, action, plan_id, details)
  values (new.business_id, case when tg_op = 'INSERT' then 'plan.assigned' when old.plan_id <> new.plan_id then 'plan.changed' else 'plan.updated' end,
    new.plan_id, jsonb_build_object('expires_at', new.expires_at, 'billing_interval', new.billing_interval, 'custom_price', new.custom_price,
      'previous_plan', case when tg_op = 'UPDATE' then old.plan_id end, 'previous_expires_at', case when tg_op = 'UPDATE' then old.expires_at end));
  return new;
end $$;
create trigger business_plans_history after insert or update or delete on public.business_plans
  for each row execute function public.business_plans_history();

-- Effective limit: active override > assigned plan. NULL = unlimited.
create or replace function public.business_limit(_business_id text, _key text) returns int
language plpgsql stable security definer set search_path = public as $$
declare o public.business_overrides; p public.plans;
begin
  select * into o from public.business_overrides where business_id = _business_id and kind = 'limit' and key = _key and (expires_at is null or expires_at > now());
  if found then return case when o.unlimited then null else o.value_int end; end if;
  select * into p from public.plans where id = public.business_plan_id(_business_id);
  if not found then return null; end if;
  return case _key
    when 'staff' then p.max_staff when 'branches' then p.max_branches when 'departments' then p.max_departments
    when 'ai_drafts_month' then p.max_ai_drafts_month when 'ai_requests_month' then p.max_ai_requests_month
    when 'bookings_month' then p.max_bookings_month when 'quotations_month' then p.max_quotations_month
    when 'storage_mb' then p.max_storage_mb else null end;
end $$;

-- Feature access: security block (suspended/archived or platform switch off) > override > plan > default (on).
create or replace function public.has_feature(_business_id text, _key text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare st text; o public.business_overrides; f text[]; flag boolean;
begin
  select account_status into st from public.businesses where id = _business_id;
  if st in ('suspended','archived') then return false; end if;
  select enabled into flag from public.feature_flags where key = 'module.' || _key;
  if flag = false then return false; end if;
  select * into o from public.business_overrides where business_id = _business_id and kind = 'feature' and key = _key and (expires_at is null or expires_at > now());
  if found and o.enabled is not null then return o.enabled; end if;
  select features into f from public.plans where id = public.business_plan_id(_business_id);
  return f is null or _key = any(f);
end $$;
grant execute on function public.has_feature(text, text) to authenticated, service_role;
grant execute on function public.business_limit(text, text) to authenticated, service_role;

create or replace function public.business_entitlements(_business_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.plans; bp public.business_plans; res jsonb; k text;
  feats text[] := array['ai','reviews','bookings','quotes','crm','landing','integrations','staff','reports','marketing','finance','inventory'];
  lims text[] := array['staff','branches','departments','ai_drafts_month','ai_requests_month','bookings_month','quotations_month','storage_mb'];
  fobj jsonb := '{}'::jsonb; lobj jsonb := '{}'::jsonb;
begin
  if not (public.can_manage_business(_business_id) or public.view_as_active_for(_business_id) or public.has_platform_permission('businesses.view')) then
    raise exception 'Not allowed';
  end if;
  select * into p from public.plans where id = public.business_plan_id(_business_id);
  select * into bp from public.business_plans where business_id = _business_id;
  foreach k in array feats loop fobj := fobj || jsonb_build_object(k, public.has_feature(_business_id, k)); end loop;
  foreach k in array lims loop lobj := lobj || jsonb_build_object(k, public.business_limit(_business_id, k)); end loop;
  res := jsonb_build_object(
    'plan_id', p.id, 'plan_name', p.name, 'is_custom', p.is_custom, 'expires_at', bp.expires_at,
    'expired', bp.expires_at is not null and bp.expires_at <= now(), 'billing_interval', bp.billing_interval,
    'features', fobj, 'limits', lobj,
    'usage', jsonb_build_object(
      'staff', (select count(*) from public.staff_members where business_id = _business_id and status <> 'revoked'),
      'branches', (select count(*) from public.branches where business_id = _business_id),
      'departments', (select count(*) from public.departments where business_id = _business_id),
      'ai_drafts_month', (select count(*) from public.review_drafts where business_id = _business_id and created_at >= date_trunc('month', now())),
      'ai_requests_month', (select count(*) from public.ai_call_logs where business_id = _business_id and ok and created_at >= date_trunc('month', now())),
      'bookings_month', (select count(*) from public.appointments where business_id = _business_id and created_at >= date_trunc('month', now())),
      'quotations_month', (select count(*) from public.quotations where business_id = _business_id and created_at >= date_trunc('month', now()))),
    'overrides', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'key', key, 'value', value_int, 'unlimited', unlimited, 'enabled', enabled, 'expires_at', expires_at, 'reason', reason))
       from public.business_overrides where business_id = _business_id and (expires_at is null or expires_at > now())), '[]'::jsonb));
  return res;
end $$;
grant execute on function public.business_entitlements(text) to authenticated;

create or replace function public.enforce_plan_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int; what text;
begin
  if tg_table_name = 'branches' then
    lim := public.business_limit(new.business_id, 'branches');
    select count(*) into cnt from public.branches where business_id = new.business_id; what := 'branches';
  else
    lim := public.business_limit(new.business_id, 'departments');
    select count(*) into cnt from public.departments where business_id = new.business_id; what := 'departments';
  end if;
  if lim is not null and cnt >= lim then
    raise exception 'Plan limit reached for %: your plan allows %. Ask your admin to upgrade.', what, lim;
  end if;
  return new;
end $$;

create or replace function public.enforce_staff_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  if tg_op = 'UPDATE' and not (old.status = 'revoked' and new.status <> 'revoked') then return new; end if;
  lim := public.business_limit(new.business_id, 'staff');
  select count(*) into cnt from public.staff_members where business_id = new.business_id and status <> 'revoked' and id <> new.id;
  if lim is not null and cnt >= lim then
    raise exception 'Plan limit reached for staff: your plan allows %. Ask your admin to upgrade.', lim;
  end if;
  return new;
end $$;
drop trigger if exists staff_members_plan_limit on public.staff_members;
create trigger staff_members_plan_limit before insert or update of status on public.staff_members
  for each row execute function public.enforce_staff_limit();

create or replace function public.ai_quota_ok(_business_id text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare lim int;
begin
  if not public.has_feature(_business_id, 'ai') then return false; end if;
  lim := public.business_limit(_business_id, 'ai_drafts_month');
  return lim is null or (select count(*) from public.review_drafts d where d.business_id = _business_id and d.created_at >= date_trunc('month', now())) < lim;
end $$;

create or replace function public.enforce_monthly_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int; feat text; lkey text; label text;
begin
  if tg_table_name = 'quotations' then feat := 'quotes'; lkey := 'quotations_month'; label := 'quotes';
    select count(*) into cnt from public.quotations where business_id = new.business_id and created_at >= date_trunc('month', now());
  else feat := 'bookings'; lkey := 'bookings_month'; label := 'bookings';
    select count(*) into cnt from public.appointments where business_id = new.business_id and created_at >= date_trunc('month', now());
  end if;
  if not public.has_feature(new.business_id, feat) then
    raise exception 'This feature is not included in the current plan.';
  end if;
  lim := public.business_limit(new.business_id, lkey);
  if lim is not null and cnt >= lim then
    raise exception 'Plan limit reached for % this month: your plan allows %. Ask your admin to upgrade.', label, lim;
  end if;
  return new;
end $$;
create trigger quotations_monthly_limit before insert on public.quotations for each row execute function public.enforce_monthly_limit();
create trigger appointments_monthly_limit before insert on public.appointments for each row execute function public.enforce_monthly_limit();

-- Server-side feature gates on writes (restrictive: apply on top of existing policies).
create policy "feature gate crm" on public.leads as restrictive for insert to authenticated with check (public.has_feature(business_id, 'crm'));
create policy "feature gate landing" on public.landing_pages as restrictive for insert to authenticated with check (public.has_feature(business_id, 'landing'));
create policy "feature gate integrations" on public.webhook_endpoints as restrictive for insert to authenticated with check (public.has_feature(business_id, 'integrations'));
create policy "feature gate invoices" on public.invoices as restrictive for insert to authenticated with check (public.has_feature(business_id, 'finance'));

-- Admin plan writes need businesses.manage (main admin always passes).
create policy "Platform admins manage plans" on public.plans for all to authenticated
  using (public.has_platform_permission('businesses.manage')) with check (public.has_platform_permission('businesses.manage'));
create policy "Platform admins set business plans" on public.business_plans for all to authenticated
  using (public.has_platform_permission('businesses.manage')) with check (public.has_platform_permission('businesses.manage'));
