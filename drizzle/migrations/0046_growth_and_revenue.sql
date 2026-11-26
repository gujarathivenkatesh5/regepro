create table public.growth_settings (
  id int primary key default 1 check (id = 1),
  referral_enabled boolean not null default true,
  referrer_reward_paise int not null default 50000 check (referrer_reward_paise between 0 and 10000000),
  referee_discount_paise int not null default 25000 check (referee_discount_paise between 0 and 10000000),
  referral_min_payment_paise int not null default 0 check (referral_min_payment_paise >= 0),
  referral_min_months int not null default 1 check (referral_min_months in (1, 12)),
  referral_requires_approval boolean not null default false,
  referral_credit_days int not null default 365 check (referral_credit_days between 1 and 3650),
  affiliate_default_percent numeric not null default 10 check (affiliate_default_percent between 0 and 90),
  tiers jsonb not null default '[{"name":"Bronze","min_paid_paise":0,"discount_percent":0},{"name":"Silver","min_paid_paise":500000,"discount_percent":0},{"name":"Gold","min_paid_paise":2000000,"discount_percent":0},{"name":"Platinum","min_paid_paise":5000000,"discount_percent":0}]'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.growth_settings (id) values (1) on conflict do nothing;
grant select, update on public.growth_settings to authenticated;
grant all on public.growth_settings to service_role;
alter table public.growth_settings enable row level security;
create policy "growth settings admin" on public.growth_settings for all to authenticated
  using (public.has_platform_permission('growth.manage')) with check (public.has_platform_permission('growth.manage'));

create table public.growth_campaigns (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default public.random_public_id('CMP'),
  name text not null check (char_length(name) between 2 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  purpose text not null default 'acquisition' check (purpose in ('launch','festival','seasonal','acquisition','retention','agency','enterprise','partner','event','winback','other')),
  audience text not null default 'all' check (audience in ('all','new','existing')),
  org_types text[] not null default '{business}',
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'active' check (status in ('draft','active','paused','ended')),
  usage_limit int check (usage_limit is null or usage_limit > 0),
  created_by uuid,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.growth_campaigns to authenticated;
grant all on public.growth_campaigns to service_role;
alter table public.growth_campaigns enable row level security;
create policy "campaigns admin" on public.growth_campaigns for all to authenticated
  using (public.has_platform_permission('growth.manage')) with check (public.has_platform_permission('growth.manage'));

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z0-9-]{4,40}$'),
  campaign_id uuid references public.growth_campaigns(id) on delete set null,
  kind text not null default 'coupon' check (kind in ('coupon','voucher','gift','corporate','partner','event')),
  description text not null default '' check (char_length(description) <= 500),
  benefit text not null check (benefit in ('percent','fixed','trial_days','free_months','wallet_credit','ai_credits')),
  value numeric not null check (value > 0),
  max_discount_paise int check (max_discount_paise is null or max_discount_paise > 0),
  min_purchase_paise int not null default 0 check (min_purchase_paise >= 0),
  plan_ids text[] not null default '{}',
  intervals int[] not null default '{}',
  org_types text[] not null default '{business}',
  business_ids text[] not null default '{}',
  group_ids uuid[] not null default '{}',
  countries text[] not null default '{}',
  starts_at timestamptz,
  expires_at timestamptz,
  total_limit int check (total_limit is null or total_limit > 0),
  per_business_limit int not null default 1 check (per_business_limit > 0),
  customer_scope text not null default 'any' check (customer_scope in ('any','new','existing')),
  recurring boolean not null default false,
  stackable boolean not null default false,
  rules jsonb,
  status text not null default 'active' check (status in ('active','suspended','revoked')),
  batch_id uuid,
  used_count int not null default 0,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint coupons_percent_range check (benefit <> 'percent' or value <= 100)
);
create unique index coupons_code_key on public.coupons (upper(code));
create index on public.coupons (campaign_id);
create index on public.coupons (batch_id);
grant select, insert, update on public.coupons to authenticated;
grant all on public.coupons to service_role;
alter table public.coupons enable row level security;
create policy "coupons admin" on public.coupons for all to authenticated
  using (public.has_platform_permission('growth.manage')) with check (public.has_platform_permission('growth.manage'));
create policy "corporate vouchers org read" on public.coupons for select to authenticated
  using (kind = 'corporate' and exists (select 1 from unnest(group_ids) gid where coalesce(public.org_role(gid), '') in ('owner','admin')));

create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete restrict,
  business_id text not null references public.businesses(id) on delete cascade,
  payment_id uuid references public.subscription_payments(id) on delete set null,
  benefit text not null,
  discount_paise int not null default 0 check (discount_paise >= 0),
  status text not null default 'applied' check (status in ('applied','reversed')),
  redeemed_by uuid,
  created_at timestamptz not null default now(),
  reversed_at timestamptz
);
create unique index coupon_redemptions_payment_key on public.coupon_redemptions (coupon_id, payment_id) where payment_id is not null;
create index on public.coupon_redemptions (business_id);
grant select on public.coupon_redemptions to authenticated;
grant all on public.coupon_redemptions to service_role;
alter table public.coupon_redemptions enable row level security;
create policy "redemptions admin read" on public.coupon_redemptions for select to authenticated using (public.has_platform_permission('growth.manage'));
create policy "redemptions own read" on public.coupon_redemptions for select to authenticated using (public.can_manage_business(business_id));

