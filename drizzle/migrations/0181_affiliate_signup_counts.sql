create or replace function public.affiliate_signup_dates(_code text)
returns setof timestamptz language sql stable security definer set search_path = public, auth as $$
  select u.created_at from auth.users u where upper(u.raw_user_meta_data->>'ref_code') = upper(_code) order by 1 desc limit 5000;
$$;
revoke all on function public.affiliate_signup_dates(text) from public, anon, authenticated;
grant execute on function public.affiliate_signup_dates(text) to service_role;