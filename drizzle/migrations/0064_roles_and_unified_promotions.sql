alter table public.businesses
  add column if not exists vouchers_enabled boolean not null default true;

alter table public.business_roles
  add column if not exists is_active boolean not null default true;

insert into public.permission_catalog (key, module, label) values
  ('promotions.view', 'Promotions', 'View vouchers and coupons'),
  ('promotions.create', 'Promotions', 'Create vouchers and coupons'),
  ('promotions.manage', 'Promotions', 'Edit, pause, and revoke promotions'),
  ('promotions.redeem', 'Promotions', 'Redeem vouchers and coupons'),
  ('promotions.approve', 'Promotions', 'Approve promotional campaigns'),
  ('promotions.reports', 'Promotions', 'View and export promotion reports')
on conflict (key) do nothing;

create table if not exists public.promotion_offers (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'platform' check (scope in ('platform', 'business')),
  business_id text references public.businesses(id) on delete cascade,
  kind text not null default 'voucher' check (kind in ('voucher', 'coupon')),
  code text not null,
  title text not null,
  description text not null default '',
  campaign_name text not null default '',
  batch_id uuid,
  discount_type text not null default 'percent' check (discount_type in (
    'percent', 'fixed', 'free_service', 'bogo', 'cashback', 'wallet_credit', 'upgrade', 'bundle'
  )),
  discount_value integer not null default 0 check (discount_value >= 0),
  max_discount_paise integer check (max_discount_paise is null or max_discount_paise >= 0),
  min_purchase_paise integer not null default 0 check (min_purchase_paise >= 0),
  applicable_modules text[] not null default array['subscriptions','shop','bookings','invoices','services']::text[],
  applicable_services text[] not null default '{}'::text[],
  stacking_policy text not null default 'no_stack' check (stacking_policy in ('no_stack', 'stack_loyalty', 'stack_platform')),
  visibility text not null default 'public' check (visibility in ('public', 'private', 'invite_only')),
  max_uses integer check (max_uses is null or max_uses > 0),
  per_customer_limit integer not null default 1 check (per_customer_limit > 0),
  used_count integer not null default 0 check (used_count >= 0),
  claimed_count integer not null default 0 check (claimed_count >= 0),
  assigned_customer text not null default '',
  assigned_staff_id uuid,
  terms text not null default '',
  status text not null default 'active' check (status in ('draft', 'scheduled', 'active', 'paused', 'expired', 'revoked', 'archived')),
  starts_at timestamptz,
  expires_at timestamptz,
  deleted_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint promotion_offers_scope_biz_chk check (
    (scope = 'platform' and business_id is null) or (scope = 'business' and business_id is not null)
  )
);

create unique index if not exists promotion_offers_code_unique_idx
  on public.promotion_offers (upper(code))
  where deleted_at is null;
create index if not exists promotion_offers_business_idx on public.promotion_offers (business_id, status);
create index if not exists promotion_offers_batch_idx on public.promotion_offers (batch_id) where batch_id is not null;

grant select, insert, update, delete on public.promotion_offers to authenticated;
grant select on public.promotion_offers to anon;
grant all on public.promotion_offers to service_role;

alter table public.promotion_offers enable row level security;

create policy "Public views active public offers"
  on public.promotion_offers for select to anon
  using (
    deleted_at is null
    and status = 'active'
    and visibility = 'public'
    and (starts_at is null or starts_at <= now())
    and (expires_at is null or expires_at > now())
  );

create policy "Platform admins manage all offers"
  on public.promotion_offers for all to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or public.has_platform_permission('growth.manage')
    or public.has_platform_permission('payments.manage')
  )
  with check (
    public.has_role(auth.uid(), 'admin')
    or public.has_platform_permission('growth.manage')
    or public.has_platform_permission('payments.manage')
  );

create policy "Business users view own or public offers"
  on public.promotion_offers for select to authenticated
  using (
    (deleted_at is null and status = 'active' and visibility = 'public')
    or (
      scope = 'business'
      and business_id is not null
      and (
        public.can_manage_business(business_id)
        or public.has_any_business_permission(business_id, array['promotions.view','promotions.create','promotions.manage','promotions.redeem','loyalty.manage'])
      )
    )
  );

