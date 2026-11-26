-- Stage 3: CRM and sales — customers, pipeline on leads, follow-ups/activities, quotations, targets, auto-assignment.

-- ---------- 1. Permissions ----------
insert into public.permission_catalog (key, module, label, position) values
  ('crm.view', 'Sales & CRM', 'See all customers, leads and quotations', 7),
  ('crm.manage', 'Sales & CRM', 'Add, edit, assign and delete customers, leads and quotations', 8),
  ('crm.own', 'Sales & CRM', 'Work on customers and leads assigned to them', 9),
  ('crm.reports', 'Sales & CRM', 'See sales reports and targets', 10)
on conflict (key) do nothing;

-- ---------- 2. Helpers ----------
create or replace function public.my_staff_id(_business_id text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.staff_members where business_id = _business_id and user_id = auth.uid() and status = 'active' limit 1
$$;
revoke execute on function public.my_staff_id(text) from public, anon;
grant execute on function public.my_staff_id(text) to authenticated;

-- "Own records" permission ignores branch scope: it only ever covers records assigned to the person.
create or replace function public.has_crm_own(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff_members s
    join public.business_roles r on r.id = s.role_id
    join public.businesses b on b.id = s.business_id
    where s.business_id = _business_id and s.user_id = auth.uid() and s.status = 'active'
      and b.account_status not in ('suspended','archived') and 'crm.own' = any(r.permissions)
  )
$$;
revoke execute on function public.has_crm_own(text) from public, anon;
grant execute on function public.has_crm_own(text) to authenticated;

create or replace function public.crm_can_see(_business_id text, _branch_id uuid, _assigned uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_business_permission(_business_id, array['crm.view','crm.manage'], _branch_id)
    or (_assigned is not null and _assigned = public.my_staff_id(_business_id) and public.has_crm_own(_business_id))
$$;
revoke execute on function public.crm_can_see(text, uuid, uuid) from public, anon;
grant execute on function public.crm_can_see(text, uuid, uuid) to authenticated;

create or replace function public.crm_can_edit(_business_id text, _branch_id uuid, _assigned uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_business_permission(_business_id, 'crm.manage', _branch_id)
    or (_assigned is not null and _assigned = public.my_staff_id(_business_id) and public.has_crm_own(_business_id))
$$;
revoke execute on function public.crm_can_edit(text, uuid, uuid) from public, anon;
grant execute on function public.crm_can_edit(text, uuid, uuid) to authenticated;

create or replace function public.crm_can_report(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_business_permission(_business_id, array['crm.reports','crm.manage'], null)
$$;
revoke execute on function public.crm_can_report(text) from public, anon;
grant execute on function public.crm_can_report(text) to authenticated;

-- Per-business running numbers (customer codes, quotation numbers). Not reachable from the app directly.
create table public.crm_counters (
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null,
  year int not null default 0,
  next_value int not null default 1,
  primary key (business_id, kind, year)
);
revoke all on public.crm_counters from anon, authenticated;
grant all on public.crm_counters to service_role;
alter table public.crm_counters enable row level security;

create or replace function public.next_crm_number(_business_id text, _kind text, _year int)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.crm_counters (business_id, kind, year, next_value) values (_business_id, _kind, _year, 2)
  on conflict (business_id, kind, year) do update set next_value = public.crm_counters.next_value + 1
  returning next_value - 1 into n;
  return n;
end $$;
revoke execute on function public.next_crm_number(text, text, int) from public, anon, authenticated;

-- ---------- 3. Customers ----------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  code text not null default '',
  branch_id uuid references public.branches(id) on delete set null,
  assigned_staff_id uuid references public.staff_members(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  phone text not null default '' check (char_length(phone) <= 30),
  phone_key text generated always as (right(regexp_replace(phone, '\D', '', 'g'), 10)) stored,
  email text not null default '' check (char_length(email) <= 255),
  company text not null default '' check (char_length(company) <= 120),
  address text not null default '' check (char_length(address) <= 300),
  category text not null default '' check (char_length(category) <= 60),
  source text not null default 'manual' check (char_length(source) <= 60),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  notes text not null default '' check (char_length(notes) <= 4000),
  status text not null default 'active' check (status in ('active','vip','inactive','do_not_contact')),
  consent_whatsapp boolean not null default false,
  consent_email boolean not null default false,
  consent_sms boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_business_idx on public.customers (business_id, created_at desc);
create index customers_phone_idx on public.customers (business_id, phone_key) where phone_key <> '';
create index customers_email_idx on public.customers (business_id, lower(email)) where email <> '';
create index customers_assigned_idx on public.customers (assigned_staff_id);
grant select, insert, update, delete on public.customers to authenticated;
grant all on public.customers to service_role;
alter table public.customers enable row level security;
create trigger customers_touch before update on public.customers for each row execute function public.touch_updated_at();

create policy "CRM team views customers" on public.customers for select to authenticated
  using (public.crm_can_see(business_id, branch_id, assigned_staff_id));
create policy "CRM team adds customers" on public.customers for insert to authenticated
  with check (public.has_business_permission(business_id, 'crm.manage', branch_id)
    or (public.has_crm_own(business_id) and assigned_staff_id = public.my_staff_id(business_id)));
create policy "CRM team edits customers" on public.customers for update to authenticated
  using (public.crm_can_edit(business_id, branch_id, assigned_staff_id))
  with check (public.crm_can_edit(business_id, branch_id, assigned_staff_id));
create policy "CRM managers delete customers" on public.customers for delete to authenticated
  using (public.has_business_permission(business_id, 'crm.manage', branch_id));

-- ---------- 4. Leads become the sales pipeline ----------
alter table public.leads drop constraint leads_status_check;
alter table public.leads add constraint leads_status_check
  check (status in ('new','contacted','qualified','follow_up','proposal','negotiation','won','lost'));
alter table public.leads add column customer_id uuid references public.customers(id) on delete set null;
alter table public.leads add column branch_id uuid references public.branches(id) on delete set null;
alter table public.leads add column assigned_staff_id uuid references public.staff_members(id) on delete set null;
alter table public.leads add column value numeric(14,2) not null default 0 check (value >= 0 and value < 1000000000000);
alter table public.leads add column expected_close date;
alter table public.leads add column lost_reason text not null default '' check (char_length(lost_reason) <= 300);
alter table public.leads add column won_at timestamptz;
alter table public.leads add column stage_changed_at timestamptz not null default now();
alter table public.leads add column created_by uuid;
alter table public.leads add column phone_key text generated always as (right(regexp_replace(phone, '\D', '', 'g'), 10)) stored;
create index leads_assigned_idx on public.leads (assigned_staff_id);
create index leads_customer_idx on public.leads (customer_id);
create index leads_phone_idx on public.leads (business_id, phone_key) where phone_key <> '';
update public.leads set won_at = updated_at where status = 'won' and won_at is null;
grant insert on public.leads to authenticated;

create policy "CRM team views leads" on public.leads for select to authenticated
  using (public.crm_can_see(business_id, branch_id, assigned_staff_id));
create policy "CRM team adds leads" on public.leads for insert to authenticated
  with check (public.has_business_permission(business_id, 'crm.manage', branch_id)
    or (public.has_crm_own(business_id) and assigned_staff_id = public.my_staff_id(business_id)));
create policy "CRM team edits leads" on public.leads for update to authenticated
  using (public.crm_can_edit(business_id, branch_id, assigned_staff_id))
  with check (public.crm_can_edit(business_id, branch_id, assigned_staff_id));
create policy "CRM managers delete leads" on public.leads for delete to authenticated
  using (public.has_business_permission(business_id, 'crm.manage', branch_id));

-- ---------- 5. Shared guard for customers and leads ----------
-- Runs as the caller. People with only "own records" are always the assignee and cannot reassign.
-- Linked staff, branch and customer must belong to the same business.
create or replace function public.crm_record_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare manager boolean; me uuid;
begin
  if new.assigned_staff_id is not null and not exists (select 1 from public.staff_members where id = new.assigned_staff_id and business_id = new.business_id) then
    raise exception 'That team member does not belong to this business';
  end if;
  if new.branch_id is not null and not exists (select 1 from public.branches where id = new.branch_id and business_id = new.business_id) then
    raise exception 'That branch does not belong to this business';
  end if;
  if tg_table_name = 'leads' and new.customer_id is not null and not exists (select 1 from public.customers where id = new.customer_id and business_id = new.business_id) then
    raise exception 'That customer does not belong to this business';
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
create trigger customers_a_guard before insert or update on public.customers for each row execute function public.crm_record_guard();
create trigger leads_a_guard before insert or update on public.leads for each row execute function public.crm_record_guard();

create or replace function public.customers_set_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.code := 'C-' || lpad(public.next_crm_number(new.business_id, 'customer', 0)::text, 5, '0');
  else
    new.code := old.code;
  end if;
  new.tags := array(select distinct left(btrim(t), 30) from unnest(new.tags) t where btrim(t) <> '' order by 1);
  return new;
end $$;
revoke execute on function public.customers_set_code() from public, anon, authenticated;
create trigger customers_b_code before insert or update on public.customers for each row execute function public.customers_set_code();

-- ---------- 6. Pipeline settings and round-robin assignment ----------
create table public.crm_settings (
  business_id text primary key references public.businesses(id) on delete cascade,
  auto_assign boolean not null default false,
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.crm_settings to authenticated;
grant all on public.crm_settings to service_role;
alter table public.crm_settings enable row level security;
create trigger crm_settings_touch before update on public.crm_settings for each row execute function public.touch_updated_at();
create policy "Team views CRM settings" on public.crm_settings for select to authenticated
  using (public.can_manage_business(business_id) or public.is_business_staff(business_id));
create policy "CRM managers add settings" on public.crm_settings for insert to authenticated
  with check (public.has_business_permission(business_id, 'crm.manage', null));
create policy "CRM managers edit settings" on public.crm_settings for update to authenticated
  using (public.has_business_permission(business_id, 'crm.manage', null))
  with check (public.has_business_permission(business_id, 'crm.manage', null));

-- New unassigned leads go to the active team member with the "own records" permission who got a lead longest ago.
create or replace function public.leads_auto_assign()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_staff_id is null and coalesce((select auto_assign from public.crm_settings where business_id = new.business_id), false) then
    select s.id into new.assigned_staff_id
    from public.staff_members s join public.business_roles r on r.id = s.role_id
    where s.business_id = new.business_id and s.status = 'active' and s.user_id is not null
      and 'crm.own' = any(r.permissions)
      and (new.branch_id is null or s.branch_id is null or s.branch_id = new.branch_id)
    order by coalesce((select max(l.created_at) from public.leads l where l.assigned_staff_id = s.id), '-infinity'::timestamptz), s.created_at
    limit 1;
  end if;
  return new;
end $$;
revoke execute on function public.leads_auto_assign() from public, anon, authenticated;
create trigger leads_b_auto_assign before insert on public.leads for each row execute function public.leads_auto_assign();

create or replace function public.leads_stage_dates()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.stage_changed_at := now();
    if new.status = 'won' then new.won_at := coalesce(new.won_at, now()); else new.won_at := null; end if;
    if new.status <> 'lost' then new.lost_reason := ''; end if;
  end if;
  return new;
end $$;
revoke execute on function public.leads_stage_dates() from public, anon, authenticated;
create trigger leads_c_stage before insert or update on public.leads for each row execute function public.leads_stage_dates();

-- ---------- 7. Activities: calls, messages, meetings, follow-ups, and automatic history ----------
create table public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  kind text not null check (kind in ('call','whatsapp','email','sms','meeting','site_visit','callback','note','system')),
  summary text not null default '' check (char_length(summary) <= 2000),
  outcome text not null default '' check (char_length(outcome) <= 300),
  due_at timestamptz,
  done_at timestamptz,
  assigned_staff_id uuid references public.staff_members(id) on delete set null,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (customer_id is not null or lead_id is not null)
);
create index crm_activities_business_idx on public.crm_activities (business_id, created_at desc);
create index crm_activities_due_idx on public.crm_activities (business_id, due_at) where done_at is null and due_at is not null;
create index crm_activities_customer_idx on public.crm_activities (customer_id);
create index crm_activities_lead_idx on public.crm_activities (lead_id);
grant select, insert, update, delete on public.crm_activities to authenticated;
grant all on public.crm_activities to service_role;
alter table public.crm_activities enable row level security;
create trigger crm_activities_touch before update on public.crm_activities for each row execute function public.touch_updated_at();

create or replace function public.crm_parent_access(_customer uuid, _lead uuid, _edit boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case when _edit then public.crm_can_edit(c.business_id, c.branch_id, c.assigned_staff_id)
                               else public.crm_can_see(c.business_id, c.branch_id, c.assigned_staff_id) end
                   from public.customers c where c.id = _customer), false)
      or coalesce((select case when _edit then public.crm_can_edit(l.business_id, l.branch_id, l.assigned_staff_id)
                               else public.crm_can_see(l.business_id, l.branch_id, l.assigned_staff_id) end
                   from public.leads l where l.id = _lead), false)
$$;
revoke execute on function public.crm_parent_access(uuid, uuid, boolean) from public, anon;
grant execute on function public.crm_parent_access(uuid, uuid, boolean) to authenticated;

create policy "CRM team views activities" on public.crm_activities for select to authenticated
  using (public.crm_parent_access(customer_id, lead_id, false)
    or (assigned_staff_id is not null and assigned_staff_id = public.my_staff_id(business_id)));
create policy "CRM team adds activities" on public.crm_activities for insert to authenticated
  with check (kind <> 'system' and public.crm_parent_access(customer_id, lead_id, true));
create policy "CRM team edits activities" on public.crm_activities for update to authenticated
  using (kind <> 'system' and (public.crm_parent_access(customer_id, lead_id, true)
    or (assigned_staff_id is not null and assigned_staff_id = public.my_staff_id(business_id))))
  with check (kind <> 'system');
create policy "CRM team deletes activities" on public.crm_activities for delete to authenticated
  using (kind <> 'system' and public.crm_parent_access(customer_id, lead_id, true));

create or replace function public.crm_activity_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare biz text;
begin
  if new.customer_id is not null then
    select business_id into biz from public.customers where id = new.customer_id;
    if biz is distinct from new.business_id then raise exception 'Customer belongs to another business'; end if;
  end if;
  if new.lead_id is not null then
    select business_id into biz from public.leads where id = new.lead_id;
    if biz is distinct from new.business_id then raise exception 'Lead belongs to another business'; end if;
  end if;
  if new.assigned_staff_id is not null and not exists (select 1 from public.staff_members where id = new.assigned_staff_id and business_id = new.business_id) then
    raise exception 'That team member does not belong to this business';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if new.assigned_staff_id is null and auth.uid() is not null then new.assigned_staff_id := public.my_staff_id(new.business_id); end if;
  else
    new.business_id := old.business_id; new.created_by := old.created_by; new.kind := old.kind;
  end if;
  return new;
end $$;
revoke execute on function public.crm_activity_guard() from public, anon, authenticated;
create trigger crm_activities_guard before insert or update on public.crm_activities for each row execute function public.crm_activity_guard();

-- Lead history: stage and assignment changes are written to the timeline automatically.
create or replace function public.leads_history()
returns trigger language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if tg_op = 'INSERT' then
    insert into public.crm_activities (business_id, lead_id, customer_id, kind, summary, created_by)
    values (new.business_id, new.id, new.customer_id, 'system', 'Lead created (source: ' || new.source || ')', auth.uid());
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.crm_activities (business_id, lead_id, customer_id, kind, summary, created_by)
    values (new.business_id, new.id, new.customer_id, 'system',
      'Stage: ' || old.status || ' → ' || new.status || case when new.status = 'lost' and new.lost_reason <> '' then ' (' || new.lost_reason || ')' else '' end, auth.uid());
  end if;
  if new.assigned_staff_id is distinct from old.assigned_staff_id then
    select full_name into who from public.staff_members where id = new.assigned_staff_id;
    insert into public.crm_activities (business_id, lead_id, customer_id, kind, summary, created_by)
    values (new.business_id, new.id, new.customer_id, 'system', 'Assigned to ' || coalesce(who, 'nobody'), auth.uid());
  end if;
  return new;
end $$;
revoke execute on function public.leads_history() from public, anon, authenticated;
create trigger leads_history after insert or update on public.leads for each row execute function public.leads_history();

-- ---------- 8. Quotations ----------
create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  number text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  assigned_staff_id uuid references public.staff_members(id) on delete set null,
  title text not null default '' check (char_length(title) <= 160),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and pg_column_size(items) < 40000),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  subtotal numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'draft' check (status in ('draft','sent','accepted','rejected','expired')),
  valid_until date,
  notes text not null default '' check (char_length(notes) <= 2000),
  terms text not null default '' check (char_length(terms) <= 2000),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quotations_business_idx on public.quotations (business_id, created_at desc);
create index quotations_customer_idx on public.quotations (customer_id);
create index quotations_lead_idx on public.quotations (lead_id);
grant select, insert, update, delete on public.quotations to authenticated;
grant all on public.quotations to service_role;
alter table public.quotations enable row level security;
create trigger quotations_touch before update on public.quotations for each row execute function public.touch_updated_at();

create policy "CRM team views quotations" on public.quotations for select to authenticated
  using (public.crm_can_see(business_id, branch_id, assigned_staff_id));
create policy "CRM team adds quotations" on public.quotations for insert to authenticated
  with check (public.has_business_permission(business_id, 'crm.manage', branch_id)
    or (public.has_crm_own(business_id) and assigned_staff_id = public.my_staff_id(business_id)));
create policy "CRM team edits quotations" on public.quotations for update to authenticated
  using (public.crm_can_edit(business_id, branch_id, assigned_staff_id))
  with check (public.crm_can_edit(business_id, branch_id, assigned_staff_id));
create policy "CRM managers delete quotations" on public.quotations for delete to authenticated
  using (public.has_business_permission(business_id, 'crm.manage', branch_id));

-- Totals are always calculated here (the same maths as src/lib/crm-rules.ts quoteTotals):
-- line = round(qty × price, 2); subtotal = Σ line; discount ≤ subtotal;
-- tax = round(Σ(line × tax%) × (subtotal − discount) / subtotal, 2); total = subtotal − discount + tax.
create or replace function public.quotations_calc()
returns trigger language plpgsql security definer set search_path = public as $$
declare it jsonb; q numeric; p numeric; t numeric; line numeric; sub numeric := 0; tax_raw numeric := 0; clean jsonb := '[]'::jsonb; biz text;
begin
  if jsonb_array_length(new.items) > 100 then raise exception 'A quotation can have at most 100 items'; end if;
  for it in select * from jsonb_array_elements(new.items) loop
    if jsonb_typeof(it) <> 'object' or coalesce(btrim(it->>'name'), '') = '' then raise exception 'Every item needs a name'; end if;
    begin
      q := coalesce((it->>'qty')::numeric, 1); p := coalesce((it->>'price')::numeric, 0); t := coalesce((it->>'tax')::numeric, 0);
    exception when others then raise exception 'Item quantity, price and tax must be numbers'; end;
    if q <= 0 or q > 100000 then raise exception 'Item quantity must be between 0 and 100000'; end if;
    if p < 0 or p >= 10000000000 then raise exception 'Item price is out of range'; end if;
    if t < 0 or t > 100 then raise exception 'Item tax must be between 0 and 100 percent'; end if;
    line := round(q * p, 2);
    sub := sub + line;
    tax_raw := tax_raw + line * t / 100;
    clean := clean || jsonb_build_object('name', left(btrim(it->>'name'), 160), 'description', left(coalesce(it->>'description', ''), 300), 'qty', q, 'price', p, 'tax', t);
  end loop;
  if new.discount > sub then raise exception 'Discount cannot be more than the subtotal'; end if;
  new.items := clean;
  new.subtotal := sub;
  new.tax_total := case when sub > 0 then round(tax_raw * (sub - new.discount) / sub, 2) else 0 end;
  new.total := sub - new.discount + new.tax_total;
  if new.customer_id is not null then
    select business_id into biz from public.customers where id = new.customer_id;
    if biz is distinct from new.business_id then raise exception 'Customer belongs to another business'; end if;
  end if;
  if new.lead_id is not null then
    select business_id into biz from public.leads where id = new.lead_id;
    if biz is distinct from new.business_id then raise exception 'Lead belongs to another business'; end if;
  end if;
  if tg_op = 'INSERT' then
    new.number := 'Q-' || extract(year from now())::int || '-' ||
      lpad(public.next_crm_number(new.business_id, 'quotation', extract(year from now())::int)::text, 4, '0');
  else
    new.number := old.number;
  end if;
  return new;
end $$;
revoke execute on function public.quotations_calc() from public, anon, authenticated;
create trigger quotations_a_guard before insert or update on public.quotations for each row execute function public.crm_record_guard();
create trigger quotations_b_calc before insert or update on public.quotations for each row execute function public.quotations_calc();

-- ---------- 9. Sales targets ----------
create table public.sales_targets (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid references public.staff_members(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount numeric(14,2) not null check (amount >= 0 and amount < 1000000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (business_id, staff_id, month)
);
grant select, insert, update, delete on public.sales_targets to authenticated;
grant all on public.sales_targets to service_role;
alter table public.sales_targets enable row level security;
create trigger sales_targets_touch before update on public.sales_targets for each row execute function public.touch_updated_at();
create policy "Report viewers and target owners view targets" on public.sales_targets for select to authenticated
  using (public.crm_can_report(business_id) or (staff_id is not null and staff_id = public.my_staff_id(business_id)));
create policy "CRM managers add targets" on public.sales_targets for insert to authenticated
  with check (public.has_business_permission(business_id, 'crm.manage', null)
    and (staff_id is null or exists (select 1 from public.staff_members s where s.id = staff_id and s.business_id = sales_targets.business_id)));
create policy "CRM managers edit targets" on public.sales_targets for update to authenticated
  using (public.has_business_permission(business_id, 'crm.manage', null))
  with check (public.has_business_permission(business_id, 'crm.manage', null)
    and (staff_id is null or exists (select 1 from public.staff_members s where s.id = staff_id and s.business_id = sales_targets.business_id)));
create policy "CRM managers delete targets" on public.sales_targets for delete to authenticated
  using (public.has_business_permission(business_id, 'crm.manage', null));

-- ---------- 10. Convert a lead into a customer (re-uses an existing customer with the same phone or email) ----------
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
  return cid;
end $$;
revoke execute on function public.convert_lead_to_customer(uuid) from public, anon;
grant execute on function public.convert_lead_to_customer(uuid) to authenticated;

-- ---------- 11. AI helper rate limit (per person, per business) ----------
create table public.crm_ai_requests (
  id bigint generated always as identity primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now()
);
create index crm_ai_requests_idx on public.crm_ai_requests (user_id, created_at desc);
revoke all on public.crm_ai_requests from anon, authenticated;
grant all on public.crm_ai_requests to service_role;
alter table public.crm_ai_requests enable row level security;

create or replace function public.allow_crm_ai(_business_id text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if not (public.can_manage_business(_business_id) or exists (
    select 1 from public.staff_members s join public.business_roles r on r.id = s.role_id
    where s.business_id = _business_id and s.user_id = auth.uid() and s.status = 'active'
      and r.permissions && array['crm.view','crm.manage','crm.own'])) then
    return false;
  end if;
  if (select count(*) from public.crm_ai_requests where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 40 then
    return false;
  end if;
  insert into public.crm_ai_requests (business_id, user_id) values (_business_id, auth.uid());
  delete from public.crm_ai_requests where created_at < now() - interval '2 days';
  return true;
end $$;
revoke execute on function public.allow_crm_ai(text) from public, anon;
grant execute on function public.allow_crm_ai(text) to authenticated;

-- ---------- 12. Ready-made CRM roles ----------
create or replace function public.seed_preset_roles(_business_id text)
returns void language sql security definer set search_path = public as $$
  insert into public.business_roles (business_id, name, description, permissions, scope, preset_key) values
    (_business_id, 'Manager', 'Runs people, attendance, leave and sales for the whole business',
      array['attendance.approve','attendance.view','crm.manage','crm.reports','crm.view','leave.approve','shifts.manage','staff.manage','staff.view'], 'business', 'manager'),
    (_business_id, 'Branch manager', 'Same as Manager, but only for their own branch',
      array['attendance.approve','attendance.view','crm.manage','crm.reports','crm.view','leave.approve','shifts.manage','staff.manage','staff.view'], 'branch', 'branch_manager'),
    (_business_id, 'HR', 'Staff records, attendance, leave and shifts',
      array['attendance.approve','attendance.view','leave.approve','shifts.manage','staff.manage','staff.view'], 'business', 'hr'),
    (_business_id, 'Accountant', 'Sees staff, attendance and sales reports', array['attendance.view','crm.reports','staff.view'], 'business', 'accountant'),
    (_business_id, 'CRM manager', 'All customers, leads, quotations and sales reports', array['crm.manage','crm.reports','crm.view'], 'business', 'crm_manager'),
    (_business_id, 'CRM executive', 'Customers and leads assigned to them', array['crm.own'], 'business', 'crm_executive'),
    (_business_id, 'Sales', 'Own leads, customers, attendance and leave', array['crm.own'], 'business', 'sales'),
    (_business_id, 'Receptionist', 'Sees the staff directory', array['staff.view'], 'business', 'receptionist'),
    (_business_id, 'Staff', 'Own attendance, leave and shift only', '{}', 'business', 'staff')
  on conflict (business_id, name) do nothing
$$;
revoke execute on function public.seed_preset_roles(text) from public, anon, authenticated;

update public.business_roles set permissions = array(select distinct p from unnest(permissions || array['crm.manage','crm.reports','crm.view']) p order by 1)
  where preset_key in ('manager','branch_manager');
update public.business_roles set permissions = array(select distinct p from unnest(permissions || array['crm.own']) p order by 1)
  where preset_key = 'sales';
insert into public.business_roles (business_id, name, description, permissions, scope, preset_key)
  select id, 'CRM manager', 'All customers, leads, quotations and sales reports', array['crm.manage','crm.reports','crm.view'], 'business', 'crm_manager' from public.businesses
  on conflict (business_id, name) do nothing;
insert into public.business_roles (business_id, name, description, permissions, scope, preset_key)
  select id, 'CRM executive', 'Customers and leads assigned to them', array['crm.own'], 'business', 'crm_executive' from public.businesses
  on conflict (business_id, name) do nothing;