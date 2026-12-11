alter table public.growth_settings
  add column if not exists attribution_strategy text not null default 'link' check (attribution_strategy in ('link','coupon','first','last')),
  add column if not exists attribution_window_days integer not null default 30 check (attribution_window_days between 1 and 365),
  add column if not exists coupon_reminder_days integer[] not null default '{7,1}';

create or replace function public.growth_settings_audit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.attribution_strategy is distinct from old.attribution_strategy or new.attribution_window_days is distinct from old.attribution_window_days
     or new.affiliate_hold_days is distinct from old.affiliate_hold_days or new.coupon_reminder_days is distinct from old.coupon_reminder_days then
    insert into public.audit_logs (actor_id, action, details) values (auth.uid(), 'growth_settings.affiliate_update', jsonb_build_object(
      'old', jsonb_build_object('strategy', old.attribution_strategy, 'window_days', old.attribution_window_days, 'hold_days', old.affiliate_hold_days, 'reminders', old.coupon_reminder_days),
      'new', jsonb_build_object('strategy', new.attribution_strategy, 'window_days', new.attribution_window_days, 'hold_days', new.affiliate_hold_days, 'reminders', new.coupon_reminder_days)));
  end if;
  return new;
end $$;
create trigger growth_settings_audit after update on public.growth_settings for each row execute function public.growth_settings_audit();

create table public.affiliate_attribution_decisions (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  payment_id uuid references public.subscription_payments(id) on delete set null,
  link_affiliate_id uuid references public.affiliates(id) on delete set null,
  coupon_affiliate_id uuid references public.affiliates(id) on delete set null,
  coupon_code text,
  strategy text not null,
  credited_affiliate_id uuid references public.affiliates(id) on delete set null,
  reason text not null,
  created_at timestamptz not null default now()
);
create unique index affiliate_attribution_payment_uniq on public.affiliate_attribution_decisions (payment_id) where payment_id is not null;
create index affiliate_attribution_business_idx on public.affiliate_attribution_decisions (business_id, created_at desc);
create index affiliate_attribution_link_idx on public.affiliate_attribution_decisions (link_affiliate_id);
create index affiliate_attribution_coupon_idx on public.affiliate_attribution_decisions (coupon_affiliate_id);
create index affiliate_attribution_credited_idx on public.affiliate_attribution_decisions (credited_affiliate_id);
alter table public.affiliate_attribution_decisions enable row level security;
create policy "attribution read" on public.affiliate_attribution_decisions for select to authenticated using ((select public.has_platform_permission('growth.manage')));

