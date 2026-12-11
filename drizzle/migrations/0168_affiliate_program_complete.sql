alter table public.affiliates
  add column if not exists phone text not null default '' check (char_length(phone) <= 30),
  add column if not exists city text not null default '' check (char_length(city) <= 100),
  add column if not exists country text not null default '' check (char_length(country) <= 80),
  add column if not exists website text not null default '' check (char_length(website) <= 300),
  add column if not exists channels text not null default '' check (char_length(channels) <= 500),
  add column if not exists rejection_reason text not null default '' check (char_length(rejection_reason) <= 500),
  add column if not exists admin_note text not null default '' check (char_length(admin_note) <= 1000),
  add column if not exists updated_at timestamptz not null default now();
alter table public.affiliates drop constraint affiliates_status_check;
alter table public.affiliates add constraint affiliates_status_check check (status in ('pending','approved','suspended','rejected','blocked'));

alter table public.growth_settings add column if not exists affiliate_min_payout_paise integer not null default 50000 check (affiliate_min_payout_paise between 0 and 100000000);

-- Unique link visits (one per visitor per affiliate per day). Visitor id is a server-side hash, never an IP.
create table public.affiliate_link_clicks (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates(id) on delete cascade,
  visitor_hash text not null check (char_length(visitor_hash) between 16 and 128),
  day date not null default ((now() at time zone 'utc')::date),
  path text not null default '' check (char_length(path) <= 200),
  created_at timestamptz not null default now(),
  unique (affiliate_id, visitor_hash, day)
);
create index affiliate_link_clicks_aff_created on public.affiliate_link_clicks (affiliate_id, created_at desc);
alter table public.affiliate_link_clicks enable row level security;
grant select on public.affiliate_link_clicks to authenticated;
grant all on public.affiliate_link_clicks to service_role;
create policy "affiliate clicks read" on public.affiliate_link_clicks for select to authenticated
  using ((select public.has_platform_permission('growth.manage')) or affiliate_id in (select a.id from public.affiliates a where a.user_id = (select auth.uid())));

create or replace function public.track_affiliate_click(_code text, _visitor text, _path text default '')
returns boolean language plpgsql security definer set search_path = public as $$
declare aid uuid;
begin
  if _visitor is null or char_length(_visitor) not between 16 and 128 then return false; end if;
  select a.id into aid from public.referral_codes rc join public.affiliates a on a.id = rc.affiliate_id
   where upper(rc.code) = upper(trim(coalesce(_code,''))) and rc.active and a.status = 'approved';
  if aid is null then return false; end if;
  insert into public.affiliate_link_clicks (affiliate_id, visitor_hash, path) values (aid, _visitor, left(coalesce(_path,''), 200))
  on conflict do nothing;
  return true;
end $$;
revoke execute on function public.track_affiliate_click(text, text, text) from public;
grant execute on function public.track_affiliate_click(text, text, text) to anon, authenticated, service_role;

