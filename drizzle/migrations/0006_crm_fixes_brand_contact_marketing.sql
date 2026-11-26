create or replace function public.crm_team(_business_id text)
returns table (id uuid, full_name text, branch_id uuid, can_own boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name, s.branch_id, coalesce('crm.own' = any(r.permissions), false)
  from public.staff_members s left join public.business_roles r on r.id = s.role_id
  where s.business_id = _business_id and s.status in ('active','invited')
    and (public.can_manage_business(_business_id) or exists (
      select 1 from public.staff_members me join public.business_roles mr on mr.id = me.role_id
      where me.business_id = _business_id and me.user_id = auth.uid() and me.status = 'active'
        and mr.permissions && array['crm.view','crm.manage','crm.own','crm.reports']))
  order by s.full_name
$$;
revoke execute on function public.crm_team(text) from public, anon;
grant execute on function public.crm_team(text) to authenticated;

create or replace function public.crm_record_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare manager boolean; me uuid; cust uuid;
begin
  if new.assigned_staff_id is not null and not exists (select 1 from public.staff_members where id = new.assigned_staff_id and business_id = new.business_id) then
    raise exception 'That team member does not belong to this business';
  end if;
  if new.branch_id is not null and not exists (select 1 from public.branches where id = new.branch_id and business_id = new.business_id) then
    raise exception 'That branch does not belong to this business';
  end if;
  if tg_table_name in ('leads', 'quotations') then
    cust := (to_jsonb(new) ->> 'customer_id')::uuid;
    if cust is not null and not exists (select 1 from public.customers where id = cust and business_id = new.business_id) then
      raise exception 'That customer does not belong to this business';
    end if;
  end if;
  if auth.uid() is null then
    -- service code and the public enquiry form (no signed-in person) skip the caller rules
    if tg_op = 'UPDATE' then new.business_id := old.business_id; end if;
    return new;
  end if;
  manager := public.has_business_permission(new.business_id, 'crm.manage', new.branch_id);
  me := public.my_staff_id(new.business_id);
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    if not manager then new.assigned_staff_id := me; end if;
  else
    new.business_id := old.business_id;
    new.created_by := old.created_by;
    if not public.has_business_permission(old.business_id, 'crm.manage', old.branch_id) then
      new.assigned_staff_id := old.assigned_staff_id;
      new.branch_id := old.branch_id;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.crm_record_guard() from public, anon, authenticated;

create or replace function public.convert_lead_to_customer(_lead_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare l public.leads; cid uuid;
begin
  select * into l from public.leads where id = _lead_id;
  if not found or not public.crm_can_edit(l.business_id, l.branch_id, l.assigned_staff_id) then
    raise exception 'You are not allowed to change this lead';
  end if;
  cid := l.customer_id;
  if cid is null then
    select id into cid from public.customers c where c.business_id = l.business_id
      and ((l.phone_key <> '' and c.phone_key = l.phone_key) or (l.email <> '' and lower(c.email) = lower(l.email)))
    order by c.created_at limit 1;
  end if;
  if cid is null then
    insert into public.customers (business_id, branch_id, assigned_staff_id, name, phone, email, source, notes,
      consent_whatsapp, consent_email, created_by)
    values (l.business_id, l.branch_id, l.assigned_staff_id, l.name, l.phone, l.email, l.source,
      left(concat_ws(E'\n', nullif(l.interest, ''), nullif(l.message, '')), 4000),
      l.consent and l.preferred_contact = 'whatsapp', l.consent and l.preferred_contact = 'email', auth.uid())
    returning id into cid;
  end if;
  update public.leads set customer_id = cid, status = 'won' where id = l.id;
  update public.crm_activities set customer_id = cid where lead_id = l.id and customer_id is null;
  update public.quotations set customer_id = cid where lead_id = l.id and customer_id is null;
  return cid;
end $$;
revoke execute on function public.convert_lead_to_customer(uuid) from public, anon;
grant execute on function public.convert_lead_to_customer(uuid) to authenticated;
update public.quotations q set customer_id = l.customer_id from public.leads l
  where q.lead_id = l.id and q.customer_id is null and l.customer_id is not null;

create table public.brand_settings (
  id smallint primary key default 1 check (id = 1),
  brand_name text not null default 'ReviewGeniePro' check (length(brand_name) between 1 and 60),
  primary_phone text not null default '8885288817' check (primary_phone ~ '^[6-9][0-9]{9}$'),
  primary_enabled boolean not null default true,
  secondary_phone text not null default '' check (secondary_phone = '' or secondary_phone ~ '^[6-9][0-9]{9}$'),
  secondary_enabled boolean not null default false,
  call_target text not null default 'primary' check (call_target in ('primary', 'secondary')),
  whatsapp_target text not null default 'primary' check (whatsapp_target in ('primary', 'secondary')),
  whatsapp_enabled boolean not null default true,
  whatsapp_message text not null default 'Hi ReviewGeniePro team, I would like to know more about growing my business with you.' check (length(whatsapp_message) <= 300),
  brand_email text not null default '' check (length(brand_email) <= 120),
  tagline text not null default 'Grow Your Business With Us' check (length(tagline) <= 80),
  announcement text not null default 'Request a free consultation — call or WhatsApp our team' check (length(announcement) <= 140),
  announcement_enabled boolean not null default true,
  show_on_customer_pages boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.brand_settings (id) values (1);

grant select on public.brand_settings to anon, authenticated;
grant update on public.brand_settings to authenticated;
grant all on public.brand_settings to service_role;
alter table public.brand_settings enable row level security;
create policy "Everyone reads brand contact (anon)" on public.brand_settings for select to anon using (true);
create policy "Everyone reads brand contact" on public.brand_settings for select to authenticated using (true);
create policy "Admin updates brand contact" on public.brand_settings for update to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create or replace function public.brand_settings_touch() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); new.id := 1; return new; end $$;
create trigger brand_settings_touch before update on public.brand_settings for each row execute function public.brand_settings_touch();

create table public.brand_campaigns (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9][a-z0-9-]{1,39}$' and code not in ('whatsapp', 'call', 'vcard', 'contact', 'register')),
  label text not null check (length(label) between 1 and 80),
  destination text not null default 'whatsapp' check (destination in ('whatsapp', 'call', 'contact', 'register', 'vcard')),
  cta text not null default 'Grow Your Business With Us' check (length(cta) <= 60),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
grant select on public.brand_campaigns to anon;
grant select, insert, update, delete on public.brand_campaigns to authenticated;
grant all on public.brand_campaigns to service_role;
alter table public.brand_campaigns enable row level security;
create policy "Visitors read active campaigns" on public.brand_campaigns for select to anon using (active);
create policy "Signed-in read active campaigns" on public.brand_campaigns for select to authenticated using (active or public.has_role(auth.uid(), 'admin'));
create policy "Admin manages campaigns" on public.brand_campaigns for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create table public.brand_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('qr_scan', 'call_click', 'whatsapp_click', 'enquiry')),
  campaign text not null default '' check (length(campaign) <= 40),
  page text not null default '' check (length(page) <= 120),
  created_at timestamptz not null default now()
);
create index brand_events_created on public.brand_events (created_at desc);
grant select on public.brand_events to authenticated;
grant all on public.brand_events to service_role;
alter table public.brand_events enable row level security;
create policy "Admin reads brand events" on public.brand_events for select to authenticated using (public.has_role(auth.uid(), 'admin'));

