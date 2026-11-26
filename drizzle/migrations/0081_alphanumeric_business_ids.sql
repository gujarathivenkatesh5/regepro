alter table public.businesses drop constraint if exists businesses_id_check;
alter table public.businesses add constraint businesses_id_check check (id ~ '^[A-Z0-9]{6}$');

create or replace function public.generate_business_id()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate text;
  tries int := 0;
  i int;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only admins can create businesses';
  end if;
  loop
    candidate := substr(letters, 1 + floor(random() * length(letters))::int, 1);
    for i in 1..5 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.businesses where id = candidate);
    tries := tries + 1;
    if tries > 100 then raise exception 'Could not generate a unique business ID'; end if;
  end loop;
  return candidate;
end $$;
revoke execute on function public.generate_business_id() from anon, public;
grant execute on function public.generate_business_id() to authenticated;

create or replace function public.register_business(_name text, _city text, _phone text, _business_type text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  uid uuid := auth.uid();
  mail text;
  confirmed timestamptz;
  owned int;
  candidate text;
  tries int := 0;
  i int;
  initial_status text;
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
    candidate := substr(letters, 1 + floor(random() * length(letters))::int, 1);
    for i in 1..5 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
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