create policy "Business managers create own offers when enabled"
  on public.promotion_offers for insert to authenticated
  with check (
    scope = 'business'
    and business_id is not null
    and exists (
      select 1 from public.businesses b
      where b.id = business_id and b.vouchers_enabled = true and b.deleted_at is null
    )
    and (
      public.can_manage_business(business_id)
      or public.has_any_business_permission(business_id, array['promotions.create','promotions.manage','loyalty.manage'])
    )
  );

create policy "Business managers update own offers"
  on public.promotion_offers for update to authenticated
  using (
    scope = 'business'
    and business_id is not null
    and (
      public.can_manage_business(business_id)
      or public.has_any_business_permission(business_id, array['promotions.manage','loyalty.manage'])
    )
  )
  with check (
    scope = 'business'
    and business_id is not null
    and (
      public.can_manage_business(business_id)
      or public.has_any_business_permission(business_id, array['promotions.manage','loyalty.manage'])
    )
  );

create table if not exists public.promotion_claims (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.promotion_offers(id) on delete cascade,
  business_id text references public.businesses(id) on delete cascade,
  claimant_key text not null,
  claimant_name text not null default '',
  claimant_contact text not null default '',
  status text not null default 'claimed' check (status in ('claimed', 'redeemed', 'expired', 'revoked')),
  claimed_at timestamptz not null default now(),
  redeemed_at timestamptz
);

create unique index if not exists promotion_claims_offer_claimant_idx
  on public.promotion_claims (offer_id, lower(claimant_key));
create index if not exists promotion_claims_business_idx on public.promotion_claims (business_id, claimed_at desc);

grant select on public.promotion_claims to authenticated;
grant all on public.promotion_claims to service_role;

alter table public.promotion_claims enable row level security;

create policy "Admins and business staff view claims"
  on public.promotion_claims for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or public.has_platform_permission('growth.manage')
    or (
      business_id is not null
      and (
        public.can_manage_business(business_id)
        or public.has_any_business_permission(business_id, array['promotions.view','promotions.manage','promotions.reports','loyalty.manage'])
      )
    )
  );

create table if not exists public.promotion_redemptions (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.promotion_offers(id) on delete restrict,
  business_id text references public.businesses(id) on delete set null,
  module_key text not null default 'services',
  customer_key text not null default '',
  order_amount_paise integer not null default 0 check (order_amount_paise >= 0),
  discount_paise integer not null default 0 check (discount_paise >= 0),
  final_amount_paise integer not null default 0 check (final_amount_paise >= 0),
  status text not null default 'applied' check (status in ('applied', 'reversed')),
  idempotency_key text,
  reference text not null default '',
  redeemed_by uuid,
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reverse_reason text not null default ''
);

create unique index if not exists promotion_redemptions_idem_idx
  on public.promotion_redemptions (idempotency_key)
  where idempotency_key is not null;
create index if not exists promotion_redemptions_offer_idx on public.promotion_redemptions (offer_id, created_at desc);
create index if not exists promotion_redemptions_biz_idx on public.promotion_redemptions (business_id, created_at desc);

grant select on public.promotion_redemptions to authenticated;
grant all on public.promotion_redemptions to service_role;

alter table public.promotion_redemptions enable row level security;

create policy "Admins and business staff view redemptions"
  on public.promotion_redemptions for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or public.has_platform_permission('growth.manage')
    or public.has_platform_permission('payments.view')
    or (
      business_id is not null
      and (
        public.can_manage_business(business_id)
        or public.has_any_business_permission(business_id, array['promotions.view','promotions.manage','promotions.redeem','promotions.reports','loyalty.manage'])
      )
    )
  );