-- Decides credit when a first payment uses an affiliate coupon. Runs before the payment is paid, so exactly one referral (and one commission) exists.
create or replace function public.attach_affiliate_coupon_referral()
returns trigger language plpgsql security definer set search_path = public as $$
declare aff public.affiliates; cid uuid; s public.growth_settings; r public.platform_referrals; link_aff uuid; code text; credited uuid; why text; expired boolean;
begin
  if new.coupon_id is null or new.status <> 'pending' then return new; end if;
  select a.*, c.code as ccode into aff from public.coupons c join public.affiliates a on a.id = c.affiliate_id where c.id = new.coupon_id;
  if not found or aff.status <> 'approved' then return new; end if;
  select c.code into code from public.coupons c where c.id = new.coupon_id;
  if exists (select 1 from public.subscription_payments where business_id = new.business_id and status = 'paid') then return new; end if; -- returning customer keeps existing credit
  if exists (select 1 from public.affiliate_attribution_decisions where payment_id = new.id) then return new; end if;
  if exists (select 1 from public.business_owners o where o.business_id = new.business_id and lower(o.email) = lower(aff.email))
     or exists (select 1 from public.business_members m where m.business_id = new.business_id and m.user_id = aff.user_id) then
    insert into public.fraud_events (kind, severity, business_id, details) values ('self_referral', 'medium', new.business_id, jsonb_build_object('affiliate_coupon', new.coupon_id));
    return new;
  end if;
  select id into cid from public.referral_codes where affiliate_id = aff.id and active;
  if cid is null then return new; end if;
  select * into s from public.growth_settings where id = 1;
  select * into r from public.platform_referrals where referred_business_id = new.business_id for update;
  if not found then
    insert into public.platform_referrals (code_id, referred_business_id, referred_user_id) values (cid, new.business_id, auth.uid());
    credited := aff.id; why := 'Coupon only (no referral link)';
  else
    select affiliate_id into link_aff from public.referral_codes where id = r.code_id;
    expired := r.created_at < now() - make_interval(days => coalesce(s.attribution_window_days, 30));
    if link_aff = aff.id then credited := aff.id; why := 'Link and coupon belong to the same affiliate';
    elsif r.status <> 'registered' then credited := link_aff; why := 'Existing referral already decided; kept';
    elsif expired then
      update public.platform_referrals set code_id = cid where id = r.id; credited := aff.id; why := 'Referral link expired; coupon credited';
    elsif coalesce(s.attribution_strategy, 'link') in ('coupon', 'last') then
      update public.platform_referrals set code_id = cid where id = r.id; credited := aff.id;
      why := case s.attribution_strategy when 'coupon' then 'Coupon priority' else 'Last touch: coupon came after the link' end;
    else
      credited := link_aff; why := case s.attribution_strategy when 'first' then 'First touch: link came before the coupon' else 'Referral link priority' end;
    end if;
  end if;
  insert into public.affiliate_attribution_decisions (business_id, payment_id, link_affiliate_id, coupon_affiliate_id, coupon_code, strategy, credited_affiliate_id, reason)
  values (new.business_id, new.id, link_aff, aff.id, code, coalesce(s.attribution_strategy, 'link'), credited, why)
  on conflict do nothing;
  return new;
end $$;

alter table public.affiliate_leads
  add column if not exists whatsapp text not null default '' check (char_length(whatsapp) <= 20),
  add column if not exists affiliate_note text not null default '' check (char_length(affiliate_note) <= 1000);

create table public.affiliate_lead_history (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.affiliate_leads(id) on delete cascade,
  old_status text,
  new_status text not null,
  admin_remark text not null default '',
  affiliate_note text not null default '',
  changed_by uuid,
  created_at timestamptz not null default now()
);
create index affiliate_lead_history_lead_idx on public.affiliate_lead_history (lead_id, created_at desc);
alter table public.affiliate_lead_history enable row level security;
create policy "lead history admin read" on public.affiliate_lead_history for select to authenticated using ((select public.has_platform_permission('growth.manage')));