create table public.coupon_attempts (
  id bigint generated always as identity primary key,
  business_id text not null,
  user_id uuid,
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index on public.coupon_attempts (business_id, created_at desc);
grant all on public.coupon_attempts to service_role;
alter table public.coupon_attempts enable row level security;

alter table public.subscription_payments add column if not exists gross_paise int;
alter table public.subscription_payments add column if not exists discount_paise int not null default 0;
alter table public.subscription_payments add column if not exists wallet_paise int not null default 0;
alter table public.subscription_payments add column if not exists coupon_id uuid references public.coupons(id) on delete set null;
alter table public.subscription_payments add column if not exists referral_discount_paise int not null default 0;
update public.subscription_payments set gross_paise = amount_paise where gross_paise is null;
alter table public.subscription_payments add constraint subscription_payments_discounts_check check (discount_paise >= 0 and wallet_paise >= 0 and referral_discount_paise >= 0);

create table public.promo_wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  entry_type text not null check (entry_type in ('credit','debit','reversal','expiry')),
  credit_type text not null check (credit_type in ('referral','promotional','compensation','loyalty','campaign','admin','ai','subscription')),
  amount_paise int not null check (amount_paise <> 0),
  expires_at timestamptz,
  source text not null check (source in ('admin','referral','coupon','payment','refund','affiliate','system')),
  source_ref text not null default '',
  idempotency_key text not null unique,
  note text not null default '' check (char_length(note) <= 300),
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint wallet_sign check ((entry_type = 'credit' and amount_paise > 0) or (entry_type in ('debit','reversal','expiry') and amount_paise < 0))
);
create index on public.promo_wallet_ledger (business_id, created_at desc);
grant select on public.promo_wallet_ledger to authenticated;
grant all on public.promo_wallet_ledger to service_role;
alter table public.promo_wallet_ledger enable row level security;
create policy "wallet admin read" on public.promo_wallet_ledger for select to authenticated using (public.has_platform_permission('growth.manage'));
create policy "wallet own read" on public.promo_wallet_ledger for select to authenticated using (public.can_manage_business(business_id));

create or replace function public.promo_wallet_immutable() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'Wallet entries are permanent; add a reversal instead'; end $$;
create trigger promo_wallet_no_update before update or delete on public.promo_wallet_ledger for each row execute function public.promo_wallet_immutable();

-- Spendable balance: unexpired credits minus everything spent, reversed or expired (never below zero).
create or replace function public.promo_wallet_balance(_business_id text)
returns int language sql stable security definer set search_path = public as $$
  select greatest(0, coalesce(sum(case when entry_type = 'credit' then (case when expires_at is null or expires_at > now() then amount_paise else 0 end) else amount_paise end), 0))::int
  from public.promo_wallet_ledger where business_id = _business_id and credit_type <> 'ai'
$$;

create table public.affiliates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  email text not null check (char_length(email) <= 255),
  name text not null check (char_length(name) between 2 and 120),
  code text not null unique default public.random_public_id('AFF'),
  status text not null default 'pending' check (status in ('pending','approved','suspended','rejected')),
  commission_type text not null default 'percent' check (commission_type in ('percent','fixed')),
  commission_value numeric not null default 10 check (commission_value >= 0),
  recurring boolean not null default false,
  payout_note text not null default '' check (char_length(payout_note) <= 500),
  created_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz
);
grant select, insert, update on public.affiliates to authenticated;
grant all on public.affiliates to service_role;
alter table public.affiliates enable row level security;
create policy "affiliates admin" on public.affiliates for all to authenticated
  using (public.has_platform_permission('growth.manage')) with check (public.has_platform_permission('growth.manage'));
create policy "affiliates own read" on public.affiliates for select to authenticated using (user_id = auth.uid());

create table public.referral_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default public.random_public_id('REF'),
  business_id text references public.businesses(id) on delete cascade,
  group_id uuid references public.business_groups(id) on delete cascade,
  affiliate_id uuid references public.affiliates(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint referral_codes_one_owner check (num_nonnulls(business_id, group_id, affiliate_id) = 1)
);
create unique index referral_codes_business_key on public.referral_codes (business_id) where business_id is not null;
create unique index referral_codes_group_key on public.referral_codes (group_id) where group_id is not null;
create unique index referral_codes_affiliate_key on public.referral_codes (affiliate_id) where affiliate_id is not null;
grant select on public.referral_codes to authenticated;
grant all on public.referral_codes to service_role;
alter table public.referral_codes enable row level security;
create policy "referral codes admin read" on public.referral_codes for select to authenticated using (public.has_platform_permission('growth.manage'));
create policy "referral codes own read" on public.referral_codes for select to authenticated
  using ((business_id is not null and public.can_manage_business(business_id)) or (group_id is not null and public.org_role(group_id) is not null)
         or (affiliate_id is not null and exists (select 1 from public.affiliates a where a.id = affiliate_id and a.user_id = auth.uid())));

