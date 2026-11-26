
insert into public.permission_catalog (key, label, module, position) values
 ('org.manage','Manage regions, zones, teams, invitations, approval rules and staff exits','Organisation',17),
 ('approvals.decide','Approve or reject requests (expenses, purchases, refunds, payroll…) up to the role limit','Approvals',18),
 ('workflows.manage','Design workflows and move items through approval stages','Workflows',19),
 ('inventory.view','See products, stock and warehouses','Inventory & purchasing',20),
 ('inventory.manage','Add products, record stock movements and transfers','Inventory & purchasing',21),
 ('purchasing.manage','Manage suppliers, purchase orders and supplier bills','Inventory & purchasing',22),
 ('finance.view','See invoices, payments, expenses and financial reports','Finance',23),
 ('finance.manage','Create invoices, record payments, manage expenses and budgets','Finance',24),
 ('expenses.approve','Approve or reject expense claims','Finance',25),
 ('bookings.view','See appointments and calendars','Bookings & queue',26),
 ('bookings.manage','Create, confirm and change appointments','Bookings & queue',27),
 ('queue.manage','Run queue counters and call tokens','Bookings & queue',28),
 ('projects.view','See projects, milestones and time','Projects',29),
 ('projects.manage','Manage projects, milestones and billable time','Projects',30),
 ('support.view','See support tickets','Customer support',31),
 ('support.manage','Handle, assign and close support tickets; edit help articles','Customer support',32),
 ('loyalty.manage','Manage loyalty points, vouchers and referrals','Loyalty & shop',33),
 ('shop.manage','Manage the online shop and its orders','Loyalty & shop',34),
 ('seo.view','See SEO audits, listings and keywords','Growth & SEO',35),
 ('seo.manage','Run audits, manage listings, keywords and the repair centre','Growth & SEO',36),
 ('marketing.manage','Plan campaigns and the content calendar','Growth & SEO',37),
 ('automation.manage','Create and switch automations','AI & automation',38),
 ('reports.view','See and export business reports','AI & automation',39),
 ('ai.use','Use the AI Studio assistants','AI & automation',40),
 ('integrations.manage','Manage API keys and webhooks','Integrations',41)
on conflict (key) do nothing;

alter table public.staff_members add column if not exists access_expires_at timestamptz;
alter table public.business_roles add column if not exists approval_limit numeric;
comment on column public.business_roles.approval_limit is 'Highest amount this role may approve; null = no limit';

create or replace function public.has_any_business_permission(_business_id text, _permissions text[], _branch_id uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_business(_business_id) or exists (
    select 1 from public.staff_members s
    join public.business_roles r on r.id = s.role_id
    join public.businesses b on b.id = s.business_id
    where s.business_id = _business_id and s.user_id = auth.uid() and s.status = 'active'
      and (s.access_expires_at is null or s.access_expires_at > now())
      and b.account_status not in ('suspended','archived')
      and r.permissions && _permissions
      and (r.scope = 'business' or (s.branch_id is not null and s.branch_id = _branch_id))
  )
$$;

create or replace function public.is_business_staff(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff_members s join public.businesses b on b.id = s.business_id
    where s.business_id = _business_id and s.user_id = auth.uid() and s.status = 'active'
      and (s.access_expires_at is null or s.access_expires_at > now())
      and b.account_status not in ('suspended','archived')
  )
$$;

create or replace function public.in_business(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_business(_business_id) or public.is_business_staff(_business_id)
$$;
grant execute on function public.in_business(text) to authenticated;

create or replace function public.assign_doc_number() returns trigger language plpgsql security definer set search_path = public as $$
declare y int := extract(year from now())::int; n int;
begin
  if coalesce(new.number, '') = '' then
    n := public.next_crm_number(new.business_id, tg_argv[0], y);
    new.number := tg_argv[1] || '-' || y || '-' || lpad(n::text, 4, '0');
  end if;
  return new;
end $$;

create or replace function public.log_module_change() returns trigger language plpgsql security definer set search_path = public as $$
declare rec jsonb; verb text;
begin
  verb := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
  rec := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), rec->>'business_id', tg_table_name || '.' || verb,
    jsonb_strip_nulls(jsonb_build_object('id', rec->>'id', 'name', coalesce(rec->>'number', rec->>'name', rec->>'title', rec->>'subject', rec->>'keyword', rec->>'url'), 'status', rec->>'status')));
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- One call sets up a business module table: index, grants, RLS, standard policies, timestamps, numbering, audit.
create or replace function public.setup_module_table(_t text, _view text, _manage text, _number_kind text default null, _number_prefix text default null, _std boolean default true)
returns void language plpgsql set search_path = public as $$
declare perms text;
begin
  execute format('create index if not exists %I on public.%I(business_id)', _t || '_business_idx', _t);
  execute format('grant select, insert, update, delete on public.%I to authenticated', _t);
  execute format('grant all on public.%I to service_role', _t);
  execute format('alter table public.%I enable row level security', _t);
  if _std then
    perms := array_to_string(array_remove(array[quote_literal(_view), quote_literal(_manage)], null), ',');
    execute format('create policy %I on public.%I for select to authenticated using (public.has_any_business_permission(business_id, array[%s]))', _t || ' read', _t, perms);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.has_business_permission(business_id, %L))', _t || ' add', _t, _manage);
    execute format('create policy %I on public.%I for update to authenticated using (public.has_business_permission(business_id, %L)) with check (public.has_business_permission(business_id, %L))', _t || ' edit', _t, _manage, _manage);
    execute format('create policy %I on public.%I for delete to authenticated using (public.has_business_permission(business_id, %L))', _t || ' remove', _t, _manage);
  end if;
  execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', _t || '_touch', _t);
  if _number_kind is not null then
    execute format('create trigger %I before insert on public.%I for each row execute function public.assign_doc_number(%L, %L)', _t || '_number', _t, _number_kind, _number_prefix);
  end if;
  execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.log_module_change()', _t || '_audit', _t);
