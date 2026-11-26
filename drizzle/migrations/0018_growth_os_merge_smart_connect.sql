create table public.smart_connect_settings (
  id boolean primary key default true check (id),
  base_url text not null default '' check (base_url = '' or base_url ~ '^https://[a-z0-9.-]+(:[0-9]+)?$'),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.smart_connect_settings to authenticated;
grant all on public.smart_connect_settings to service_role;
alter table public.smart_connect_settings enable row level security;
create policy "Admin manages smart connect settings" on public.smart_connect_settings for all to authenticated
  using (public.has_platform_permission('smart_connect.manage')) with check (public.has_platform_permission('smart_connect.manage'));
insert into public.smart_connect_settings (id) values (true);

create table public.physical_products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  format text not null check (format in ('nfc_card','nfc_sticker','nfc_keychain','nfc_tabletop','nfc_wristband','nfc_coin','nfc_product_tag','qr_card','qr_sticker','qr_poster','qr_table_card','combo_card','other')),
  description text not null default '',
  price_inr numeric(10,2) not null default 0 check (price_inr >= 0),
  stock_on_hand integer not null default 0 check (stock_on_hand >= 0),
  low_stock_at integer not null default 10 check (low_stock_at >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.physical_products to authenticated;
grant all on public.physical_products to service_role;
alter table public.physical_products enable row level security;
create policy "Admin manages physical products" on public.physical_products for all to authenticated
  using (public.has_platform_permission('smart_connect.manage')) with check (public.has_platform_permission('smart_connect.manage'));

create table public.physical_stock_movements (
  id bigint generated always as identity primary key,
  product_id uuid not null references public.physical_products(id) on delete cascade,
  change integer not null check (change <> 0),
  reason text not null check (reason in ('received','used','damaged','lost','returned','adjustment','order')),
  note text not null default '',
  actor_id uuid default auth.uid(),
  created_at timestamptz not null default now()
);
grant select, insert on public.physical_stock_movements to authenticated;
grant all on public.physical_stock_movements to service_role;
alter table public.physical_stock_movements enable row level security;
create policy "Admin reads stock movements" on public.physical_stock_movements for select to authenticated
  using (public.has_platform_permission('smart_connect.manage'));
create policy "Admin adds stock movements" on public.physical_stock_movements for insert to authenticated
  with check (public.has_platform_permission('smart_connect.manage'));
create or replace function public.apply_stock_movement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.physical_products set stock_on_hand = stock_on_hand + new.change, updated_at = now() where id = new.product_id;
  return new;
end $$;
revoke execute on function public.apply_stock_movement() from public, anon, authenticated;
create trigger physical_stock_apply after insert on public.physical_stock_movements
  for each row execute function public.apply_stock_movement();

create table public.physical_orders (
  id uuid primary key default gen_random_uuid(),
  business_id text references public.businesses(id) on delete set null,
  customer_name text not null default '',
  product_id uuid not null references public.physical_products(id) on delete restrict,
  quantity integer not null check (quantity between 1 and 100000),
  unit_price numeric(10,2) not null default 0 check (unit_price >= 0),
  total numeric(12,2) generated always as (quantity * unit_price) stored,
  status text not null default 'ordered' check (status in ('ordered','in_production','encoded','printed','dispatched','delivered','cancelled','replacement')),
  tracking text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.physical_orders to authenticated;
grant all on public.physical_orders to service_role;
alter table public.physical_orders enable row level security;
create policy "Admin manages physical orders" on public.physical_orders for all to authenticated
  using (public.has_platform_permission('smart_connect.manage')) with check (public.has_platform_permission('smart_connect.manage'));

create table public.smart_batches (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  product_type text not null default 'qr_sticker',
  quantity integer not null check (quantity between 1 and 1000),
  notes text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
grant select, insert, update on public.smart_batches to authenticated;
grant all on public.smart_batches to service_role;
alter table public.smart_batches enable row level security;
create policy "Admin manages smart batches" on public.smart_batches for all to authenticated
  using (public.has_platform_permission('smart_connect.manage')) with check (public.has_platform_permission('smart_connect.manage'));

create type public.smart_code_status as enum ('inactive','active','disabled','lost','damaged','replaced');
create table public.smart_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  batch_id uuid references public.smart_batches(id) on delete restrict,
  kind text not null default 'qr' check (kind in ('qr','nfc')),
  status public.smart_code_status not null default 'inactive',
  label text not null default '',
  business_id text references public.businesses(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  staff_id uuid references public.staff_members(id) on delete set null,
  campaign text not null default '',
  destination_kind text not null default 'none' check (destination_kind in ('none','review','card','landing','appreciation','custom')),
  landing_slug text not null default '',
  custom_url text not null default '' check (custom_url = '' or (custom_url ~ '^https://' and length(custom_url) <= 500)),
  activate_at timestamptz,
  expires_at timestamptz,
  activated_at timestamptz,
  replaced_by uuid references public.smart_codes(id),
  printed_at timestamptz,
  removed_at timestamptz,
  removed_mode text check (removed_mode in ('archived','deleted')),
  removed_by uuid,
  remove_reason text not null default '' check (char_length(remove_reason) <= 300),
  status_before_remove public.smart_code_status,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index smart_codes_batch_idx on public.smart_codes(batch_id);
create index smart_codes_business_idx on public.smart_codes(business_id);
create index smart_codes_removed_idx on public.smart_codes(removed_mode) where removed_at is not null;
grant select, insert, update on public.smart_codes to authenticated;
grant all on public.smart_codes to service_role;
alter table public.smart_codes enable row level security;
create policy "Admin manages smart codes" on public.smart_codes for all to authenticated
  using (public.has_platform_permission('smart_connect.manage')) with check (public.has_platform_permission('smart_connect.manage'));

create table public.smart_code_history (
  id bigint generated always as identity primary key,
  code_id uuid not null references public.smart_codes(id) on delete cascade,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index smart_code_history_code_idx on public.smart_code_history(code_id, created_at desc);
grant select on public.smart_code_history to authenticated;
grant all on public.smart_code_history to service_role;
alter table public.smart_code_history enable row level security;
create policy "Admin reads code history" on public.smart_code_history for select to authenticated
  using (public.has_platform_permission('smart_connect.manage'));

create table public.smart_scan_events (
  id bigint generated always as identity primary key,
  code_id uuid not null references public.smart_codes(id) on delete cascade,
  via text not null check (via in ('qr','nfc')),
  resolved boolean not null,
  business_id text,
  created_at timestamptz not null default now()
);
create index smart_scan_events_code_idx on public.smart_scan_events(code_id, created_at desc);
create index smart_scan_events_time_idx on public.smart_scan_events(created_at desc);
grant select on public.smart_scan_events to authenticated;
grant all on public.smart_scan_events to service_role;
alter table public.smart_scan_events enable row level security;
create policy "Admin reads scan events" on public.smart_scan_events for select to authenticated
  using (public.has_platform_permission('smart_connect.manage'));

create table public.retired_smart_codes (
  code text primary key,
  kind text not null default 'qr',
  batch_id uuid,
  visits integer not null default 0,
  purged_by uuid,
  purged_at timestamptz not null default now()
);
grant select on public.retired_smart_codes to authenticated;
grant all on public.retired_smart_codes to service_role;
alter table public.retired_smart_codes enable row level security;
create policy "Admin reads retired codes" on public.retired_smart_codes for select to authenticated
  using (public.has_platform_permission('smart_connect.manage'));

create or replace function public.new_smart_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  idx constant int[] := array[0,1,2,3,4,5,9,10];
  b bytea; c text; i int;
begin
  loop
    b := uuid_send(gen_random_uuid());
    c := '';
    foreach i in array idx loop
      c := c || substr(alphabet, 1 + (get_byte(b, i) % 32), 1);
    end loop;
    exit when not exists (select 1 from public.smart_codes where code = c)
      and not exists (select 1 from public.retired_smart_codes where code = c);
  end loop;
  return c;
end $$;
revoke execute on function public.new_smart_code() from public, anon;

create or replace function public.smart_codes_guard() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare changes jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' then
    if new.code is distinct from old.code or new.batch_id is distinct from old.batch_id or new.kind is distinct from old.kind then
      raise exception 'A code''s identifier, batch and type can never change';
    end if;
  end if;
  if new.branch_id is not null and not exists (select 1 from public.branches where id = new.branch_id and business_id = new.business_id) then
    raise exception 'The branch must belong to the assigned business';
  end if;
  if new.staff_id is not null and not exists (select 1 from public.staff_members where id = new.staff_id and business_id = new.business_id) then
    raise exception 'The staff member must belong to the assigned business';
  end if;
  if new.expires_at is not null and new.activate_at is not null and new.expires_at <= new.activate_at then
    raise exception 'The expiry must be after the start date';
  end if;
  if tg_op = 'UPDATE' and new.status = 'active' and old.status = 'active'
     and ((old.business_id is not null and new.business_id is null and new.destination_kind <> 'custom')
          or (old.staff_id is not null and new.staff_id is null and new.destination_kind = 'appreciation')) then
    new.status := 'disabled';
  end if;
  if new.status = 'active' then
    if new.destination_kind = 'none' then raise exception 'Choose a destination before activating'; end if;
    if new.destination_kind <> 'custom' and new.business_id is null then raise exception 'Assign a business before activating'; end if;
    if new.destination_kind = 'landing' and new.landing_slug = '' then raise exception 'Choose a landing page'; end if;
    if new.destination_kind = 'appreciation' and new.staff_id is null then raise exception 'Choose a staff member for the appreciation page'; end if;
    if new.destination_kind = 'custom' and new.custom_url = '' then raise exception 'Enter the web link'; end if;
    if new.activated_at is null then new.activated_at := now(); end if;
  end if;
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then changes := changes || jsonb_build_object('status', jsonb_build_array(old.status, new.status)); end if;
    if new.business_id is distinct from old.business_id then changes := changes || jsonb_build_object('business', jsonb_build_array(old.business_id, new.business_id)); end if;
    if new.branch_id is distinct from old.branch_id then changes := changes || jsonb_build_object('branch', jsonb_build_array(old.branch_id, new.branch_id)); end if;
    if new.staff_id is distinct from old.staff_id then changes := changes || jsonb_build_object('staff', jsonb_build_array(old.staff_id, new.staff_id)); end if;
    if new.campaign is distinct from old.campaign then changes := changes || jsonb_build_object('campaign', jsonb_build_array(old.campaign, new.campaign)); end if;
    if (new.destination_kind, new.landing_slug, new.custom_url) is distinct from (old.destination_kind, old.landing_slug, old.custom_url) then
      changes := changes || jsonb_build_object('destination', jsonb_build_array(old.destination_kind || ' ' || old.landing_slug || old.custom_url, new.destination_kind || ' ' || new.landing_slug || new.custom_url));
    end if;
    if (new.activate_at, new.expires_at) is distinct from (old.activate_at, old.expires_at) then
      changes := changes || jsonb_build_object('schedule', jsonb_build_array(jsonb_build_array(old.activate_at, old.expires_at), jsonb_build_array(new.activate_at, new.expires_at)));
    end if;
    if new.label is distinct from old.label then changes := changes || jsonb_build_object('label', jsonb_build_array(old.label, new.label)); end if;
    if new.replaced_by is distinct from old.replaced_by then changes := changes || jsonb_build_object('replaced_by', new.replaced_by); end if;
    if changes <> '{}'::jsonb then
      insert into public.smart_code_history (code_id, action, details, actor_id)
      values (new.id, case when new.status is distinct from old.status then 'status.' || new.status::text else 'updated' end, changes, auth.uid());
    end if;
  end if;
  return new;
end $fn$;
revoke execute on function public.smart_codes_guard() from public, anon, authenticated;
create trigger smart_codes_guard before insert or update on public.smart_codes
  for each row execute function public.smart_codes_guard();

create or replace function public.smart_codes_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.smart_code_history (code_id, action, details, actor_id)
  values (new.id, 'created', jsonb_build_object('kind', new.kind, 'batch', new.batch_id), auth.uid());
  return new;
end $$;
revoke execute on function public.smart_codes_created() from public, anon, authenticated;
create trigger smart_codes_created after insert on public.smart_codes
  for each row execute function public.smart_codes_created();

create or replace function public.smart_codes_lifecycle_guard() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if coalesce(current_setting('app.smart_lifecycle', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from public.retired_smart_codes where code = new.code) then
      raise exception 'This code ID was removed before and can never be reused';
    end if;
    if new.removed_at is not null or new.retired_at is not null or new.printed_at is not null then
      raise exception 'New codes start in the active inventory';
    end if;
    return new;
  end if;
  if (new.removed_at, new.removed_mode, new.removed_by, new.remove_reason, new.status_before_remove, new.retired_at, new.printed_at)
     is distinct from (old.removed_at, old.removed_mode, old.removed_by, old.remove_reason, old.status_before_remove, old.retired_at, old.printed_at) then
    raise exception 'Use the bulk actions to archive, delete, retire or mark codes as printed';
  end if;
  if old.retired_at is not null or old.removed_at is not null then
    if new.status is distinct from old.status
       or (new.business_id is distinct from old.business_id and new.business_id is not null)
       or (new.branch_id is distinct from old.branch_id and new.branch_id is not null)
       or (new.staff_id is distinct from old.staff_id and new.staff_id is not null)
       or (new.destination_kind, new.landing_slug, new.custom_url, new.campaign, new.label, new.activate_at, new.expires_at, new.replaced_by)
          is distinct from (old.destination_kind, old.landing_slug, old.custom_url, old.campaign, old.label, old.activate_at, old.expires_at, old.replaced_by) then
      if old.retired_at is not null then raise exception 'Code % is retired and can no longer be changed', old.code; end if;
      raise exception 'Code % is archived or deleted, restore it first', old.code;
    end if;
  end if;
  return new;
end $fn$;
revoke execute on function public.smart_codes_lifecycle_guard() from public, anon, authenticated;
create trigger smart_codes_lifecycle before insert or update on public.smart_codes
  for each row execute function public.smart_codes_lifecycle_guard();

create or replace function public.generate_smart_batch(_name text, _product_type text, _quantity int, _notes text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare bid uuid; i int;
begin
  if not public.has_platform_permission('smart_connect.manage') then raise exception 'Only Smart Connect admins can generate codes'; end if;
  if _quantity < 1 or _quantity > 1000 then raise exception 'Generate between 1 and 1000 codes at a time'; end if;
  insert into public.smart_batches (name, product_type, quantity, notes)
  values (trim(_name), coalesce(nullif(trim(_product_type), ''), 'qr_sticker'), _quantity, coalesce(_notes, ''))
  returning id into bid;
  for i in 1.._quantity loop
    insert into public.smart_codes (code, batch_id, kind, label)
    values (public.new_smart_code(), bid, 'qr', trim(_name) || ' #' || i);
  end loop;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), null, 'smart_batch.generated', jsonb_build_object('batch', bid, 'name', trim(_name), 'quantity', _quantity));
  return bid;
end $$;
revoke execute on function public.generate_smart_batch(text, text, int, text) from public, anon;
grant execute on function public.generate_smart_batch(text, text, int, text) to authenticated;

create or replace function public.resolve_smart_code(_code text, _via text default 'qr')
returns table(state text, destination_kind text, business_id text, landing_slug text, staff_code text, custom_url text)
language plpgsql security definer set search_path = public as $fn$
declare r public.smart_codes; st text; biz_status text; biz_deleted timestamptz; v text;
begin
  v := case when _via = 'nfc' then 'nfc' else 'qr' end;
  select * into r from public.smart_codes where code = upper(coalesce(_code, ''));
  if not found then
    if exists (select 1 from public.retired_smart_codes t where t.code = upper(coalesce(_code, ''))) then
      return query select 'retired'::text, null::text, null::text, null::text, null::text, null::text;
      return;
    end if;
    return query select 'not_found'::text, null::text, null::text, null::text, null::text, null::text;
    return;
  end if;
  if r.business_id is not null then
    select b.account_status, b.deleted_at into biz_status, biz_deleted from public.businesses b where b.id = r.business_id;
  end if;
  st := case
    when r.retired_at is not null then 'retired'
    when r.removed_at is not null then 'disabled'
    when r.status in ('disabled','lost','damaged','replaced') then 'disabled'
    when r.status = 'inactive' then 'inactive'
    when r.activate_at is not null and r.activate_at > now() then 'scheduled'
    when r.expires_at is not null and r.expires_at <= now() then 'expired'
    when biz_status in ('suspended','archived') or biz_deleted is not null then 'unavailable'
    else 'active' end;
  if (select count(*) from public.smart_scan_events e where e.code_id = r.id and e.created_at > now() - interval '1 minute') < 120 then
    insert into public.smart_scan_events (code_id, via, resolved, business_id) values (r.id, v, st = 'active', r.business_id);
  end if;
  if st <> 'active' then
    return query select st, null::text, null::text, null::text, null::text, null::text;
    return;
  end if;
  return query select st, r.destination_kind, r.business_id, r.landing_slug,
    (select s.appreciation_code from public.staff_members s where s.id = r.staff_id), r.custom_url;
end $fn$;
revoke execute on function public.resolve_smart_code(text, text) from public;
grant execute on function public.resolve_smart_code(text, text) to anon, authenticated;

create table public.nfc_chips (
  id uuid primary key default gen_random_uuid(),
  label text not null default '',
  product_id uuid references public.physical_products(id) on delete set null,
  url_mode text not null check (url_mode in ('fixed','smart')),
  fixed_url text not null default '' check (fixed_url = '' or (fixed_url ~ '^https://' and length(fixed_url) <= 400)),
  smart_code_id uuid unique references public.smart_codes(id) on delete restrict,
  target_url text not null default '',
  chip_uid text unique,
  status text not null default 'pending' check (status in ('pending','encoded','verified','failed','locked')),
  writable boolean not null default true,
  business_id text references public.businesses(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  staff_id uuid references public.staff_members(id) on delete set null,
  last_written_url text not null default '',
  written_at timestamptz,
  verified_at timestamptz,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.nfc_chips to authenticated;
grant all on public.nfc_chips to service_role;
alter table public.nfc_chips enable row level security;
create policy "Admin manages nfc chips" on public.nfc_chips for all to authenticated
  using (public.has_platform_permission('smart_connect.manage')) with check (public.has_platform_permission('smart_connect.manage'));

create table public.nfc_encoding_logs (
  id bigint generated always as identity primary key,
  chip_id uuid not null references public.nfc_chips(id) on delete cascade,
  action text not null check (action in ('write','verify','lock')),
  method text not null check (method in ('web_nfc','external_writer')),
  url text not null default '',
  chip_uid text not null default '',
  success boolean not null,
  detail text not null default '',
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index nfc_encoding_logs_chip_idx on public.nfc_encoding_logs(chip_id, created_at desc);
grant select on public.nfc_encoding_logs to authenticated;
grant all on public.nfc_encoding_logs to service_role;
alter table public.nfc_encoding_logs enable row level security;
create policy "Admin reads encoding logs" on public.nfc_encoding_logs for select to authenticated
  using (public.has_platform_permission('smart_connect.manage'));

create or replace function public.nfc_chips_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text; c text;
begin
  if tg_op = 'UPDATE' then
    if new.url_mode is distinct from old.url_mode or new.smart_code_id is distinct from old.smart_code_id then
      raise exception 'A chip''s link mode cannot change; register a new chip instead';
    end if;
    if old.status = 'locked' and (new.fixed_url is distinct from old.fixed_url or new.status <> 'locked' or new.writable) then
      raise exception 'This chip is locked and cannot be rewritten';
    end if;
  end if;
  if new.branch_id is not null and not exists (select 1 from public.branches where id = new.branch_id and business_id = new.business_id) then
    raise exception 'The branch must belong to the assigned business';
  end if;
  if new.staff_id is not null and not exists (select 1 from public.staff_members where id = new.staff_id and business_id = new.business_id) then
    raise exception 'The staff member must belong to the assigned business';
  end if;
  if new.url_mode = 'fixed' then
    if new.fixed_url = '' then raise exception 'Enter the web link to store on the chip'; end if;
    new.target_url := new.fixed_url;
  else
    select code into c from public.smart_codes where id = new.smart_code_id;
    if c is null then raise exception 'Smart chips need a smart code'; end if;
    select base_url into base from public.smart_connect_settings where id;
    if coalesce(base, '') = '' then raise exception 'Set the website address in Configuration first'; end if;
    new.target_url := base || '/s/' || c || '?via=nfc';
  end if;
  if tg_op = 'UPDATE' and new.target_url is distinct from old.target_url and old.status in ('encoded','verified') then
    new.status := 'pending';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.nfc_chips_guard() from public, anon, authenticated;
create trigger nfc_chips_guard before insert or update on public.nfc_chips
  for each row execute function public.nfc_chips_guard();

create or replace function public.create_nfc_chip(_label text, _product_id uuid, _url_mode text, _fixed_url text default '',
  _business_id text default null, _branch_id uuid default null, _staff_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare sc uuid; chip uuid;
begin
  if not public.has_platform_permission('smart_connect.manage') then raise exception 'Only Smart Connect admins can register chips'; end if;
  if _url_mode = 'smart' then
    insert into public.smart_codes (code, kind, label, business_id, branch_id, staff_id)
    values (public.new_smart_code(), 'nfc', coalesce(_label, ''), _business_id, _branch_id, _staff_id) returning id into sc;
  end if;
  insert into public.nfc_chips (label, product_id, url_mode, fixed_url, smart_code_id, business_id, branch_id, staff_id)
  values (coalesce(_label, ''), _product_id, _url_mode, case when _url_mode = 'fixed' then coalesce(_fixed_url, '') else '' end, sc, _business_id, _branch_id, _staff_id)
  returning id into chip;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), null, 'nfc_chip.registered', jsonb_build_object('chip', chip, 'mode', _url_mode, 'business', _business_id));
  return chip;
end $$;
revoke execute on function public.create_nfc_chip(text, uuid, text, text, text, uuid, uuid) from public, anon;
grant execute on function public.create_nfc_chip(text, uuid, text, text, text, uuid, uuid) to authenticated;

create or replace function public.record_nfc_encoding(_chip_id uuid, _action text, _method text, _url text, _chip_uid text, _success boolean, _detail text default '')
returns text language plpgsql security definer set search_path = public as $fn$
declare ch public.nfc_chips; ok boolean := _success; note text := coalesce(_detail, ''); uid text := nullif(trim(coalesce(_chip_uid, '')), '');
begin
  if not public.has_platform_permission('smart_connect.manage') then raise exception 'Only Smart Connect admins can encode chips'; end if;
  if _action not in ('write','verify','lock') or _method not in ('web_nfc','external_writer') then raise exception 'Unknown encoding step'; end if;
  select * into ch from public.nfc_chips where id = _chip_id for update;
  if not found then raise exception 'Chip not found'; end if;
  if ch.status = 'locked' and _action in ('write','lock') then raise exception 'This chip is locked and cannot be rewritten'; end if;
  if _action in ('write','lock') and ch.smart_code_id is not null and exists (
       select 1 from public.smart_codes c where c.id = ch.smart_code_id and (c.retired_at is not null or c.removed_at is not null)) then
    raise exception 'This chip''s smart link is archived, deleted or retired. Restore the code first or register a new chip.';
  end if;
  if uid is not null and ch.chip_uid is not null and uid <> ch.chip_uid then
    ok := false; note := trim(note || ' Different chip serial number (' || uid || ') than registered.');
  end if;
  if ok and _action in ('write','verify') and coalesce(_url, '') <> ch.target_url then
    ok := false; note := trim(note || ' Link on the chip does not match the link it should hold.');
  end if;
  if ok and _action = 'lock' and ch.status <> 'verified' then
    raise exception 'Verify the chip by reading it back before locking it';
  end if;
  insert into public.nfc_encoding_logs (chip_id, action, method, url, chip_uid, success, detail, actor_id)
  values (_chip_id, _action, _method, coalesce(_url, ''), coalesce(uid, ''), ok, note, auth.uid());
  if _action = 'write' then
    update public.nfc_chips set
      status = case when ok then 'encoded' else 'failed' end,
      last_written_url = case when ok then ch.target_url else last_written_url end,
      written_at = case when ok then now() else written_at end,
      chip_uid = coalesce(chip_uid, case when ok then uid end)
    where id = _chip_id;
  elsif _action = 'verify' then
    update public.nfc_chips set
      status = case when ok then 'verified' else 'failed' end,
      verified_at = case when ok then now() else verified_at end,
      chip_uid = coalesce(chip_uid, case when ok then uid end)
    where id = _chip_id;
  else
    if ok then update public.nfc_chips set status = 'locked', writable = false, locked_at = now() where id = _chip_id; end if;
  end if;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), null, 'nfc_chip.' || _action, jsonb_build_object('chip', _chip_id, 'method', _method, 'success', ok));
  return case when ok then 'ok' else note end;
end $fn$;
revoke execute on function public.record_nfc_encoding(uuid, text, text, text, text, boolean, text) from public, anon;
grant execute on function public.record_nfc_encoding(uuid, text, text, text, text, boolean, text) to authenticated;

create or replace function public.log_physical_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare rec jsonb;
begin
  rec := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), null,
    (case tg_table_name when 'physical_orders' then 'physical_order.' else 'physical_product.' end) || lower(tg_op),
    jsonb_strip_nulls(jsonb_build_object('id', rec->>'id', 'name', rec->>'name', 'status', rec->>'status',
      'business', rec->>'business_id', 'quantity', rec->'quantity')));
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function public.log_physical_change() from public, anon, authenticated;
create trigger physical_products_audit after insert or update or delete on public.physical_products
  for each row execute function public.log_physical_change();
create trigger physical_orders_audit after insert or update or delete on public.physical_orders
  for each row execute function public.log_physical_change();
create trigger physical_orders_touch before update on public.physical_orders for each row execute function public.touch_updated_at();
create trigger physical_products_touch before update on public.physical_products for each row execute function public.touch_updated_at();

create or replace function public.smart_codes_preview(_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $fn$
declare res jsonb;
begin
  if not public.has_platform_permission('smart_connect.manage') then raise exception 'Only Smart Connect admins can do this'; end if;
  if coalesce(array_length(_ids, 1), 0) > 1000 then raise exception 'Preview up to 1000 codes at a time'; end if;
  select jsonb_build_object(
      'total', count(*),
      'printed', count(*) filter (where c.printed_at is not null),
      'assigned', count(*) filter (where c.business_id is not null),
      'active', count(*) filter (where c.status = 'active' and c.removed_at is null),
      'with_visits', count(*) filter (where exists (select 1 from public.smart_scan_events e where e.code_id = c.id and e.resolved)),
      'nfc_linked', count(*) filter (where exists (select 1 from public.nfc_chips n where n.smart_code_id = c.id)),
      'archived', count(*) filter (where c.removed_mode = 'archived'),
      'deleted', count(*) filter (where c.removed_mode = 'deleted'),
      'retired', count(*) filter (where c.retired_at is not null),
      'batches', count(distinct c.batch_id))
    into res
    from public.smart_codes c where c.id = any(_ids);
  return res;
end $fn$;

create or replace function public.smart_codes_bulk(_ids uuid[], _action text, _reason text default '')
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  r public.smart_codes;
  done int := 0;
  skipped jsonb := '[]'::jsonb;
  why text;
  visits int;
  rsn text;
  target_mode text;
  missing jsonb;
begin
  if not public.has_platform_permission('smart_connect.manage') then raise exception 'Only Smart Connect admins can do this'; end if;
  if _action not in ('mark_printed','archive','soft_delete','restore','retire','purge') then raise exception 'Unknown action'; end if;
  if coalesce(array_length(_ids, 1), 0) = 0 then raise exception 'Select at least one code'; end if;
  if array_length(_ids, 1) > 1000 then raise exception 'Up to 1000 codes per step'; end if;
  rsn := left(trim(coalesce(_reason, '')), 300);
  target_mode := case when _action = 'archive' then 'archived' else 'deleted' end;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'code', '-', 'reason', 'not found')), '[]'::jsonb)
    into missing
    from unnest(_ids) as x(id)
    where not exists (select 1 from public.smart_codes s where s.id = x.id);
  perform set_config('app.smart_lifecycle', 'on', true);
  for r in select * from public.smart_codes where id = any(_ids) order by code for update loop
    why := null;
    if _action = 'mark_printed' then
      if r.retired_at is not null then why := 'retired';
      elsif r.printed_at is not null then why := 'already marked as printed';
      else update public.smart_codes set printed_at = now() where id = r.id;
      end if;
    elsif _action in ('archive', 'soft_delete') then
      if r.retired_at is not null then why := 'retired';
      elsif r.removed_mode = target_mode then why := 'already there';
      else
        update public.smart_codes set
          status_before_remove = coalesce(r.status_before_remove, r.status),
          status = 'disabled', removed_at = now(), removed_by = auth.uid(), remove_reason = rsn,
          removed_mode = target_mode
        where id = r.id;
      end if;
    elsif _action = 'restore' then
      if r.retired_at is not null then why := 'retired codes cannot be restored';
      elsif r.removed_at is null then why := 'not archived or deleted';
      else
        update public.smart_codes set
          status = coalesce(r.status_before_remove, 'inactive'),
          removed_at = null, removed_mode = null, removed_by = null, remove_reason = '', status_before_remove = null
        where id = r.id;
      end if;
    elsif _action = 'retire' then
      if r.retired_at is not null then why := 'already retired';
      else
        update public.smart_codes set status = 'disabled', retired_at = now(),
          status_before_remove = coalesce(r.status_before_remove, r.status),
          remove_reason = case when rsn = '' then r.remove_reason else rsn end
        where id = r.id;
      end if;
    else
      if r.removed_mode is distinct from 'deleted' then why := 'move it to Deleted items first';
      elsif exists (select 1 from public.nfc_chips n where n.smart_code_id = r.id) then why := 'linked to an NFC chip';
      elsif exists (select 1 from public.smart_codes o where o.replaced_by = r.id) then why := 'another code points to it as its replacement';
      else
        select count(*) into visits from public.smart_scan_events e where e.code_id = r.id and e.resolved;
        insert into public.retired_smart_codes (code, kind, batch_id, visits, purged_by)
          values (r.code, r.kind, r.batch_id, visits, auth.uid())
          on conflict (code) do nothing;
        delete from public.smart_codes where id = r.id;
      end if;
    end if;
    if why is null then
      done := done + 1;
      if _action <> 'purge' then
        insert into public.smart_code_history (code_id, action, details, actor_id)
          values (r.id, 'lifecycle.' || _action, jsonb_build_object('reason', rsn), auth.uid());
      end if;
    else
      skipped := skipped || jsonb_build_array(jsonb_build_object('id', r.id, 'code', r.code, 'reason', why));
    end if;
  end loop;
  perform set_config('app.smart_lifecycle', 'off', true);
  skipped := skipped || missing;
  insert into public.audit_logs (actor_id, business_id, action, details)
    values (auth.uid(), null, 'smart_codes.' || _action,
            jsonb_build_object('selected', array_length(_ids, 1), 'done', done, 'skipped', jsonb_array_length(skipped), 'reason', rsn));
  return jsonb_build_object('done', done, 'skipped', skipped);
end $fn$;
revoke execute on function public.smart_codes_preview(uuid[]) from public, anon;
revoke execute on function public.smart_codes_bulk(uuid[], text, text) from public, anon;
grant execute on function public.smart_codes_preview(uuid[]) to authenticated;
grant execute on function public.smart_codes_bulk(uuid[], text, text) to authenticated;

create or replace function public.smart_batch_stats()
returns table(batch_id uuid, total bigint, active bigint, assigned bigint, printed bigint, archived bigint, deleted bigint, retired bigint, purged bigint)
language sql stable security definer set search_path = public as $fn$
  select b.id,
    (select count(*) from public.smart_codes c where c.batch_id = b.id),
    (select count(*) from public.smart_codes c where c.batch_id = b.id and c.status = 'active' and c.removed_at is null),
    (select count(*) from public.smart_codes c where c.batch_id = b.id and c.business_id is not null),
    (select count(*) from public.smart_codes c where c.batch_id = b.id and c.printed_at is not null),
    (select count(*) from public.smart_codes c where c.batch_id = b.id and c.removed_mode = 'archived'),
    (select count(*) from public.smart_codes c where c.batch_id = b.id and c.removed_mode = 'deleted'),
    (select count(*) from public.smart_codes c where c.batch_id = b.id and c.retired_at is not null),
    (select count(*) from public.retired_smart_codes t where t.batch_id = b.id)
  from public.smart_batches b
  where public.has_platform_permission('smart_connect.manage')
$fn$;
revoke execute on function public.smart_batch_stats() from public, anon;
grant execute on function public.smart_batch_stats() to authenticated;

-- Permanent removal: only 30 days after moving to Deleted items; retires the business's QR codes first.
create or replace function public.purge_business(_business_id text, _typed_id text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.businesses; codes int; chips int;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if b.deleted_at is null then raise exception 'Move the business to Deleted items first'; end if;
  if b.deleted_at > now() - interval '30 days' then raise exception 'Permanent removal is possible 30 days after deletion'; end if;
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