create table public.platform_referrals (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.referral_codes(id) on delete restrict,
  referred_business_id text not null unique references public.businesses(id) on delete cascade,
  referred_user_id uuid,
  status text not null default 'registered' check (status in ('registered','qualified','rewarded','rejected','reversed')),
  reason text not null default '' check (char_length(reason) <= 300),
  qualifying_payment_id uuid references public.subscription_payments(id) on delete set null,
  reward_paise int not null default 0,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index on public.platform_referrals (code_id);
grant select, update on public.platform_referrals to authenticated;
grant all on public.platform_referrals to service_role;
alter table public.platform_referrals enable row level security;
create policy "platform referrals admin" on public.platform_referrals for all to authenticated
  using (public.has_platform_permission('growth.manage')) with check (public.has_platform_permission('growth.manage'));
create policy "platform referrals referrer read" on public.platform_referrals for select to authenticated
  using (exists (select 1 from public.referral_codes c where c.id = code_id and (
    (c.business_id is not null and public.can_manage_business(c.business_id)) or (c.group_id is not null and public.org_role(c.group_id) is not null)
    or (c.affiliate_id is not null and exists (select 1 from public.affiliates a where a.id = c.affiliate_id and a.user_id = auth.uid())))));

create table public.affiliate_commissions (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates(id) on delete restrict,
  referral_id uuid references public.platform_referrals(id) on delete set null,
  payment_id uuid not null references public.subscription_payments(id) on delete restrict,
  amount_paise int not null check (amount_paise >= 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected','paid')),
  note text not null default '' check (char_length(note) <= 300),
  payout_id uuid,
  created_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz,
  unique (affiliate_id, payment_id)
);
grant select, update on public.affiliate_commissions to authenticated;
grant all on public.affiliate_commissions to service_role;
alter table public.affiliate_commissions enable row level security;
create policy "commissions admin" on public.affiliate_commissions for all to authenticated
  using (public.has_platform_permission('growth.manage')) with check (public.has_platform_permission('growth.manage'));
create policy "commissions own read" on public.affiliate_commissions for select to authenticated
  using (exists (select 1 from public.affiliates a where a.id = affiliate_id and a.user_id = auth.uid()));

create table public.payout_records (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates(id) on delete restrict,
  amount_paise int not null check (amount_paise > 0),
  method text not null default 'bank_transfer' check (char_length(method) <= 40),
  reference text not null default '' check (char_length(reference) <= 120),
  paid_on date not null default current_date,
  created_by uuid,
  created_at timestamptz not null default now()
);
grant select on public.payout_records to authenticated;
grant all on public.payout_records to service_role;
alter table public.payout_records enable row level security;
create policy "payouts admin read" on public.payout_records for select to authenticated using (public.has_platform_permission('growth.manage'));
create policy "payouts own read" on public.payout_records for select to authenticated
  using (exists (select 1 from public.affiliates a where a.id = affiliate_id and a.user_id = auth.uid()));

create table public.fraud_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (char_length(kind) <= 60),
  severity text not null default 'medium' check (severity in ('low','medium','high')),
  business_id text,
  details jsonb not null default '{}'::jsonb,
  resolved boolean not null default false,
  resolved_by uuid,
  created_at timestamptz not null default now()
);
create index on public.fraud_events (resolved, created_at desc);
grant select, update on public.fraud_events to authenticated;
grant all on public.fraud_events to service_role;
alter table public.fraud_events enable row level security;
create policy "fraud admin" on public.fraud_events for all to authenticated
  using (public.has_platform_permission('growth.manage')) with check (public.has_platform_permission('growth.manage'));

-- Admin: bulk-generate unique codes copying a template coupon's rules.
create or replace function public.generate_coupon_batch(_template_id uuid, _count int, _prefix text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.coupons; bid uuid := gen_random_uuid(); i int := 0; made int := 0; c text; pre text := upper(regexp_replace(coalesce(_prefix,''), '[^A-Za-z0-9]', '', 'g'));
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if _count < 1 or _count > 5000 then raise exception 'Choose between 1 and 5000 codes'; end if;
  select * into t from public.coupons where id = _template_id;
  if not found then raise exception 'Template not found'; end if;
  while made < _count and i < _count * 3 loop
    i := i + 1;
    c := left(pre, 12) || case when pre <> '' then '-' else '' end || substr(public.random_public_id('X'), 3);
    begin
      insert into public.coupons (code, campaign_id, kind, description, benefit, value, max_discount_paise, min_purchase_paise, plan_ids, intervals, org_types, business_ids, group_ids, countries, starts_at, expires_at, total_limit, per_business_limit, customer_scope, recurring, stackable, rules, status, batch_id, created_by)
      values (c, t.campaign_id, t.kind, t.description, t.benefit, t.value, t.max_discount_paise, t.min_purchase_paise, t.plan_ids, t.intervals, t.org_types, t.business_ids, t.group_ids, t.countries, t.starts_at, t.expires_at, 1, 1, t.customer_scope, t.recurring, t.stackable, t.rules, 'active', bid, auth.uid());
      made := made + 1;
    exception when unique_violation then null;
    end;
  end loop;
  return bid;
end $$;
revoke execute on function public.generate_coupon_batch(uuid, int, text) from public, anon;

-- Admin wallet adjustments (credit, deduct, revoke unused).
create or replace function public.wallet_adjust(_business_id text, _amount_paise int, _credit_type text, _note text, _expires_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid; bal int;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if _amount_paise = 0 or abs(_amount_paise) > 100000000 then raise exception 'Enter an amount'; end if;
  if char_length(trim(coalesce(_note,''))) < 3 then raise exception 'Add a reason'; end if;
  if _amount_paise < 0 then
    bal := public.promo_wallet_balance(_business_id);
    if bal + _amount_paise < 0 then raise exception 'Only % paise is available to deduct', bal; end if;
  end if;
  insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, expires_at, source, idempotency_key, note, created_by)
  values (_business_id, case when _amount_paise > 0 then 'credit' else 'debit' end, _credit_type, _amount_paise, case when _amount_paise > 0 then _expires_at end, 'admin', 'admin:' || gen_random_uuid(), left(trim(_note), 300), auth.uid())
  returning id into rid;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, 'growth.wallet_adjusted', jsonb_build_object('amount_paise', _amount_paise, 'type', _credit_type));
  return rid;
end $$;
revoke execute on function public.wallet_adjust(text, int, text, text, timestamptz) from public, anon;

-- Owner: get (or create) this business's referral code.
create or replace function public.my_referral_code(_business_id text)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.can_manage_business(_business_id) then raise exception 'Not allowed'; end if;
  if not public.has_feature(_business_id, 'sub_referrals') then raise exception 'Refer & earn is not available for this business'; end if;
  select code into c from public.referral_codes where business_id = _business_id;
  if c is null then
    insert into public.referral_codes (business_id) values (_business_id) on conflict do nothing;
    select code into c from public.referral_codes where business_id = _business_id;
  end if;
  return c;
end $$;
revoke execute on function public.my_referral_code(text) from anon;

create or replace function public.my_org_referral_code(_group_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if coalesce(public.org_role(_group_id), '') not in ('owner','admin') then raise exception 'Not allowed'; end if;
  select code into c from public.referral_codes where group_id = _group_id;
  if c is null then insert into public.referral_codes (group_id) values (_group_id) on conflict do nothing; select code into c from public.referral_codes where group_id = _group_id; end if;
  return c;
end $$;
revoke execute on function public.my_org_referral_code(uuid) from anon;

-- Affiliate application by a signed-in user.
create or replace function public.apply_affiliate(_name text, _payout_note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare mail text; rid uuid; s public.growth_settings;
begin
  select email into mail from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if mail is null then raise exception 'Please confirm your email address first'; end if;
  select * into s from public.growth_settings where id = 1;
  insert into public.affiliates (user_id, email, name, payout_note, commission_value) values (auth.uid(), lower(mail), trim(_name), left(coalesce(_payout_note,''), 500), coalesce(s.affiliate_default_percent, 10))
  on conflict (user_id) do update set name = excluded.name, payout_note = excluded.payout_note
  returning id into rid;
  insert into public.referral_codes (affiliate_id) values (rid) on conflict do nothing;
  return rid;
end $$;
revoke execute on function public.apply_affiliate(text, text) from anon;

-- New business owner attaches the referral code they arrived with (within a day, before any payment, never self).
create or replace function public.attach_referral(_business_id text, _code text)
returns text language plpgsql security definer set search_path = public as $$
declare rc public.referral_codes; b public.businesses; mail text; self boolean := false;
begin
  if not public.owns_business_directly(_business_id) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.growth_settings where id = 1 and referral_enabled) then return 'disabled'; end if;
  select * into b from public.businesses where id = _business_id;
  if b.created_at < now() - interval '1 day' then return 'too_late'; end if;
  if exists (select 1 from public.subscription_payments where business_id = _business_id and status = 'paid') then return 'already_paid'; end if;
  if exists (select 1 from public.platform_referrals where referred_business_id = _business_id) then return 'exists'; end if;
  select * into rc from public.referral_codes where upper(code) = upper(trim(coalesce(_code,''))) and active;
  if not found then return 'unknown'; end if;
  select email into mail from auth.users where id = auth.uid();
  if rc.business_id is not null then
    self := rc.business_id = _business_id or public.owns_business_directly(rc.business_id)
      or exists (select 1 from public.business_owners o where o.business_id = rc.business_id and lower(o.email) = lower(mail));
  elsif rc.group_id is not null then
    self := public.org_role(rc.group_id) is not null;
  else
    self := exists (select 1 from public.affiliates a where a.id = rc.affiliate_id and (a.user_id = auth.uid() or a.status <> 'approved'));
  end if;
  if self then
    insert into public.fraud_events (kind, severity, business_id, details) values ('self_referral', 'medium', _business_id, jsonb_build_object('code', rc.code));
    return 'self';
  end if;
  insert into public.platform_referrals (code_id, referred_business_id, referred_user_id) values (rc.id, _business_id, auth.uid());
  return 'attached';
end $$;
revoke execute on function public.attach_referral(text, text) from anon;

-- Owner's growth summary: wallet balance, referral stats, loyalty tier.
create or replace function public.business_growth_summary(_business_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.growth_settings; paid bigint; tier jsonb; t jsonb;
begin
  if not public.can_manage_business(_business_id) then raise exception 'Not allowed'; end if;
  select * into s from public.growth_settings where id = 1;
  select coalesce(sum(amount_paise - refunded_paise), 0) into paid from public.subscription_payments where business_id = _business_id and status = 'paid';
  for t in select * from jsonb_array_elements(s.tiers) loop
    if paid >= coalesce((t->>'min_paid_paise')::bigint, 0) then tier := t; end if;
  end loop;
  return jsonb_build_object(
    'wallet_paise', public.promo_wallet_balance(_business_id),
    'referral_enabled', s.referral_enabled and public.has_feature(_business_id, 'sub_referrals'),
    'referrer_reward_paise', s.referrer_reward_paise, 'referee_discount_paise', s.referee_discount_paise,
    'paid_total_paise', paid, 'tier', tier, 'tiers', s.tiers,
    'referred_by', (select jsonb_build_object('status', r.status) from public.platform_referrals r where r.referred_business_id = _business_id),
    'referrals', (select jsonb_build_object('total', count(*), 'rewarded', count(*) filter (where r.status = 'rewarded'), 'pending', count(*) filter (where r.status in ('registered','qualified')))
                  from public.platform_referrals r join public.referral_codes c on c.id = r.code_id where c.business_id = _business_id));
end $$;
revoke execute on function public.business_growth_summary(text) from anon;

-- Service-role only: apply a non-payment benefit coupon (trial days, free months, wallet credit, AI credits) after server validation.
create or replace function public.apply_benefit_coupon(_coupon_id uuid, _business_id text, _actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.coupons; used int; mine int; until_at timestamptz; cur int; lim int;
begin
  select * into c from public.coupons where id = _coupon_id for update;
  if not found or c.status <> 'active' then raise exception 'This code is not active'; end if;
  if c.benefit not in ('trial_days','free_months','wallet_credit','ai_credits') then raise exception 'This code is used at checkout'; end if;
  if c.starts_at is not null and c.starts_at > now() then raise exception 'This code is not active yet'; end if;
  if c.expires_at is not null and c.expires_at <= now() then raise exception 'This code has expired'; end if;
  select count(*) into used from public.coupon_redemptions where coupon_id = c.id and status = 'applied';
  if c.total_limit is not null and used >= c.total_limit then raise exception 'This code has been fully used'; end if;
  select count(*) into mine from public.coupon_redemptions where coupon_id = c.id and business_id = _business_id and status = 'applied';
  if mine >= c.per_business_limit then raise exception 'You have already used this code'; end if;
  if c.benefit = 'trial_days' then
    update public.businesses set demo_end_date = greatest(coalesce(demo_end_date, current_date), current_date) + c.value::int where id = _business_id;
  elsif c.benefit = 'free_months' then
    select greatest(now(), coalesce(paid_until, now())) into until_at from public.businesses where id = _business_id for update;
    update public.businesses set paid_until = until_at + make_interval(months => c.value::int), subscription_status = 'active' where id = _business_id;
    if c.plan_ids <> '{}' then
      insert into public.business_plans (business_id, plan_id, updated_by) values (_business_id, c.plan_ids[1], _actor)
      on conflict (business_id) do update set plan_id = excluded.plan_id, updated_at = now();
    end if;
  elsif c.benefit = 'wallet_credit' then
    insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, expires_at, source, source_ref, idempotency_key, note, created_by)
    values (_business_id, 'credit', 'promotional', (c.value * 100)::int, c.expires_at, 'coupon', c.code, 'coupon:' || c.id || ':' || _business_id || ':' || (mine + 1), 'Coupon ' || c.code, _actor);
  else
    lim := public.business_limit(_business_id, 'ai_requests_month');
    if lim is not null then
      insert into public.business_overrides (business_id, kind, key, value_int, unlimited, reason, expires_at, created_by)
      values (_business_id, 'limit', 'ai_requests_month', lim + c.value::int, false, 'AI credits from coupon ' || c.code, date_trunc('month', now()) + interval '1 month', _actor)
      on conflict (business_id, kind, key) do update set value_int = public.business_overrides.value_int + c.value::int, reason = excluded.reason,
        expires_at = greatest(coalesce(public.business_overrides.expires_at, excluded.expires_at), excluded.expires_at);
    end if;
    insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, expires_at, source, source_ref, idempotency_key, note, created_by)
    values (_business_id, 'credit', 'ai', c.value::int, date_trunc('month', now()) + interval '1 month', 'coupon', c.code, 'coupon:' || c.id || ':' || _business_id || ':' || (mine + 1), c.value::int || ' AI requests from ' || c.code, _actor);
  end if;
  insert into public.coupon_redemptions (coupon_id, business_id, benefit, discount_paise, redeemed_by) values (c.id, _business_id, c.benefit, 0, _actor);
  update public.coupons set used_count = used_count + 1 where id = c.id;
  insert into public.audit_logs (actor_id, business_id, action, details) values (_actor, _business_id, 'growth.coupon_redeemed', jsonb_build_object('code', c.code, 'benefit', c.benefit, 'value', c.value));
  return jsonb_build_object('benefit', c.benefit, 'value', c.value);
end $$;
revoke execute on function public.apply_benefit_coupon(uuid, text, uuid) from public, anon, authenticated;

-- Payment confirmation now records coupon redemption, wallet use, referral reward and affiliate commission (all idempotent).
create or replace function public.apply_subscription_payment(_payment_id uuid, _rzp_payment_id text)
returns boolean language plpgsql security definer set search_path = public as $$
declare p public.subscription_payments; start_at timestamptz; end_at timestamptz; current_until timestamptz;
  s public.growth_settings; r public.platform_referrals; rc public.referral_codes; aff public.affiliates; comm int; prior int;
begin
  select * into p from public.subscription_payments where id = _payment_id for update;
  if not found or p.status <> 'pending' then return false; end if;
  select paid_until into current_until from public.businesses where id = p.business_id for update;
  start_at := greatest(now(), coalesce(current_until, now()));
  end_at := start_at + make_interval(months => p.months);
  update public.subscription_payments set status = 'paid', paid_at = now(), rzp_payment_id = left(coalesce(_rzp_payment_id, ''), 60),
    period_start = start_at, period_end = end_at, updated_at = now()
  where id = p.id and status = 'pending';
  if not found then return false; end if;
  update public.businesses set paid_until = end_at, subscription_status = 'active' where id = p.business_id;
  insert into public.business_plans (business_id, plan_id) values (p.business_id, p.plan_id)
    on conflict (business_id) do update set plan_id = excluded.plan_id, updated_at = now();
  insert into public.billing_records (business_id, period, description, amount, tax, status, method, reference, paid_on)
    values (p.business_id, to_char(start_at, 'YYYY-MM'), p.plan_id || ' plan, ' || p.months || ' month(s)', p.amount_paise / 100.0, 0, 'paid', 'razorpay', left(coalesce(_rzp_payment_id, ''), 60), current_date);
  insert into public.audit_logs (actor_id, business_id, action, details)
    values (p.created_by, p.business_id, 'billing.payment_received', jsonb_build_object('plan', p.plan_id, 'months', p.months, 'amount_inr', p.amount_paise / 100.0, 'until', end_at,
      'gross_inr', coalesce(p.gross_paise, p.amount_paise) / 100.0, 'discount_inr', p.discount_paise / 100.0, 'wallet_inr', p.wallet_paise / 100.0, 'referral_discount_inr', p.referral_discount_paise / 100.0));

  if p.coupon_id is not null then
    insert into public.coupon_redemptions (coupon_id, business_id, payment_id, benefit, discount_paise, redeemed_by)
    select p.coupon_id, p.business_id, p.id, c.benefit, p.discount_paise, p.created_by from public.coupons c where c.id = p.coupon_id
    on conflict do nothing;
    update public.coupons set used_count = used_count + 1 where id = p.coupon_id;
    if exists (select 1 from public.coupons c where c.id = p.coupon_id and c.total_limit is not null and c.used_count > c.total_limit) then
      insert into public.fraud_events (kind, severity, business_id, details) values ('coupon_over_limit', 'medium', p.business_id, jsonb_build_object('payment', p.id, 'coupon', p.coupon_id));
    end if;
  end if;
  if p.wallet_paise > 0 then
    insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, source, source_ref, idempotency_key, note, created_by)
    values (p.business_id, 'debit', 'promotional', -p.wallet_paise, 'payment', p.id::text, 'payment:' || p.id, 'Used on plan payment', p.created_by)
    on conflict (idempotency_key) do nothing;
    if public.promo_wallet_balance(p.business_id) = 0 and (select coalesce(sum(amount_paise), 0) from public.promo_wallet_ledger where business_id = p.business_id and credit_type <> 'ai') < 0 then
      insert into public.fraud_events (kind, severity, business_id, details) values ('wallet_overspent', 'high', p.business_id, jsonb_build_object('payment', p.id));
    end if;
  end if;

  select * into s from public.growth_settings where id = 1;
  select * into r from public.platform_referrals where referred_business_id = p.business_id for update;
  if found then
    select * into rc from public.referral_codes where id = r.code_id;
    if r.status = 'registered' and p.amount_paise >= s.referral_min_payment_paise and p.months >= s.referral_min_months then
      if rc.affiliate_id is null and s.referrer_reward_paise > 0 then
        if s.referral_requires_approval then
          update public.platform_referrals set status = 'qualified', qualifying_payment_id = p.id, reward_paise = s.referrer_reward_paise, decided_at = now() where id = r.id;
        elsif rc.business_id is not null then
          insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, expires_at, source, source_ref, idempotency_key, note)
          values (rc.business_id, 'credit', 'referral', s.referrer_reward_paise, now() + make_interval(days => s.referral_credit_days), 'referral', r.id::text, 'referral:' || r.id, 'Referral reward')
          on conflict (idempotency_key) do nothing;
          update public.platform_referrals set status = 'rewarded', qualifying_payment_id = p.id, reward_paise = s.referrer_reward_paise, decided_at = now() where id = r.id;
        else
          update public.platform_referrals set status = 'qualified', qualifying_payment_id = p.id, reward_paise = s.referrer_reward_paise, decided_at = now() where id = r.id;
        end if;
      else
        update public.platform_referrals set status = 'rewarded', qualifying_payment_id = p.id, decided_at = now() where id = r.id;
      end if;
    end if;
    if rc.affiliate_id is not null then
      select * into aff from public.affiliates where id = rc.affiliate_id;
      select count(*) into prior from public.affiliate_commissions where affiliate_id = aff.id and referral_id = r.id;
      if aff.status = 'approved' and (aff.recurring or prior = 0) then
        comm := case when aff.commission_type = 'percent' then floor(p.amount_paise * aff.commission_value / 100) else (aff.commission_value * 100)::int end;
        insert into public.affiliate_commissions (affiliate_id, referral_id, payment_id, amount_paise) values (aff.id, r.id, p.id, greatest(0, comm)) on conflict do nothing;
      end if;
    end if;
  end if;
  return true;
