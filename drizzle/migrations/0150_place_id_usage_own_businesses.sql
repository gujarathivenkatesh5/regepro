create or replace function public.place_id_usage(_business_id text, _place_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_manage_business(_business_id) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'same_business', (select count(*) from public.place_id_records where business_id = _business_id and place_id = _place_id),
    'other_businesses', (select count(distinct r.business_id) from public.place_id_records r
                          where r.business_id <> _business_id and r.place_id = _place_id
                            and public.can_manage_business(r.business_id)));
end $$;
revoke execute on function public.place_id_usage(text, text) from public, anon;
grant execute on function public.place_id_usage(text, text) to authenticated;