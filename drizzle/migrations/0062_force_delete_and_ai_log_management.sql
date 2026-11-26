-- 1. Admin permissions for AI logs
create or replace function public.platform_permission_ok(_perm text)
returns boolean language sql immutable set search_path = public as $$
  select _perm in ('businesses.view','businesses.manage','activity.view','payments.view','payments.manage',
    'support.view','security.manage','templates.manage','ai.manage','smart_connect.manage',
    'viewas.start','viewas.assist','admins.manage','access.manage','growth.manage','accounts.manage','accounts.access',
    'ai_logs.view','ai_logs.delete')
$$;

create or replace function public.my_platform_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)
  when public.has_role(auth.uid(), 'admin') then jsonb_build_object('master', true, 'role', 'Main admin', 'role_key', 'master',
    'permissions', to_jsonb(array['businesses.view','businesses.manage','activity.view','payments.view','payments.manage',
      'support.view','security.manage','templates.manage','ai.manage','smart_connect.manage','viewas.start','viewas.assist','admins.manage',
      'access.manage','growth.manage','accounts.manage','accounts.access','ai_logs.view','ai_logs.delete']))
  else coalesce((select jsonb_build_object('master', false, 'role', r.name, 'role_key', r.key, 'permissions', to_jsonb(r.permissions))
    from public.platform_admins a join public.platform_admin_roles r on r.id = a.role_id
    where a.user_id = auth.uid() and a.active and r.active),
    jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)) end
$$;
revoke execute on function public.my_platform_access() from public, anon;
grant execute on function public.my_platform_access() to authenticated;

-- 2. Legal holds
create table public.legal_holds (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('business','agency','enterprise')),
  entity_id text not null,
  reason text not null check (char_length(reason) between 3 and 500),
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  released_at timestamptz,
  released_by uuid
);
create unique index legal_holds_one_active on public.legal_holds (entity_type, entity_id) where active;
grant select, insert, update on public.legal_holds to authenticated;
grant all on public.legal_holds to service_role;
alter table public.legal_holds enable row level security;
create policy "Main admin reads legal holds" on public.legal_holds for select to authenticated using (public.has_role(auth.uid(), 'admin'));
create policy "Main admin adds legal holds" on public.legal_holds for insert to authenticated with check (public.has_role(auth.uid(), 'admin'));
create policy "Main admin releases legal holds" on public.legal_holds for update to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create or replace function public.has_legal_hold(_entity_type text, _entity_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.legal_holds where entity_type = _entity_type and entity_id = _entity_id and active)
$$;
revoke execute on function public.has_legal_hold(text, text) from public, anon;
grant execute on function public.has_legal_hold(text, text) to authenticated;

-- 3. AI usage rollups (kept as billing evidence when log rows are cleared)
create table public.ai_usage_rollups (
  day date not null,
  business_id text not null default '',
  provider text not null default '',
  model text not null default '',
  feature text not null default '',
  calls integer not null default 0,
  ok_calls integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  est_cost numeric not null default 0,
  updated_at timestamptz not null default now(),
  primary key (day, business_id, provider, model, feature)
);
grant all on public.ai_usage_rollups to service_role;
alter table public.ai_usage_rollups enable row level security;

-- 4. Cleanup evidence (separate from the deleted log content)
create table public.ai_log_cleanup_runs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  mode text not null,
  filters jsonb not null default '{}'::jsonb,
  reason text not null default '',
  deleted_count integer not null default 0,
  protected_count integer not null default 0,
  status text not null default 'done' check (status in ('done','failed')),
  error text not null default '',
  created_at timestamptz not null default now()
);
grant select on public.ai_log_cleanup_runs to authenticated;
grant all on public.ai_log_cleanup_runs to service_role;
alter table public.ai_log_cleanup_runs enable row level security;
create policy "AI log admins read cleanup runs" on public.ai_log_cleanup_runs for select to authenticated
  using (public.has_platform_permission('ai_logs.view') or public.has_platform_permission('ai_logs.delete'));

alter table public.ai_platform_settings add column if not exists log_retention_days integer not null default 90 check (log_retention_days between 7 and 3650);

