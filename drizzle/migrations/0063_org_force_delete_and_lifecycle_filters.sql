-- 1. Atomic force delete for agencies and enterprises (main admin only, legal-hold safe)
create or replace function public.force_purge_organization(_group_id uuid, _typed_confirm text, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  g public.business_groups;
  org_kind text;
  linked_n int := 0;
  mem_n int := 0;
  dept_n int := 0;
  ref text;
  actor_email text;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can force delete'; end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then raise exception 'Give a reason for the permanent deletion.'; end if;
  select * into g from public.business_groups where id = _group_id for update;
  if not found then raise exception 'Organization not found.'; end if;
  org_kind := case when g.kind = 'enterprise' then 'enterprise' else 'agency' end;
  if public.has_legal_hold(org_kind, g.id::text) then
    raise exception 'This organization is on a legal hold. Release the hold before deleting.';
  end if;
  if trim(coalesce(_typed_confirm, '')) <> g.public_id and trim(coalesce(_typed_confirm, '')) <> g.name then
    raise exception 'Type % or % to confirm permanent deletion.', g.public_id, g.name;
  end if;

  select email into actor_email from auth.users where id = auth.uid();
  insert into public.retired_org_ids (public_id) values (g.public_id) on conflict (public_id) do nothing;

  delete from public.business_group_members where group_id = g.id;
  get diagnostics linked_n = row_count;
  delete from public.organization_members where group_id = g.id;
  get diagnostics mem_n = row_count;
  delete from public.organization_departments where group_id = g.id;
  get diagnostics dept_n = row_count;

  insert into public.deletion_audit_logs (
    entity_type, entity_id, entity_public_id, entity_name, action, reason, previous_status, actor_id, actor_email, impact_summary
  ) values (
    org_kind, g.id::text, g.public_id, g.name, 'force_delete', trim(_reason), g.status, auth.uid(), actor_email,
    jsonb_build_object('unlinked_businesses', linked_n, 'members_removed', mem_n, 'departments_removed', dept_n)
  ) returning reference_id into ref;

  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), null, 'organization.force_purged', jsonb_build_object(
    'org_id', g.id, 'public_id', g.public_id, 'name', g.name, 'kind', org_kind, 'reference', ref,
    'unlinked_businesses', linked_n, 'members_removed', mem_n, 'departments_removed', dept_n
  ));

  delete from public.business_groups where id = g.id;
  if exists (select 1 from public.business_groups where id = _group_id) then
    raise exception 'Deletion could not be verified';
  end if;

  return jsonb_build_object(
    'reference', ref,
    'unlinked_businesses', linked_n,
    'members_removed', mem_n,
    'departments_removed', dept_n
  );
end $$;
revoke execute on function public.force_purge_organization(uuid, text, text) from public, anon;
grant execute on function public.force_purge_organization(uuid, text, text) to authenticated;

-- 2. Enforce legal holds on legacy 30-day purge_business
create or replace function public.purge_business(_business_id text, _typed_id text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.businesses; codes int; chips int;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if b.deleted_at is null then raise exception 'Move the business to Deleted items first'; end if;
  if b.deleted_at > now() - interval '30 days' then raise exception 'Permanent removal is possible 30 days after deletion'; end if;
  if public.has_legal_hold('business', b.id) then raise exception 'This business is on a legal hold. Release the hold before deleting.'; end if;
  if trim(coalesce(_typed_id, '')) <> b.id then raise exception 'Type the business ID exactly to confirm'; end if;
  perform set_config('app.smart_lifecycle', 'on', true);
  update public.smart_codes set status = 'disabled', retired_at = coalesce(retired_at, now()),
      status_before_remove = coalesce(status_before_remove, status),
      remove_reason = case when remove_reason = '' then 'Business ' || b.id || ' removed' else remove_reason end
    where business_id = _business_id and retired_at is null;
  get diagnostics codes = row_count;
  perform set_config('app.smart_lifecycle', 'off', true);
  select count(*) into chips from public.nfc_chips where business_id = _business_id;
  insert into public.retired_business_ids (id) values (b.id) on conflict do nothing;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), b.id, 'business.purged', jsonb_build_object('name', b.name, 'bid', b.bid, 'deleted_at', b.deleted_at, 'qr_codes_retired', codes, 'nfc_chips_detached', chips));
  delete from public.businesses where id = b.id;
