-- ===== AI Provider Hub: extends the existing AI provider tables (add-only) =====
alter table public.ai_providers
  add column if not exists slug text,
  add column if not exists categories text[] not null default '{}',
  add column if not exists is_custom boolean not null default false,
  add column if not exists business_id text references public.businesses(id) on delete cascade,
  add column if not exists auth_header text not null default 'bearer' check (auth_header in ('bearer','x-api-key','api-key','none')),
  add column if not exists timeout_ms integer not null default 45000 check (timeout_ms between 2000 and 120000),
  add column if not exists max_retries integer not null default 1 check (max_retries between 0 and 3),
  add column if not exists default_model text not null default '' check (char_length(default_model) <= 160),
  add column if not exists docs_url text not null default '' check (char_length(docs_url) <= 300),
  add column if not exists pricing_url text not null default '' check (char_length(pricing_url) <= 300),
  add column if not exists catalogue_only boolean not null default false,
  add column if not exists verification text not null default 'unverified' check (verification in ('unverified','verified','failed')),
  add column if not exists last_verified_at timestamptz,
  add column if not exists free_tier_note text not null default '' check (char_length(free_tier_note) <= 500),
  add column if not exists position integer not null default 1000,
  add column if not exists deleted_at timestamptz;
create unique index if not exists ai_providers_slug_key on public.ai_providers (slug) where slug is not null;
alter table public.ai_providers drop constraint if exists ai_providers_base_url_check;
alter table public.ai_providers add constraint ai_providers_base_url_check
  check (char_length(base_url) <= 300 and (base_url ~* '^https://' or (catalogue_only and base_url = '')));

alter table public.ai_models
  add column if not exists model_type text not null default 'text' check (model_type in ('text','reasoning','code','image','video','audio','speech_to_text','text_to_speech','embedding','rerank','moderation','other')),
  add column if not exists capabilities text[] not null default '{}',
  add column if not exists context_window integer check (context_window is null or context_window > 0),
  add column if not exists max_output integer check (max_output is null or max_output > 0),
  add column if not exists price_in_per_m numeric check (price_in_per_m is null or price_in_per_m >= 0),
  add column if not exists price_out_per_m numeric check (price_out_per_m is null or price_out_per_m >= 0),
  add column if not exists last_seen_at timestamptz,
  add column if not exists last_tested_at timestamptz,
  add column if not exists test_ok boolean;

alter table public.ai_provider_keys
  add column if not exists scope text not null default 'platform' check (scope in ('platform','business')),
  add column if not exists business_id text references public.businesses(id) on delete cascade,
  add column if not exists allowed_models text[] not null default '{}',
  add column if not exists daily_limit integer check (daily_limit is null or daily_limit > 0),
  add column if not exists used_day text not null default '',
  add column if not exists used_today integer not null default 0,
  add column if not exists rotate_by date,
  add column if not exists last_used_at timestamptz,
  add column if not exists disabled_reason text not null default '' check (char_length(disabled_reason) <= 200);
alter table public.ai_provider_keys add constraint ai_provider_keys_scope_business check ((scope = 'business') = (business_id is not null)) not valid;

alter table public.ai_call_logs
  add column if not exists provider_id uuid,
  add column if not exists key_id uuid,
  add column if not exists feature text not null default '',
  add column if not exists scope text not null default 'platform',
  add column if not exists input_tokens integer,
  add column if not exists output_tokens integer,
  add column if not exists est_cost numeric,
  add column if not exists fallback boolean not null default false,
  add column if not exists is_test boolean not null default false,
  add column if not exists error_kind text not null default '';
create index if not exists ai_call_logs_business_idx on public.ai_call_logs (business_id, created_at desc);

create table public.ai_platform_settings (
  id integer primary key default 1 check (id = 1),
  strategy text not null default 'priority' check (strategy in ('priority','round_robin','least_used')),
  byok_available boolean not null default false,
  sync_enabled boolean not null default true,
  last_sync_at timestamptz,
  updated_at timestamptz not null default now()
);
grant all on public.ai_platform_settings to service_role;
alter table public.ai_platform_settings enable row level security;
insert into public.ai_platform_settings (id) values (1) on conflict do nothing;

create table public.business_ai_access (
  business_id text primary key references public.businesses(id) on delete cascade,
  ai_enabled boolean not null default true,
  allow_platform boolean not null default true,
  allow_byok boolean not null default false,
  allow_custom_gateway boolean not null default false,
  allowed_features text[] not null default '{}',
  default_provider uuid references public.ai_providers(id) on delete set null,
  default_model text not null default '' check (char_length(default_model) <= 160),
  fallback_provider uuid references public.ai_providers(id) on delete set null,
  fallback_model text not null default '' check (char_length(fallback_model) <= 160),
  monthly_request_quota integer check (monthly_request_quota is null or monthly_request_quota >= 0),
  rate_per_minute integer not null default 30 check (rate_per_minute between 1 and 600),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
grant all on public.business_ai_access to service_role;
alter table public.business_ai_access enable row level security;

create table public.ai_business_counters (
  business_id text primary key references public.businesses(id) on delete cascade,
  month text not null default '',
  month_requests integer not null default 0,
  minute_start timestamptz not null default now(),
  minute_requests integer not null default 0
);
grant all on public.ai_business_counters to service_role;
alter table public.ai_business_counters enable row level security;

create table public.ai_model_sync_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  trigger text not null default 'schedule' check (trigger in ('schedule','manual')),
  providers integer not null default 0,
  added integer not null default 0,
  errors jsonb not null default '[]'::jsonb
);
grant all on public.ai_model_sync_runs to service_role;
alter table public.ai_model_sync_runs enable row level security;

-- Atomically takes one AI request slot for a business: 'ok', or why not ('disabled','quota','rate').
create or replace function public.ai_take_business_slot(_business_id text)
returns text language plpgsql security definer set search_path = public as $$
declare a public.business_ai_access; c public.ai_business_counters; m text := to_char(now(), 'YYYY-MM');
begin
  select * into a from public.business_ai_access where business_id = _business_id;
  if found and not a.ai_enabled then return 'disabled'; end if;
  insert into public.ai_business_counters (business_id, month) values (_business_id, m) on conflict (business_id) do nothing;
  select * into c from public.ai_business_counters where business_id = _business_id for update;
  if c.month <> m then c.month := m; c.month_requests := 0; end if;
  if c.minute_start < now() - interval '1 minute' then c.minute_start := now(); c.minute_requests := 0; end if;
  if a.business_id is not null and a.monthly_request_quota is not null and c.month_requests >= a.monthly_request_quota then return 'quota'; end if;
  if c.minute_requests >= coalesce(a.rate_per_minute, 30) then return 'rate'; end if;
  update public.ai_business_counters set month = c.month, month_requests = c.month_requests + 1,
    minute_start = c.minute_start, minute_requests = c.minute_requests + 1 where business_id = _business_id;
  return 'ok';
end $$;
revoke execute on function public.ai_take_business_slot(text) from public, anon, authenticated;
grant execute on function public.ai_take_business_slot(text) to service_role;