end $$;

-- Full refund: reverse coupon redemption, wallet use, referral reward and unpaid commissions.
create or replace function public.reverse_growth_on_refund()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.subscription_payments; r public.platform_referrals; rc public.referral_codes;
begin
  if new.status <> 'processed' or (tg_op = 'UPDATE' and old.status = 'processed') then return new; end if;
  select * into p from public.subscription_payments where id = new.payment_id;
  if not found or p.refunded_paise < p.amount_paise then return new; end if;
  update public.coupon_redemptions set status = 'reversed', reversed_at = now() where payment_id = p.id and status = 'applied';
  if p.wallet_paise > 0 then
    insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, source, source_ref, idempotency_key, note)
    values (p.business_id, 'credit', 'compensation', p.wallet_paise, 'refund', p.id::text, 'refund-wallet:' || p.id, 'Wallet amount returned after refund') on conflict do nothing;
  end if;
  select * into r from public.platform_referrals where qualifying_payment_id = p.id;
  if found then
    select * into rc from public.referral_codes where id = r.code_id;
    if r.status = 'rewarded' and rc.business_id is not null and r.reward_paise > 0 then
      insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, source, source_ref, idempotency_key, note)
      values (rc.business_id, 'reversal', 'referral', -r.reward_paise, 'refund', r.id::text, 'referral-reversal:' || r.id, 'Referral reward reversed: payment refunded') on conflict do nothing;
    end if;
    update public.platform_referrals set status = 'reversed', reason = 'Qualifying payment refunded', decided_at = now() where id = r.id;
  end if;
  update public.affiliate_commissions set status = 'rejected', note = 'Payment refunded', decided_at = now() where payment_id = p.id and status in ('pending','approved');
  if exists (select 1 from public.affiliate_commissions where payment_id = p.id and status = 'paid') then
    insert into public.fraud_events (kind, severity, business_id, details) values ('commission_paid_then_refunded', 'high', p.business_id, jsonb_build_object('payment', p.id));
  end if;
  return new;
