create or replace function public.business_publicly_listed(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.businesses
    where id = _business_id and setup_completed is true and deleted_at is null
      and account_status not in ('suspended','archived','inactive')
  )
$$;
revoke all on function public.business_publicly_listed(text) from public;
grant execute on function public.business_publicly_listed(text) to anon, authenticated, service_role;

drop policy if exists "Visitors view team" on public.business_team;
create policy "Visitors view team" on public.business_team for select to anon using (public.business_publicly_listed(business_id));
drop policy if exists "Visitors view services" on public.business_services;
create policy "Visitors view services" on public.business_services for select to anon using (public.business_publicly_listed(business_id));