end $$;
revoke execute on function public.setup_module_table(text, text, text, text, text, boolean) from public, anon, authenticated;

create or replace function public.business_user_ids(_business_id text, _perms text[] default null)
returns table(user_id uuid) language sql stable security definer set search_path = public as $$
  select u.id from public.business_owners o join auth.users u on lower(u.email) = lower(o.email)
    where o.business_id = _business_id and u.email_confirmed_at is not null
  union
  select m.user_id from public.business_members m where m.business_id = _business_id and m.status = 'active' and m.role in ('owner','manager')
  union
  select s.user_id from public.staff_members s join public.business_roles r on r.id = s.role_id
    where s.business_id = _business_id and s.status = 'active' and s.user_id is not null and _perms is not null and r.permissions && _perms
$$;
revoke execute on function public.business_user_ids(text, text[]) from public, anon, authenticated;

-- ===== Notifications =====
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  business_id text references public.businesses(id) on delete cascade,
  kind text not null default 'general',
  title text not null check (char_length(title) <= 200),
  body text not null default '' check (char_length(body) <= 1000),
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);
grant select, update, delete on public.notifications to authenticated;
grant all on public.notifications to service_role;
alter table public.notifications enable row level security;
create policy "notifications own read" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "notifications own mark" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notifications own delete" on public.notifications for delete to authenticated using (user_id = auth.uid());

create table public.notification_prefs (
  user_id uuid not null,
  kind text not null check (kind ~ '^[a-z_]{2,30}$'),
  enabled boolean not null default true,
  primary key (user_id, kind)
);
grant select, insert, update, delete on public.notification_prefs to authenticated;
grant all on public.notification_prefs to service_role;
alter table public.notification_prefs enable row level security;
create policy "prefs own" on public.notification_prefs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.notify_users(_business_id text, _perms text[], _kind text, _title text, _body text, _link text, _only uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, business_id, kind, title, body, link)
  select x.user_id, _business_id, _kind, left(_title, 200), left(coalesce(_body, ''), 1000), coalesce(_link, '')
  from (select _only as user_id where _only is not null
        union select b.user_id from public.business_user_ids(_business_id, _perms) b where _only is null) x
  where x.user_id is not null
    and not exists (select 1 from public.notification_prefs p where p.user_id = x.user_id and p.kind = _kind and not p.enabled);
end $$;
revoke execute on function public.notify_users(text, text[], text, text, text, text, uuid) from public, anon, authenticated;

create or replace function public.notify_on_task() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    select user_id into u from public.staff_members where id = new.assigned_to;
    if u is not null then perform public.notify_users(new.business_id, null, 'task', 'New task: ' || new.title, coalesce(new.details, ''), '/work', u); end if;
  end if;
  return new;
end $$;
create trigger staff_tasks_notify after insert or update of assigned_to on public.staff_tasks for each row execute function public.notify_on_task();

