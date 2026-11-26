create table public.id_settings (
  id boolean primary key default true check (id),
  default_length int not null default 10 check (default_length in (8, 10)),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.id_settings (id) values (true);
grant select on public.id_settings to authenticated;
grant update (default_length, updated_by, updated_at) on public.id_settings to authenticated;
grant all on public.id_settings to service_role;
alter table public.id_settings enable row level security;
create policy "id settings read" on public.id_settings for select to authenticated using (true);
create policy "id settings admin update" on public.id_settings for update to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create or replace function public.entity_prefix(_type text)
returns text language sql immutable set search_path = public as $$
  select case _type
    when 'business' then 'BUS' when 'agency' then 'AGY' when 'enterprise' then 'ENT' when 'group' then 'GRP'
    when 'user' then 'USR' when 'staff' then 'STF' when 'branch' then 'BRN' when 'location' then 'LOC'
    when 'customer' then 'CUS' when 'review' then 'REV' when 'review_request' then 'RRQ' when 'campaign' then 'CAM'
    when 'qr_code' then 'QRC' when 'subscription' then 'SUB' when 'invoice' then 'INV' when 'payment' then 'PAY'
    when 'refund' then 'RFD' when 'api_config' then 'API' when 'api_key' then 'KEY' when 'webhook' then 'WHK'
    when 'report' then 'RPT' when 'ticket' then 'TKT' when 'notification' then 'NTF' when 'media' then 'MED'
    else null end
$$;

create or replace function public.new_public_id(_prefix text, _len int default null)
returns text language plpgsql volatile set search_path = public as $$
declare alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; n int; raw bytea; c text; i int;
begin
  if _prefix !~ '^[A-Z]{3}$' then raise exception 'Invalid ID prefix'; end if;
  n := coalesce(_len, (select default_length from public.id_settings where id), 10);
  if n not in (8, 10) then raise exception 'ID length must be 8 or 10'; end if;
  raw := extensions.gen_random_bytes(n - 3);
  c := _prefix;
  for i in 0..(n - 4) loop c := c || substr(alphabet, 1 + (get_byte(raw, i) % 32), 1); end loop;
  return c;
end $$;

create table public.entity_ids (
  public_id text primary key check (public_id ~ '^[A-Z]{3}[A-HJ-NP-Z2-9]{5}([A-HJ-NP-Z2-9]{2})?$'),
  entity_type text not null check (public.entity_prefix(entity_type) is not null),
  entity_key text not null,
  business_id text,
  group_id uuid,
  user_ref uuid,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  unique (entity_type, entity_key),
  check (left(public_id, 3) = public.entity_prefix(entity_type))
);
create index entity_ids_business_idx on public.entity_ids (business_id);
create index entity_ids_group_idx on public.entity_ids (group_id);
grant select on public.entity_ids to authenticated;
grant all on public.entity_ids to service_role;
alter table public.entity_ids enable row level security;
create policy "entity ids visible to managers" on public.entity_ids for select to authenticated using (
  (business_id is not null and public.can_manage_business(business_id))
  or (group_id is not null and public.org_role(group_id) is not null)
  or user_ref = auth.uid()
  or public.has_platform_permission('businesses.view')
);

create table public.entity_id_aliases (
  alias text primary key check (alias ~ '^[A-Z0-9]{4,20}$'),
  public_id text not null references public.entity_ids(public_id) on delete cascade,
  source text not null default 'legacy',
  created_at timestamptz not null default now()
);
grant select on public.entity_id_aliases to authenticated;
grant all on public.entity_id_aliases to service_role;
alter table public.entity_id_aliases enable row level security;
create policy "aliases follow entity visibility" on public.entity_id_aliases for select to authenticated
  using (exists (select 1 from public.entity_ids e where e.public_id = entity_id_aliases.public_id));

create or replace function public.normalise_public_id(_q text)
returns text language sql immutable set search_path = public as $$
  select upper(regexp_replace(coalesce(_q, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

create or replace function public.assign_entity_id(_type text, _key text, _business text, _group uuid, _user uuid)
returns text language plpgsql security definer set search_path = public as $$
declare pid text; tries int := 0;
begin
  if _key is null then return null; end if;
  select public_id into pid from public.entity_ids where entity_type = _type and entity_key = _key;
  if pid is not null then return pid; end if;
  loop
    tries := tries + 1;
    if tries > 50 then raise exception 'Could not allocate a unique ID'; end if;
    pid := public.new_public_id(public.entity_prefix(_type));
    insert into public.entity_ids (public_id, entity_type, entity_key, business_id, group_id, user_ref)
      values (pid, _type, _key, _business, _group, _user)
      on conflict do nothing;
    if found then return pid; end if;
    select public_id into pid from public.entity_ids where entity_type = _type and entity_key = _key;
    if pid is not null then return pid; end if;
  end loop;
end $$;
revoke execute on function public.assign_entity_id(text, text, text, uuid, uuid) from public, anon, authenticated;

create or replace function public.register_entity_id()
returns trigger language plpgsql security definer set search_path = public as $$
declare t text := tg_argv[0]; col text := coalesce(tg_argv[1], 'id'); r jsonb; k text; b text; g uuid; u uuid;
begin
  if tg_op = 'DELETE' then
    if t = 'user' then return old; end if;
    r := to_jsonb(old); k := r->>col;
    if t = 'org' then
      update public.entity_ids set retired_at = now() where entity_type in ('agency','enterprise','group') and entity_key = k;
    else
      update public.entity_ids set retired_at = now() where entity_type = t and entity_key = k;
    end if;
    return old;
  end if;
  r := to_jsonb(new); k := r->>col;
  if t = 'org' then
    t := case r->>'kind' when 'agency' then 'agency' when 'enterprise' then 'enterprise' else 'group' end;
    g := (r->>'id')::uuid;
  elsif t = 'business' then b := k;
  else b := r->>'business_id';
  end if;
  if t in ('user','staff') and r ? 'user_id' and (r->>'user_id') is not null then u := (r->>'user_id')::uuid; end if;
  if t = 'user' then
    perform public.assign_entity_id('user', r->>'user_id', null, null, (r->>'user_id')::uuid);
  else
    perform public.assign_entity_id(t, k, b, g, u);
  end if;
  return new;
end $$;
revoke execute on function public.register_entity_id() from public, anon, authenticated;

create or replace function public.entity_ids_immutable()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.public_id <> old.public_id or new.entity_type <> old.entity_type or new.entity_key <> old.entity_key then
    raise exception 'Public IDs are permanent and cannot be changed';
  end if;
  return new;
end $$;
create trigger entity_ids_immutable before update on public.entity_ids for each row execute function public.entity_ids_immutable();
create or replace function public.entity_ids_no_delete()
returns trigger language plpgsql set search_path = public as $$
begin raise exception 'Public IDs are never deleted or reused; they are retired instead'; end $$;
create trigger entity_ids_no_delete before delete on public.entity_ids for each row execute function public.entity_ids_no_delete();

do $$
declare spec text[]; specs text[][] := array[
  array['businesses','business','id'], array['business_groups','org','id'], array['branches','branch','id'],
  array['customers','customer','id'], array['feedback','review','id'], array['review_invitations','review_request','id'],
  array['marketing_campaigns','campaign','id'], array['review_qr_codes','qr_code','id'], array['subscription_history','subscription','id'],
  array['invoices','invoice','id'], array['subscription_payments','payment','id'], array['payment_refunds','refund','id'],
  array['business_api_keys','api_key','id'], array['webhook_endpoints','webhook','id'], array['saved_reports','report','id'],
  array['support_tickets','ticket','id'], array['notifications','notification','id'], array['media_assets','media','id'],
  array['staff_members','staff','id'], array['owner_accounts','user','user_id']];
begin
  foreach spec slice 1 in array specs loop
    execute format('create trigger %I after insert on public.%I for each row execute function public.register_entity_id(%L, %L)',
      spec[1] || '_entity_id', spec[1], spec[2], spec[3]);
    execute format('create trigger %I after delete on public.%I for each row execute function public.register_entity_id(%L, %L)',
      spec[1] || '_entity_id_retire', spec[1], spec[2], spec[3]);
  end loop;
end $$;

select public.assign_entity_id('business', id, id, null, null) from public.businesses;
select public.assign_entity_id(case kind when 'agency' then 'agency' when 'enterprise' then 'enterprise' else 'group' end, id::text, null, id, null) from public.business_groups;
select public.assign_entity_id('branch', id::text, business_id, null, null) from public.branches;
select public.assign_entity_id('customer', id::text, business_id, null, null) from public.customers;
select public.assign_entity_id('review', id::text, business_id, null, null) from public.feedback;
select public.assign_entity_id('review_request', id::text, business_id, null, null) from public.review_invitations;
select public.assign_entity_id('campaign', id::text, business_id, null, null) from public.marketing_campaigns;
select public.assign_entity_id('qr_code', id::text, business_id, null, null) from public.review_qr_codes;
select public.assign_entity_id('subscription', id::text, business_id, null, null) from public.subscription_history;
select public.assign_entity_id('invoice', id::text, business_id, null, null) from public.invoices;
select public.assign_entity_id('payment', id::text, business_id, null, null) from public.subscription_payments;
select public.assign_entity_id('refund', id::text, business_id, null, null) from public.payment_refunds;
select public.assign_entity_id('api_key', id::text, business_id, null, null) from public.business_api_keys;
select public.assign_entity_id('webhook', id::text, business_id, null, null) from public.webhook_endpoints;
select public.assign_entity_id('report', id::text, business_id, null, null) from public.saved_reports;
select public.assign_entity_id('ticket', id::text, business_id, null, null) from public.support_tickets;
select public.assign_entity_id('notification', id::text, business_id, null, user_id) from public.notifications;
select public.assign_entity_id('media', id::text, business_id, null, null) from public.media_assets;
select public.assign_entity_id('staff', id::text, business_id, null, user_id) from public.staff_members;
select public.assign_entity_id('user', id::text, null, null, id) from auth.users;

insert into public.entity_id_aliases (alias, public_id, source)
  select public.normalise_public_id(b.bid), e.public_id, 'legacy_bid' from public.businesses b
  join public.entity_ids e on e.entity_type = 'business' and e.entity_key = b.id
  where b.bid is not null and b.bid <> '' on conflict do nothing;
insert into public.entity_id_aliases (alias, public_id, source)
  select public.normalise_public_id(b.id), e.public_id, 'legacy_number' from public.businesses b
  join public.entity_ids e on e.entity_type = 'business' and e.entity_key = b.id
  where public.normalise_public_id(b.id) ~ '^[A-Z0-9]{4,20}$' on conflict do nothing;
insert into public.entity_id_aliases (alias, public_id, source)
  select public.normalise_public_id(g.public_id), e.public_id, 'legacy_org' from public.business_groups g
  join public.entity_ids e on e.entity_type in ('agency','enterprise','group') and e.entity_key = g.id::text
  where g.public_id is not null on conflict do nothing;

create or replace function public.add_legacy_aliases()
returns trigger language plpgsql security definer set search_path = public as $$
declare pid text;
begin
  if tg_table_name = 'businesses' then
    select public_id into pid from public.entity_ids where entity_type = 'business' and entity_key = new.id;
    if pid is null then return new; end if;
    if new.bid is not null and new.bid <> '' then insert into public.entity_id_aliases (alias, public_id, source) values (public.normalise_public_id(new.bid), pid, 'legacy_bid') on conflict do nothing; end if;
    if public.normalise_public_id(new.id) ~ '^[A-Z0-9]{4,20}$' then insert into public.entity_id_aliases (alias, public_id, source) values (public.normalise_public_id(new.id), pid, 'legacy_number') on conflict do nothing; end if;
  else
    select public_id into pid from public.entity_ids where entity_type in ('agency','enterprise','group') and entity_key = new.id::text;
    if pid is not null and new.public_id is not null then insert into public.entity_id_aliases (alias, public_id, source) values (public.normalise_public_id(new.public_id), pid, 'legacy_org') on conflict do nothing; end if;
  end if;
  return new;
end $$;
revoke execute on function public.add_legacy_aliases() from public, anon, authenticated;
create trigger businesses_legacy_alias after insert on public.businesses for each row execute function public.add_legacy_aliases();
create trigger business_groups_legacy_alias after insert on public.business_groups for each row execute function public.add_legacy_aliases();

create or replace function public.can_see_entity(_e public.entity_ids)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    (_e.business_id is not null and public.can_manage_business(_e.business_id))
    or (_e.group_id is not null and public.org_role(_e.group_id) is not null)
    or _e.user_ref = auth.uid()
    or public.has_platform_permission('businesses.view'))
$$;
revoke execute on function public.can_see_entity(public.entity_ids) from public, anon;
grant execute on function public.can_see_entity(public.entity_ids) to authenticated;

create table public.integration_credentials (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('platform','agency','business')),
  business_id text references public.businesses(id) on delete cascade,
  group_id uuid references public.business_groups(id) on delete cascade,
  provider text not null check (provider ~ '^[a-z0-9_-]{2,40}$'),
  label text not null default '' check (char_length(label) <= 120),
  environment text not null default 'production' check (environment in ('production','sandbox')),
  client_id text not null default '' check (char_length(client_id) <= 300),
  project_id text not null default '' check (char_length(project_id) <= 200),
  account_id text not null default '' check (char_length(account_id) <= 200),
  redirect_uri text not null default '' check (redirect_uri = '' or redirect_uri ~ '^https://'),
  endpoint text not null default '' check (endpoint = '' or endpoint ~ '^https://'),
  webhook_url text not null default '' check (webhook_url = '' or webhook_url ~ '^https://'),
  scopes text[] not null default '{}',
  secrets_ciphertext text,
  secrets_iv text,
  secret_hints jsonb not null default '{}'::jsonb,
  token_expires_at timestamptz,
  status text not null default 'untested' check (status in ('untested','ok','failed','revoked')),
  last_test_at timestamptz,
  last_success_at timestamptz,
  last_error text not null default '' check (char_length(last_error) <= 500),
  usage_count int not null default 0,
  quota_limit int check (quota_limit is null or quota_limit > 0),
  created_by uuid,
  rotated_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((scope = 'platform' and business_id is null and group_id is null)
      or (scope = 'agency' and group_id is not null and business_id is null)
      or (scope = 'business' and business_id is not null and group_id is null))
);
create index on public.integration_credentials (business_id);
create index on public.integration_credentials (group_id);
grant select (id, scope, business_id, group_id, provider, label, environment, client_id, project_id, account_id, redirect_uri,
  endpoint, webhook_url, scopes, secret_hints, token_expires_at, status, last_test_at, last_success_at, last_error, usage_count,
  quota_limit, created_by, rotated_at, revoked_at, created_at, updated_at) on public.integration_credentials to authenticated;
grant all on public.integration_credentials to service_role;
alter table public.integration_credentials enable row level security;

create or replace function public.can_manage_credential_scope(_scope text, _business text, _group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and case _scope
    when 'platform' then public.has_role(auth.uid(), 'admin') or public.has_platform_permission('security.manage')
    when 'agency' then coalesce(public.org_role(_group), '') in ('owner','admin') or public.has_role(auth.uid(), 'admin')
    when 'business' then (public.can_manage_business(_business) and public.has_feature(_business, 'api_credentials_manage')) or public.has_role(auth.uid(), 'admin')
    else false end
$$;
revoke execute on function public.can_manage_credential_scope(text, text, uuid) from public, anon;
grant execute on function public.can_manage_credential_scope(text, text, uuid) to authenticated;

create or replace function public.can_reveal_credential_scope(_scope text, _business text, _group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_credential_scope(_scope, _business, _group) and case _scope
    when 'business' then public.has_feature(_business, 'api_credentials_reveal') or public.has_role(auth.uid(), 'admin')
    else true end
$$;
revoke execute on function public.can_reveal_credential_scope(text, text, uuid) from public, anon;
grant execute on function public.can_reveal_credential_scope(text, text, uuid) to authenticated;

create policy "credentials visible to scope managers" on public.integration_credentials for select to authenticated
  using (public.can_manage_credential_scope(scope, business_id, group_id));

create table public.integration_credential_events (
  id bigint generated always as identity primary key,
  credential_id uuid not null references public.integration_credentials(id) on delete cascade,
  actor_id uuid,
  action text not null check (action in ('created','updated','revealed','rotated','revoked','tested','used')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.integration_credential_events (credential_id, created_at desc);
grant select on public.integration_credential_events to authenticated;
grant all on public.integration_credential_events to service_role;
alter table public.integration_credential_events enable row level security;
create policy "credential events follow credential" on public.integration_credential_events for select to authenticated
  using (exists (select 1 from public.integration_credentials c where c.id = credential_id));

create trigger integration_credentials_entity_id after insert on public.integration_credentials for each row execute function public.register_entity_id('api_config', 'id');
create trigger integration_credentials_entity_id_retire after delete on public.integration_credentials for each row execute function public.register_entity_id('api_config', 'id');

create or replace function public.credential_entity_scope()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.entity_ids set group_id = new.group_id where entity_type = 'api_config' and entity_key = new.id::text and new.group_id is not null;
  return new;
end $$;
revoke execute on function public.credential_entity_scope() from public, anon, authenticated;
create trigger integration_credentials_entity_scope after insert on public.integration_credentials for each row execute function public.credential_entity_scope();

create table public.place_id_records (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  place_id text not null check (place_id ~ '^[A-Za-z0-9_-]+$' and char_length(place_id) between 10 and 400),
  label text not null default '' check (char_length(label) <= 160),
  address text not null default '' check (char_length(address) <= 400),
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  maps_url text not null default '' check (maps_url = '' or maps_url ~ '^https://'),
  verification_status text not null default 'unverified' check (verification_status in ('unverified','verified','failed')),
  last_verified_at timestamptz,
  verification_note text not null default '' check (char_length(verification_note) <= 300),
  credential_id uuid references public.integration_credentials(id) on delete set null,
  is_primary boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index place_id_records_unique on public.place_id_records (business_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), place_id);
create index on public.place_id_records (place_id);
grant select, delete on public.place_id_records to authenticated;
grant insert (business_id, branch_id, place_id, label, address, latitude, longitude, maps_url, is_primary) on public.place_id_records to authenticated;
grant update (branch_id, label, address, latitude, longitude, maps_url, is_primary, updated_at) on public.place_id_records to authenticated;
grant all on public.place_id_records to service_role;
alter table public.place_id_records enable row level security;
create policy "place ids view" on public.place_id_records for select to authenticated using (
  (public.can_manage_business(business_id) and public.has_feature(business_id, 'place_ids_view'))
  or public.has_platform_permission('businesses.view'));
create policy "place ids add" on public.place_id_records for insert to authenticated with check (
  public.can_manage_business(business_id) and public.has_feature(business_id, 'place_ids_edit')
  and (branch_id is null or exists (select 1 from public.branches br where br.id = branch_id and br.business_id = place_id_records.business_id)));
create policy "place ids edit" on public.place_id_records for update to authenticated
  using (public.can_manage_business(business_id) and public.has_feature(business_id, 'place_ids_edit'))
  with check (public.can_manage_business(business_id) and public.has_feature(business_id, 'place_ids_edit')
  and (branch_id is null or exists (select 1 from public.branches br where br.id = branch_id and br.business_id = place_id_records.business_id)));
create policy "place ids delete" on public.place_id_records for delete to authenticated
  using (public.can_manage_business(business_id) and public.has_feature(business_id, 'place_ids_edit'));

create table public.place_id_history (
  id bigint generated always as identity primary key,
  record_id uuid not null,
  business_id text not null references public.businesses(id) on delete cascade,
  action text not null,
  before jsonb,
  after jsonb,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index on public.place_id_history (business_id, created_at desc);
grant select on public.place_id_history to authenticated;
grant all on public.place_id_history to service_role;
alter table public.place_id_history enable row level security;
create policy "place history view" on public.place_id_history for select to authenticated using (
  (public.can_manage_business(business_id) and public.has_feature(business_id, 'place_ids_view'))
  or public.has_platform_permission('businesses.view'));

create or replace function public.place_id_record_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' and session_user <> 'service_role' then
    new.verification_status := 'unverified'; new.last_verified_at := null; new.verification_note := '';
  end if;
  return new;
end $$;
revoke execute on function public.place_id_record_guard() from public, anon, authenticated;
create trigger place_id_record_guard before insert or update on public.place_id_records for each row execute function public.place_id_record_guard();

create or replace function public.place_id_record_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.place_id_records;
begin
  if tg_op = 'DELETE' then
    insert into public.place_id_history (record_id, business_id, action, before, actor_id) values (old.id, old.business_id, 'deleted', to_jsonb(old), auth.uid());
    return old;
  end if;
  r := new;
  insert into public.place_id_history (record_id, business_id, action, before, after, actor_id)
    values (r.id, r.business_id, lower(tg_op), case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(r), auth.uid());
  if r.is_primary and (tg_op = 'INSERT' or not old.is_primary) then
    update public.place_id_records set is_primary = false
      where business_id = r.business_id and id <> r.id and is_primary
        and coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(r.branch_id, '00000000-0000-0000-0000-000000000000'::uuid);
    if r.branch_id is null then update public.businesses set google_place_id = r.place_id where id = r.business_id and google_place_id is distinct from r.place_id; end if;
  end if;
  return r;
end $$;
revoke execute on function public.place_id_record_after() from public, anon, authenticated;
create trigger place_id_record_after after insert or update or delete on public.place_id_records for each row execute function public.place_id_record_after();
create trigger place_id_records_entity_id after insert on public.place_id_records for each row execute function public.register_entity_id('location', 'id');
create trigger place_id_records_entity_id_retire after delete on public.place_id_records for each row execute function public.register_entity_id('location', 'id');

insert into public.place_id_records (business_id, place_id, label, is_primary)
  select id, trim(google_place_id), name, true from public.businesses
  where trim(coalesce(google_place_id, '')) ~ '^[A-Za-z0-9_-]+$' and char_length(trim(google_place_id)) between 10 and 400
  on conflict do nothing;

create or replace function public.entity_label(_type text, _key text)
returns text language plpgsql stable security definer set search_path = public as $$
declare l text;
begin
  case _type
    when 'business' then select name into l from public.businesses where id = _key;
    when 'agency', 'enterprise', 'group' then select name into l from public.business_groups where id::text = _key;
    when 'branch' then select name into l from public.branches where id::text = _key;
    when 'customer' then select name into l from public.customers where id::text = _key;
    when 'campaign' then select name into l from public.marketing_campaigns where id::text = _key;
    when 'qr_code' then select label into l from public.review_qr_codes where id::text = _key;
    when 'api_key' then select label into l from public.business_api_keys where id::text = _key;
    when 'report' then select name into l from public.saved_reports where id::text = _key;
    when 'ticket' then select subject into l from public.support_tickets where id::text = _key;
    when 'notification' then select title into l from public.notifications where id::text = _key;
    when 'media' then select name into l from public.media_assets where id::text = _key;
    when 'staff' then select full_name into l from public.staff_members where id::text = _key;
    when 'location' then select coalesce(nullif(label, ''), place_id) into l from public.place_id_records where id::text = _key;
    when 'api_config' then select coalesce(nullif(label, ''), provider) into l from public.integration_credentials where id::text = _key;
    else l := null;
  end case;
  return l;
exception when undefined_column or undefined_table then return null;
end $$;
revoke execute on function public.entity_label(text, text) from public, anon, authenticated;

create or replace function public.resolve_entity_id(_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare n text := public.normalise_public_id(_q); e public.entity_ids; legacy boolean := false;
begin
  if auth.uid() is null or n = '' or length(n) > 20 then return null; end if;
  select * into e from public.entity_ids where public_id = n;
  if not found then
    select i.* into e from public.entity_id_aliases a join public.entity_ids i on i.public_id = a.public_id where a.alias = n;
    if not found then return null; end if;
    legacy := true;
  end if;
  if not public.can_see_entity(e) then return null; end if;
  return jsonb_build_object('public_id', e.public_id, 'entity_type', e.entity_type, 'entity_key', e.entity_key,
    'business_id', e.business_id, 'group_id', e.group_id, 'legacy', legacy, 'retired', e.retired_at is not null,
    'label', public.entity_label(e.entity_type, e.entity_key), 'created_at', e.created_at);
end $$;
revoke execute on function public.resolve_entity_id(text) from public, anon;
grant execute on function public.resolve_entity_id(text) to authenticated;

create or replace function public.place_id_usage(_business_id text, _place_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_manage_business(_business_id) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'same_business', (select count(*) from public.place_id_records where business_id = _business_id and place_id = _place_id),
    'other_businesses', (select count(distinct business_id) from public.place_id_records where business_id <> _business_id and place_id = _place_id));
end $$;
revoke execute on function public.place_id_usage(text, text) from public, anon;
grant execute on function public.place_id_usage(text, text) to authenticated;

create or replace function public.search_records(_q text, _limit int default 20)
returns table (entity_type text, public_id text, label text, sublabel text, business_id text)
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(_q, '')); pat text; admin_view boolean; lim int := least(greatest(coalesce(_limit, 20), 1), 50);
begin
  if auth.uid() is null or char_length(q) < 2 then return; end if;
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  admin_view := public.has_platform_permission('businesses.view');
  return query
  select * from (
    select 'business'::text, e.public_id, b.name, concat_ws(' · ', nullif(b.location, ''), nullif(b.phone, ''), nullif(b.website, '')), b.id
      from public.businesses b join public.entity_ids e on e.entity_type = 'business' and e.entity_key = b.id
      where (b.name ilike pat or b.phone ilike pat or b.website ilike pat or b.bid ilike pat or b.id = q
             or exists (select 1 from public.business_owners o where o.business_id = b.id and o.email ilike pat))
        and (admin_view or public.can_manage_business(b.id))
    union all
    select e.entity_type, e.public_id, g.name, initcap(g.kind) || ' · ' || g.public_id, null::text
      from public.business_groups g join public.entity_ids e on e.entity_key = g.id::text and e.entity_type in ('agency','enterprise','group')
      where (g.name ilike pat or g.public_id ilike pat) and (admin_view or public.org_role(g.id) is not null)
    union all
    select 'branch'::text, e.public_id, br.name, coalesce(nullif(br.phone, ''), 'Branch'), br.business_id
      from public.branches br join public.entity_ids e on e.entity_type = 'branch' and e.entity_key = br.id::text
      where br.name ilike pat and (admin_view or public.can_manage_business(br.business_id))
    union all
    select 'customer'::text, e.public_id, c.name, concat_ws(' · ', nullif(c.phone, ''), nullif(c.email, '')), c.business_id
      from public.customers c join public.entity_ids e on e.entity_type = 'customer' and e.entity_key = c.id::text
      where (c.name ilike pat or c.phone ilike pat or c.email ilike pat or c.code ilike pat) and public.can_manage_business(c.business_id)
    union all
    select 'location'::text, e.public_id, coalesce(nullif(p.label, ''), 'Place ID'), p.place_id, p.business_id
      from public.place_id_records p join public.entity_ids e on e.entity_type = 'location' and e.entity_key = p.id::text
      where (p.place_id ilike pat or p.label ilike pat or p.address ilike pat)
        and (admin_view or (public.can_manage_business(p.business_id) and public.has_feature(p.business_id, 'place_ids_view')))
  ) s limit lim;
end $$;
revoke execute on function public.search_records(text, int) from public, anon;
grant execute on function public.search_records(text, int) to authenticated;

create table public.developer_shortcuts (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9-]{2,60}$'),
  category text not null check (char_length(category) between 2 and 60),
  label text not null check (char_length(label) between 2 and 120),
  description text not null default '' check (char_length(description) <= 300),
  url text not null check (url ~ '^https://[A-Za-z0-9.-]+(/.*)?$' and char_length(url) <= 500),
  position int not null default 0,
  active boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
grant select on public.developer_shortcuts to authenticated;
grant insert, update, delete on public.developer_shortcuts to authenticated;
grant all on public.developer_shortcuts to service_role;
alter table public.developer_shortcuts enable row level security;
create policy "shortcuts read" on public.developer_shortcuts for select to authenticated using (active or public.has_role(auth.uid(), 'admin'));
create policy "shortcuts admin write" on public.developer_shortcuts for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
insert into public.developer_shortcuts (key, category, label, description, url, position) values
  ('google-cloud-console', 'Google', 'Google Cloud Console', 'Projects, APIs and billing for Google Cloud', 'https://console.cloud.google.com/', 1),
  ('google-maps-platform', 'Google', 'Google Maps Platform', 'Enable and monitor Maps, Places and Geocoding APIs', 'https://console.cloud.google.com/google/maps-apis', 2),
  ('google-api-credentials', 'Google', 'Google API Credentials', 'Create and restrict API keys and OAuth clients', 'https://console.cloud.google.com/apis/credentials', 3),
  ('google-api-library', 'Google', 'Google API Library', 'Find and enable Google APIs', 'https://console.cloud.google.com/apis/library', 4),
  ('google-places-api', 'Google', 'Google Places API', 'Places API settings and quotas', 'https://console.cloud.google.com/google/maps-apis/apis/places-backend.googleapis.com', 5),
  ('google-business-profile', 'Google', 'Google Business Profile', 'Manage your business listing', 'https://business.google.com/', 6),
  ('google-business-profile-docs', 'Google', 'Google Business Profile API documentation', 'Developer docs for Business Profile APIs', 'https://developers.google.com/my-business', 7),
  ('google-place-id-finder', 'Google', 'Google Place ID Finder', 'Look up a Place ID on a map', 'https://developers.google.com/maps/documentation/javascript/examples/places-placeid-finder', 8),
  ('google-search-console', 'Google', 'Google Search Console', 'Search performance and indexing', 'https://search.google.com/search-console/', 9),
  ('google-analytics', 'Google', 'Google Analytics', 'Website and app analytics', 'https://analytics.google.com/', 10),
  ('google-oauth-settings', 'Google', 'Google OAuth Settings', 'OAuth consent screen and branding', 'https://console.cloud.google.com/auth/overview', 11),
  ('google-billing', 'Google', 'Google Billing', 'Cloud billing accounts and budgets', 'https://console.cloud.google.com/billing', 12),
  ('meta-developers', 'Meta', 'Meta Developers', 'Apps for Facebook, Instagram and WhatsApp', 'https://developers.facebook.com/', 20),
  ('meta-business-suite', 'Meta', 'Meta Business Suite', 'Manage Facebook and Instagram business assets', 'https://business.facebook.com/', 21),
  ('whatsapp-business-api', 'Meta', 'WhatsApp Business API', 'WhatsApp Cloud API documentation', 'https://developers.facebook.com/docs/whatsapp/', 22),
  ('linkedin-developers', 'Social', 'LinkedIn Developers', 'LinkedIn apps and API products', 'https://www.linkedin.com/developers/', 30),
  ('youtube-data-api', 'Social', 'YouTube Data API', 'YouTube Data API v3 documentation', 'https://developers.google.com/youtube/v3', 31),
  ('stripe-api-keys', 'Payments', 'Stripe API Keys', 'Stripe dashboard API keys', 'https://dashboard.stripe.com/apikeys', 40),
  ('razorpay-dashboard', 'Payments', 'Razorpay Dashboard', 'Razorpay account, keys and webhooks', 'https://dashboard.razorpay.com/', 41);

insert into public.access_permissions (key, category, label, description, plan_gated, enforcement, position) values
  ('id_lookup', 'integration', 'ID lookup & record links', 'Search records by ID and copy canonical links', false, 'server', 60),
  ('place_ids_view', 'integration', 'View Place IDs', 'See saved Google Place IDs and their history', false, 'server', 61),
  ('place_ids_edit', 'integration', 'Add & edit Place IDs', 'Create, assign, import and remove Place IDs', false, 'server', 62),
  ('place_ids_verify', 'integration', 'Verify Place IDs', 'Check Place IDs against Google Places', false, 'server', 63),
  ('api_credentials_manage', 'integration', 'Manage API credentials', 'Add, test, rotate and revoke this business''s API credentials', false, 'server', 64),
  ('api_credentials_reveal', 'integration', 'Reveal API credentials', 'Show saved secret values (every reveal is logged)', false, 'server', 65),
  ('integrations_connect', 'integration', 'Connect & disconnect integrations', 'Link or unlink third-party accounts', false, 'server', 66),
  ('webhooks_manage', 'integration', 'Manage webhooks', 'Create, test and remove webhook endpoints', false, 'server', 67)
on conflict (key) do nothing;