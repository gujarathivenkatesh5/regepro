create or replace function public.register_business(_name text, _city text, _phone text, _business_type text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare uid uuid := auth.uid(); mail text; confirmed timestamptz; owned int; candidate text; tries int := 0; initial_status text;
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  select email, email_confirmed_at into mail, confirmed from auth.users where id = uid;
  if mail is null or confirmed is null then raise exception 'Please confirm your email address first'; end if;
  if char_length(trim(coalesce(_name, ''))) < 2 or char_length(_name) > 200 then raise exception 'Enter your business name'; end if;
  if char_length(coalesce(_city, '')) > 100 or char_length(coalesce(_phone, '')) > 30 then raise exception 'Details are too long'; end if;
  if coalesce(_business_type, '') !~ '^[a-z0-9_-]{1,60}$' then raise exception 'Choose a business category'; end if;
  select count(*) into owned from public.business_members where user_id = uid and role = 'owner';
  if owned >= 5 and not public.has_role(uid, 'admin') then
    raise exception 'You can register up to 5 businesses yourself. Contact the admin for more.';
  end if;
  loop
    candidate := lpad((1 + floor(random() * 999999))::int::text, 6, '0');
    exit when not exists (select 1 from public.businesses where id = candidate);
    tries := tries + 1;
    if tries > 100 then raise exception 'Could not create a business ID'; end if;
  end loop;
  initial_status := case when public.has_role(uid, 'admin') then 'active' else 'pending' end;
  insert into public.businesses (id, name, location, city, phone, business_type, subscription_status, demo_end_date, account_status)
  values (candidate, trim(_name), trim(coalesce(_city, '')), trim(coalesce(_city, '')), trim(coalesce(_phone, '')),
          _business_type, 'demo', current_date + 7, initial_status);
  insert into public.business_owners (business_id, email) values (candidate, lower(mail));
  insert into public.business_members (business_id, user_id, role, status)
  values (candidate, uid, 'owner', 'active') on conflict (business_id, user_id) do nothing;
  insert into public.business_plans (business_id, plan_id, updated_by) values (candidate, 'trial', uid);
  return candidate;
end $$;
revoke execute on function public.register_business(text, text, text, text) from public, anon;
grant execute on function public.register_business(text, text, text, text) to authenticated;

create or replace function public.admin_approve_business(_business_id text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare b public.businesses;
begin
  if not (public.has_platform_permission('accounts.manage') or public.has_platform_permission('businesses.manage')) then
    raise exception 'Not allowed';
  end if;
  select * into b from public.businesses where id = _business_id and deleted_at is null for update;
  if not found then raise exception 'Business not found'; end if;
  update public.businesses
  set account_status = 'active',
      demo_end_date = case when subscription_status = 'demo' then greatest(coalesce(demo_end_date, current_date), current_date + 7) else demo_end_date end
  where id = _business_id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), _business_id, 'business.approved', jsonb_build_object('name', b.name, 'from', b.account_status, 'to', 'active'));
end $$;
revoke execute on function public.admin_approve_business(text) from public, anon;
grant execute on function public.admin_approve_business(text) to authenticated;