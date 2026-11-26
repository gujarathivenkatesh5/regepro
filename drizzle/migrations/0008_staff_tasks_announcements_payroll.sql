create table public.staff_tasks (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  details text not null default '' check (char_length(details) <= 3000),
  category text not null default 'general' check (category in ('general','customer','sales','marketing','service','admin')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'todo' check (status in ('todo','in_progress','done','approved','cancelled')),
  due_date date,
  assigned_to uuid references public.staff_members(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  checklist jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array' and jsonb_array_length(checklist) <= 30),
  needs_approval boolean not null default false,
  created_by uuid,
  completed_at timestamptz,
  approved_at timestamptz,
  approved_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index staff_tasks_business_idx on public.staff_tasks (business_id, status, due_date);
create index staff_tasks_assignee_idx on public.staff_tasks (assigned_to);
grant select, insert, update, delete on public.staff_tasks to authenticated;
grant all on public.staff_tasks to service_role;
alter table public.staff_tasks enable row level security;

create or replace function public.can_manage_tasks(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_business_permission(_business_id, array['tasks.manage'])
$$;
revoke execute on function public.can_manage_tasks(text) from public, anon;
grant execute on function public.can_manage_tasks(text) to authenticated;

create or replace function public.is_task_for_me(_task_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff_tasks t
    join public.staff_members s on s.business_id = t.business_id and s.user_id = auth.uid() and s.status = 'active'
    where t.id = _task_id and t.status <> 'cancelled'
      and (t.assigned_to = s.id or (t.assigned_to is null and t.branch_id is not null and t.branch_id = s.branch_id))
  )
$$;
revoke execute on function public.is_task_for_me(uuid) from public, anon;
grant execute on function public.is_task_for_me(uuid) to authenticated;

create policy "Task managers read tasks" on public.staff_tasks for select to authenticated using (public.can_manage_tasks(business_id));
create policy "Staff read their tasks" on public.staff_tasks for select to authenticated using (public.is_task_for_me(id));
create policy "Task managers add tasks" on public.staff_tasks for insert to authenticated with check (public.can_manage_tasks(business_id));
create policy "Task managers edit tasks" on public.staff_tasks for update to authenticated using (public.can_manage_tasks(business_id)) with check (public.can_manage_tasks(business_id));
create policy "Task managers delete tasks" on public.staff_tasks for delete to authenticated using (public.can_manage_tasks(business_id));

create or replace function public.staff_tasks_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.business_id := old.business_id;
    new.created_by := old.created_by;
  end if;
  if new.assigned_to is not null and not exists (select 1 from public.staff_members where id = new.assigned_to and business_id = new.business_id) then
    raise exception 'That staff member is not part of this business';
  end if;
  if new.branch_id is not null and not exists (select 1 from public.branches where id = new.branch_id and business_id = new.business_id) then
    raise exception 'That branch is not part of this business';
  end if;
  if new.status in ('done','approved') and (tg_op = 'INSERT' or old.status not in ('done','approved')) then new.completed_at := now(); end if;
  if new.status in ('todo','in_progress') then new.completed_at := null; end if;
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then new.approved_at := now(); new.approved_by := auth.uid(); end if;
  if new.status <> 'approved' then new.approved_at := null; new.approved_by := null; end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.staff_tasks_guard() from public, anon, authenticated;
create trigger staff_tasks_guard before insert or update on public.staff_tasks for each row execute function public.staff_tasks_guard();

-- Assigned staff may only change status (to do / in progress / done) and tick the checklist.
create or replace function public.update_my_task(_id uuid, _status text, _checklist jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare t public.staff_tasks;
begin
  select * into t from public.staff_tasks where id = _id;
  if t.id is null or not public.is_task_for_me(_id) then raise exception 'Task not found'; end if;
  if t.status = 'approved' then raise exception 'This task is already approved'; end if;
  if _status not in ('todo','in_progress','done') then raise exception 'Choose to do, in progress or done'; end if;
  if _checklist is null or jsonb_typeof(_checklist) <> 'array' or jsonb_array_length(_checklist) <> jsonb_array_length(t.checklist) then
    raise exception 'The checklist cannot be changed, only ticked';
  end if;
  update public.staff_tasks set status = _status,
    checklist = (select coalesce(jsonb_agg(jsonb_build_object('text', o.value->>'text', 'done', coalesce((n.value->>'done')::boolean, false)) order by o.ord), '[]'::jsonb)
                 from jsonb_array_elements(t.checklist) with ordinality o(value, ord)
                 join jsonb_array_elements(_checklist) with ordinality n(value, ord) on n.ord = o.ord)
  where id = _id;
end $$;
revoke execute on function public.update_my_task(uuid, text, jsonb) from public, anon;
grant execute on function public.update_my_task(uuid, text, jsonb) to authenticated;

create table public.staff_task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.staff_tasks(id) on delete cascade,
  author_id uuid not null default auth.uid(),
  author_name text not null default '' check (char_length(author_name) <= 120),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index staff_task_comments_task_idx on public.staff_task_comments (task_id, created_at);
grant select, insert, delete on public.staff_task_comments to authenticated;
grant all on public.staff_task_comments to service_role;
alter table public.staff_task_comments enable row level security;
create policy "Task people read comments" on public.staff_task_comments for select to authenticated
  using (public.is_task_for_me(task_id) or exists (select 1 from public.staff_tasks t where t.id = task_id and public.can_manage_tasks(t.business_id)));
create policy "Task people add comments" on public.staff_task_comments for insert to authenticated
  with check (author_id = auth.uid() and (public.is_task_for_me(task_id) or exists (select 1 from public.staff_tasks t where t.id = task_id and public.can_manage_tasks(t.business_id))));
create policy "Authors delete own comments" on public.staff_task_comments for delete to authenticated using (author_id = auth.uid());

create table public.staff_announcements (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null default '' check (char_length(body) <= 4000),
  urgent boolean not null default false,
  require_ack boolean not null default false,
  branch_id uuid references public.branches(id) on delete cascade,
  publish_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index staff_announcements_business_idx on public.staff_announcements (business_id, publish_at desc);
grant select, insert, update, delete on public.staff_announcements to authenticated;
grant all on public.staff_announcements to service_role;
alter table public.staff_announcements enable row level security;

create or replace function public.can_post_announcements(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_business_permission(_business_id, array['announcements.manage'])
$$;
revoke execute on function public.can_post_announcements(text) from public, anon;
grant execute on function public.can_post_announcements(text) to authenticated;

create or replace function public.is_announcement_for_me(_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff_announcements a
    join public.staff_members s on s.business_id = a.business_id and s.user_id = auth.uid() and s.status = 'active'
    where a.id = _id and a.publish_at <= now() and (a.branch_id is null or a.branch_id = s.branch_id)
  )
$$;
revoke execute on function public.is_announcement_for_me(uuid) from public, anon;
grant execute on function public.is_announcement_for_me(uuid) to authenticated;

create policy "Posters read announcements" on public.staff_announcements for select to authenticated using (public.can_post_announcements(business_id));
create policy "Staff read their announcements" on public.staff_announcements for select to authenticated using (public.is_announcement_for_me(id));
create policy "Posters add announcements" on public.staff_announcements for insert to authenticated with check (public.can_post_announcements(business_id));
create policy "Posters edit announcements" on public.staff_announcements for update to authenticated using (public.can_post_announcements(business_id)) with check (public.can_post_announcements(business_id));
create policy "Posters delete announcements" on public.staff_announcements for delete to authenticated using (public.can_post_announcements(business_id));

create or replace function public.staff_announcements_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then new.business_id := old.business_id; new.created_by := old.created_by; else new.created_by := auth.uid(); end if;
  if new.branch_id is not null and not exists (select 1 from public.branches where id = new.branch_id and business_id = new.business_id) then
    raise exception 'That branch is not part of this business';
  end if;
  return new;
end $$;
revoke execute on function public.staff_announcements_guard() from public, anon, authenticated;
create trigger staff_announcements_guard before insert or update on public.staff_announcements for each row execute function public.staff_announcements_guard();

create table public.staff_announcement_reads (
  announcement_id uuid not null references public.staff_announcements(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  read_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  primary key (announcement_id, staff_id)
);
grant select on public.staff_announcement_reads to authenticated;
grant all on public.staff_announcement_reads to service_role;
alter table public.staff_announcement_reads enable row level security;
create policy "Posters read receipts" on public.staff_announcement_reads for select to authenticated
  using (exists (select 1 from public.staff_announcements a where a.id = announcement_id and public.can_post_announcements(a.business_id)));
create policy "Staff read own receipts" on public.staff_announcement_reads for select to authenticated using (public.is_my_staff(staff_id));

create or replace function public.mark_announcement(_id uuid, _ack boolean)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if not public.is_announcement_for_me(_id) then raise exception 'Announcement not found'; end if;
  select public.my_staff_id(a.business_id) into sid from public.staff_announcements a where a.id = _id;
  insert into public.staff_announcement_reads (announcement_id, staff_id, acknowledged_at)
  values (_id, sid, case when _ack then now() end)
  on conflict (announcement_id, staff_id) do update
    set acknowledged_at = coalesce(public.staff_announcement_reads.acknowledged_at, excluded.acknowledged_at);
end $$;
revoke execute on function public.mark_announcement(uuid, boolean) from public, anon;
grant execute on function public.mark_announcement(uuid, boolean) to authenticated;

create or replace function public.pay_lines_ok(_lines jsonb)
returns boolean language sql immutable set search_path = public as $$
  select jsonb_typeof(_lines) = 'array' and jsonb_array_length(_lines) <= 20 and not exists (
    select 1 from jsonb_array_elements(_lines) e
    where jsonb_typeof(e) <> 'object' or jsonb_typeof(e->'amount') <> 'number' or (e->>'amount')::numeric < 0
      or char_length(btrim(coalesce(e->>'label',''))) not between 1 and 60
  )
$$;

create or replace function public.pay_lines_sum(_lines jsonb)
returns numeric language sql immutable set search_path = public as $$
  select coalesce(round(sum((e->>'amount')::numeric), 2), 0) from jsonb_array_elements(coalesce(_lines, '[]'::jsonb)) e
$$;

create or replace function public.can_manage_payroll(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_business_permission(_business_id, array['payroll.manage'])
$$;
revoke execute on function public.can_manage_payroll(text) from public, anon;
grant execute on function public.can_manage_payroll(text) to authenticated;

-- Pay details
create table public.staff_pay_profiles (
  staff_id uuid primary key references public.staff_members(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  pay_type text not null default 'monthly' check (pay_type in ('monthly','daily','hourly')),
  base_amount numeric(12,2) not null default 0 check (base_amount >= 0),
  allowances jsonb not null default '[]'::jsonb check (public.pay_lines_ok(allowances)),
  deductions jsonb not null default '[]'::jsonb check (public.pay_lines_ok(deductions)),
  overtime_rate numeric(10,2) not null default 0 check (overtime_rate >= 0),
  standard_hours numeric(4,2) not null default 8 check (standard_hours > 0 and standard_hours <= 24),
  updated_at timestamptz not null default now()
);
create index staff_pay_profiles_business_idx on public.staff_pay_profiles (business_id);
grant select, insert, update, delete on public.staff_pay_profiles to authenticated;
grant all on public.staff_pay_profiles to service_role;
alter table public.staff_pay_profiles enable row level security;
create policy "Payroll managers read pay details" on public.staff_pay_profiles for select to authenticated using (public.can_manage_payroll(business_id));
create policy "Payroll managers add pay details" on public.staff_pay_profiles for insert to authenticated with check (public.can_manage_payroll(business_id));
create policy "Payroll managers edit pay details" on public.staff_pay_profiles for update to authenticated using (public.can_manage_payroll(business_id)) with check (public.can_manage_payroll(business_id));
create policy "Payroll managers delete pay details" on public.staff_pay_profiles for delete to authenticated using (public.can_manage_payroll(business_id));

create or replace function public.staff_pay_profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b text;
begin
  select business_id into b from public.staff_members where id = new.staff_id;
  if b is null or b <> new.business_id then raise exception 'That staff member is not part of this business'; end if;
  if tg_op = 'UPDATE' then new.staff_id := old.staff_id; new.business_id := old.business_id; end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.staff_pay_profiles_guard() from public, anon, authenticated;
create trigger staff_pay_profiles_guard before insert or update on public.staff_pay_profiles for each row execute function public.staff_pay_profiles_guard();

-- Monthly payroll
create table public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  period date not null check (extract(day from period) = 1),
  status text not null default 'draft' check (status in ('draft','approved')),
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid,
  approved_at timestamptz,
  approved_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, period)
);
grant select, insert, update, delete on public.payroll_runs to authenticated;
grant all on public.payroll_runs to service_role;
alter table public.payroll_runs enable row level security;
create policy "Payroll managers read runs" on public.payroll_runs for select to authenticated using (public.can_manage_payroll(business_id));
create policy "Payroll managers add runs" on public.payroll_runs for insert to authenticated with check (public.can_manage_payroll(business_id));
create policy "Payroll managers edit runs" on public.payroll_runs for update to authenticated using (public.can_manage_payroll(business_id)) with check (public.can_manage_payroll(business_id));
create policy "Payroll managers delete runs" on public.payroll_runs for delete to authenticated using (public.can_manage_payroll(business_id));

create or replace function public.payroll_runs_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'approved' then raise exception 'Reopen this payroll before deleting it'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then new.created_by := auth.uid();
  else new.business_id := old.business_id; new.period := old.period; new.created_by := old.created_by; end if;
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then new.approved_at := now(); new.approved_by := auth.uid(); end if;
  if new.status = 'draft' then new.approved_at := null; new.approved_by := null; end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.payroll_runs_guard() from public, anon, authenticated;
create trigger payroll_runs_guard before insert or update or delete on public.payroll_runs for each row execute function public.payroll_runs_guard();

-- Payslip lines
create table public.payroll_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.payroll_runs(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  period date not null,
  staff_id uuid references public.staff_members(id) on delete set null,
  staff_name text not null default '' check (char_length(staff_name) <= 120),
  job_title text not null default '' check (char_length(job_title) <= 80),
  employee_code text not null default '' check (char_length(employee_code) <= 30),
  pay_type text not null default 'monthly' check (pay_type in ('monthly','daily','hourly')),
  base_amount numeric(12,2) not null default 0 check (base_amount >= 0),
  days_present numeric(5,1) not null default 0 check (days_present >= 0),
  hours_worked numeric(7,2) not null default 0 check (hours_worked >= 0),
  overtime_hours numeric(7,2) not null default 0 check (overtime_hours >= 0),
  basic numeric(12,2) not null default 0 check (basic >= 0),
  allowances jsonb not null default '[]'::jsonb check (public.pay_lines_ok(allowances)),
  incentives numeric(12,2) not null default 0 check (incentives >= 0),
  commission numeric(12,2) not null default 0 check (commission >= 0),
  overtime_pay numeric(12,2) not null default 0 check (overtime_pay >= 0),
  reimbursements numeric(12,2) not null default 0 check (reimbursements >= 0),
  deductions jsonb not null default '[]'::jsonb check (public.pay_lines_ok(deductions)),
  gross numeric(12,2) not null default 0,
  total_deductions numeric(12,2) not null default 0,
  net numeric(12,2) not null default 0,
  note text not null default '' check (char_length(note) <= 300),
  updated_at timestamptz not null default now(),
  unique (run_id, staff_id)
);
create index payroll_items_staff_idx on public.payroll_items (staff_id, period);
grant select, insert, update, delete on public.payroll_items to authenticated;
grant all on public.payroll_items to service_role;
alter table public.payroll_items enable row level security;
create policy "Payroll managers read payslips" on public.payroll_items for select to authenticated using (public.can_manage_payroll(business_id));
create policy "Staff read own approved payslips" on public.payroll_items for select to authenticated
  using (staff_id is not null and public.is_my_staff(staff_id) and exists (select 1 from public.payroll_runs r where r.id = run_id and r.status = 'approved'));
create policy "Payroll managers add payslips" on public.payroll_items for insert to authenticated with check (public.can_manage_payroll(business_id));
create policy "Payroll managers edit payslips" on public.payroll_items for update to authenticated using (public.can_manage_payroll(business_id)) with check (public.can_manage_payroll(business_id));
create policy "Payroll managers delete payslips" on public.payroll_items for delete to authenticated using (public.can_manage_payroll(business_id));

create or replace function public.payroll_items_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.payroll_runs;
begin
  select * into r from public.payroll_runs where id = (case when tg_op = 'DELETE' then old.run_id else new.run_id end);
  if r.status = 'approved' then raise exception 'This payroll is approved — reopen it to make changes'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' then new.run_id := old.run_id; new.staff_id := old.staff_id; end if;
  new.business_id := r.business_id;
  new.period := r.period;
  if new.staff_id is not null and not exists (select 1 from public.staff_members where id = new.staff_id and business_id = r.business_id) then
    raise exception 'That staff member is not part of this business';
  end if;
  new.gross := round(new.basic + public.pay_lines_sum(new.allowances) + new.incentives + new.commission + new.overtime_pay + new.reimbursements, 2);
  new.total_deductions := public.pay_lines_sum(new.deductions);
  new.net := round(new.gross - new.total_deductions, 2);
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.payroll_items_guard() from public, anon, authenticated;
create trigger payroll_items_guard before insert or update or delete on public.payroll_items for each row execute function public.payroll_items_guard();

-- Prepare (or refresh) a month's payroll from pay details + attendance. Keeps incentives, commission, reimbursements and notes.
create or replace function public.prepare_payroll_run(_business_id text, _period date)
returns uuid language plpgsql security definer set search_path = public as $$
declare p date := date_trunc('month', _period)::date; run public.payroll_runs; s record;
  d numeric; h numeric; ot numeric; base numeric;
begin
  if not public.can_manage_payroll(_business_id) then raise exception 'You are not allowed to prepare payroll here'; end if;
  select * into run from public.payroll_runs where business_id = _business_id and period = p;
  if run.id is null then
    insert into public.payroll_runs (business_id, period) values (_business_id, p) returning * into run;
  elsif run.status = 'approved' then
    raise exception 'This payroll is approved — reopen it to recalculate';
  end if;
  for s in
    select m.id, m.full_name, m.job_title, m.employee_code, pp.pay_type, pp.base_amount, pp.allowances, pp.deductions, pp.overtime_rate, pp.standard_hours
    from public.staff_members m join public.staff_pay_profiles pp on pp.staff_id = m.id
    where m.business_id = _business_id and m.status in ('active','invited')
  loop
    select count(*),
           coalesce(round(sum(case when a.check_out_at is not null then extract(epoch from a.check_out_at - a.check_in_at) / 3600 else 0 end), 2), 0),
           coalesce(round(sum(case when a.check_out_at is not null then greatest(0, extract(epoch from a.check_out_at - a.check_in_at) / 3600 - s.standard_hours) else 0 end), 2), 0)
      into d, h, ot
      from public.attendance_records a
      where a.staff_id = s.id and a.work_date >= p and a.work_date < (p + interval '1 month')::date and a.review_status <> 'rejected';
    base := case s.pay_type when 'daily' then round(s.base_amount * d, 2) when 'hourly' then round(s.base_amount * h, 2) else s.base_amount end;
    insert into public.payroll_items (run_id, business_id, period, staff_id, staff_name, job_title, employee_code, pay_type, base_amount,
      days_present, hours_worked, overtime_hours, basic, allowances, overtime_pay, deductions)
    values (run.id, _business_id, p, s.id, s.full_name, s.job_title, s.employee_code, s.pay_type, s.base_amount,
      d, h, ot, base, s.allowances, round(ot * s.overtime_rate, 2), s.deductions)
    on conflict (run_id, staff_id) do update set
      staff_name = excluded.staff_name, job_title = excluded.job_title, employee_code = excluded.employee_code,
      pay_type = excluded.pay_type, base_amount = excluded.base_amount, days_present = excluded.days_present,
      hours_worked = excluded.hours_worked, overtime_hours = excluded.overtime_hours, basic = excluded.basic,
      allowances = excluded.allowances, overtime_pay = excluded.overtime_pay, deductions = excluded.deductions;
  end loop;
  return run.id;
end $$;
revoke execute on function public.prepare_payroll_run(text, date) from public, anon;
grant execute on function public.prepare_payroll_run(text, date) to authenticated;