-- Internal: roll up then delete the given rows. Not callable from the app.
create or replace function public.ai_logs_rollup_and_delete(_ids bigint[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if _ids is null or cardinality(_ids) = 0 then return 0; end if;
  insert into public.ai_usage_rollups as r (day, business_id, provider, model, feature, calls, ok_calls, input_tokens, output_tokens, est_cost)
  select (l.created_at at time zone 'UTC')::date, coalesce(l.business_id, ''), coalesce(l.provider, ''), coalesce(l.model, ''), coalesce(l.feature, ''),
         count(*), count(*) filter (where l.ok), coalesce(sum(l.input_tokens), 0), coalesce(sum(l.output_tokens), 0), coalesce(sum(l.est_cost), 0)
  from public.ai_call_logs l where l.id = any(_ids) and not coalesce(l.is_test, false)
  group by 1, 2, 3, 4, 5
  on conflict (day, business_id, provider, model, feature) do update set
    calls = r.calls + excluded.calls, ok_calls = r.ok_calls + excluded.ok_calls,
    input_tokens = r.input_tokens + excluded.input_tokens, output_tokens = r.output_tokens + excluded.output_tokens,
    est_cost = r.est_cost + excluded.est_cost, updated_at = now();
  delete from public.ai_call_logs where id = any(_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.ai_logs_rollup_and_delete(bigint[]) from public, anon, authenticated;

-- 5. Clear eligible AI logs now
create or replace function public.clear_ai_logs(
  _mode text, _from date default null, _to date default null, _provider text default null,
  _business_id text default null, _ids bigint[] default null, _reason text default ''
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ids bigint[]; protected_n integer; deleted_n integer; run_id uuid; retention integer;
  month_start timestamptz := date_trunc('month', now());
begin
  if not public.has_platform_permission('ai_logs.delete') then raise exception 'You need the "Delete eligible AI logs" permission.'; end if;
  if _mode not in ('selected','range','failed','test','expired') then raise exception 'Unknown cleanup type'; end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then raise exception 'Give a short reason for the cleanup.'; end if;
  if _mode = 'selected' and (_ids is null or cardinality(_ids) = 0) then raise exception 'Select at least one log row.'; end if;
  if _mode in ('range','failed','test') and (_from is null or _to is null or _to < _from) then raise exception 'Choose a valid date range.'; end if;
  if _mode = 'selected' and cardinality(_ids) > 5000 then raise exception 'Select 5000 rows or fewer at a time.'; end if;
  select coalesce(log_retention_days, 90) into retention from public.ai_platform_settings where id = 1;
  retention := coalesce(retention, 90);

  with candidates as (
    select l.id, l.ok, coalesce(l.is_test, false) as is_test, l.created_at from public.ai_call_logs l
    where (_mode <> 'selected' or l.id = any(_ids))
      and (_mode not in ('range','failed','test') or (l.created_at >= _from::timestamptz and l.created_at < (_to + 1)::timestamptz))
      and (_mode <> 'failed' or not l.ok)
      and (_mode <> 'test' or coalesce(l.is_test, false))
      and (_mode <> 'expired' or l.created_at < now() - make_interval(days => retention))
      and (_provider is null or _provider = '' or l.provider = _provider)
      and (_business_id is null or _business_id = '' or l.business_id = _business_id)
  )
  select array_agg(id) filter (where not (ok and not is_test and created_at >= month_start)),
         count(*) filter (where ok and not is_test and created_at >= month_start)
    into ids, protected_n from candidates;

  deleted_n := public.ai_logs_rollup_and_delete(coalesce(ids, '{}'));
  insert into public.ai_log_cleanup_runs (actor_id, mode, filters, reason, deleted_count, protected_count)
  values (auth.uid(), _mode, jsonb_strip_nulls(jsonb_build_object('from', _from, 'to', _to, 'provider', nullif(_provider, ''), 'business_id', nullif(_business_id, ''), 'selected', case when _ids is null then null else cardinality(_ids) end)),
          trim(_reason), deleted_n, coalesce(protected_n, 0))
  returning id into run_id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), nullif(_business_id, ''), 'ai_logs.cleared', jsonb_build_object('run_id', run_id, 'mode', _mode, 'deleted', deleted_n, 'protected', coalesce(protected_n, 0)));
  return jsonb_build_object('run_id', run_id, 'deleted', deleted_n, 'protected', coalesce(protected_n, 0));
end $$;
revoke execute on function public.clear_ai_logs(text, date, date, text, text, bigint[], text) from public, anon;
grant execute on function public.clear_ai_logs(text, date, date, text, text, bigint[], text) to authenticated;

-- Nightly retention purge (never touches the current month's successful requests)
create or replace function public.purge_expired_ai_logs()
returns integer language plpgsql security definer set search_path = public as $$
declare ids bigint[]; retention integer; n integer;
begin
  select coalesce(log_retention_days, 90) into retention from public.ai_platform_settings where id = 1;
  retention := greatest(coalesce(retention, 90), 7);
  select array_agg(id) into ids from (select id from public.ai_call_logs
    where created_at < now() - make_interval(days => retention) and created_at < date_trunc('month', now()) limit 20000) s;
  n := public.ai_logs_rollup_and_delete(coalesce(ids, '{}'));
  if n > 0 then
    insert into public.ai_log_cleanup_runs (actor_id, mode, filters, reason, deleted_count) values (null, 'retention', jsonb_build_object('days', retention), 'Automatic retention', n);
  end if;
  return n;
end $$;
revoke execute on function public.purge_expired_ai_logs() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('purge-expired-ai-logs', '30 2 * * *', 'select public.purge_expired_ai_logs()');

-- 6. Force delete permanently now (bypasses the 30-day recovery window, never a legal hold)
create or replace function public.force_purge_business(_business_id text, _typed_id text, _reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.businesses; codes int := 0; chips int := 0; ai_ids bigint[]; ai_n int := 0; keys_n int := 0; creds_n int := 0; ref text; was_scheduled boolean;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can force delete'; end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then raise exception 'Give a reason for the permanent deletion.'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if trim(coalesce(_typed_id, '')) <> b.id then raise exception 'Type the business ID exactly to confirm'; end if;
  if public.has_legal_hold('business', b.id) then raise exception 'This business is on a legal hold. Release the hold before deleting.'; end if;
  was_scheduled := b.deleted_at is not null;

  perform set_config('app.smart_lifecycle', 'on', true);
  update public.smart_codes set status = 'disabled', retired_at = coalesce(retired_at, now()),
      status_before_remove = coalesce(status_before_remove, status),
      remove_reason = case when remove_reason = '' then 'Business ' || b.id || ' removed' else remove_reason end
    where business_id = _business_id and retired_at is null;
  get diagnostics codes = row_count;
  perform set_config('app.smart_lifecycle', 'off', true);
  select count(*) into chips from public.nfc_chips where business_id = _business_id;

  select count(*) into keys_n from public.ai_provider_keys where business_id = _business_id;
  select count(*) into creds_n from public.integration_credentials where business_id = _business_id;
  delete from public.ai_key_import_jobs where business_id = _business_id;
  delete from public.ai_idempotency where business_id = _business_id;
  delete from public.studio_ai_requests where business_id = _business_id;
  select array_agg(id) into ai_ids from public.ai_call_logs where business_id = _business_id;
  ai_n := public.ai_logs_rollup_and_delete(coalesce(ai_ids, '{}'));

  insert into public.retired_business_ids (id) values (b.id) on conflict do nothing;
  insert into public.deletion_audit_logs (entity_type, entity_id, entity_public_id, entity_name, action, reason, previous_status, actor_id, impact_summary)
  values ('business', b.id, b.bid, b.name, 'force_delete', trim(_reason), case when was_scheduled then 'scheduled' else 'active' end, auth.uid(),
          jsonb_build_object('qr_codes_retired', codes, 'nfc_chips_detached', chips, 'ai_logs_cleared', ai_n, 'ai_keys_revoked', keys_n, 'integration_credentials_revoked', creds_n,
                             'bypassed_recovery_window', was_scheduled and b.deleted_at > now() - interval '30 days', 'kept', jsonb_build_array('plan payments','finance ledger','refunds','audit logs','AI usage totals')))
  returning reference_id into ref;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), b.id, 'business.force_purged', jsonb_build_object('name', b.name, 'bid', b.bid, 'reference', ref, 'deleted_at', b.deleted_at, 'qr_codes_retired', codes, 'nfc_chips_detached', chips, 'ai_logs_cleared', ai_n));
  delete from public.businesses where id = b.id;
  if exists (select 1 from public.businesses where id = _business_id) then raise exception 'Deletion could not be verified'; end if;
  return jsonb_build_object('reference', ref, 'qr_retired', codes, 'chips_detached', chips, 'ai_logs_cleared', ai_n, 'ai_keys_revoked', keys_n, 'credentials_revoked', creds_n, 'bypassed_window', was_scheduled and b.deleted_at > now() - interval '30 days');
end $$;
revoke execute on function public.force_purge_business(text, text, text) from public, anon;
grant execute on function public.force_purge_business(text, text, text) to authenticated;