end $$;
revoke execute on function public.reverse_growth_on_refund() from public, anon, authenticated;
create trigger payment_refunds_growth after insert or update of status on public.payment_refunds for each row execute function public.reverse_growth_on_refund();

-- Admin: approve a qualified referral (issues the reward once) or reject it.
create or replace function public.decide_referral(_referral_id uuid, _approve boolean, _reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare r public.platform_referrals; rc public.referral_codes; s public.growth_settings;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  select * into r from public.platform_referrals where id = _referral_id for update;
  if not found or r.status not in ('registered','qualified') then raise exception 'This referral has already been decided'; end if;
  if not _approve then
    update public.platform_referrals set status = 'rejected', reason = left(coalesce(_reason,''), 300), decided_at = now() where id = r.id;
    return;
  end if;
  if r.status <> 'qualified' then raise exception 'Only referrals with a qualifying payment can be rewarded'; end if;
  select * into rc from public.referral_codes where id = r.code_id;
  select * into s from public.growth_settings where id = 1;
  if rc.business_id is not null and r.reward_paise > 0 then
    insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, expires_at, source, source_ref, idempotency_key, note, created_by)
    values (rc.business_id, 'credit', 'referral', r.reward_paise, now() + make_interval(days => s.referral_credit_days), 'referral', r.id::text, 'referral:' || r.id, 'Referral reward (approved)', auth.uid())
    on conflict (idempotency_key) do nothing;
  end if;
  update public.platform_referrals set status = 'rewarded', reason = left(coalesce(_reason,''), 300), decided_at = now() where id = r.id;
