create or replace function public.decide_referral(_referral_id uuid, _approve boolean, _reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare r public.platform_referrals; rc public.referral_codes; s public.growth_settings;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  select * into r from public.platform_referrals where id = _referral_id for update;
  if not found or r.status not in ('registered','qualified') then raise exception 'This referral has already been decided'; end if;
  if not _approve then
    update public.platform_referrals set status = 'rejected', reason = left(coalesce(_reason,''), 300), decided_at = now() where id = r.id;
    -- A rejected referral never earns: cancel its unpaid commissions (paid ones stay settled).
    update public.affiliate_commissions set status = 'rejected', note = left('Referral rejected: ' || coalesce(_reason,''), 300), decided_by = auth.uid(), decided_at = now()
      where referral_id = r.id and status in ('pending','approved');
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