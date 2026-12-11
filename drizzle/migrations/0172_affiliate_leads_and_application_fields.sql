alter table public.affiliates
  add column if not exists whatsapp text not null default '' check (char_length(whatsapp) <= 20),
  add column if not exists state text not null default '' check (char_length(state) <= 100),
  add column if not exists organization text not null default '' check (char_length(organization) <= 150),
  add column if not exists experience text not null default '' check (char_length(experience) <= 500),
  add column if not exists join_reason text not null default '' check (char_length(join_reason) <= 500),
  add column if not exists terms_accepted_at timestamptz;

create or replace function public.apply_affiliate_profile(_name text, _payout_note text, _phone text, _whatsapp text, _city text, _state text, _country text,
  _organization text, _website text, _channels text, _experience text, _reason text, _accept_terms boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if not coalesce(_accept_terms,false) then raise exception 'Please accept the affiliate terms'; end if;
  rid := public.apply_affiliate_details(_name, _payout_note, _phone, _city, _country, _website, _channels);
  update public.affiliates set whatsapp = left(trim(coalesce(_whatsapp,'')),20), state = left(trim(coalesce(_state,'')),100),
    organization = left(trim(coalesce(_organization,'')),150), experience = left(trim(coalesce(_experience,'')),500),
    join_reason = left(trim(coalesce(_reason,'')),500), terms_accepted_at = now()
  where id = rid;
  return rid;
end $$;
revoke execute on function public.apply_affiliate_profile(text,text,text,text,text,text,text,text,text,text,text,text,boolean) from public, anon;
grant execute on function public.apply_affiliate_profile(text,text,text,text,text,text,text,text,text,text,text,text,boolean) to authenticated, service_role;

create table public.affiliate_leads (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates(id) on delete cascade,
  business_name text not null check (char_length(business_name) between 2 and 150),
  contact_name text not null default '' check (char_length(contact_name) <= 120),
  phone text not null check (char_length(phone) between 6 and 20),
  email text not null default '' check (char_length(email) <= 255),
  category text not null default '' check (char_length(category) <= 100),
  city text not null default '' check (char_length(city) <= 100),
  state text not null default '' check (char_length(state) <= 100),
  website text not null default '' check (char_length(website) <= 300),
  notes text not null default '' check (char_length(notes) <= 1000),
  follow_up_on date,
  status text not null default 'new' check (status in ('new','contacted','demo_scheduled','interested','registered','converted','rejected')),
  admin_note text not null default '' check (char_length(admin_note) <= 1000),
  phone_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index affiliate_leads_phone_uniq on public.affiliate_leads (phone_key);
create index affiliate_leads_affiliate_idx on public.affiliate_leads (affiliate_id, created_at desc);
alter table public.affiliate_leads enable row level security;
create policy "affiliate leads read" on public.affiliate_leads for select to authenticated using (
  (select public.has_platform_permission('growth.manage'))
  or affiliate_id in (select a.id from public.affiliates a where a.user_id = (select auth.uid())));

create or replace function public.submit_affiliate_lead(_business_name text, _contact_name text, _phone text, _email text, _category text,
  _city text, _state text, _website text, _notes text, _follow_up_on date)
returns uuid language plpgsql security definer set search_path = public as $$
declare aff uuid; k text; rid uuid; recent int;
begin
  select id into aff from public.affiliates where user_id = auth.uid() and status = 'approved';
  if aff is null then raise exception 'Only approved affiliates can submit leads'; end if;
  k := right(regexp_replace(coalesce(_phone,''), '\D', '', 'g'), 10);
  if char_length(k) < 6 then raise exception 'Enter a valid mobile number'; end if;
  if char_length(trim(coalesce(_business_name,''))) < 2 then raise exception 'Enter the business name'; end if;
  select count(*) into recent from public.affiliate_leads where affiliate_id = aff and created_at > now() - interval '1 hour';
  if recent >= 30 then raise exception 'Too many leads in the last hour. Please try again later.'; end if;
  if exists (select 1 from public.affiliate_leads where phone_key = k) then raise exception 'This business has already been submitted as a lead'; end if;
  insert into public.affiliate_leads (affiliate_id, business_name, contact_name, phone, email, category, city, state, website, notes, follow_up_on, phone_key)
  values (aff, trim(_business_name), left(trim(coalesce(_contact_name,'')),120), left(trim(_phone),20), left(lower(trim(coalesce(_email,''))),255),
    left(trim(coalesce(_category,'')),100), left(trim(coalesce(_city,'')),100), left(trim(coalesce(_state,'')),100),
    left(trim(coalesce(_website,'')),300), left(trim(coalesce(_notes,'')),1000), _follow_up_on, k)
  returning id into rid;
  return rid;
end $$;
revoke execute on function public.submit_affiliate_lead(text,text,text,text,text,text,text,text,text,date) from public, anon;
grant execute on function public.submit_affiliate_lead(text,text,text,text,text,text,text,text,text,date) to authenticated, service_role;

create or replace function public.update_affiliate_lead(_id uuid, _status text, _admin_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if _status not in ('new','contacted','demo_scheduled','interested','registered','converted','rejected') then raise exception 'Unknown status'; end if;
  update public.affiliate_leads set status = _status, admin_note = left(coalesce(_admin_note,''),1000), updated_at = now() where id = _id;
  if not found then raise exception 'Lead not found'; end if;
  insert into public.audit_logs (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'affiliate_lead.update', 'affiliate_leads', _id::text, jsonb_build_object('status', _status));
end $$;
revoke execute on function public.update_affiliate_lead(uuid,text,text) from public, anon;
grant execute on function public.update_affiliate_lead(uuid,text,text) to authenticated, service_role;