end $$;
revoke execute on function public.purge_business(text, text) from public, anon;
grant execute on function public.purge_business(text, text) to authenticated;

-- 3. Lifecycle-filtered owner & admin RPCs
create or replace function public.portfolio_stats()
returns table (
  id text, bid text, name text, location text, business_type text, setup_completed boolean,
  subscription_status text, account_status text, my_role text, plan_name text,
  feedback_total bigint, feedback_new bigint, drafts_total bigint, avg_rating numeric,
  leads_open bigint, branches bigint
)
language sql stable security definer set search_path = public as $$
  with mine as (
    select b.*, (
      select m.role from public.business_members m
      where m.business_id = b.id and m.user_id = auth.uid() and m.status = 'active'
    ) as member_role,
    exists (
      select 1 from public.business_owners o join auth.users u on u.id = auth.uid()
      where o.business_id = b.id and lower(o.email) = lower(u.email) and u.email_confirmed_at is not null
    ) as email_owner
    from public.businesses b
    where b.deleted_at is null and b.archived_at is null and b.account_status <> 'archived'
  )
  select b.id, b.bid, b.name, b.location, b.business_type, b.setup_completed,
    b.subscription_status::text, b.account_status,
    coalesce(b.member_role, case when b.email_owner then 'owner' else 'admin' end),
    (select p.name from public.plans p where p.id = public.business_plan_id(b.id)),
    (select count(*) from public.feedback f where f.business_id = b.id and f.deleted_at is null and f.archived_at is null),
    (select count(*) from public.feedback f where f.business_id = b.id and f.status = 'new' and f.deleted_at is null and f.archived_at is null),
    (select count(*) from public.review_drafts d where d.business_id = b.id),
    (select round(avg(r), 1) from (
       select rating as r from public.feedback where business_id = b.id and deleted_at is null and archived_at is null
       union all select rating from public.review_drafts where business_id = b.id
     ) x),
    (select count(*) from public.leads l where l.business_id = b.id and l.status in ('new','contacted','qualified')),
    (select count(*) from public.branches br where br.business_id = b.id and br.deleted_at is null and br.archived_at is null)
  from mine b
  where auth.uid() is not null
    and (b.member_role is not null or b.email_owner or public.has_role(auth.uid(), 'admin'))
  order by b.created_at desc
$$;
revoke execute on function public.portfolio_stats() from public, anon;
grant execute on function public.portfolio_stats() to authenticated;

create or replace function public.my_workplaces()
returns table (
  staff_id uuid, business_id text, business_name text, bid text, full_name text, job_title text,
  role_name text, permissions text[], role_scope text, branch_id uuid, branch_name text,
  shift_name text, shift_start time, shift_end time, timezone text, must_change_password boolean
)
language sql stable security definer set search_path = public as $$
  select s.id, b.id, b.name, b.bid, s.full_name, s.job_title, r.name, coalesce(r.permissions, '{}'),
    coalesce(r.scope, 'business'), s.branch_id, br.name, sh.name, sh.start_time, sh.end_time, b.timezone, s.must_change_password
  from public.staff_members s
  join public.businesses b on b.id = s.business_id
  left join public.business_roles r on r.id = s.role_id
  left join public.branches br on br.id = s.branch_id and br.deleted_at is null and br.archived_at is null
  left join public.shifts sh on sh.id = s.shift_id and sh.is_active
  where s.user_id = auth.uid()
    and s.status = 'active' and s.deleted_at is null and s.archived_at is null
    and b.deleted_at is null and b.archived_at is null and b.account_status not in ('suspended','archived')
  order by b.name
$$;
revoke execute on function public.my_workplaces() from public, anon;
grant execute on function public.my_workplaces() to authenticated;

