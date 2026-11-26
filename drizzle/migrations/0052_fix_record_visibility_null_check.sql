create or replace function public.can_see_entity(_e public.entity_ids)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    coalesce(_e.business_id is not null and public.can_manage_business(_e.business_id), false)
    or coalesce(_e.group_id is not null and public.org_role(_e.group_id) is not null, false)
    or coalesce(_e.user_ref = auth.uid(), false)
    or coalesce(public.has_platform_permission('businesses.view'), false))
$$;
revoke execute on function public.can_see_entity(public.entity_ids) from public, anon;
grant execute on function public.can_see_entity(public.entity_ids) to authenticated;