create or replace function public.notify_on_leave() returns trigger language plpgsql security definer set search_path = public as $$
declare who text; u uuid;
begin
  select full_name, user_id into who, u from public.staff_members where id = new.staff_id;
  if tg_op = 'INSERT' then
    perform public.notify_users(new.business_id, array['leave.approve'], 'leave', 'Leave request from ' || coalesce(who, 'staff'), new.start_date || ' to ' || new.end_date, '/manage/' || new.business_id || '?tab=leave');
  elsif new.status is distinct from old.status and u is not null then
    perform public.notify_users(new.business_id, null, 'leave', 'Your leave was ' || new.status, new.start_date || ' to ' || new.end_date, '/work', u);
  end if;
  return new;
end $$;
create trigger leave_requests_notify after insert or update of status on public.leave_requests for each row execute function public.notify_on_leave();

create or replace function public.notify_on_lead() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(new.business_id, array['crm.manage'], 'lead', 'New lead: ' || new.name, coalesce(new.interest, ''), '/manage/' || new.business_id || '?tab=leads');
  end if;
  if new.assigned_staff_id is not null and (tg_op = 'INSERT' or new.assigned_staff_id is distinct from old.assigned_staff_id) then
    select user_id into u from public.staff_members where id = new.assigned_staff_id;
    if u is not null then perform public.notify_users(new.business_id, null, 'lead', 'Lead assigned to you: ' || new.name, coalesce(new.phone, ''), '/work', u); end if;
  end if;
  return new;
end $$;
create trigger leads_notify after insert or update of assigned_staff_id on public.leads for each row execute function public.notify_on_lead();

create or replace function public.notify_on_review() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_users(new.business_id, null, 'review', 'New ' || coalesce(new.rating::text || '★ ', '') || 'review from ' || coalesce(nullif(new.reviewer_name, ''), 'a customer'), left(coalesce(new.review_text, ''), 200), '/manage/' || new.business_id || '?tab=responses');
  return new;
end $$;
create trigger review_inbox_notify after insert on public.review_inbox for each row execute function public.notify_on_review();

-- ===== Approvals =====
create table public.approval_rules (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{2,30}$'),
  min_amount numeric not null default 0 check (min_amount >= 0),
  note text not null default '' check (char_length(note) <= 300),
  active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('approval_rules', 'approvals.decide', 'org.manage');

create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{2,30}$'),
  ref_table text not null default '' check (ref_table ~ '^[a-z_]{0,40}$'),
  ref_id uuid,
  title text not null check (char_length(title) between 1 and 200),
  amount numeric,
  details text not null default '' check (char_length(details) <= 2000),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by uuid, decided_at timestamptz,
  decision_note text not null default '' check (char_length(decision_note) <= 500),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('approval_requests', null, 'approvals.decide', null, null, false);
create policy "approvals read" on public.approval_requests for select to authenticated using (created_by = auth.uid() or public.has_business_permission(business_id, 'approvals.decide'));
create policy "approvals add" on public.approval_requests for insert to authenticated with check (public.in_business(business_id) and status = 'pending' and created_by = auth.uid());
create policy "approvals cancel" on public.approval_requests for update to authenticated using (created_by = auth.uid() and status = 'pending') with check (status in ('pending','cancelled') and decided_by is null);

create or replace function public.approval_needed(_business_id text, _kind text, _amount numeric)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.approval_rules r where r.business_id = _business_id and r.kind = _kind and r.active and coalesce(_amount, 0) >= r.min_amount)
$$;
grant execute on function public.approval_needed(text, text, numeric) to authenticated;

create or replace function public.notify_on_approval() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(new.business_id, array['approvals.decide'], 'approval', 'Approval needed: ' || new.title, coalesce(new.amount::text, ''), '/manage/' || new.business_id || '?tab=approvals');
  elsif new.status is distinct from old.status and new.created_by is not null and new.status in ('approved','rejected') then
    perform public.notify_users(new.business_id, null, 'approval', 'Request ' || new.status || ': ' || new.title, new.decision_note, '', new.created_by);
  end if;
  return new;
end $$;
create trigger approval_requests_notify after insert or update of status on public.approval_requests for each row execute function public.notify_on_approval();

