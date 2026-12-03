create table public.business_themes (
  business_id text primary key references public.businesses(id) on delete cascade,
  palette text not null default 'default',
  mode text not null default 'dark' check (mode in ('light','dark')),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
grant select, insert, update, delete on public.business_themes to authenticated;
grant all on public.business_themes to service_role;
alter table public.business_themes enable row level security;
create policy "Managers read own business theme" on public.business_themes for select to authenticated using (public.can_manage_business(business_id));
create policy "Managers insert own business theme" on public.business_themes for insert to authenticated with check (public.can_manage_business(business_id));
create policy "Managers update own business theme" on public.business_themes for update to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create policy "Managers delete own business theme" on public.business_themes for delete to authenticated using (public.can_manage_business(business_id));

create or replace function public.business_themes_touch() returns trigger language plpgsql set search_path = public as $$
begin
  if new.palette !~ '^[a-z]{2,20}$' then raise exception 'Invalid theme'; end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger business_themes_touch before insert or update on public.business_themes for each row execute function public.business_themes_touch();

create table public.platform_theme_policy (
  id boolean primary key default true check (id),
  palette text not null default 'default',
  mode text not null default 'dark' check (mode in ('light','dark')),
  enforce boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.platform_theme_policy (id) values (true);
grant select, update on public.platform_theme_policy to authenticated;
grant all on public.platform_theme_policy to service_role;
alter table public.platform_theme_policy enable row level security;
create policy "Signed-in users read theme policy" on public.platform_theme_policy for select to authenticated using (true);
create policy "Admins update theme policy" on public.platform_theme_policy for update to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create or replace function public.public_business_theme(_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  with b as (
    select id from public.businesses where id = _key or bid = upper(_key) limit 1
  ), p as (select * from public.platform_theme_policy where id limit 1)
  select jsonb_build_object(
    'policy', (select jsonb_build_object('palette', p.palette, 'mode', p.mode, 'enforce', p.enforce) from p),
    'business', (select jsonb_build_object('palette', t.palette, 'mode', t.mode) from public.business_themes t join b on b.id = t.business_id)
  )
$$;
revoke all on function public.public_business_theme(text) from public;
grant execute on function public.public_business_theme(text) to anon, authenticated, service_role;