-- Affiliate-safe view of own lead history: never includes internal admin remarks.
create or replace function public.my_affiliate_lead_history()
returns table (lead_id uuid, old_status text, new_status text, affiliate_note text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select h.lead_id, h.old_status, h.new_status, h.affiliate_note, h.created_at
  from public.affiliate_lead_history h join public.affiliate_leads l on l.id = h.lead_id join public.affiliates a on a.id = l.affiliate_id
  where a.user_id = auth.uid() order by h.created_at desc limit 2000
$$;
revoke execute on function public.my_affiliate_lead_history() from public, anon;
grant execute on function public.my_affiliate_lead_history() to authenticated;

drop function if exists public.submit_affiliate_lead(text,text,text,text,text,text,text,text,text,date);
create or replace function public.submit_affiliate_lead(_business_name text, _contact_name text, _phone text, _whatsapp text, _email text, _category text,
  _city text, _state text, _website text, _notes text, _follow_up_on date)
returns uuid language plpgsql security definer set search_path = public as $$
declare aff uuid; k text; rid uuid; recent int;
begin
  select id into aff from public.affiliates where user_id = auth.uid() and status = 'approved';
  if aff is null then raise exception 'Only approved affiliates can submit leads'; end if;
  k := right(regexp_replace(coalesce(_phone,''), '\D', '', 'g'), 10);
  if char_length(k) < 6 then raise exception 'Enter a valid mobile number'; end if;
  if char_length(trim(coalesce(_business_name,''))) < 2 then raise exception 'Enter the business name'; end if;
  perform pg_advisory_xact_lock(hashtext('affiliate_lead:' || k));
  select count(*) into recent from public.affiliate_leads where affiliate_id = aff and created_at > now() - interval '1 hour';
  if recent >= 30 then raise exception 'Too many leads in the last hour. Please try again later.'; end if;
  if exists (select 1 from public.affiliate_leads where phone_key = k) then raise exception 'This business has already been submitted as a lead'; end if;
  insert into public.affiliate_leads (affiliate_id, business_name, contact_name, phone, whatsapp, email, category, city, state, website, notes, follow_up_on, phone_key)
  values (aff, trim(_business_name), left(trim(coalesce(_contact_name,'')),120), left(trim(_phone),20), left(regexp_replace(coalesce(_whatsapp,''), '[^\d+]', '', 'g'),20),
    left(lower(trim(coalesce(_email,''))),255), left(trim(coalesce(_category,'')),100), left(trim(coalesce(_city,'')),100), left(trim(coalesce(_state,'')),100),
    left(trim(coalesce(_website,'')),300), left(trim(coalesce(_notes,'')),1000), _follow_up_on, k)
  returning id into rid;
  insert into public.affiliate_lead_history (lead_id, old_status, new_status, changed_by) values (rid, null, 'new', auth.uid());
  return rid;
end $$;
revoke execute on function public.submit_affiliate_lead(text,text,text,text,text,text,text,text,text,text,date) from public, anon;
grant execute on function public.submit_affiliate_lead(text,text,text,text,text,text,text,text,text,text,date) to authenticated, service_role;

drop function if exists public.update_affiliate_lead(uuid,text,text);
create or replace function public.update_affiliate_lead(_id uuid, _status text, _admin_remark text, _affiliate_note text)
returns void language plpgsql security definer set search_path = public as $$
declare l public.affiliate_leads;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if _status not in ('new','contacted','demo_scheduled','interested','registered','converted','rejected') then raise exception 'Unknown status'; end if;
  select * into l from public.affiliate_leads where id = _id for update;
  if not found then raise exception 'Lead not found'; end if;
  update public.affiliate_leads set status = _status,
    admin_note = case when coalesce(trim(_admin_remark),'') <> '' then left(trim(_admin_remark),1000) else admin_note end,
    affiliate_note = case when coalesce(trim(_affiliate_note),'') <> '' then left(trim(_affiliate_note),1000) else affiliate_note end,
    updated_at = now() where id = _id;
  insert into public.affiliate_lead_history (lead_id, old_status, new_status, admin_remark, affiliate_note, changed_by)
  values (_id, l.status, _status, left(coalesce(trim(_admin_remark),''),1000), left(coalesce(trim(_affiliate_note),''),1000), auth.uid());
  insert into public.audit_logs (actor_id, action, details) values (auth.uid(), 'affiliate_lead.update', jsonb_build_object('lead_id', _id, 'from', l.status, 'to', _status));
  if l.status is distinct from _status or coalesce(trim(_affiliate_note),'') <> '' then
    insert into public.notifications (user_id, kind, title, body, link)
    select a.user_id, 'affiliate', 'Lead update: ' || l.business_name, initcap(replace(_status,'_',' ')) || coalesce(nullif(' — ' || left(trim(_affiliate_note),300), ' — '), ''), '/affiliate'
    from public.affiliates a where a.id = l.affiliate_id;
  end if;
end $$;
revoke execute on function public.update_affiliate_lead(uuid,text,text,text) from public, anon;
grant execute on function public.update_affiliate_lead(uuid,text,text,text) to authenticated, service_role;

-- Coupon notices
create table public.coupon_notice_log (
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  notice text not null,
  created_at timestamptz not null default now(),
  primary key (coupon_id, notice)
);
alter table public.coupon_notice_log enable row level security;
create policy "coupon notice admin read" on public.coupon_notice_log for select to authenticated using ((select public.has_platform_permission('growth.manage')));

create or replace function public.coupon_affiliate_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare a public.affiliates; d text;
begin
  d := case new.benefit when 'percent' then new.value || '% off' when 'fixed' then '₹' || new.value || ' off' else new.value || ' ' || replace(new.benefit,'_',' ') end;
  if new.affiliate_id is not null and (tg_op = 'INSERT' or new.affiliate_id is distinct from old.affiliate_id) then
    select * into a from public.affiliates where id = new.affiliate_id;
    insert into public.notifications (user_id, kind, title, body, link) values (a.user_id, 'affiliate', 'New coupon assigned: ' || new.code,
      d || coalesce(' · valid until ' || to_char(new.expires_at, 'DD Mon YYYY'), '') || case when cardinality(new.plan_ids) > 0 then ' · plans: ' || array_to_string(new.plan_ids, ', ') else '' end
        || coalesce(' · ' || new.total_limit || ' uses total', ''), '/affiliate');
    insert into public.admin_notifications (event_key, category, title, body, link)
    values ('coupon_assigned:' || new.id || ':' || new.affiliate_id, 'system', 'Coupon assigned to affiliate', new.code || ' → ' || a.name, '/admin?tab=growth') on conflict do nothing;
  end if;
  if tg_op = 'UPDATE' and new.total_limit is not null and new.used_count >= new.total_limit and old.used_count < new.total_limit then
    insert into public.admin_notifications (event_key, category, title, body, link)
    values ('coupon_limit:' || new.id, 'system', 'Coupon reached its usage limit', new.code || ' · ' || new.used_count || ' uses', '/admin?tab=growth') on conflict do nothing;
  end if;
  return new;
end $$;
create trigger coupon_affiliate_notify after insert or update of affiliate_id, used_count on public.coupons for each row execute function public.coupon_affiliate_notify();

create or replace function public.coupon_redemption_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare c public.coupons; a public.affiliates; got boolean;
begin
  select * into c from public.coupons where id = new.coupon_id;
  if c.affiliate_id is null then return new; end if;
  select * into a from public.affiliates where id = c.affiliate_id;
  select coalesce(d.credited_affiliate_id = c.affiliate_id, false) into got from public.affiliate_attribution_decisions d where d.payment_id = new.payment_id;
  insert into public.notifications (user_id, kind, title, body, link) values (a.user_id, 'affiliate', 'Your coupon ' || c.code || ' was used',
    'A business paid with your coupon (discount ₹' || round(new.discount_paise / 100.0, 2) || '). ' ||
    case when got then 'You were credited for this customer.' when got is null then 'Credit follows the referral already on this account.' else 'Another affiliate''s referral link was credited under the current rules.' end, '/affiliate');
  return new;
end $$;
create trigger coupon_redemption_notify after insert on public.coupon_redemptions for each row execute function public.coupon_redemption_notify();

create or replace function public.coupon_expiry_reminders()
returns integer language plpgsql security definer set search_path = public as $$
declare n int := 0; c record; d int; days int[];
begin
  select coalesce(coupon_reminder_days, '{7,1}') into days from public.growth_settings where id = 1;
  foreach d in array days loop
    for c in select cp.id, cp.code, cp.expires_at, a.user_id, a.name from public.coupons cp join public.affiliates a on a.id = cp.affiliate_id
      where cp.status = 'active' and a.status = 'approved' and cp.expires_at > now() and cp.expires_at <= now() + make_interval(days => d)
    loop
      insert into public.coupon_notice_log (coupon_id, notice) values (c.id, 'expiry_' || d) on conflict do nothing;
      if found then
        insert into public.notifications (user_id, kind, title, body, link) values (c.user_id, 'affiliate', 'Coupon ' || c.code || ' expires soon',
          'It stops working on ' || to_char(c.expires_at, 'DD Mon YYYY') || '.', '/affiliate');
        insert into public.admin_notifications (event_key, category, title, body, link)
        values ('coupon_expiry:' || c.id || ':' || d, 'system', 'Affiliate coupon expiring', c.code || ' (' || c.name || ') on ' || to_char(c.expires_at, 'DD Mon YYYY'), '/admin?tab=growth') on conflict do nothing;
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function public.coupon_expiry_reminders() from public, anon, authenticated;
select cron.schedule('affiliate-coupon-expiry-reminders', '41 3 * * *', 'select public.coupon_expiry_reminders()');