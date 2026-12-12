create table public.loyalty_platform_settings (
  id boolean primary key default true check (id),
  stamp_cards_enabled boolean not null default true,
  points_enabled boolean not null default true,
  max_programs int not null default 10 check (max_programs between 1 and 100),
  max_stamps_required int not null default 50 check (max_stamps_required between 2 and 50),
  min_cooldown_minutes int not null default 0 check (min_cooldown_minutes between 0 and 10080),
  max_stamps_per_action int not null default 10 check (max_stamps_per_action between 1 and 10),
  max_points_per_txn int not null default 100000 check (max_points_per_txn between 1 and 10000000),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.loyalty_platform_settings (id) values (true);
alter table public.loyalty_platform_settings enable row level security;
grant all on public.loyalty_platform_settings to service_role;

create table public.loyalty_business_overrides (
  business_id text primary key references public.businesses(id) on delete cascade,
  stamp_cards_enabled boolean,
  points_enabled boolean,
  max_programs int check (max_programs between 0 and 100),
  max_stamps_required int check (max_stamps_required between 2 and 50),
  max_stamps_per_action int check (max_stamps_per_action between 1 and 10),
  max_points_per_txn int check (max_points_per_txn between 1 and 10000000),
  reason text not null check (char_length(btrim(reason)) between 5 and 300),
  expires_at timestamptz,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.loyalty_business_overrides enable row level security;
grant all on public.loyalty_business_overrides to service_role;

-- Effective limits: an active override can only make the platform limits stricter.
create or replace function public.loyalty_limits_for(_business_id text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'stamp_cards_enabled', s.stamp_cards_enabled and coalesce(o.stamp_cards_enabled, true),
    'points_enabled', s.points_enabled and coalesce(o.points_enabled, true),
    'max_programs', least(s.max_programs, coalesce(o.max_programs, s.max_programs)),
    'max_stamps_required', least(s.max_stamps_required, coalesce(o.max_stamps_required, s.max_stamps_required)),
    'min_cooldown_minutes', s.min_cooldown_minutes,
    'max_stamps_per_action', least(s.max_stamps_per_action, coalesce(o.max_stamps_per_action, s.max_stamps_per_action)),
    'max_points_per_txn', least(s.max_points_per_txn, coalesce(o.max_points_per_txn, s.max_points_per_txn)),
    'override', o.business_id is not null)
  from public.loyalty_platform_settings s
  left join public.loyalty_business_overrides o on o.business_id = _business_id and (o.expires_at is null or o.expires_at > now())
  where s.id
$$;
revoke all on function public.loyalty_limits_for(text) from public, anon, authenticated;
grant execute on function public.loyalty_limits_for(text) to service_role;

-- What a business team (or platform admin) may read about its own limits.
create or replace function public.my_loyalty_limits(_business_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_any_business_permission(_business_id, array['loyalty.manage','crm.view','crm.manage'], null)
          or public.has_platform_permission('businesses.view') or public.has_platform_permission('growth.manage')) then
    raise exception 'Not allowed';
  end if;
  return public.loyalty_limits_for(_business_id);
end $$;
revoke all on function public.my_loyalty_limits(text) from public, anon;
grant execute on function public.my_loyalty_limits(text) to authenticated, service_role;

-- Enforcement: programmes
create or replace function public.loyalty_programs_limits() returns trigger language plpgsql security definer set search_path = public as $$
declare l jsonb; cnt int;
begin
  l := public.loyalty_limits_for(new.business_id);
  if tg_op = 'INSERT' then
    if not (l->>'stamp_cards_enabled')::boolean then raise exception 'loyalty_stamp_cards_disabled'; end if;
    select count(*) into cnt from public.loyalty_programs where business_id = new.business_id;
    if cnt >= (l->>'max_programs')::int then raise exception 'loyalty_program_limit'; end if;
  end if;
  if tg_op = 'INSERT' or new.stamps_required is distinct from old.stamps_required then
    if new.stamps_required > (l->>'max_stamps_required')::int then raise exception 'loyalty_stamps_required_limit'; end if;
  end if;
  if tg_op = 'INSERT' or new.cooldown_minutes is distinct from old.cooldown_minutes then
    if new.cooldown_minutes < (l->>'min_cooldown_minutes')::int then raise exception 'loyalty_cooldown_limit'; end if;
  end if;
  return new;
end $$;
create trigger loyalty_programs_limits before insert or update on public.loyalty_programs for each row execute function public.loyalty_programs_limits();

-- Enforcement: new cards and stamps (rewards already earned can still be used)
create or replace function public.loyalty_card_events_limits() returns trigger language plpgsql security definer set search_path = public as $$
declare l jsonb;
begin
  if new.kind not in ('enroll', 'stamp') then return new; end if;
  l := public.loyalty_limits_for(new.business_id);
  if not (l->>'stamp_cards_enabled')::boolean then raise exception 'loyalty_stamp_cards_disabled'; end if;
  if new.kind = 'stamp' and new.amount > (l->>'max_stamps_per_action')::int then raise exception 'loyalty_stamp_action_limit'; end if;
  return new;
end $$;
create trigger loyalty_card_events_limits before insert on public.loyalty_card_events for each row execute function public.loyalty_card_events_limits();

-- Enforcement: points. Manual adjustments are refused; automatic earning is capped or skipped so payments never fail.
create or replace function public.loyalty_ledger_limits() returns trigger language plpgsql security definer set search_path = public as $$
declare l jsonb; mx int;
begin
  if new.points < 0 and new.reason in ('redeem', 'expire') then return new; end if;
  l := public.loyalty_limits_for(new.business_id);
  mx := (l->>'max_points_per_txn')::int;
  if new.points > 0 and not (l->>'points_enabled')::boolean then
    if new.reason = 'adjust' then raise exception 'loyalty_points_disabled'; end if;
    return null;
  end if;
  if abs(new.points) > mx then
    if new.reason = 'adjust' then raise exception 'loyalty_points_limit'; end if;
    new.points := sign(new.points)::int * mx;
  end if;
  return new;
end $$;
create trigger loyalty_ledger_limits before insert on public.loyalty_ledger for each row execute function public.loyalty_ledger_limits();

-- Master Admin read / write
create or replace function public.admin_loyalty_limits()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_platform_permission('businesses.view') or public.has_platform_permission('growth.manage')) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from public.loyalty_platform_settings s where s.id),
    'overrides', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('name', b.name, 'bid', b.bid, 'active', o.expires_at is null or o.expires_at > now()) order by o.updated_at desc)
       from public.loyalty_business_overrides o join public.businesses b on b.id = o.business_id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(h order by h.created_at desc) from (
       select a.created_at, a.action, a.business_id, a.details from public.audit_logs a
       where a.action like 'loyalty_limits.%' order by a.created_at desc limit 50) h), '[]'::jsonb),
    'can_manage', public.has_platform_permission('growth.manage'));
