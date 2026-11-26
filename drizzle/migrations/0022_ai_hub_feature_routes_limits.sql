alter table public.ai_models drop constraint if exists ai_models_status_check;
alter table public.ai_models add constraint ai_models_status_check check (status in ('discovered','pending','enabled','rejected','disabled'));
alter table public.ai_models alter column status set default 'pending';
update public.ai_models set status = 'pending' where status = 'discovered';
alter table public.ai_models add column if not exists manual boolean not null default false;

alter table public.ai_provider_keys
  add column if not exists role text not null default 'primary' check (role in ('primary','backup')),
  add column if not exists last_success_at timestamptz,
  add column if not exists rotated_at timestamptz;

alter table public.ai_providers add column if not exists business_owned boolean not null default false;

alter table public.business_ai_access
  add column if not exists daily_request_quota integer check (daily_request_quota is null or daily_request_quota >= 0),
  add column if not exists monthly_budget_usd numeric check (monthly_budget_usd is null or monthly_budget_usd >= 0);

alter table public.ai_business_counters
  add column if not exists day text not null default '',
  add column if not exists day_requests integer not null default 0,
  add column if not exists month_cost numeric not null default 0,
  add column if not exists budget_alert_month text not null default '';

create table public.ai_feature_routes (
  id uuid primary key default gen_random_uuid(),
  feature text not null check (feature ~ '^[a-z_]{2,40}$'),
  business_id text references public.businesses(id) on delete cascade,
  provider_id uuid references public.ai_providers(id) on delete set null,
  model text not null default '' check (char_length(model) <= 160),
  backup_provider_id uuid references public.ai_providers(id) on delete set null,
  backup_model text not null default '' check (char_length(backup_model) <= 160),
  byok_policy text not null default 'optional' check (byok_policy in ('off','optional','preferred','required')),
  fallback_to_builtin boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index ai_feature_routes_key on public.ai_feature_routes (feature, coalesce(business_id, ''));
grant all on public.ai_feature_routes to service_role;
alter table public.ai_feature_routes enable row level security;

-- Atomic per-key counters after a successful call.
create or replace function public.ai_key_bump(_key uuid)
returns void language sql security definer set search_path = public as $$
  update public.ai_provider_keys set
    used_count = case when used_month = to_char(now(),'YYYY-MM') then used_count + 1 else 1 end,
    used_month = to_char(now(),'YYYY-MM'),
    used_today = case when used_day = to_char(now(),'YYYY-MM-DD') then used_today + 1 else 1 end,
    used_day = to_char(now(),'YYYY-MM-DD'),
    last_used_at = now(), last_success_at = now()
  where id = _key;
$$;
revoke execute on function public.ai_key_bump(uuid) from public, anon, authenticated;
grant execute on function public.ai_key_bump(uuid) to service_role;

-- Adds spend to a business month; returns true once when it first crosses 80% of its budget.
create or replace function public.ai_add_business_cost(_business_id text, _cost numeric)
returns boolean language plpgsql security definer set search_path = public as $$
declare b numeric; c public.ai_business_counters; m text := to_char(now(),'YYYY-MM');
begin
  select monthly_budget_usd into b from public.business_ai_access where business_id = _business_id;
  update public.ai_business_counters set month_cost = month_cost + coalesce(_cost,0) where business_id = _business_id and month = m returning * into c;
  if not found or b is null or b = 0 then return false; end if;
  if c.month_cost >= b * 0.8 and c.budget_alert_month <> m then
    update public.ai_business_counters set budget_alert_month = m where business_id = _business_id;
    return true;
  end if;
  return false;
end $$;
revoke execute on function public.ai_add_business_cost(text, numeric) from public, anon, authenticated;
grant execute on function public.ai_add_business_cost(text, numeric) to service_role;

create or replace function public.ai_take_business_slot(_business_id text)
returns text language plpgsql security definer set search_path = public as $$
declare a public.business_ai_access; c public.ai_business_counters; m text := to_char(now(), 'YYYY-MM'); d text := to_char(now(),'YYYY-MM-DD');
begin
  select * into a from public.business_ai_access where business_id = _business_id;
  if found and not a.ai_enabled then return 'disabled'; end if;
  insert into public.ai_business_counters (business_id, month) values (_business_id, m) on conflict (business_id) do nothing;
  select * into c from public.ai_business_counters where business_id = _business_id for update;
  if c.month <> m then c.month := m; c.month_requests := 0; c.month_cost := 0; end if;
  if c.day <> d then c.day := d; c.day_requests := 0; end if;
  if c.minute_start < now() - interval '1 minute' then c.minute_start := now(); c.minute_requests := 0; end if;
  if a.business_id is not null and a.monthly_request_quota is not null and c.month_requests >= a.monthly_request_quota then return 'quota'; end if;
  if a.business_id is not null and a.daily_request_quota is not null and c.day_requests >= a.daily_request_quota then return 'daily'; end if;
  if a.business_id is not null and a.monthly_budget_usd is not null and a.monthly_budget_usd > 0 and c.month_cost >= a.monthly_budget_usd then return 'budget'; end if;
  if c.minute_requests >= coalesce(a.rate_per_minute, 30) then return 'rate'; end if;
  update public.ai_business_counters set month = c.month, month_requests = c.month_requests + 1, month_cost = c.month_cost,
    day = c.day, day_requests = c.day_requests + 1,
    minute_start = c.minute_start, minute_requests = c.minute_requests + 1 where business_id = _business_id;
  return 'ok';
end $$;
revoke execute on function public.ai_take_business_slot(text) from public, anon, authenticated;
grant execute on function public.ai_take_business_slot(text) to service_role;