create table public.brand_enquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  phone text not null check (length(phone) between 7 and 30),
  email text not null default '' check (length(email) <= 255),
  business_name text not null default '' check (length(business_name) <= 120),
  interest text not null default '' check (length(interest) <= 120),
  message text not null default '' check (length(message) <= 2000),
  campaign text not null default '' check (length(campaign) <= 40),
  consent boolean not null default false,
  status text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  created_at timestamptz not null default now()
);
create index brand_enquiries_created on public.brand_enquiries (created_at desc);
grant select, update, delete on public.brand_enquiries to authenticated;
grant all on public.brand_enquiries to service_role;
alter table public.brand_enquiries enable row level security;
create policy "Admin reads enquiries" on public.brand_enquiries for select to authenticated using (public.has_role(auth.uid(), 'admin'));
create policy "Admin updates enquiries" on public.brand_enquiries for update to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
create policy "Admin deletes enquiries" on public.brand_enquiries for delete to authenticated using (public.has_role(auth.uid(), 'admin'));

create or replace function public.track_brand_event(_kind text, _campaign text default '', _page text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if _kind not in ('qr_scan', 'call_click', 'whatsapp_click') then return; end if;
  -- simple flood guard: ignore when the whole platform logged over 600 events in the last minute
  if (select count(*) from public.brand_events where created_at > now() - interval '1 minute') > 600 then return; end if;
  insert into public.brand_events (kind, campaign, page)
  values (_kind, left(regexp_replace(coalesce(_campaign, ''), '[^a-z0-9-]', '', 'g'), 40), left(coalesce(_page, ''), 120));
end $$;
revoke execute on function public.track_brand_event(text, text, text) from public;
grant execute on function public.track_brand_event(text, text, text) to anon, authenticated;

create or replace function public.submit_brand_enquiry(_name text, _phone text, _email text, _business text, _interest text, _message text, _campaign text, _consent boolean)
returns void language plpgsql security definer set search_path = public as $$
declare digits text := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
begin
  if not coalesce(_consent, false) then raise exception 'Please agree to be contacted'; end if;
  if length(trim(coalesce(_name, ''))) = 0 then raise exception 'Please enter your name'; end if;
  if length(digits) < 10 then raise exception 'Please enter a valid phone number'; end if;
  if exists (select 1 from public.brand_enquiries where right(regexp_replace(phone, '\D', '', 'g'), 10) = right(digits, 10) and created_at > now() - interval '10 minutes') then
    return; -- duplicate within 10 minutes: accept silently
  end if;
  if (select count(*) from public.brand_enquiries where created_at > now() - interval '1 minute') > 30 then
    raise exception 'Too many enquiries right now, please call us instead';
  end if;
  insert into public.brand_enquiries (name, phone, email, business_name, interest, message, campaign, consent)
  values (left(trim(_name), 120), left(trim(_phone), 30), left(trim(coalesce(_email, '')), 255), left(trim(coalesce(_business, '')), 120),
    left(trim(coalesce(_interest, '')), 120), left(trim(coalesce(_message, '')), 2000),
    left(regexp_replace(coalesce(_campaign, ''), '[^a-z0-9-]', '', 'g'), 40), true);
  insert into public.brand_events (kind, campaign, page) values ('enquiry', left(regexp_replace(coalesce(_campaign, ''), '[^a-z0-9-]', '', 'g'), 40), '/contact');
end $$;
revoke execute on function public.submit_brand_enquiry(text, text, text, text, text, text, text, boolean) from public;
grant execute on function public.submit_brand_enquiry(text, text, text, text, text, text, text, boolean) to anon, authenticated;

alter table public.brand_settings
  add column if not exists qr_branding_enabled boolean not null default true,
  add column if not exists footer_headline text not null default 'Need a similar solution for your business?' check (length(footer_headline) <= 100),
  add column if not exists footer_text text not null default 'Get more Google reviews, leads and repeat customers with one simple app.' check (length(footer_text) <= 200),
  add column if not exists website_url text not null default '' check (website_url = '' or website_url ~ '^https://');
alter table public.brand_settings alter column show_on_customer_pages set default true;
comment on column public.brand_settings.show_on_customer_pages is 'Show the platform marketing section (with company number) on every business QR landing page';