create or replace function public.claim_promotion_offer(
  _code text,
  _claimant_key text,
  _claimant_name text default '',
  _claimant_contact text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_offer public.promotion_offers%rowtype;
  v_claim public.promotion_claims%rowtype;
  v_key text := lower(trim(coalesce(_claimant_key, '')));
begin
  if v_key = '' then
    return jsonb_build_object('ok', false, 'error', 'Please enter your email or phone to claim this offer.');
  end if;

  select * into v_offer
  from public.promotion_offers
  where upper(code) = upper(trim(coalesce(_code, '')))
    and deleted_at is null
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Invalid coupon code.');
  end if;
  if v_offer.visibility <> 'public' then
    return jsonb_build_object('ok', false, 'error', 'Offer not available.');
  end if;
  if v_offer.status <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'Offer temporarily unavailable.');
  end if;
  if v_offer.starts_at is not null and v_offer.starts_at > now() then
    return jsonb_build_object('ok', false, 'error', 'Offer has not started yet.');
  end if;
  if v_offer.expires_at is not null and v_offer.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'Coupon expired.');
  end if;
  if v_offer.max_uses is not null and v_offer.used_count >= v_offer.max_uses then
    return jsonb_build_object('ok', false, 'error', 'Redemption limit reached.');
  end if;

  select * into v_claim
  from public.promotion_claims
  where offer_id = v_offer.id and lower(claimant_key) = v_key;

  if found then
    return jsonb_build_object('ok', true, 'already_claimed', true, 'claim_id', v_claim.id, 'code', v_offer.code);
  end if;

  insert into public.promotion_claims (offer_id, business_id, claimant_key, claimant_name, claimant_contact)
  values (v_offer.id, v_offer.business_id, v_key, trim(coalesce(_claimant_name, '')), trim(coalesce(_claimant_contact, '')))
  returning * into v_claim;

  update public.promotion_offers
  set claimed_count = claimed_count + 1, updated_at = now()
  where id = v_offer.id;

  return jsonb_build_object('ok', true, 'already_claimed', false, 'claim_id', v_claim.id, 'code', v_offer.code);
end;
$$;

revoke execute on function public.claim_promotion_offer(text, text, text, text) from public;
grant execute on function public.claim_promotion_offer(text, text, text, text) to anon, authenticated, service_role;