create or replace function public.my_organizations()
returns table (id uuid, public_id text, name text, kind text, status text, role text, clients int, members int)
language sql stable security definer set search_path = public as $$
  select g.id, g.public_id, g.name, g.kind, g.status, public.org_role(g.id),
    (select count(*) from public.business_group_members l join public.businesses b on b.id = l.business_id where l.group_id = g.id and l.status = 'active' and b.deleted_at is null and b.archived_at is null and b.account_status <> 'archived')::int,
    (select count(*) from public.organization_members m where m.group_id = g.id and m.status <> 'removed')::int
  from public.business_groups g
  where g.kind in ('agency','enterprise')
    and g.deleted_at is null and g.archived_at is null and g.status <> 'archived'
    and public.org_role(g.id) is not null
  order by g.name
$$;
revoke execute on function public.my_organizations() from public, anon;
grant execute on function public.my_organizations() to authenticated;

create or replace function public.org_portfolio(_group_id uuid)
returns table (business_id text, bid text, name text, account_status text, link_status text, access_level text, department_id uuid, plan_id text, feedback_30d int, drafts_30d int, avg_rating numeric)
language plpgsql stable security definer set search_path = public as $$
declare me text := public.org_role(_group_id); mem public.organization_members;
begin
  if me is null and not public.has_platform_permission('businesses.view') then raise exception 'Not allowed'; end if;
  select * into mem from public.organization_members m where m.group_id = _group_id and m.status = 'active' and m.user_id = auth.uid() limit 1;
  return query
  select b.id, b.bid, b.name, b.account_status, l.status, l.access_level, l.department_id, public.business_plan_id(b.id),
    case when l.status = 'active' then (select count(*)::int from public.feedback f where f.business_id = b.id and f.deleted_at is null and f.archived_at is null and f.created_at > now() - interval '30 days') end,
    case when l.status = 'active' then (select count(*)::int from public.review_drafts d where d.business_id = b.id and d.created_at > now() - interval '30 days') end,
    case when l.status = 'active' then (select round(avg(f.rating)::numeric, 2) from public.feedback f where f.business_id = b.id and f.deleted_at is null and f.archived_at is null and f.created_at > now() - interval '90 days') end
  from public.business_group_members l join public.businesses b on b.id = l.business_id
  where l.group_id = _group_id and b.deleted_at is null and b.archived_at is null and b.account_status <> 'archived'
    and (me in ('owner','admin') or me is null
         or (mem.id is not null and (mem.department_id is null or mem.department_id = l.department_id) and (cardinality(mem.business_ids) = 0 or b.id = any(mem.business_ids))))
  order by b.name;
end $$;
revoke execute on function public.org_portfolio(uuid) from public, anon;
grant execute on function public.org_portfolio(uuid) to authenticated;

create or replace function public.business_usage(_business_id text)
returns table (plan_id text, plan_name text, branches bigint, max_branches int, departments bigint,
  max_departments int, max_staff int, ai_drafts_month bigint, max_ai_drafts_month int)
language sql stable security definer set search_path = public as $$
  select p.id, p.name,
    (select count(*) from public.branches where business_id = _business_id and deleted_at is null and archived_at is null), p.max_branches,
    (select count(*) from public.departments where business_id = _business_id), p.max_departments,
    p.max_staff,
    (select count(*) from public.review_drafts where business_id = _business_id and created_at >= date_trunc('month', now())),
    p.max_ai_drafts_month
  from public.plans p
  where p.id = public.business_plan_id(_business_id) and (public.can_manage_business(_business_id) or public.view_as_active_for(_business_id))
$$;
revoke execute on function public.business_usage(text) from public, anon;
grant execute on function public.business_usage(text) to authenticated;

create or replace function public.feedback_summary(_business_id text) returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'total', count(*),
    'average', coalesce(avg(rating), 0),
    'high', count(*) filter (where rating >= 4),
    'low', count(*) filter (where rating <= 2)
  ) from public.feedback
  where business_id = _business_id and deleted_at is null and archived_at is null
$$;
revoke all on function public.feedback_summary(text) from public, anon;
grant execute on function public.feedback_summary(text) to authenticated, service_role;

