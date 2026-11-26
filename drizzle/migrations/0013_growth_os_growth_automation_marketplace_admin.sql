
-- ===== SEO & growth =====
create table public.seo_audits (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  url text not null check (url ~* '^https?://' and char_length(url) <= 500),
  status text not null default 'running' check (status in ('running','done','failed')),
  score int check (score between 0 and 100),
  pages_checked int not null default 0,
  findings jsonb not null default '[]'::jsonb,
  summary text not null default '' check (char_length(summary) <= 8000),
  error text not null default '' check (char_length(error) <= 1000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('seo_audits', 'seo.view', 'seo.manage');

create table public.repair_items (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  source text not null default 'manual' check (source in ('audit','gbp','listing','reviews','manual')),
  audit_id uuid references public.seo_audits(id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  detail text not null default '' check (char_length(detail) <= 4000),
  category text not null default '' check (char_length(category) <= 60),
  severity text not null default 'medium' check (severity in ('low','medium','high')),
  status text not null default 'open' check (status in ('open','approved','applied','verified','dismissed','task')),
  fix jsonb not null default '{}'::jsonb,
  approved_by uuid, applied_at timestamptz, verified_at timestamptz,
  verify_note text not null default '' check (char_length(verify_note) <= 1000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('repair_items', 'seo.view', 'seo.manage');

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  platform text not null check (char_length(platform) between 1 and 60),
  url text not null default '' check (char_length(url) <= 500),
  listed_name text not null default '' check (char_length(listed_name) <= 200),
  listed_address text not null default '' check (char_length(listed_address) <= 400),
  listed_phone text not null default '' check (char_length(listed_phone) <= 40),
  listed_website text not null default '' check (char_length(listed_website) <= 300),
  status text not null default 'unchecked' check (status in ('unchecked','match','mismatch','duplicate','missing')),
  mismatches jsonb not null default '[]'::jsonb,
  last_checked_at timestamptz,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('listings', 'seo.view', 'seo.manage');

create table public.seo_keywords (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  keyword text not null check (char_length(keyword) between 1 and 160),
  intent text not null default '' check (char_length(intent) <= 40),
  location text not null default '' check (char_length(location) <= 120),
  source text not null default 'manual' check (source in ('manual','ai','gbp')),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  tracked boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 500),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, keyword, location)
);
select public.setup_module_table('seo_keywords', 'seo.view', 'seo.manage');

create table public.competitors (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  website text not null default '' check (char_length(website) <= 300),
  maps_url text not null default '' check (char_length(maps_url) <= 500),
  rating numeric check (rating between 0 and 5),
  review_count int check (review_count >= 0),
  strengths text not null default '' check (char_length(strengths) <= 2000),
  weaknesses text not null default '' check (char_length(weaknesses) <= 2000),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('competitors', 'seo.view', 'seo.manage');

create table public.marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  goal text not null default '' check (char_length(goal) <= 300),
  channel text not null default '' check (char_length(channel) <= 60),
  budget numeric not null default 0 check (budget >= 0),
  spent numeric not null default 0 check (spent >= 0),
  start_date date, end_date date,
  status text not null default 'planned' check (status in ('planned','active','paused','completed')),
  leads_count int not null default 0 check (leads_count >= 0),
  revenue numeric not null default 0 check (revenue >= 0),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('marketing_campaigns', null, 'marketing.manage');

create table public.content_calendar (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  channel text not null default 'instagram' check (channel in ('google_post','instagram','facebook','linkedin','whatsapp','x','youtube','blog','email','other')),
  campaign_id uuid references public.marketing_campaigns(id) on delete set null,
  scheduled_for timestamptz,
  caption text not null default '' check (char_length(caption) <= 5000),
  media_url text not null default '' check (char_length(media_url) <= 500),
  status text not null default 'idea' check (status in ('idea','draft','ready','posted','cancelled')),
  posted_url text not null default '' check (char_length(posted_url) <= 500),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('content_calendar', null, 'marketing.manage');

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  url text not null check (url ~* '^https://' and char_length(url) <= 500),
  kind text not null default 'image' check (kind in ('image','video','document','other')),
  tags text[] not null default '{}',
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('media_assets', null, 'marketing.manage');

-- ===== Integrations: API keys & webhooks =====
create table public.business_api_keys (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80),
  prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{read}',
  last_used_at timestamptz, revoked_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('business_api_keys', null, 'integrations.manage', null, null, false);
create policy "api keys read" on public.business_api_keys for select to authenticated using (public.has_business_permission(business_id, 'integrations.manage'));
create policy "api keys revoke" on public.business_api_keys for update to authenticated using (public.has_business_permission(business_id, 'integrations.manage')) with check (public.has_business_permission(business_id, 'integrations.manage'));
create policy "api keys delete" on public.business_api_keys for delete to authenticated using (public.has_business_permission(business_id, 'integrations.manage'));
revoke insert on public.business_api_keys from authenticated;

create table public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  url text not null check (url ~* '^https://' and char_length(url) <= 500),
  events text[] not null default '{}',
  secret text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  active boolean not null default true,
  last_status int, last_delivery_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('webhook_endpoints', null, 'integrations.manage');

create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  endpoint_id uuid references public.webhook_endpoints(id) on delete cascade,
  event text not null,
  ok boolean not null default false,
  status_code int,
  response text not null default '' check (char_length(response) <= 1000),
  created_at timestamptz not null default now()
);
create index webhook_deliveries_business_idx on public.webhook_deliveries(business_id, created_at desc);
grant select on public.webhook_deliveries to authenticated;
grant all on public.webhook_deliveries to service_role;
alter table public.webhook_deliveries enable row level security;
create policy "deliveries read" on public.webhook_deliveries for select to authenticated using (public.has_business_permission(business_id, 'integrations.manage'));

-- ===== Automations =====
create table public.automations (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  trigger_event text not null check (trigger_event in ('lead_created','review_received','ticket_created','appointment_booked','shop_order_placed','expense_submitted','customer_created','leave_requested','low_stock','invoice_overdue')),
  conditions jsonb not null default '[]'::jsonb check (jsonb_typeof(conditions) = 'array' and jsonb_array_length(conditions) <= 10),
  actions jsonb not null default '[]'::jsonb check (jsonb_typeof(actions) = 'array' and jsonb_array_length(actions) between 1 and 10),
  active boolean not null default true,
  run_count int not null default 0,
  last_run_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('automations', null, 'automation.manage');

create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  automation_id uuid references public.automations(id) on delete cascade,
  event text not null,
  ref_id text not null default '',
  idempotency_key text not null unique,
  status text not null check (status in ('success','partial','failed','skipped')),
  log text not null default '' check (char_length(log) <= 4000),
  created_at timestamptz not null default now()
);
create index automation_runs_business_idx on public.automation_runs(business_id, created_at desc);
grant select on public.automation_runs to authenticated;
grant all on public.automation_runs to service_role;
alter table public.automation_runs enable row level security;
create policy "automation runs read" on public.automation_runs for select to authenticated using (public.has_business_permission(business_id, 'automation.manage'));

create table public.automation_queue (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  automation_id uuid references public.automations(id) on delete cascade,
  kind text not null check (kind in ('action','webhook','ai_reply')),
  action jsonb not null default '{}'::jsonb,
  payload jsonb not null default '{}'::jsonb,
  event text not null,
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  status text not null default 'pending' check (status in ('pending','done','failed')),
  last_error text not null default '',
  created_at timestamptz not null default now()
);
create index automation_queue_due_idx on public.automation_queue(status, run_at);
grant all on public.automation_queue to service_role;
alter table public.automation_queue enable row level security;

create or replace function public.automation_condition_ok(_cond jsonb, _payload jsonb) returns boolean language plpgsql immutable as $$
declare v text := _payload ->> (_cond->>'field'); want text := _cond->>'value'; op text := coalesce(_cond->>'op', 'eq');
begin
  if op = 'eq' then return lower(coalesce(v, '')) = lower(coalesce(want, ''));
  elsif op = 'neq' then return lower(coalesce(v, '')) <> lower(coalesce(want, ''));
  elsif op = 'contains' then return position(lower(coalesce(want, '')) in lower(coalesce(v, ''))) > 0;
  elsif op in ('gt','lt','gte','lte') then
    begin
      return case op when 'gt' then v::numeric > want::numeric when 'lt' then v::numeric < want::numeric
        when 'gte' then v::numeric >= want::numeric else v::numeric <= want::numeric end;
    exception when others then return false; end;
  elsif op = 'empty' then return coalesce(v, '') = '';
  elsif op = 'not_empty' then return coalesce(v, '') <> '';
  end if;
  return false;
end $$;

create or replace function public.automation_run_action(_business_id text, _a jsonb, _payload jsonb) returns text language plpgsql security definer set search_path = public as $$
declare t text := _a->>'type'; p jsonb := coalesce(_a->'params', '{}'::jsonb); sid uuid; ref uuid; title text;
begin
  title := replace(replace(replace(coalesce(p->>'title', p->>'message', ''), '{name}', coalesce(_payload->>'name', _payload->>'customer_name', _payload->>'reviewer_name', '')),
    '{number}', coalesce(_payload->>'number', '')), '{subject}', coalesce(_payload->>'subject', ''));
  if t = 'notify' then
    perform public.notify_users(_business_id, case when coalesce(p->>'permission', '') <> '' then array[p->>'permission'] else null end, 'automation', left(coalesce(nullif(title, ''), 'Automation alert'), 200), coalesce(_payload->>'summary', ''), '');
    return 'notified';
  elsif t = 'create_task' then
    sid := nullif(p->>'staff_id', '')::uuid;
    if sid is not null and not exists (select 1 from public.staff_members where id = sid and business_id = _business_id) then return 'skipped: unknown staff'; end if;
    insert into public.staff_tasks (business_id, title, details, priority, status, due_date, assigned_to, created_by)
    values (_business_id, left(coalesce(nullif(title, ''), 'Follow up'), 160), left(coalesce(_payload->>'summary', ''), 2000), coalesce(nullif(p->>'priority', ''), 'normal'), 'todo',
      current_date + coalesce(nullif(p->>'due_days', '')::int, 1), sid, null);
    return 'task created';
  elsif t = 'assign_lead' then
    sid := nullif(p->>'staff_id', '')::uuid; ref := nullif(_payload->>'id', '')::uuid;
    if ref is null or sid is null then return 'skipped'; end if;
    update public.leads set assigned_staff_id = sid where id = ref and business_id = _business_id and exists (select 1 from public.staff_members where id = sid and business_id = _business_id);
    return 'lead assigned';
  elsif t = 'set_ticket_priority' then
    update public.support_tickets set priority = p->>'value' where id = nullif(_payload->>'id', '')::uuid and business_id = _business_id and p->>'value' in ('low','normal','high','urgent');
    return 'priority set';
  elsif t = 'add_points' then
    ref := nullif(_payload->>'customer_id', '')::uuid;
    if ref is null or coalesce(nullif(p->>'points', '')::int, 0) <= 0 then return 'skipped: no customer'; end if;
    insert into public.loyalty_ledger (business_id, customer_id, points, reason, reference, created_by) values (_business_id, ref, (p->>'points')::int, 'adjust', 'Automation', null);
    return 'points added';
  end if;
  return 'skipped: unknown action';
exception when others then
  return 'failed: ' || left(sqlerrm, 200);
end $$;
revoke execute on function public.automation_run_action(text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.fire_automation_event(_business_id text, _event text, _ref text, _payload jsonb) returns void language plpgsql security definer set search_path = public as $$
declare a public.automations; act jsonb; ok boolean; logs text; res text; st text; key text; w public.webhook_endpoints;
begin
  for w in select * from public.webhook_endpoints where business_id = _business_id and active and _event = any(events) loop
    insert into public.automation_queue (business_id, kind, action, payload, event) values (_business_id, 'webhook', jsonb_build_object('endpoint_id', w.id), _payload, _event);
  end loop;
  for a in select * from public.automations where business_id = _business_id and active and trigger_event = _event loop
    key := a.id::text || ':' || _event || ':' || coalesce(_ref, '');
    if exists (select 1 from public.automation_runs where idempotency_key = key) then continue; end if;
    ok := true;
    for act in select * from jsonb_array_elements(a.conditions) loop
      if not public.automation_condition_ok(act, _payload) then ok := false; end if;
    end loop;
    if not ok then continue; end if;
    logs := ''; st := 'success';
    for act in select * from jsonb_array_elements(a.actions) loop
      if act->>'type' in ('webhook','ai_reply') or coalesce(nullif(act->>'delay_minutes', '')::int, 0) > 0 then
        insert into public.automation_queue (business_id, automation_id, kind, action, payload, event, run_at)
        values (_business_id, a.id, case act->>'type' when 'ai_reply' then 'ai_reply' when 'webhook' then 'webhook' else 'action' end, act, _payload, _event,
          now() + make_interval(mins => least(coalesce(nullif(act->>'delay_minutes', '')::int, 0), 43200)));
        logs := logs || (act->>'type') || ': queued; ';
      else
        res := public.automation_run_action(_business_id, act, _payload);
        if res like 'failed%' then st := 'partial'; end if;
        logs := logs || (act->>'type') || ': ' || res || '; ';
      end if;
    end loop;
    insert into public.automation_runs (business_id, automation_id, event, ref_id, idempotency_key, status, log) values (_business_id, a.id, _event, coalesce(_ref, ''), key, st, left(logs, 4000));
    update public.automations set run_count = run_count + 1, last_run_at = now() where id = a.id;
  end loop;
end $$;
revoke execute on function public.fire_automation_event(text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.automation_trigger() returns trigger language plpgsql security definer set search_path = public as $$
declare pl jsonb := to_jsonb(new) - 'portal_token' - 'visitor_hash' - 'phone_key';
begin
  pl := pl || jsonb_build_object('summary', left(coalesce(new_summary(tg_table_name, pl), ''), 500));
  perform public.fire_automation_event(new.business_id, tg_argv[0], pl->>'id', pl);
  return new;
exception when undefined_function then
  perform public.fire_automation_event(new.business_id, tg_argv[0], pl->>'id', pl);
  return new;
end $$;

create or replace function public.new_summary(_t text, _p jsonb) returns text language sql immutable as $$
  select case _t
    when 'leads' then coalesce(_p->>'name', '') || ' · ' || coalesce(_p->>'phone', '') || ' · ' || coalesce(_p->>'interest', '')
    when 'review_inbox' then coalesce(_p->>'rating', '') || '★ ' || coalesce(_p->>'reviewer_name', '') || ': ' || coalesce(_p->>'review_text', '')
    when 'support_tickets' then coalesce(_p->>'number', '') || ' ' || coalesce(_p->>'subject', '') || ' (' || coalesce(_p->>'priority', '') || ')'
    when 'appointments' then coalesce(_p->>'customer_name', '') || ' · ' || coalesce(_p->>'service_name', '') || ' · ' || coalesce(_p->>'starts_at', '')
    when 'shop_orders' then coalesce(_p->>'number', '') || ' · ' || coalesce(_p->>'customer_name', '') || ' · ' || coalesce(_p->>'total', '')
    when 'expenses' then coalesce(_p->>'category', '') || ' · ' || coalesce(_p->>'amount', '')
    when 'customers' then coalesce(_p->>'name', '') || ' · ' || coalesce(_p->>'phone', '')
    when 'leave_requests' then coalesce(_p->>'start_date', '') || ' to ' || coalesce(_p->>'end_date', '')
    else '' end
$$;

create trigger leads_automation after insert on public.leads for each row execute function public.automation_trigger('lead_created');
create trigger review_inbox_automation after insert on public.review_inbox for each row execute function public.automation_trigger('review_received');
create trigger support_tickets_automation after insert on public.support_tickets for each row execute function public.automation_trigger('ticket_created');
create trigger appointments_automation after insert on public.appointments for each row execute function public.automation_trigger('appointment_booked');
create trigger shop_orders_automation after insert on public.shop_orders for each row execute function public.automation_trigger('shop_order_placed');
create trigger expenses_automation after insert on public.expenses for each row execute function public.automation_trigger('expense_submitted');
create trigger customers_automation after insert on public.customers for each row execute function public.automation_trigger('customer_created');
create trigger leave_requests_automation after insert on public.leave_requests for each row execute function public.automation_trigger('leave_requested');

create or replace function public.products_low_stock_event() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.reorder_level > 0 and old.stock_qty >= new.reorder_level and new.stock_qty < new.reorder_level then
    perform public.fire_automation_event(new.business_id, 'low_stock', new.id::text || ':' || to_char(now(), 'YYYYMMDDHH24MI'),
      jsonb_build_object('id', new.id, 'name', new.name, 'stock_qty', new.stock_qty, 'reorder_level', new.reorder_level, 'summary', new.name || ': ' || new.stock_qty || ' left'));
  end if;
  return new;
end $$;
create trigger products_low_stock_event after update of stock_qty on public.products for each row execute function public.products_low_stock_event();

-- Called by the scheduled job (service role only)
create or replace function public.automation_tick() returns jsonb language plpgsql security definer set search_path = public as $$
declare inv public.invoices; q public.automation_queue; res text; n_over int := 0; n_act int := 0;
begin
  for inv in select * from public.invoices where status in ('issued','partially_paid') and due_date is not null and due_date < current_date limit 500 loop
    perform public.fire_automation_event(inv.business_id, 'invoice_overdue', inv.id::text,
      jsonb_build_object('id', inv.id, 'number', inv.number, 'customer_id', inv.customer_id, 'name', inv.customer_name, 'balance', inv.balance, 'due_date', inv.due_date,
        'summary', inv.number || ' · ' || inv.customer_name || ' owes ' || inv.balance));
    n_over := n_over + 1;
  end loop;
  for q in select * from public.automation_queue where status = 'pending' and kind = 'action' and run_at <= now() order by run_at limit 200 for update skip locked loop
    res := public.automation_run_action(q.business_id, q.action, q.payload);
    update public.automation_queue set status = case when res like 'failed%' then 'failed' else 'done' end, attempts = attempts + 1, last_error = case when res like 'failed%' then res else '' end where id = q.id;
    n_act := n_act + 1;
  end loop;
  delete from public.automation_queue where status <> 'pending' and created_at < now() - interval '30 days';
  return jsonb_build_object('overdue_checked', n_over, 'actions_run', n_act);
end $$;
revoke execute on function public.automation_tick() from public, anon, authenticated;
grant execute on function public.automation_tick() to service_role;

-- ===== Saved reports =====
create table public.saved_reports (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  config jsonb not null default '{}'::jsonb,
  schedule text not null default 'none' check (schedule in ('none','weekly','monthly')),
  last_sent_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('saved_reports', null, 'reports.view');

-- ===== AI Studio rate limit =====
create table public.studio_ai_requests (
  id bigint generated always as identity primary key,
  business_id text not null,
  user_id uuid not null,
  created_at timestamptz not null default now()
);
create index studio_ai_requests_user_idx on public.studio_ai_requests(user_id, created_at);
grant all on public.studio_ai_requests to service_role;
alter table public.studio_ai_requests enable row level security;

create or replace function public.allow_studio_ai(_business_id text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_business_permission(_business_id, 'ai.use') then return false; end if;
  if (select count(*) from public.studio_ai_requests where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 40 then return false; end if;
  insert into public.studio_ai_requests (business_id, user_id) values (_business_id, auth.uid());
  delete from public.studio_ai_requests where created_at < now() - interval '2 days';
  return true;
end $$;
grant execute on function public.allow_studio_ai(text) to authenticated;

-- ===== Marketplace =====
create table public.service_packages (
  id uuid primary key default gen_random_uuid(),
  category text not null check (char_length(category) between 1 and 80),
  name text not null check (char_length(name) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  deliverables text[] not null default '{}',
  price_from numeric not null default 0 check (price_from >= 0),
  delivery_days int not null default 7 check (delivery_days between 1 and 365),
  provider_name text not null default '' check (char_length(provider_name) <= 120),
  active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.service_packages to authenticated;
grant all on public.service_packages to service_role;
alter table public.service_packages enable row level security;
create policy "packages read" on public.service_packages for select to authenticated using (active or public.has_role(auth.uid(), 'admin'));
create policy "packages admin" on public.service_packages for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
create trigger service_packages_touch before update on public.service_packages for each row execute function public.touch_updated_at();

create table public.service_orders (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  number text not null default '',
  package_id uuid references public.service_packages(id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  requirements text not null default '' check (char_length(requirements) <= 8000),
  links text[] not null default '{}',
  status text not null default 'requested' check (status in ('requested','quoted','in_progress','review','revision','delivered','completed','cancelled')),
  quoted_price numeric check (quoted_price is null or quoted_price >= 0),
  milestones jsonb not null default '[]'::jsonb,
  delivery_note text not null default '' check (char_length(delivery_note) <= 4000),
  rating int check (rating between 1 and 5),
  review text not null default '' check (char_length(review) <= 2000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('service_orders', null, 'org.manage', 'service_order', 'SRV', false);
create policy "service_orders read" on public.service_orders for select to authenticated using (public.can_manage_business(business_id));
create policy "service_orders add" on public.service_orders for insert to authenticated with check (public.can_manage_business(business_id) and status = 'requested');
create policy "service_orders admin edit" on public.service_orders for update to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create or replace function public.respond_service_order(_id uuid, _action text, _note text default '', _rating int default null) returns void language plpgsql security definer set search_path = public as $$
declare o public.service_orders;
begin
  select * into o from public.service_orders where id = _id for update;
  if not found or not public.can_manage_business(o.business_id) then raise exception 'Order not found'; end if;
  if _action = 'accept_quote' and o.status = 'quoted' then update public.service_orders set status = 'in_progress' where id = _id;
  elsif _action = 'approve' and o.status in ('delivered','review') then update public.service_orders set status = 'completed', rating = _rating, review = left(coalesce(_note, ''), 2000) where id = _id;
  elsif _action = 'revision' and o.status in ('delivered','review') then
    update public.service_orders set status = 'revision', milestones = milestones || jsonb_build_object('at', now(), 'revision', left(coalesce(_note, ''), 1000)) where id = _id;
  elsif _action = 'cancel' and o.status in ('requested','quoted') then update public.service_orders set status = 'cancelled' where id = _id;
  else raise exception 'That action is not possible now';
  end if;
end $$;
grant execute on function public.respond_service_order(uuid, text, text, int) to authenticated;

create table public.service_order_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.service_orders(id) on delete cascade,
  author_kind text not null check (author_kind in ('business','admin')),
  body text not null check (char_length(body) between 1 and 4000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
grant select, insert on public.service_order_messages to authenticated;
grant all on public.service_order_messages to service_role;
alter table public.service_order_messages enable row level security;
create policy "order messages read" on public.service_order_messages for select to authenticated using (public.has_role(auth.uid(), 'admin') or exists (select 1 from public.service_orders o where o.id = order_id and public.can_manage_business(o.business_id)));
create policy "order messages add" on public.service_order_messages for insert to authenticated with check (created_by = auth.uid() and (
  (author_kind = 'admin' and public.has_role(auth.uid(), 'admin')) or (author_kind = 'business' and exists (select 1 from public.service_orders o where o.id = order_id and public.can_manage_business(o.business_id)))));

-- ===== Agency: groups, white label, client approvals =====
create table public.business_groups (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null default auth.uid(),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null default 'agency' check (kind in ('agency','franchise','group')),
  white_label_name text not null default '' check (char_length(white_label_name) <= 120),
  brand_color text not null default '' check (brand_color = '' or brand_color ~ '^#[0-9a-fA-F]{6}$'),
  logo_url text not null default '' check (char_length(logo_url) <= 400000),
  brand_rules text not null default '' check (char_length(brand_rules) <= 4000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.business_groups to authenticated;
grant all on public.business_groups to service_role;
alter table public.business_groups enable row level security;
create policy "groups own" on public.business_groups for all to authenticated using (owner_user_id = auth.uid() or public.has_role(auth.uid(), 'admin')) with check (owner_user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create trigger business_groups_touch before update on public.business_groups for each row execute function public.touch_updated_at();

create table public.business_group_members (
  group_id uuid not null references public.business_groups(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  region text not null default '' check (char_length(region) <= 80),
  created_at timestamptz not null default now(),
  primary key (group_id, business_id)
);
grant select, insert, update, delete on public.business_group_members to authenticated;
grant all on public.business_group_members to service_role;
alter table public.business_group_members enable row level security;
create policy "group members read" on public.business_group_members for select to authenticated using (public.can_manage_business(business_id) or exists (select 1 from public.business_groups g where g.id = group_id and g.owner_user_id = auth.uid()));
create policy "group members write" on public.business_group_members for all to authenticated
  using (public.can_manage_business(business_id) and exists (select 1 from public.business_groups g where g.id = group_id and g.owner_user_id = auth.uid()))
  with check (public.can_manage_business(business_id) and exists (select 1 from public.business_groups g where g.id = group_id and g.owner_user_id = auth.uid()));
create policy "groups member read" on public.business_groups for select to authenticated using (exists (select 1 from public.business_group_members m where m.group_id = id and public.can_manage_business(m.business_id)));

create table public.client_approvals (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  kind text not null default 'other' check (kind in ('post','page','campaign','reply','design','other')),
  title text not null check (char_length(title) between 1 and 200),
  content text not null default '' check (char_length(content) <= 10000),
  link text not null default '' check (char_length(link) <= 500),
  status text not null default 'pending' check (status in ('pending','approved','changes_requested')),
  client_name text not null default '' check (char_length(client_name) <= 120),
  client_comment text not null default '' check (char_length(client_comment) <= 2000),
  decided_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('client_approvals', null, 'marketing.manage');

create or replace function public.client_approval(_token text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('business', coalesce(nullif(g.white_label_name, ''), b.name), 'brand_color', g.brand_color, 'title', a.title, 'kind', a.kind,
    'content', a.content, 'link', a.link, 'status', a.status, 'client_comment', a.client_comment, 'decided_at', a.decided_at)
  from public.client_approvals a join public.businesses b on b.id = a.business_id
  left join public.business_group_members m on m.business_id = b.id left join public.business_groups g on g.id = m.group_id
  where a.token = _token and length(_token) >= 20 limit 1
$$;
grant execute on function public.client_approval(text) to anon, authenticated;

create or replace function public.decide_client_approval(_token text, _approve boolean, _name text, _comment text) returns void language plpgsql security definer set search_path = public as $$
declare a public.client_approvals;
begin
  select * into a from public.client_approvals where token = _token and length(_token) >= 20 for update;
  if not found then raise exception 'Not found'; end if;
  if a.status <> 'pending' then raise exception 'This was already answered'; end if;
  if coalesce(btrim(_name), '') = '' then raise exception 'Please enter your name'; end if;
  if not _approve and coalesce(btrim(_comment), '') = '' then raise exception 'Tell us what to change'; end if;
  update public.client_approvals set status = case when _approve then 'approved' else 'changes_requested' end, client_name = left(btrim(_name), 120),
    client_comment = left(coalesce(_comment, ''), 2000), decided_at = now() where id = a.id;
  perform public.notify_users(a.business_id, array['marketing.manage'], 'approval', 'Client ' || case when _approve then 'approved' else 'asked for changes to' end || ': ' || a.title, left(coalesce(_comment, ''), 300), '/manage/' || a.business_id || '?tab=client_approvals');
end $$;
grant execute on function public.decide_client_approval(text, boolean, text, text) to anon, authenticated;

-- ===== Billing & feature switches =====
create table public.plan_addons (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  price numeric not null default 0 check (price >= 0),
  unit text not null default 'month' check (char_length(unit) <= 40),
  active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.plan_addons to authenticated;
grant all on public.plan_addons to service_role;
alter table public.plan_addons enable row level security;
create policy "addons read" on public.plan_addons for select to authenticated using (active or public.has_role(auth.uid(), 'admin'));
create policy "addons admin" on public.plan_addons for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create table public.business_addons (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  addon_id uuid not null references public.plan_addons(id) on delete cascade,
  quantity int not null default 1 check (quantity between 1 and 10000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.business_addons to authenticated;
grant all on public.business_addons to service_role;
alter table public.business_addons enable row level security;
create policy "business addons read" on public.business_addons for select to authenticated using (public.can_manage_business(business_id));
create policy "business addons admin" on public.business_addons for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create table public.billing_records (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  period text not null check (char_length(period) between 1 and 40),
  description text not null default '' check (char_length(description) <= 300),
  amount numeric not null check (amount >= 0),
  tax numeric not null default 0 check (tax >= 0),
  status text not null default 'due' check (status in ('due','paid','waived','refunded')),
  method text not null default '' check (char_length(method) <= 40),
  reference text not null default '' check (char_length(reference) <= 120),
  paid_on date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index billing_records_business_idx on public.billing_records(business_id);
grant select, insert, update, delete on public.billing_records to authenticated;
grant all on public.billing_records to service_role;
alter table public.billing_records enable row level security;
create policy "billing read" on public.billing_records for select to authenticated using (public.can_manage_business(business_id));
create policy "billing admin" on public.billing_records for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
create trigger billing_records_audit after insert or update or delete on public.billing_records for each row execute function public.log_module_change();

create table public.feature_flags (
  key text primary key check (key ~ '^[a-z_.]{2,60}$'),
  label text not null check (char_length(label) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  enabled boolean not null default true,
  plans text[] not null default '{}',
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.feature_flags to authenticated;
grant all on public.feature_flags to service_role;
alter table public.feature_flags enable row level security;
create policy "flags read" on public.feature_flags for select to authenticated using (true);
create policy "flags admin" on public.feature_flags for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- ===== AI providers (server-only; reached through admin server functions) =====
create table public.ai_providers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80),
  protocol text not null default 'openai' check (protocol in ('openai','anthropic','gemini','custom')),
  base_url text not null check (base_url ~* '^https://' and char_length(base_url) <= 300),
  extra_headers jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.ai_provider_keys (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.ai_providers(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80),
  ciphertext text not null, iv text not null, last4 text not null,
  priority int not null default 0,
  active boolean not null default true,
  monthly_limit int, used_month text not null default '', used_count int not null default 0,
  last_test_ok boolean, last_test_at timestamptz, last_error text not null default '',
  created_at timestamptz not null default now()
);
create table public.ai_models (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.ai_providers(id) on delete cascade,
  model_id text not null check (char_length(model_id) between 1 and 160),
  label text not null default '',
  status text not null default 'discovered' check (status in ('discovered','enabled','disabled')),
  created_at timestamptz not null default now(),
  unique (provider_id, model_id)
);
create table public.ai_routes (
  task text primary key check (task ~ '^[a-z_]{2,40}$'),
  provider_id uuid references public.ai_providers(id) on delete set null,
  model text not null default '',
  fallback_to_builtin boolean not null default true,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create table public.ai_call_logs (
  id bigint generated always as identity primary key,
  task text not null, provider text not null, model text not null,
  ok boolean not null, ms int not null default 0, error text not null default '',
  business_id text,
  created_at timestamptz not null default now()
);
create index ai_call_logs_time_idx on public.ai_call_logs(created_at desc);
grant all on public.ai_providers, public.ai_provider_keys, public.ai_models, public.ai_routes, public.ai_call_logs to service_role;
alter table public.ai_providers enable row level security;
alter table public.ai_provider_keys enable row level security;
alter table public.ai_models enable row level security;
alter table public.ai_routes enable row level security;
alter table public.ai_call_logs enable row level security;
