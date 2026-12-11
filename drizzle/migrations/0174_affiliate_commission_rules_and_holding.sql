alter table public.growth_settings
  add column if not exists affiliate_hold_days integer not null default 30 check (affiliate_hold_days between 0 and 365);

create table public.affiliate_commission_rules (
  id uuid primary key default gen_random_uuid(),
  plan_id text references public.plans(id) on delete restrict,
  affiliate_id uuid references public.affiliates(id) on delete cascade,
  commission_type text not null default 'percent' check (commission_type in ('percent','fixed')),
  percent numeric not null default 0 check (percent between 0 and 100),
  fixed_paise integer not null default 0 check (fixed_paise >= 0),
  recurring boolean not null default false,
  recurring_payments integer check (recurring_payments is null or recurring_payments between 1 and 120),
  min_payment_paise integer not null default 0 check (min_payment_paise >= 0),
  hold_days integer check (hold_days is null or hold_days between 0 and 365),
  starts_on date,
  ends_on date,
  active boolean not null default true,
  note text not null default '' check (char_length(note) <= 300),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index affiliate_commission_rules_plan_idx on public.affiliate_commission_rules (plan_id);
create index affiliate_commission_rules_aff_idx on public.affiliate_commission_rules (affiliate_id);
alter table public.affiliate_commission_rules enable row level security;
create policy "commission rules admin" on public.affiliate_commission_rules for all to authenticated
  using ((select public.has_platform_permission('growth.manage'))) with check ((select public.has_platform_permission('growth.manage')));

alter table public.affiliate_commissions
  add column if not exists hold_until timestamptz,
  add column if not exists rule_id uuid references public.affiliate_commission_rules(id) on delete set null,
  add column if not exists rule_snapshot jsonb;
create index if not exists affiliate_commissions_hold_idx on public.affiliate_commissions (hold_until) where status = 'pending';
create index if not exists affiliate_commissions_rule_idx on public.affiliate_commissions (rule_id);

create or replace function public.affiliate_rule_for(_affiliate uuid, _plan text, _on date)
returns public.affiliate_commission_rules language sql stable security definer set search_path = public as $$
  select r.* from public.affiliate_commission_rules r
  where r.active and (r.affiliate_id is null or r.affiliate_id = _affiliate) and (r.plan_id is null or r.plan_id = _plan)
    and (r.starts_on is null or r.starts_on <= _on) and (r.ends_on is null or r.ends_on >= _on)
  order by (r.affiliate_id is not null) desc, (r.plan_id is not null) desc, r.created_at desc
  limit 1
$$;
revoke execute on function public.affiliate_rule_for(uuid, text, date) from public, anon, authenticated;

create or replace function public.affiliate_plan_rule_recurring(_affiliate uuid, _plan text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((public.affiliate_rule_for(_affiliate, _plan, current_date)).recurring, false)
$$;
revoke execute on function public.affiliate_plan_rule_recurring(uuid, text) from public, anon, authenticated;

create or replace function public.affiliate_commission_apply_rule()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.subscription_payments; r public.affiliate_commission_rules; prior int; hold int;
begin
  select * into p from public.subscription_payments where id = new.payment_id;
  if not found or p.status <> 'paid' then return null; end if;
  select coalesce(affiliate_hold_days, 30) into hold from public.growth_settings where id = 1;
  r := public.affiliate_rule_for(new.affiliate_id, p.plan_id, coalesce(p.paid_at, now())::date);
  if r.id is not null then
    if p.amount_paise < r.min_payment_paise then return null; end if;
    select count(*) into prior from public.affiliate_commissions where affiliate_id = new.affiliate_id
      and ((new.referral_id is not null and referral_id = new.referral_id) or payment_id in (select id from public.subscription_payments where business_id = p.business_id));
    if prior > 0 and not r.recurring then return null; end if;
    if r.recurring and r.recurring_payments is not null and prior >= r.recurring_payments then return null; end if;
    new.amount_paise := greatest(0, case when r.commission_type = 'percent' then floor(p.amount_paise * r.percent / 100)::int else r.fixed_paise end);
    new.rule_id := r.id;
    hold := coalesce(r.hold_days, hold);
  end if;
  new.rule_snapshot := jsonb_build_object('rule_id', r.id, 'plan', p.plan_id, 'payment_paise', p.amount_paise,
    'type', coalesce(r.commission_type, 'affiliate_default'), 'percent', r.percent, 'fixed_paise', r.fixed_paise, 'recurring', r.recurring, 'hold_days', hold);
  new.hold_until := coalesce(p.paid_at, now()) + make_interval(days => hold);
  return new;
end $$;
create trigger affiliate_commission_apply_rule before insert on public.affiliate_commissions
  for each row execute function public.affiliate_commission_apply_rule();

create or replace function public.approve_held_commissions()
returns integer language plpgsql security definer set search_path = public as $$
declare n int := 0; c record;
begin
  for c in
    select ac.id, ac.affiliate_id, ac.amount_paise from public.affiliate_commissions ac
    join public.subscription_payments p on p.id = ac.payment_id
    where ac.status = 'pending' and ac.hold_until is not null and ac.hold_until <= now()
      and p.status = 'paid' and coalesce(p.refunded_paise, 0) < p.amount_paise
    for update of ac skip locked
  loop
    update public.affiliate_commissions set status = 'approved', decided_at = now(), note = left(trim(note || ' Auto-approved after holding period.'), 300)
    where id = c.id and status = 'pending';
    insert into public.audit_logs (action, details) values ('affiliate_commission.auto_approved', jsonb_build_object('commission_id', c.id, 'affiliate_id', c.affiliate_id, 'amount_paise', c.amount_paise));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.approve_held_commissions() from public, anon, authenticated;

select cron.schedule('approve-held-affiliate-commissions', '23 2 * * *', 'select public.approve_held_commissions()');

CREATE OR REPLACE FUNCTION public.apply_subscription_payment(_payment_id uuid, _rzp_payment_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p public.subscription_payments; start_at timestamptz; end_at timestamptz; current_until timestamptz;
  s public.growth_settings; r public.platform_referrals; rc public.referral_codes; aff public.affiliates; comm int; prior int;
begin
  select * into p from public.subscription_payments where id = _payment_id for update;
  if not found or p.status <> 'pending' then return false; end if;
  select paid_until into current_until from public.businesses where id = p.business_id for update;
  -- An upgrade starts now (unused time of the old plan was credited in the price); renewals add to the end.
  if p.change_kind = 'upgrade' then start_at := now();
  else start_at := greatest(now(), coalesce(current_until, now())); end if;
  end_at := start_at + make_interval(months => p.months);
  update public.subscription_payments set status = 'paid', paid_at = now(), rzp_payment_id = left(coalesce(_rzp_payment_id, ''), 60),
    period_start = start_at, period_end = end_at, updated_at = now()
  where id = p.id and status = 'pending';
  if not found then return false; end if;
  update public.businesses set paid_until = end_at, subscription_status = 'active' where id = p.business_id;
  update public.subscription_plan_changes set status = case when to_plan = p.plan_id then 'applied' else 'cancelled' end,
    resolved_at = now(), resolved_payment_id = p.id
  where business_id = p.business_id and status = 'scheduled';
  insert into public.business_plans (business_id, plan_id) values (p.business_id, p.plan_id)
    on conflict (business_id) do update set plan_id = excluded.plan_id, updated_at = now();
  insert into public.billing_records (business_id, period, description, amount, tax, status, method, reference, paid_on)
    values (p.business_id, to_char(start_at, 'YYYY-MM'), p.plan_id || ' plan, ' || p.months || ' month(s)', p.amount_paise / 100.0, 0, 'paid', 'razorpay', left(coalesce(_rzp_payment_id, ''), 60), current_date);
  insert into public.audit_logs (actor_id, business_id, action, details)
    values (p.created_by, p.business_id, 'billing.payment_received', jsonb_build_object('plan', p.plan_id, 'months', p.months, 'amount_inr', p.amount_paise / 100.0, 'until', end_at,
      'gross_inr', coalesce(p.gross_paise, p.amount_paise) / 100.0, 'discount_inr', p.discount_paise / 100.0, 'wallet_inr', p.wallet_paise / 100.0, 'referral_discount_inr', p.referral_discount_paise / 100.0,
      'change', p.change_kind, 'from_plan', p.from_plan_id, 'credit_inr', p.credit_paise / 100.0));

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
      -- A referral the admin rejected (or that was reversed after a refund) never earns commission.
      if aff.status = 'approved' and r.status not in ('rejected', 'reversed') and (aff.recurring or prior = 0 or public.affiliate_plan_rule_recurring(aff.id, p.plan_id)) then
        comm := case when aff.commission_type = 'percent' then floor(p.amount_paise * aff.commission_value / 100) else (aff.commission_value * 100)::int end;
        insert into public.affiliate_commissions (affiliate_id, referral_id, payment_id, amount_paise) values (aff.id, r.id, p.id, greatest(0, comm)) on conflict do nothing;
      end if;
    end if;
  end if;
  return true;
end $function$;