create or replace function public.decide_approval(_id uuid, _approve boolean, _note text default '')
returns text language plpgsql security definer set search_path = public as $$
declare r public.approval_requests; lim numeric; st text;
begin
  select * into r from public.approval_requests where id = _id for update;
  if not found then raise exception 'Request not found'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided'; end if;
  if not public.has_business_permission(r.business_id, 'approvals.decide') then raise exception 'You cannot decide approvals here'; end if;
  if r.created_by = auth.uid() and not public.can_manage_business(r.business_id) then raise exception 'You cannot approve your own request'; end if;
  if not public.can_manage_business(r.business_id) and r.amount is not null then
    select max(coalesce(ro.approval_limit, 1e15)) into lim from public.staff_members s join public.business_roles ro on ro.id = s.role_id
      where s.business_id = r.business_id and s.user_id = auth.uid() and s.status = 'active' and 'approvals.decide' = any(ro.permissions);
    if lim is not null and r.amount > lim then raise exception 'This amount is above your approval limit (%)', lim; end if;
  end if;
  st := case when _approve then 'approved' else 'rejected' end;
  update public.approval_requests set status = st, decided_by = auth.uid(), decided_at = now(), decision_note = left(coalesce(_note, ''), 500) where id = _id;
  return st;
end $$;
grant execute on function public.decide_approval(uuid, boolean, text) to authenticated;

