-- Each signed-in person keeps their own look-and-feel choices (theme mode, colours, density) across devices.
create table if not exists public.user_preferences (
  user_id uuid primary key,
  appearance jsonb not null default '{}'::jsonb check (pg_column_size(appearance) <= 4096),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.user_preferences to authenticated;
grant all on public.user_preferences to service_role;
alter table public.user_preferences enable row level security;
create policy "Own preferences read" on public.user_preferences for select to authenticated using (user_id = auth.uid());
create policy "Own preferences insert" on public.user_preferences for insert to authenticated with check (user_id = auth.uid());
create policy "Own preferences update" on public.user_preferences for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());