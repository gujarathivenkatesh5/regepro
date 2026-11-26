drop trigger if exists payment_refunds_growth on public.payment_refunds;

create or replace function public.reverse_growth_on_refund()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.subscription_payments := new; r public.platform_referrals; rc public.referral_codes;
begin
  if not (new.status = 'paid' and new.refunded_paise >= new.amount_paise and coalesce(old.refunded_paise, 0) < old.amount_paise) then return new; end if;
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
create trigger subscription_payments_growth_refund after update of refunded_paise on public.subscription_payments for each row execute function public.reverse_growth_on_refund();