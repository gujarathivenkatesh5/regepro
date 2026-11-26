alter table public.subscription_payments
  add column if not exists change_kind text not null default 'new',
  add column if not exists credit_paise integer not null default 0,
  add column if not exists from_plan_id text,
  add column if not exists idempotency_key text;
alter table public.subscription_payments
  add constraint subscription_payments_change_kind_check check (change_kind in ('new', 'renewal', 'upgrade')),
  add constraint subscription_payments_credit_check check (credit_paise >= 0);
create unique index if not exists subscription_payments_pending_idem
  on public.subscription_payments (idempotency_key) where status = 'pending' and idempotency_key is not null;

create table if not exists public.subscription_plan_changes (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  from_plan text not null,
  to_plan text not null references public.plans(id),
  kind text not null default 'downgrade' check (kind in ('downgrade')),
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled', 'applied')),
  effective_at timestamptz,
  requested_by uuid,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  resolved_payment_id uuid
);
create unique index if not exists subscription_plan_changes_one_scheduled
  on public.subscription_plan_changes (business_id) where status = 'scheduled';
grant select on public.subscription_plan_changes to authenticated;
grant all on public.subscription_plan_changes to service_role;
alter table public.subscription_plan_changes enable row level security;
create policy "Managers and finance read plan changes" on public.subscription_plan_changes
  for select to authenticated using (public.has_platform_permission('payments.view') or public.can_manage_business(business_id));

create or replace function public.subscription_purchase_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare cur_plan text; cur_rank int; cur_custom boolean; tgt_rank int; b record; bp record; active boolean;
begin
  if new.status <> 'pending' then return new; end if;
  select subscription_status, paid_until into b from public.businesses where id = new.business_id;
  select plan_id, expires_at into bp from public.business_plans where business_id = new.business_id;
  cur_plan := coalesce(bp.plan_id, 'trial');
  active := b.subscription_status = 'active' and cur_plan <> 'trial'
    and (b.paid_until is null or b.paid_until > now()) and (bp.expires_at is null or bp.expires_at > now());
  if not active then
    if new.change_kind = 'upgrade' then raise exception 'There is no active plan to upgrade'; end if;
    return new;
  end if;
  select position, (is_custom or id = 'enterprise') into cur_rank, cur_custom from public.plans where id = cur_plan;
  select position into tgt_rank from public.plans where id = new.plan_id;
  if coalesce(cur_custom, false) then raise exception 'This account has a contract plan. Plan changes need Master Admin approval.'; end if;
  if new.plan_id = cur_plan then
    if b.paid_until is null or b.paid_until > now() + interval '7 days' then raise exception 'You are already subscribed to this plan'; end if;
    if new.change_kind <> 'renewal' then raise exception 'Same-plan payments are renewals'; end if;
    return new;
  end if;
  if coalesce(tgt_rank, 0) <= coalesce(cur_rank, 0) then raise exception 'Downgrade Not Available for Immediate Purchase'; end if;
  if new.change_kind <> 'upgrade' then raise exception 'Higher-plan payments must be upgrades'; end if;
  return new;
end $$;
revoke execute on function public.subscription_purchase_guard() from public, anon, authenticated;
drop trigger if exists subscription_purchase_guard on public.subscription_payments;
create trigger subscription_purchase_guard before insert on public.subscription_payments
  for each row execute function public.subscription_purchase_guard();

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
      if aff.status = 'approved' and (aff.recurring or prior = 0) then
        comm := case when aff.commission_type = 'percent' then floor(p.amount_paise * aff.commission_value / 100) else (aff.commission_value * 100)::int end;
        insert into public.affiliate_commissions (affiliate_id, referral_id, payment_id, amount_paise) values (aff.id, r.id, p.id, greatest(0, comm)) on conflict do nothing;
      end if;
    end if;
  end if;
  return true;
end $function$;