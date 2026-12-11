create or replace function public.affiliate_click_counts()
returns table (affiliate_id uuid, total bigint, last30 bigint) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  return query select c.affiliate_id, count(*)::bigint, count(*) filter (where c.created_at >= now() - interval '30 days')::bigint
    from public.affiliate_link_clicks c group by c.affiliate_id;
end $$;
revoke execute on function public.affiliate_click_counts() from public, anon;
grant execute on function public.affiliate_click_counts() to authenticated;