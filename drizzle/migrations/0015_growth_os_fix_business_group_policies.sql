-- The two group tables referenced each other in their read rules, which loops forever.
-- Ownership and membership checks now go through definer functions that skip row rules.
create or replace function public.owns_business_group(_group_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_groups g where g.id = _group_id and g.owner_user_id = auth.uid())
$$;
create or replace function public.manages_group_member(_group_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_group_members m where m.group_id = _group_id and public.can_manage_business(m.business_id))
$$;
revoke execute on function public.owns_business_group(uuid) from public, anon;
revoke execute on function public.manages_group_member(uuid) from public, anon;
grant execute on function public.owns_business_group(uuid) to authenticated;
grant execute on function public.manages_group_member(uuid) to authenticated;

drop policy if exists "groups member read" on public.business_groups;
create policy "groups member read" on public.business_groups for select to authenticated using (public.manages_group_member(id));

drop policy if exists "group members read" on public.business_group_members;
create policy "group members read" on public.business_group_members for select to authenticated using (public.can_manage_business(business_id) or public.owns_business_group(group_id));

drop policy if exists "group members write" on public.business_group_members;
create policy "group members write" on public.business_group_members for all to authenticated
  using (public.can_manage_business(business_id) and public.owns_business_group(group_id))
  with check (public.can_manage_business(business_id) and public.owns_business_group(group_id));