create or replace function public.redeem_promotion_code(
  _code text,
  _module_key text,
  _order_amount_paise integer,
  _business_id text default null,
  _customer_key text default '',
  _idempotency_key text default null,
  _reference text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_offer public.promotion_offers%rowtype;
  v_existing public.promotion_redemptions%rowtype;
  v_redemption public.promotion_redemptions%rowtype;
  v_discount integer := 0;
  v_final integer := 0;
  v_cust_uses integer := 0;
  v_cust text := lower(trim(coalesce(_customer_key, '')));
  v_mod text := lower(trim(coalesce(_module_key, 'services')));
begin
  if _idempotency_key is not null and trim(_idempotency_key) <> '' then
    select * into v_existing from public.promotion_redemptions where idempotency_key = trim(_idempotency_key);
    if found then
      return jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'redemption_id', v_existing.id,
        'discount_paise', v_existing.discount_paise,
        'final_amount_paise', v_existing.final_amount_paise
      );
    end if;
  end if;

  select * into v_offer
  from public.promotion_offers
  where upper(code) = upper(trim(coalesce(_code, '')))
    and deleted_at is null
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Invalid coupon code.');
  end if;
  if v_offer.status <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'Offer temporarily unavailable.');
  end if;
  if v_offer.starts_at is not null and v_offer.starts_at > now() then
    return jsonb_build_object('ok', false, 'error', 'Offer has not started yet.');
  end if;
  if v_offer.expires_at is not null and v_offer.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'Coupon expired.');
  end if;
  if v_offer.scope = 'business' and v_offer.business_id is distinct from _business_id then
    return jsonb_build_object('ok', false, 'error', 'Offer not available for this business.');
  end if;
  if array_length(v_offer.applicable_modules, 1) is not null and not (v_mod = any(v_offer.applicable_modules)) then
    return jsonb_build_object('ok', false, 'error', 'Not applicable to this service.');
  end if;
  if _order_amount_paise < v_offer.min_purchase_paise then
    return jsonb_build_object('ok', false, 'error', 'Minimum purchase requirement not met.');
  end if;
  if v_offer.max_uses is not null and v_offer.used_count >= v_offer.max_uses then
    return jsonb_build_object('ok', false, 'error', 'Redemption limit reached.');
  end if;
  if v_cust <> '' then
    select count(*) into v_cust_uses
    from public.promotion_redemptions
    where offer_id = v_offer.id and lower(customer_key) = v_cust and status = 'applied';
    if v_cust_uses >= v_offer.per_customer_limit then
      return jsonb_build_object('ok', false, 'error', 'Already redeemed.');
    end if;
  end if;

  if v_offer.discount_type = 'percent' then
    v_discount := floor((_order_amount_paise::bigint * least(v_offer.discount_value, 100)) / 100)::integer;
    if v_offer.max_discount_paise is not null then
      v_discount := least(v_discount, v_offer.max_discount_paise);
    end if;
  elsif v_offer.discount_type in ('fixed', 'cashback', 'wallet_credit', 'bundle') then
    v_discount := least(_order_amount_paise, v_offer.discount_value);
  elsif v_offer.discount_type = 'free_service' then
    v_discount := _order_amount_paise;
  elsif v_offer.discount_type = 'bogo' then
    v_discount := floor(_order_amount_paise / 2)::integer;
  elsif v_offer.discount_type = 'upgrade' then
    v_discount := least(_order_amount_paise, v_offer.discount_value);
  end if;

  v_discount := greatest(0, least(_order_amount_paise, v_discount));
  v_final := greatest(0, _order_amount_paise - v_discount);

  insert into public.promotion_redemptions (
    offer_id, business_id, module_key, customer_key,
    order_amount_paise, discount_paise, final_amount_paise,
    idempotency_key, reference, redeemed_by
  )
  values (
    v_offer.id, coalesce(_business_id, v_offer.business_id), v_mod, v_cust,
    _order_amount_paise, v_discount, v_final,
    nullif(trim(coalesce(_idempotency_key, '')), ''), trim(coalesce(_reference, '')), auth.uid()
  )
  returning * into v_redemption;

  update public.promotion_offers
  set used_count = used_count + 1, updated_at = now()
  where id = v_offer.id;

  if v_cust <> '' then
    update public.promotion_claims
    set status = 'redeemed', redeemed_at = now()
    where offer_id = v_offer.id and lower(claimant_key) = v_cust and status = 'claimed';
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'redemption_id', v_redemption.id,
    'offer_id', v_offer.id,
    'code', v_offer.code,
    'discount_paise', v_discount,
    'final_amount_paise', v_final
  );
end;
$$;

revoke execute on function public.redeem_promotion_code(text, text, integer, text, text, text, text) from public, anon;
grant execute on function public.redeem_promotion_code(text, text, integer, text, text, text, text) to authenticated, service_role;

create or replace function public.reverse_promotion_redemption(
  _redemption_id uuid,
  _reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_red public.promotion_redemptions%rowtype;
begin
  select * into v_red
  from public.promotion_redemptions
  where id = _redemption_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Redemption not found.');
  end if;
  if v_red.status = 'reversed' then
    return jsonb_build_object('ok', true, 'already_reversed', true);
  end if;

  if not (
    public.has_role(auth.uid(), 'admin')
    or public.has_platform_permission('growth.manage')
    or public.has_platform_permission('payments.manage')
    or (v_red.business_id is not null and public.can_manage_business(v_red.business_id))
  ) then
    return jsonb_build_object('ok', false, 'error', 'Not authorized to reverse this redemption.');
  end if;

  update public.promotion_redemptions
  set status = 'reversed', reversed_at = now(), reverse_reason = trim(coalesce(_reason, ''))
  where id = v_red.id;

  update public.promotion_offers
  set used_count = greatest(0, used_count - 1), updated_at = now()
  where id = v_red.offer_id;

  return jsonb_build_object('ok', true, 'already_reversed', false, 'redemption_id', v_red.id);
end;
$$;

revoke execute on function public.reverse_promotion_redemption(uuid, text) from public, anon;
grant execute on function public.reverse_promotion_redemption(uuid, text) to authenticated, service_role;