create or replace function public.platform_business_directory(_search text default '', _status text default 'all', _limit integer default 50, _offset integer default 0)
returns table (id text, bid text, name text, city text, business_type text, setup_completed boolean, subscription_status text, account_status text,
  plan_id text, paid_until timestamptz, demo_end_date date, created_at timestamptz, last_activity timestamptz, owner_email text,
  owner_name text, owner_mobile text, branches bigint, staff bigint, feedback_count bigint, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(trim(coalesce(_search, '')));
begin
  if not public.has_platform_permission('businesses.view') then raise exception 'Not allowed'; end if;
  return query
  with base as (
    select b.* from public.businesses b
    where b.deleted_at is null
      and (_status = 'archived' or (b.archived_at is null and b.account_status <> 'archived'))
      and (_status = 'all' or b.account_status = _status or b.subscription_status::text = _status)
      and (q = '' or lower(b.name) like '%' || q || '%' or b.id = q or lower(coalesce(b.bid, '')) = q or lower(coalesce(b.city, '')) like '%' || q || '%'
        or exists (select 1 from public.business_owners o where o.business_id = b.id and lower(o.email) like '%' || q || '%'))
  )
  select b.id, b.bid, b.name, b.city, b.business_type, b.setup_completed, b.subscription_status::text, b.account_status,
    public.business_plan_id(b.id), b.paid_until, b.demo_end_date, b.created_at,
    greatest(b.updated_at, (select max(a.created_at) from public.audit_logs a where a.business_id = b.id)),
    coalesce((select o.email from public.business_owners o where o.business_id = b.id limit 1), ''),
    coalesce((select oa.full_name from public.owner_accounts oa where oa.business_id = b.id limit 1), b.owner_name, ''),
    coalesce((select oa.mobile from public.owner_accounts oa where oa.business_id = b.id limit 1), ''),
    (select count(*) from public.branches br where br.business_id = b.id and br.deleted_at is null and br.archived_at is null),
    (select count(*) from public.staff_members s where s.business_id = b.id and s.deleted_at is null and s.archived_at is null),
    (select count(*) from public.feedback f where f.business_id = b.id and f.deleted_at is null and f.archived_at is null),
    count(*) over ()
  from base b order by b.created_at desc
  limit greatest(1, least(coalesce(_limit, 50), 200)) offset greatest(0, coalesce(_offset, 0));
end $$;
revoke execute on function public.platform_business_directory(text, text, integer, integer) from public, anon;
grant execute on function public.platform_business_directory(text, text, integer, integer) to authenticated;

create or replace function public.platform_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb := '{}'::jsonb;
begin
  if not (public.has_platform_permission('businesses.view') or public.has_platform_permission('payments.view') or public.has_platform_permission('activity.view')) then
    raise exception 'Not allowed';
  end if;
  if public.has_platform_permission('businesses.view') then
    r := r || jsonb_build_object(
      'businesses', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status <> 'archived'),
      'active', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status = 'active'),
      'suspended', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status = 'suspended'),
      'new_30d', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status <> 'archived' and created_at > now() - interval '30 days'),
      'deleted', (select count(*) from public.businesses where deleted_at is not null));
  end if;
  if public.has_platform_permission('activity.view') then
    r := r || jsonb_build_object('view_as_open', (select count(*) from public.view_as_sessions where ended_at is null and expires_at > now()),
      'events_24h', (select count(*) from public.audit_logs where created_at > now() - interval '24 hours'));
  end if;
  return r;
end $$;
revoke execute on function public.platform_overview() from public, anon;
grant execute on function public.platform_overview() to authenticated;

