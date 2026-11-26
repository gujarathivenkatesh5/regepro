drop policy if exists "group members write" on public.business_group_members;
create policy "group members write" on public.business_group_members for all to authenticated
  using (public.owns_business_group(group_id) and (public.owns_business_directly(business_id) or public.has_role(auth.uid(), 'admin')))
  with check (public.owns_business_group(group_id) and (public.owns_business_directly(business_id) or public.has_role(auth.uid(), 'admin')));