-- Payout requests
create table public.affiliate_payout_requests (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates(id) on delete restrict,
  amount_paise bigint not null check (amount_paise > 0),
  commission_ids uuid[] not null,
  method text not null default 'bank_transfer' check (char_length(method) <= 40),
  payout_details text not null default '' check (char_length(payout_details) <= 500),
  status text not null default 'requested' check (status in ('requested','paid','rejected','cancelled')),
  admin_note text not null default '' check (char_length(admin_note) <= 500),
  payout_id uuid references public.payout_records(id) on delete set null,
  decided_by uuid, decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index affiliate_payout_requests_aff on public.affiliate_payout_requests (affiliate_id, created_at desc);
create index affiliate_payout_requests_payout on public.affiliate_payout_requests (payout_id);
create unique index affiliate_payout_requests_one_open on public.affiliate_payout_requests (affiliate_id) where status = 'requested';
alter table public.affiliate_payout_requests enable row level security;
grant select on public.affiliate_payout_requests to authenticated;
grant all on public.affiliate_payout_requests to service_role;
create policy "payout requests read" on public.affiliate_payout_requests for select to authenticated
  using ((select public.has_platform_permission('growth.manage')) or affiliate_id in (select a.id from public.affiliates a where a.user_id = (select auth.uid())));

create or replace function public.request_affiliate_payout(_method text, _details text)
returns uuid language plpgsql security definer set search_path = public as $$
declare aff public.affiliates; ids uuid[]; total bigint; minp int; rid uuid;
begin
  select * into aff from public.affiliates where user_id = auth.uid() for update;
  if not found or aff.status <> 'approved' then raise exception 'Only approved affiliates can request a payout'; end if;
  if exists (select 1 from public.affiliate_payout_requests where affiliate_id = aff.id and status = 'requested') then
    raise exception 'You already have a payout request waiting for review'; end if;
  select array_agg(id), coalesce(sum(amount_paise),0) into ids, total from public.affiliate_commissions
   where affiliate_id = aff.id and status = 'approved' and payout_id is null;
  select coalesce(affiliate_min_payout_paise, 0) into minp from public.growth_settings where id = 1;
  if ids is null or total <= 0 then raise exception 'You have no approved commission to withdraw yet'; end if;
  if total < coalesce(minp,0) then raise exception 'The minimum payout is ₹%', round(minp / 100.0, 2); end if;
  if char_length(trim(coalesce(_details,''))) < 5 then raise exception 'Enter your bank or UPI details'; end if;
  insert into public.affiliate_payout_requests (affiliate_id, amount_paise, commission_ids, method, payout_details)
    values (aff.id, total, ids, left(coalesce(nullif(trim(_method),''),'bank_transfer'),40), left(trim(_details),500)) returning id into rid;
  insert into public.admin_notifications (event_key, category, title, body, link)
    values ('affiliate_payout_request:'||rid, 'system', 'Affiliate payout request', aff.name||' asked for ₹'||round(total/100.0,2), '/admin?tab=growth-affiliates');
  return rid;
end $$;
revoke execute on function public.request_affiliate_payout(text, text) from public, anon;
grant execute on function public.request_affiliate_payout(text, text) to authenticated;

create or replace function public.decide_affiliate_payout_request(_id uuid, _approve boolean, _note text, _reference text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare req public.affiliate_payout_requests; pid uuid; aff public.affiliates;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  select * into req from public.affiliate_payout_requests where id = _id for update;
  if not found or req.status <> 'requested' then raise exception 'This request was already handled'; end if;
  select * into aff from public.affiliates where id = req.affiliate_id;
  if _approve then
    if char_length(trim(coalesce(_reference,''))) < 2 then raise exception 'Enter the payment reference'; end if;
    pid := public.record_affiliate_payout(req.affiliate_id, req.commission_ids, req.method, _reference);
    update public.affiliate_payout_requests set status = 'paid', payout_id = pid, admin_note = left(coalesce(_note,''),500), decided_by = auth.uid(), decided_at = now() where id = _id;
  else
    if char_length(trim(coalesce(_note,''))) < 3 then raise exception 'Give a reason for rejecting'; end if;
    update public.affiliate_payout_requests set status = 'rejected', admin_note = left(_note,500), decided_by = auth.uid(), decided_at = now() where id = _id;
    insert into public.notifications (user_id, kind, title, body, link)
      values (aff.user_id, 'affiliate', 'Payout request not approved', left(_note, 900), '/affiliate');
  end if;
  return pid;
end $$;
revoke execute on function public.decide_affiliate_payout_request(uuid, boolean, text, text) from public, anon;
grant execute on function public.decide_affiliate_payout_request(uuid, boolean, text, text) to authenticated;

-- Application with full details. Rejected applicants may re-apply; blocked/suspended may not.
create or replace function public.apply_affiliate_details(_name text, _payout_note text, _phone text, _city text, _country text, _website text, _channels text)
returns uuid language plpgsql security definer set search_path = public as $$
declare mail text; rid uuid; s public.growth_settings; cur public.affiliates;
begin
  select email into mail from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if mail is null then raise exception 'Please confirm your email address first'; end if;
  if char_length(trim(coalesce(_name,''))) < 2 then raise exception 'Enter your name'; end if;
  if char_length(trim(coalesce(_phone,''))) < 6 then raise exception 'Enter your phone number'; end if;
  select * into cur from public.affiliates where user_id = auth.uid();
  if found and cur.status in ('blocked','suspended') then raise exception 'Your affiliate account is not active. Please contact support.'; end if;
  if found and cur.status = 'approved' then raise exception 'You are already an approved affiliate'; end if;
  select * into s from public.growth_settings where id = 1;
  insert into public.affiliates (user_id, email, name, payout_note, commission_value, phone, city, country, website, channels)
  values (auth.uid(), lower(mail), trim(_name), left(coalesce(_payout_note,''),500), coalesce(s.affiliate_default_percent,10),
          left(trim(_phone),30), left(trim(coalesce(_city,'')),100), left(trim(coalesce(_country,'')),80), left(trim(coalesce(_website,'')),300), left(trim(coalesce(_channels,'')),500))
  on conflict (user_id) do update set name = excluded.name, payout_note = excluded.payout_note, phone = excluded.phone, city = excluded.city,
    country = excluded.country, website = excluded.website, channels = excluded.channels, status = 'pending', rejection_reason = '', updated_at = now()
  returning id into rid;
  insert into public.referral_codes (affiliate_id) values (rid) on conflict do nothing;
  return rid;
end $$;
revoke execute on function public.apply_affiliate_details(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.apply_affiliate_details(text, text, text, text, text, text, text) to authenticated;

-- Admin adds an affiliate for an existing account (invited accounts included), approved straight away.
create or replace function public.admin_add_affiliate(_email text, _name text, _commission_type text, _commission_value numeric, _recurring boolean, _phone text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid; rid uuid;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if _commission_type not in ('percent','fixed') then raise exception 'Choose a commission type'; end if;
  if _commission_type = 'percent' and _commission_value > 90 then raise exception 'Commission can''t be more than 90%%'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(_email));
  if uid is null then raise exception 'No account uses that email yet'; end if;
  if uid = auth.uid() then raise exception 'You cannot make yourself an affiliate'; end if;
  insert into public.affiliates (user_id, email, name, status, commission_type, commission_value, recurring, phone, decided_by, decided_at)
  values (uid, lower(trim(_email)), trim(_name), 'approved', _commission_type, _commission_value, coalesce(_recurring,false), left(coalesce(_phone,''),30), auth.uid(), now())
  on conflict (user_id) do update set name = excluded.name, status = 'approved', commission_type = excluded.commission_type,
    commission_value = excluded.commission_value, recurring = excluded.recurring, decided_by = auth.uid(), decided_at = now(), updated_at = now()
  returning id into rid;
  insert into public.referral_codes (affiliate_id) values (rid) on conflict do nothing;
  return rid;
end $$;
revoke execute on function public.admin_add_affiliate(text, text, text, numeric, boolean, text) from public, anon;
grant execute on function public.admin_add_affiliate(text, text, text, numeric, boolean, text) to authenticated;

-- Notices
create or replace function public.affiliate_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'affiliates' then
    if tg_op = 'INSERT' and new.status = 'pending' then
      insert into public.admin_notifications (event_key, category, title, body, link)
      values ('affiliate_application:'||new.id||':'||extract(epoch from now())::bigint, 'system', 'New affiliate application', new.name||' ('||new.email||')', '/admin?tab=growth-affiliates')
      on conflict do nothing;
    elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
      if new.status = 'pending' then
        insert into public.admin_notifications (event_key, category, title, body, link)
        values ('affiliate_application:'||new.id||':'||extract(epoch from now())::bigint, 'system', 'Affiliate re-applied', new.name||' ('||new.email||')', '/admin?tab=growth-affiliates')
        on conflict do nothing;
      else
        insert into public.notifications (user_id, kind, title, body, link) values (new.user_id, 'affiliate',
          case new.status when 'approved' then 'Your affiliate application is approved' when 'rejected' then 'Your affiliate application was not approved'
            when 'suspended' then 'Your affiliate account is suspended' else 'Your affiliate account is blocked' end,
          case when new.status = 'approved' then 'Your referral link is ready on your affiliate dashboard.' else left(coalesce(nullif(new.rejection_reason,''),'Contact support for details.'),900) end,
          '/affiliate');
      end if;
    end if;
    new.updated_at := now();
    return new;
  elsif tg_table_name = 'affiliate_commissions' then
    insert into public.notifications (user_id, kind, title, body, link)
      select a.user_id, 'affiliate',
        case when tg_op = 'INSERT' then 'New commission earned' when new.status = 'approved' then 'Commission approved' when new.status = 'paid' then 'Commission paid' else 'Commission update' end,
        '₹'||round(new.amount_paise/100.0,2)||' · '||new.status, '/affiliate'
      from public.affiliates a where a.id = new.affiliate_id
        and (tg_op = 'INSERT' or new.status is distinct from old.status);
    return new;
  end if;
  return new;
end $$;
create trigger affiliates_notify before insert or update on public.affiliates for each row execute function public.affiliate_notify();
create trigger affiliate_commissions_notify after insert or update of status on public.affiliate_commissions for each row execute function public.affiliate_notify();

-- Affiliate coupons
alter table public.coupons add column if not exists affiliate_id uuid references public.affiliates(id) on delete set null;
create index if not exists coupons_affiliate_id on public.coupons (affiliate_id) where affiliate_id is not null;
create policy "coupons affiliate read" on public.coupons for select to authenticated
  using (affiliate_id in (select a.id from public.affiliates a where a.user_id = (select auth.uid())));

-- A new business paying with an affiliate's coupon becomes that affiliate's referral (before payment is confirmed),
-- so the existing payment confirmation creates the commission. Never for self-use or businesses that already paid.
create or replace function public.attach_affiliate_coupon_referral() returns trigger language plpgsql security definer set search_path = public as $$
declare aff public.affiliates; cid uuid;
begin
  if new.coupon_id is null or new.status <> 'pending' then return new; end if;
  select a.* into aff from public.coupons c join public.affiliates a on a.id = c.affiliate_id where c.id = new.coupon_id;
  if not found or aff.status <> 'approved' then return new; end if;
  if exists (select 1 from public.platform_referrals where referred_business_id = new.business_id) then return new; end if;
  if exists (select 1 from public.subscription_payments where business_id = new.business_id and status = 'paid') then return new; end if;
  if exists (select 1 from public.business_owners o where o.business_id = new.business_id and lower(o.email) = lower(aff.email))
     or exists (select 1 from public.business_members m where m.business_id = new.business_id and m.user_id = aff.user_id) then
    insert into public.fraud_events (kind, severity, business_id, details) values ('self_referral', 'medium', new.business_id, jsonb_build_object('affiliate_coupon', new.coupon_id));
    return new;
  end if;
  select id into cid from public.referral_codes where affiliate_id = aff.id and active;
  if cid is null then return new; end if;
  insert into public.platform_referrals (code_id, referred_business_id, referred_user_id) values (cid, new.business_id, auth.uid());
  return new;
end $$;
create trigger subscription_payments_affiliate_coupon after insert or update of coupon_id on public.subscription_payments
  for each row execute function public.attach_affiliate_coupon_referral();