create or replace function public.admin_global_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; util jsonb; storage_bytes bigint := null;
begin
  if not public.has_platform_permission('businesses.view') then raise exception 'Not allowed'; end if;
  util := jsonb_build_object(
    'review_qr_codes', (select count(distinct business_id) from public.review_qr_codes where deleted_at is null and archived_at is null),
    'smart_codes', (select count(distinct business_id) from public.smart_codes),
    'landing_pages', (select count(distinct business_id) from public.landing_pages where deleted_at is null and archived_at is null),
    'staff_members', (select count(distinct business_id) from public.staff_members where deleted_at is null and archived_at is null),
    'customers', (select count(distinct business_id) from public.customers),
    'review_drafts', (select count(distinct business_id) from public.review_drafts),
    'invoices', (select count(distinct business_id) from public.invoices),
    'appointments', (select count(distinct business_id) from public.appointments),
    'products', (select count(distinct business_id) from public.products),
    'leads', (select count(distinct business_id) from public.leads)
  );
  begin
    select sum(coalesce((metadata->>'size')::bigint, 0)) into storage_bytes from storage.objects;
  exception when others then storage_bytes := null;
  end;
  select jsonb_build_object(
    'people', (select coalesce(jsonb_object_agg(account_type, c), '{}'::jsonb) from (select account_type, count(*) c from public.admin_people() group by 1) x),
    'people_status', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) from (select status, count(*) c from public.admin_people() group by 1) x),
    'people_total', (select count(*) from auth.users),
    'businesses', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status <> 'archived'),
    'businesses_active', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status = 'active'),
    'businesses_suspended', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status = 'suspended'),
    'businesses_inactive', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status not in ('active','suspended','archived')),
    'agencies', (select count(*) from public.business_groups where kind = 'agency' and deleted_at is null and archived_at is null and status <> 'archived'),
    'enterprises', (select count(*) from public.business_groups where kind = 'enterprise' and deleted_at is null and archived_at is null and status <> 'archived'),
    'orgs_suspended', (select count(*) from public.business_groups where kind in ('agency','enterprise') and deleted_at is null and archived_at is null and status = 'suspended'),
    'employees', (select count(*) from public.staff_members where deleted_at is null and archived_at is null),
    'org_members', (select count(*) from public.organization_members where status = 'active'),
    'subs_active', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status <> 'archived' and subscription_status = 'active' and (paid_until is null or paid_until >= current_date)),
    'subs_trial', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status <> 'archived' and subscription_status = 'demo'),
    'subs_expired', (select count(*) from public.businesses where deleted_at is null and archived_at is null and account_status <> 'archived' and (subscription_status in ('expired','inactive') or (subscription_status = 'active' and paid_until < current_date))),
    'revenue_paise', (select coalesce(sum(amount_paise - coalesce(refunded_paise, 0)), 0) from public.subscription_payments where status = 'paid'),
    'revenue_30d_paise', (select coalesce(sum(amount_paise - coalesce(refunded_paise, 0)), 0) from public.subscription_payments where status = 'paid' and paid_at > now() - interval '30 days'),
    'top_revenue', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select business_id, max(business_name) as name, sum(amount_paise - coalesce(refunded_paise, 0)) as paise
        from public.subscription_payments where status = 'paid' group by business_id order by 3 desc limit 5) x),
    'ai_calls_30d', (select count(*) from public.ai_call_logs where created_at > now() - interval '30 days' and not coalesce(is_test, false)),
    'ai_cost_30d', (select coalesce(sum(est_cost), 0) from public.ai_call_logs where created_at > now() - interval '30 days'),
    'utilization', util,
    'storage_bytes', storage_bytes,
    'admin_access_open', (select count(*) from public.admin_access_sessions where ended_at is null and expires_at > now()),
    'recent_registrations', (select coalesce(jsonb_agg(x order by x.at desc), '[]'::jsonb) from (
        (select 'business' as kind, name, created_at as at from public.businesses where deleted_at is null and archived_at is null and account_status <> 'archived' order by created_at desc limit 8)
        union all (select kind, name, created_at from public.business_groups where kind in ('agency','enterprise') and deleted_at is null and archived_at is null and status <> 'archived' order by created_at desc limit 8)
        union all (select 'person', coalesce(email, ''), created_at from auth.users order by created_at desc limit 8)
        order by at desc limit 10) x),
    'recent_admin', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
        select l.action, l.created_at, l.business_id, coalesce(u.email, '') as actor
        from public.audit_logs l left join auth.users u on u.id = l.actor_id
        where l.actor_id in (select user_id from public.user_roles where role = 'admin' union select user_id from public.platform_admins where active)
        order by l.created_at desc limit 10) x)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_global_overview() from public, anon;
grant execute on function public.admin_global_overview() to authenticated;