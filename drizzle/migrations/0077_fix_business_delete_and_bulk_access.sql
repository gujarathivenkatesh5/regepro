create or replace function public.business_plans_history()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.businesses where id = old.business_id) then
      insert into public.subscription_history (business_id, action, plan_id, details)
      values (old.business_id, 'plan.removed', old.plan_id, '{}'::jsonb);
    end if;
    return old;
  end if;
  insert into public.subscription_history (business_id, action, plan_id, details)
  values (
    new.business_id,
    case when tg_op = 'INSERT' then 'plan.assigned' when old.plan_id <> new.plan_id then 'plan.changed' else 'plan.updated' end,
    new.plan_id,
    jsonb_build_object(
      'expires_at', new.expires_at,
      'billing_interval', new.billing_interval,
      'custom_price', new.custom_price,
      'previous_plan', case when tg_op = 'UPDATE' then old.plan_id end,
      'previous_expires_at', case when tg_op = 'UPDATE' then old.expires_at end
    )
  );
  return new;
end
$function$;

create or replace function public.admin_bulk_access(
  _scope text,
  _scope_id text,
  _business_id text,
  _keys text[],
  _mode text,
  _reason text,
  _expires timestamp with time zone default null::timestamp with time zone
)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  n int := 0;
  k text;
  uids uuid[];
begin
  if not public.has_platform_permission('access.manage') then raise exception 'Not allowed'; end if;
  if _mode not in ('enable','disable','restrict','inherit') then raise exception 'Unknown mode'; end if;
  if _mode <> 'inherit' and length(trim(coalesce(_reason, ''))) < 3 then raise exception 'Add a short reason'; end if;
  if coalesce(cardinality(_keys), 0) = 0 or exists (select 1 from unnest(_keys) as x(x) where x.x not in (select key from public.access_permissions)) then
    raise exception 'Pick permissions from the list';
  end if;

  if _scope in ('all_agencies','all_enterprises') then
    foreach k in array _keys loop
      delete from public.organization_permissions p using public.business_groups g
        where p.group_id = g.id
          and g.kind = case when _scope = 'all_agencies' then 'agency' else 'enterprise' end
          and g.deleted_at is null
          and p.key = k
          and not p.set_by_org;
      if _mode <> 'inherit' then
        insert into public.organization_permissions (group_id, key, mode, set_by_org, reason, expires_at, created_by)
        select g.id, k, _mode, false, left(trim(_reason), 300), _expires, auth.uid()
        from public.business_groups g
        where g.kind = case when _scope = 'all_agencies' then 'agency' else 'enterprise' end
          and g.deleted_at is null;
      end if;
    end loop;
    select count(*) into n
    from public.business_groups
    where kind = case when _scope = 'all_agencies' then 'agency' else 'enterprise' end
      and deleted_at is null;
  elsif _scope = 'all_businesses' then
    if _mode = 'inherit' then
      delete from public.business_overrides where kind = 'feature' and key = any(_keys);
    else
      insert into public.business_overrides (business_id, kind, key, mode, enabled, reason, expires_at, created_by)
      select b.id, 'feature', t.perm_key, _mode, _mode = 'enable', left(trim(_reason), 300), _expires, auth.uid()
      from public.businesses b
      cross join unnest(_keys) as t(perm_key)
      where b.deleted_at is null
      on conflict (business_id, kind, key) do update
        set mode = excluded.mode,
            enabled = excluded.enabled,
            reason = excluded.reason,
            expires_at = excluded.expires_at,
            created_by = excluded.created_by;
    end if;
    select count(*) into n from public.businesses where deleted_at is null;
  elsif _scope in ('branch','department','team') then
    if _business_id is null or not exists (select 1 from public.businesses where id = _business_id) then raise exception 'Choose the business'; end if;
    if _mode not in ('restrict','inherit') then raise exception 'Branches, departments and teams can only be restricted or cleared'; end if;
    select coalesce(array_agg(distinct s.user_id), '{}') into uids
    from public.staff_members s
    where s.business_id = _business_id
      and s.user_id is not null
      and s.deleted_at is null
      and case _scope
        when 'branch' then s.branch_id::text = _scope_id
        when 'department' then s.department_id::text = _scope_id
        else s.team_name = _scope_id
      end;
    if _mode = 'inherit' then
      delete from public.user_permission_overrides where business_id = _business_id and user_id = any(uids) and key = any(_keys);
    else
      insert into public.user_permission_overrides (business_id, user_id, key, mode, reason, expires_at, created_by)
      select _business_id, u.uid, t.perm_key, 'restrict', left(trim(_reason), 300), _expires, auth.uid()
      from unnest(uids) as u(uid)
      cross join unnest(_keys) as t(perm_key)
      on conflict (business_id, user_id, key) do update
        set reason = excluded.reason,
            expires_at = excluded.expires_at,
            created_by = excluded.created_by;
    end if;
    n := cardinality(uids);
  else
    raise exception 'Unknown scope';
  end if;

  insert into public.audit_logs (actor_id, business_id, action, details)
  values (
    auth.uid(),
    _business_id,
    'access.bulk_changed',
    jsonb_build_object(
      'scope', _scope,
      'scope_id', _scope_id,
      'keys', _keys,
      'mode', _mode,
      'reason', coalesce(_reason, ''),
      'targets', n
    )
  );
  return n;
end
$function$;