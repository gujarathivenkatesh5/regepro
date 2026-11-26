create table public.ai_access_mode_policy (
  account_level text not null check (account_level in ('admin','agency','enterprise','business')),
  mode text not null check (mode in ('hybrid','byok','managed')),
  enabled boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (account_level, mode)
);
grant select, insert, update on public.ai_access_mode_policy to authenticated;
grant all on public.ai_access_mode_policy to service_role;
alter table public.ai_access_mode_policy enable row level security;
create policy "AI admins read mode policy" on public.ai_access_mode_policy for select to authenticated using (public.has_platform_permission('ai.manage'));
create policy "AI admins write mode policy" on public.ai_access_mode_policy for insert to authenticated with check (public.has_platform_permission('ai.manage'));
create policy "AI admins update mode policy" on public.ai_access_mode_policy for update to authenticated using (public.has_platform_permission('ai.manage')) with check (public.has_platform_permission('ai.manage'));
insert into public.ai_access_mode_policy (account_level, mode)
select l, m from unnest(array['admin','agency','enterprise','business']) l cross join unnest(array['hybrid','byok','managed']) m
on conflict do nothing;

alter table public.ai_platform_settings add column if not exists hybrid_order text not null default 'own_first' check (hybrid_order in ('own_first','managed_first'));
alter table public.business_ai_access add column if not exists hybrid_order text check (hybrid_order is null or hybrid_order in ('own_first','managed_first'));
alter table public.ai_call_logs add column if not exists billing_owner_type text check (billing_owner_type is null or billing_owner_type in ('platform','admin','agency','enterprise','business','byok'));
alter table public.ai_call_logs add column if not exists billing_owner_id text;