-- ===== Organisation =====
create table public.org_units (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('region','zone','team')),
  name text not null check (char_length(name) between 1 and 80),
  parent_id uuid references public.org_units(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  lead_staff_id uuid references public.staff_members(id) on delete set null,
  notes text not null default '' check (char_length(notes) <= 500),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('org_units', 'staff.view', 'org.manage');

create table public.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 120),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role_id uuid references public.business_roles(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  job_title text not null default '' check (char_length(job_title) <= 80),
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  status text not null default 'pending' check (status in ('pending','accepted','revoked')),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_by uuid, accepted_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('staff_invitations', null, 'staff.manage');

create or replace function public.invitation_info(_token text)
returns table(business_name text, full_name text, email text, role_name text, status text, expired boolean)
language sql stable security definer set search_path = public as $$
  select b.name, i.full_name, i.email, coalesce(r.name, 'Staff'), i.status, i.expires_at < now()
  from public.staff_invitations i join public.businesses b on b.id = i.business_id
  left join public.business_roles r on r.id = i.role_id
  where i.token = _token and length(_token) >= 20
$$;
grant execute on function public.invitation_info(text) to anon, authenticated;

create or replace function public.accept_staff_invitation(_token text)
returns text language plpgsql security definer set search_path = public as $$
declare i public.staff_invitations; em text; confirmed timestamptz; sid uuid;
begin
  select email, email_confirmed_at into em, confirmed from auth.users where id = auth.uid();
  if em is null then raise exception 'Please sign in first'; end if;
  select * into i from public.staff_invitations where token = _token for update;
  if not found then raise exception 'Invitation not found'; end if;
  if i.status <> 'pending' then raise exception 'This invitation was already used or cancelled'; end if;
  if i.expires_at < now() then raise exception 'This invitation has expired. Ask for a new one.'; end if;
  if lower(em) <> lower(i.email) then raise exception 'Sign in with %, the email this invitation was sent to', i.email; end if;
  if confirmed is null then raise exception 'Please confirm your email address first'; end if;
  select id into sid from public.staff_members where business_id = i.business_id and lower(email) = lower(i.email);
  if sid is null then
    insert into public.staff_members (business_id, full_name, email, login_email, job_title, role_id, branch_id, department_id, status, user_id, joined_on)
    values (i.business_id, i.full_name, lower(i.email), lower(i.email), i.job_title, i.role_id, i.branch_id, i.department_id, 'active', auth.uid(), current_date)
    returning id into sid;
  else
    update public.staff_members set user_id = auth.uid(), status = 'active', role_id = coalesce(i.role_id, role_id), branch_id = coalesce(i.branch_id, branch_id) where id = sid;
  end if;
  update public.staff_invitations set status = 'accepted', accepted_by = auth.uid(), accepted_at = now() where id = i.id;
  return i.business_id;
end $$;
grant execute on function public.accept_staff_invitation(text) to authenticated;

create table public.exit_requests (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  last_day date not null,
  reason text not null default '' check (char_length(reason) <= 1000),
  status text not null default 'requested' check (status in ('requested','approved','rejected','completed')),
  handover jsonb not null default '[]'::jsonb,
  final_payroll_note text not null default '' check (char_length(final_payroll_note) <= 1000),
  decided_by uuid, completed_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('exit_requests', 'staff.view', 'org.manage');

create or replace function public.exit_requests_apply() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status in ('approved','rejected') then new.decided_by := auth.uid(); end if;
    if new.status = 'completed' then
      if old.status <> 'approved' then raise exception 'Approve the exit before completing it'; end if;
      new.completed_at := now();
      update public.staff_members set status = 'revoked', access_expires_at = now() where id = new.staff_id;
      update public.staff_tasks set assigned_to = null where assigned_to = new.staff_id and status <> 'done';
    end if;
  end if;
  return new;
end $$;
create trigger exit_requests_apply before update on public.exit_requests for each row execute function public.exit_requests_apply();

-- ===== Custom fields and workflows =====
create table public.custom_fields (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  entity text not null check (entity in ('customers','leads','products','appointments','support_tickets','projects','staff_members')),
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (char_length(label) between 1 and 80),
  field_type text not null default 'text' check (field_type in ('text','number','date','select','checkbox')),
  options text[] not null default '{}',
  required boolean not null default false,
  position int not null default 0,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, entity, key)
);
select public.setup_module_table('custom_fields', null, 'org.manage', null, null, false);
create policy "custom_fields read" on public.custom_fields for select to authenticated using (public.in_business(business_id));
create policy "custom_fields write" on public.custom_fields for all to authenticated using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
alter table public.customers add column if not exists custom jsonb not null default '{}'::jsonb;
alter table public.leads add column if not exists custom jsonb not null default '{}'::jsonb;

create table public.workflows (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  entity text not null default 'general' check (entity ~ '^[a-z_]{2,30}$'),
  industry text not null default '' check (char_length(industry) <= 60),
  stages jsonb not null default '[]'::jsonb check (jsonb_typeof(stages) = 'array' and jsonb_array_length(stages) <= 20),
  active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('workflows', null, 'workflows.manage', null, null, false);
create policy "workflows read" on public.workflows for select to authenticated using (public.in_business(business_id));
create policy "workflows write" on public.workflows for all to authenticated using (public.has_business_permission(business_id, 'workflows.manage')) with check (public.has_business_permission(business_id, 'workflows.manage'));

create table public.workflow_items (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  details text not null default '' check (char_length(details) <= 2000),
  stage_index int not null default 0 check (stage_index >= 0),
  assignee_staff_id uuid references public.staff_members(id) on delete set null,
  due_at timestamptz,
  status text not null default 'open' check (status in ('open','done','cancelled')),
  history jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('workflow_items', null, 'workflows.manage', null, null, false);
create policy "workflow_items read" on public.workflow_items for select to authenticated using (public.has_business_permission(business_id, 'workflows.manage') or assignee_staff_id = public.my_staff_id(business_id));
create policy "workflow_items add" on public.workflow_items for insert to authenticated with check (public.in_business(business_id) and stage_index = 0);
create policy "workflow_items edit" on public.workflow_items for update to authenticated using (public.has_business_permission(business_id, 'workflows.manage')) with check (public.has_business_permission(business_id, 'workflows.manage'));
create policy "workflow_items remove" on public.workflow_items for delete to authenticated using (public.has_business_permission(business_id, 'workflows.manage'));

create or replace function public.advance_workflow_item(_id uuid, _to int, _note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare it public.workflow_items; w public.workflows; st jsonb; n int; mgr boolean;
begin
  select * into it from public.workflow_items where id = _id for update;
  if not found then raise exception 'Item not found'; end if;
  select * into w from public.workflows where id = it.workflow_id;
  n := jsonb_array_length(w.stages);
  if _to < 0 or _to >= greatest(n, 1) then raise exception 'Unknown stage'; end if;
  mgr := public.has_business_permission(it.business_id, 'workflows.manage');
  if not mgr and it.assignee_staff_id is distinct from public.my_staff_id(it.business_id) then raise exception 'You cannot move this item'; end if;
  if _to > it.stage_index then
    st := w.stages -> it.stage_index;
    if coalesce((st->>'approval')::boolean, false) and not mgr then raise exception 'This stage needs a manager''s approval to move on'; end if;
    if _to > it.stage_index + 1 and not mgr then raise exception 'Move one stage at a time'; end if;
  end if;
  st := w.stages -> _to;
  update public.workflow_items set stage_index = _to,
    due_at = case when (st->>'due_days') ~ '^[0-9]{1,3}$' then now() + ((st->>'due_days')::int || ' days')::interval else due_at end,
    status = case when _to = n - 1 then 'done' else 'open' end,
    history = history || jsonb_build_object('at', now(), 'by', auth.uid(), 'from', it.stage_index, 'to', _to, 'note', left(coalesce(_note, ''), 300))
  where id = _id;
end $$;
grant execute on function public.advance_workflow_item(uuid, int, text) to authenticated;