end $$;
revoke execute on function public.decide_referral(uuid, boolean, text) from public, anon;

-- Admin: record a manual payout for approved commissions.
create or replace function public.record_affiliate_payout(_affiliate_id uuid, _commission_ids uuid[], _method text, _reference text)
returns uuid language plpgsql security definer set search_path = public as $$
declare total int; rid uuid;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  select coalesce(sum(amount_paise), 0) into total from public.affiliate_commissions where id = any(_commission_ids) and affiliate_id = _affiliate_id and status = 'approved';
  if total <= 0 then raise exception 'Choose approved commissions'; end if;
  insert into public.payout_records (affiliate_id, amount_paise, method, reference, created_by) values (_affiliate_id, total, left(coalesce(_method,'bank_transfer'), 40), left(coalesce(_reference,''), 120), auth.uid()) returning id into rid;
  update public.affiliate_commissions set status = 'paid', payout_id = rid, decided_by = auth.uid(), decided_at = now() where id = any(_commission_ids) and affiliate_id = _affiliate_id and status = 'approved';
  return rid;
end $$;
revoke execute on function public.record_affiliate_payout(uuid, uuid[], text, text) from public, anon;

-- Admin overview numbers (cash revenue comes only from real paid payments; discounts and credits are separate).
create or replace function public.growth_overview(_from timestamptz default null, _to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f timestamptz := coalesce(_from, '-infinity'); t timestamptz := coalesce(_to, 'infinity');
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'coupons_total', (select count(*) from public.coupons),
    'coupons_active', (select count(*) from public.coupons where status = 'active' and (expires_at is null or expires_at > now()) and (total_limit is null or used_count < total_limit)),
    'coupons_expired', (select count(*) from public.coupons where expires_at is not null and expires_at <= now()),
    'redemptions', (select count(*) from public.coupon_redemptions where status = 'applied' and created_at between f and t),
    'pending_payments_with_coupon', (select count(*) from public.subscription_payments where status = 'pending' and coupon_id is not null and created_at between f and t),
    'discount_paise', (select coalesce(sum(discount_paise + referral_discount_paise), 0) from public.subscription_payments where status = 'paid' and paid_at between f and t),
    'credits_issued_paise', (select coalesce(sum(amount_paise), 0) from public.promo_wallet_ledger where entry_type = 'credit' and credit_type <> 'ai' and created_at between f and t),
    'credits_used_paise', (select coalesce(-sum(amount_paise), 0) from public.promo_wallet_ledger where entry_type = 'debit' and created_at between f and t),
    'referrals_registered', (select count(*) from public.platform_referrals where created_at between f and t),
    'referrals_successful', (select count(*) from public.platform_referrals where status = 'rewarded' and created_at between f and t),
    'referral_rewards_paise', (select coalesce(sum(amount_paise), 0) from public.promo_wallet_ledger where credit_type = 'referral' and created_at between f and t),
    'affiliate_conversions', (select count(*) from public.affiliate_commissions where created_at between f and t),
    'commissions_pending_paise', (select coalesce(sum(amount_paise), 0) from public.affiliate_commissions where status = 'pending'),
    'commissions_approved_paise', (select coalesce(sum(amount_paise), 0) from public.affiliate_commissions where status = 'approved'),
    'gross_sales_paise', (select coalesce(sum(coalesce(gross_paise, amount_paise)), 0) from public.subscription_payments where status = 'paid' and paid_at between f and t),
    'collected_paise', (select coalesce(sum(amount_paise), 0) from public.subscription_payments where status = 'paid' and paid_at between f and t),
    'refunded_paise', (select coalesce(sum(refunded_paise), 0) from public.subscription_payments where status = 'paid' and paid_at between f and t),
    'referral_revenue_paise', (select coalesce(sum(p.amount_paise - p.refunded_paise), 0) from public.subscription_payments p join public.platform_referrals r on r.referred_business_id = p.business_id where p.status = 'paid' and p.paid_at between f and t),
    'promo_revenue_paise', (select coalesce(sum(amount_paise - refunded_paise), 0) from public.subscription_payments where status = 'paid' and coupon_id is not null and paid_at between f and t),
    'fraud_open', (select count(*) from public.fraud_events where not resolved),
    'top_campaigns', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select g.name, g.code, count(cr.id) as redemptions, coalesce(sum(cr.discount_paise), 0) as discount_paise,
          coalesce(sum(sp.amount_paise - sp.refunded_paise), 0) as revenue_paise
        from public.growth_campaigns g join public.coupons c on c.campaign_id = g.id
        join public.coupon_redemptions cr on cr.coupon_id = c.id and cr.status = 'applied' and cr.created_at between f and t
        left join public.subscription_payments sp on sp.id = cr.payment_id and sp.status = 'paid'
        group by g.id order by count(cr.id) desc limit 5) x),
    'referral_leaders', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select coalesce(b.name, g.name, a.name) as name, c.code, count(*) filter (where r.status = 'rewarded') as successful, count(*) as total
        from public.platform_referrals r join public.referral_codes c on c.id = r.code_id
        left join public.businesses b on b.id = c.business_id left join public.business_groups g on g.id = c.group_id left join public.affiliates a on a.id = c.affiliate_id
        group by c.id, b.name, g.name, a.name order by 3 desc, 4 desc limit 10) x));
end $$;
revoke execute on function public.growth_overview(timestamptz, timestamptz) from public, anon;