end $$;
revoke all on function public.admin_loyalty_limits() from public, anon;
grant execute on function public.admin_loyalty_limits() to authenticated, service_role;

create or replace function public.admin_save_loyalty_settings(_s jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare before jsonb; after jsonb;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' into before from public.loyalty_platform_settings s where s.id;
  update public.loyalty_platform_settings set
    stamp_cards_enabled = coalesce((_s->>'stamp_cards_enabled')::boolean, stamp_cards_enabled),
    points_enabled = coalesce((_s->>'points_enabled')::boolean, points_enabled),
    max_programs = coalesce((_s->>'max_programs')::int, max_programs),
    max_stamps_required = coalesce((_s->>'max_stamps_required')::int, max_stamps_required),
    min_cooldown_minutes = coalesce((_s->>'min_cooldown_minutes')::int, min_cooldown_minutes),
    max_stamps_per_action = coalesce((_s->>'max_stamps_per_action')::int, max_stamps_per_action),
    max_points_per_txn = coalesce((_s->>'max_points_per_txn')::int, max_points_per_txn),
    updated_by = auth.uid(), updated_at = now()
  where id;
  select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' into after from public.loyalty_platform_settings s where s.id;
  insert into public.audit_logs (actor_id, action, details) values (auth.uid(), 'loyalty_limits.platform', jsonb_build_object('before', before, 'after', after));
end $$;
revoke all on function public.admin_save_loyalty_settings(jsonb) from public, anon;
grant execute on function public.admin_save_loyalty_settings(jsonb) to authenticated, service_role;

create or replace function public.admin_save_loyalty_override(_business_id text, _o jsonb, _reason text, _expires_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare before jsonb; after jsonb;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if char_length(btrim(coalesce(_reason, ''))) < 5 then raise exception 'reason_required'; end if;
  if _expires_at is not null and _expires_at <= now() then raise exception 'expiry_in_past'; end if;
  if not exists (select 1 from public.businesses where id = _business_id and deleted_at is null) then raise exception 'business_not_found'; end if;
  select to_jsonb(o) into before from public.loyalty_business_overrides o where business_id = _business_id;
  insert into public.loyalty_business_overrides as o (business_id, stamp_cards_enabled, points_enabled, max_programs, max_stamps_required, max_stamps_per_action, max_points_per_txn, reason, expires_at, updated_by, updated_at)
  values (_business_id, (_o->>'stamp_cards_enabled')::boolean, (_o->>'points_enabled')::boolean, (_o->>'max_programs')::int, (_o->>'max_stamps_required')::int,
          (_o->>'max_stamps_per_action')::int, (_o->>'max_points_per_txn')::int, btrim(_reason), _expires_at, auth.uid(), now())
  on conflict (business_id) do update set stamp_cards_enabled = excluded.stamp_cards_enabled, points_enabled = excluded.points_enabled,
    max_programs = excluded.max_programs, max_stamps_required = excluded.max_stamps_required, max_stamps_per_action = excluded.max_stamps_per_action,
    max_points_per_txn = excluded.max_points_per_txn, reason = excluded.reason, expires_at = excluded.expires_at, updated_by = excluded.updated_by, updated_at = now();
  select to_jsonb(o) into after from public.loyalty_business_overrides o where business_id = _business_id;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, 'loyalty_limits.override', jsonb_build_object('before', before, 'after', after));
end $$;
revoke all on function public.admin_save_loyalty_override(text, jsonb, text, timestamptz) from public, anon;
grant execute on function public.admin_save_loyalty_override(text, jsonb, text, timestamptz) to authenticated, service_role;

create or replace function public.admin_remove_loyalty_override(_business_id text, _reason text)
returns void language plpgsql security definer set search_path = public as $$
declare before jsonb;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if char_length(btrim(coalesce(_reason, ''))) < 5 then raise exception 'reason_required'; end if;
  select to_jsonb(o) into before from public.loyalty_business_overrides o where business_id = _business_id;
  delete from public.loyalty_business_overrides where business_id = _business_id;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, 'loyalty_limits.override_removed', jsonb_build_object('before', before, 'reason', btrim(_reason)));
end $$;
revoke all on function public.admin_remove_loyalty_override(text, text) from public, anon;
grant execute on function public.admin_remove_loyalty_override(text, text) to authenticated, service_role;