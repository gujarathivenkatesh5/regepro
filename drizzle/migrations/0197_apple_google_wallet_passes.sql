create table public.wallet_passes (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  platform text not null check (platform in ('apple','google')),
  serial text not null,
  auth_token text,
  object_id text,
  status text not null default 'active' check (status in ('active','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_synced_at timestamptz,
  unique (card_id, platform),
  unique (platform, serial)
);
alter table public.wallet_passes enable row level security;
revoke all on public.wallet_passes from anon, authenticated;

create table public.apple_wallet_devices (
  device_library_id text not null,
  serial text not null,
  pass_type_id text not null,
  push_token text not null,
  created_at timestamptz not null default now(),
  primary key (device_library_id, serial)
);
create index apple_wallet_devices_serial_idx on public.apple_wallet_devices(serial);
alter table public.apple_wallet_devices enable row level security;
revoke all on public.apple_wallet_devices from anon, authenticated;

create table public.wallet_sync_queue (
  card_id uuid primary key references public.loyalty_cards(id) on delete cascade,
  queued_at timestamptz not null default now(),
  attempts int not null default 0,
  last_error text
);
alter table public.wallet_sync_queue enable row level security;
revoke all on public.wallet_sync_queue from anon, authenticated;

create or replace function public.wallet_card_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.stamps, new.rewards_available, new.rewards_redeemed, new.name, new.frozen_at)
     is distinct from (old.stamps, old.rewards_available, old.rewards_redeemed, old.name, old.frozen_at) then
    update public.wallet_passes set updated_at = now() where card_id = new.id;
    if exists (select 1 from public.wallet_passes where card_id = new.id and platform = 'google' and status = 'active') then
      insert into public.wallet_sync_queue(card_id) values (new.id)
      on conflict (card_id) do update set queued_at = now();
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.wallet_card_changed() from public, anon, authenticated;
create trigger wallet_card_changed after update on public.loyalty_cards
  for each row execute function public.wallet_card_changed();

create or replace function public.admin_wallet_pass_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_platform_permission('wallets.view') or public.has_platform_permission('wallets.manage')) then
    raise exception 'Not allowed';
  end if;
  return jsonb_build_object(
    'apple_passes', (select count(*) from wallet_passes where platform='apple' and status='active'),
    'google_passes', (select count(*) from wallet_passes where platform='google' and status='active'),
    'apple_devices', (select count(*) from apple_wallet_devices),
    'queue', (select count(*) from wallet_sync_queue),
    'queue_errors', (select count(*) from wallet_sync_queue where last_error is not null),
    'last_error', (select last_error from wallet_sync_queue where last_error is not null order by queued_at desc limit 1),
    'last_synced_at', (select max(last_synced_at) from wallet_passes)
  );
end $$;
revoke execute on function public.admin_wallet_pass_overview() from public, anon;
grant execute on function public.admin_wallet_pass_overview() to authenticated;