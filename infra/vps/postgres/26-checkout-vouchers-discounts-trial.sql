-- Additive migration: Connect Master Admin platform_vouchers & platform_discounts to Razorpay checkout
-- and support new-user offers alongside free trials. Safe and idempotent (ON_ERROR_STOP=1).

-- 1. Track voucher + auto-discount deductions directly on subscription_payments (amount_paise remains final post-discount PG amount).
ALTER TABLE public.subscription_payments
  ADD COLUMN IF NOT EXISTS voucher_id uuid REFERENCES public.platform_vouchers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS voucher_discount_paise integer NOT NULL DEFAULT 0 CHECK (voucher_discount_paise >= 0),
  ADD COLUMN IF NOT EXISTS auto_discount_paise integer NOT NULL DEFAULT 0 CHECK (auto_discount_paise >= 0),
  ADD COLUMN IF NOT EXISTS auto_discount_ids text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS applied_offer_code text;

CREATE INDEX IF NOT EXISTS subscription_payments_pending_voucher_idx
  ON public.subscription_payments (voucher_id, created_at)
  WHERE status = 'pending' AND voucher_id IS NOT NULL;

-- 2. Dedicated idempotent redemption log for platform_vouchers (separate from legacy public.voucher_redemptions -> public.vouchers).
CREATE TABLE IF NOT EXISTS public.platform_voucher_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id uuid NOT NULL REFERENCES public.platform_vouchers(id) ON DELETE CASCADE,
  business_id text REFERENCES public.businesses(id) ON DELETE SET NULL,
  payment_id uuid REFERENCES public.subscription_payments(id) ON DELETE SET NULL,
  redeemed_by uuid,
  discount_paise integer NOT NULL CHECK (discount_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_voucher_redemptions_payment_uniq
  ON public.platform_voucher_redemptions (voucher_id, payment_id)
  WHERE payment_id IS NOT NULL;

GRANT SELECT ON public.platform_voucher_redemptions TO authenticated;
GRANT ALL ON public.platform_voucher_redemptions TO service_role;
ALTER TABLE public.platform_voucher_redemptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage platform voucher redemptions" ON public.platform_voucher_redemptions;
CREATE POLICY "Admins manage platform voucher redemptions" ON public.platform_voucher_redemptions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Owners read own voucher redemptions" ON public.platform_voucher_redemptions;
CREATE POLICY "Owners read own voucher redemptions" ON public.platform_voucher_redemptions
  FOR SELECT TO authenticated
  USING (business_id IS NOT NULL AND public.can_manage_business(business_id));

-- 3. Allow explicit 'new_user' category on platform_discounts while preserving all existing categories.
ALTER TABLE public.platform_discounts
  DROP CONSTRAINT IF EXISTS platform_discounts_discount_category_check;

ALTER TABLE public.platform_discounts
  ADD CONSTRAINT platform_discounts_discount_category_check
  CHECK (discount_category IN ('seasonal','festival','early_bird','new_user','bulk','agency','enterprise','renewal','loyalty','upgrade','custom'));

-- 4. Upgrade apply_subscription_payment atomically: preserves all existing payment/referral/affiliate/wallet rules
--    from 0174_affiliate_commission_rules_and_holding.sql and debits platform_vouchers only on verified payment.
CREATE OR REPLACE FUNCTION public.apply_subscription_payment(_payment_id uuid, _rzp_payment_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p public.subscription_payments; start_at timestamptz; end_at timestamptz; current_until timestamptz;
  s public.growth_settings; r public.platform_referrals; rc public.referral_codes; aff public.affiliates; comm int; prior int;
  v public.platform_vouchers; v_deduct bigint; v_new_rem bigint; v_next_uses int;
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
      'gross_inr', coalesce(p.gross_paise, p.amount_paise) / 100.0, 'discount_inr', p.discount_paise / 100.0,
      'voucher_discount_inr', coalesce(p.voucher_discount_paise, 0) / 100.0,
      'auto_discount_inr', coalesce(p.auto_discount_paise, 0) / 100.0,
      'applied_offer_code', p.applied_offer_code,
      'wallet_inr', p.wallet_paise / 100.0, 'referral_discount_inr', p.referral_discount_paise / 100.0,
      'change', p.change_kind, 'from_plan', p.from_plan_id, 'credit_inr', p.credit_paise / 100.0));

  if p.coupon_id is not null then
    insert into public.coupon_redemptions (coupon_id, business_id, payment_id, benefit, discount_paise, redeemed_by)
    select p.coupon_id, p.business_id, p.id, c.benefit, greatest(0, p.discount_paise - coalesce(p.voucher_discount_paise, 0) - coalesce(p.auto_discount_paise, 0)), p.created_by from public.coupons c where c.id = p.coupon_id
    on conflict do nothing;
    update public.coupons set used_count = used_count + 1 where id = p.coupon_id;
    if exists (select 1 from public.coupons c where c.id = p.coupon_id and c.total_limit is not null and c.used_count > c.total_limit) then
      insert into public.fraud_events (kind, severity, business_id, details) values ('coupon_over_limit', 'medium', p.business_id, jsonb_build_object('payment', p.id, 'coupon', p.coupon_id));
    end if;
  end if;

  if p.voucher_id is not null and coalesce(p.voucher_discount_paise, 0) > 0 then
    select * into v from public.platform_vouchers where id = p.voucher_id for update;
    if found then
      insert into public.platform_voucher_redemptions (voucher_id, business_id, payment_id, redeemed_by, discount_paise)
      values (v.id, p.business_id, p.id, p.created_by, p.voucher_discount_paise)
      on conflict (voucher_id, payment_id) where payment_id is not null do nothing;
      if v.discount_type = 'fixed' then
        v_deduct := least(greatest(0, v.remaining_paise), p.voucher_discount_paise);
        v_new_rem := greatest(0, v.remaining_paise - v_deduct);
      else
        v_new_rem := v.remaining_paise;
      end if;
      v_next_uses := v.used_count + 1;
      update public.platform_vouchers
      set remaining_paise = v_new_rem,
          used_count = v_next_uses,
          status = case when (v.discount_type = 'fixed' and v_new_rem <= 0) or v_next_uses >= v.max_uses then 'exhausted' else v.status end,
          updated_at = now()
      where id = v.id;
      if v_next_uses > v.max_uses or (v.discount_type = 'fixed' and p.voucher_discount_paise > v.remaining_paise) then
        insert into public.fraud_events (kind, severity, business_id, details)
        values ('voucher_over_limit', 'medium', p.business_id, jsonb_build_object('payment', p.id, 'voucher', v.id, 'code', v.code));
      end if;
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
      if aff.status = 'approved' and r.status not in ('rejected', 'reversed') and (aff.recurring or prior = 0 or public.affiliate_plan_rule_recurring(aff.id, p.plan_id)) then
        comm := case when aff.commission_type = 'percent' then floor(p.amount_paise * aff.commission_value / 100) else (aff.commission_value * 100)::int end;
        insert into public.affiliate_commissions (affiliate_id, referral_id, payment_id, amount_paise) values (aff.id, r.id, p.id, greatest(0, comm)) on conflict do nothing;
      end if;
    end if;
  end if;
  return true;
end $function$;

revoke all on function public.apply_subscription_payment(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_subscription_payment(uuid, text) to service_role;
