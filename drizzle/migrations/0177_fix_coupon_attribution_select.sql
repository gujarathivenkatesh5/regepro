create or replace function public.attach_affiliate_coupon_referral()
returns trigger language plpgsql security definer set search_path = public as $$
declare aff public.affiliates; cid uuid; s public.growth_settings; r public.platform_referrals; link_aff uuid; code text; credited uuid; why text; expired boolean;
begin
  if new.coupon_id is null or new.status <> 'pending' then return new; end if;
  select a.* into aff from public.coupons c join public.affiliates a on a.id = c.affiliate_id where c.id = new.coupon_id;
  if not found or aff.status <> 'approved' then return new; end if;
  select c.code into code from public.coupons c where c.id = new.coupon_id;
  if exists (select 1 from public.subscription_payments where business_id = new.business_id and status = 'paid') then return new; end if;
  if exists (select 1 from public.affiliate_attribution_decisions where payment_id = new.id) then return new; end if;
  if exists (select 1 from public.business_owners o where o.business_id = new.business_id and lower(o.email) = lower(aff.email))
     or exists (select 1 from public.business_members m where m.business_id = new.business_id and m.user_id = aff.user_id) then
    insert into public.fraud_events (kind, severity, business_id, details) values ('self_referral', 'medium', new.business_id, jsonb_build_object('affiliate_coupon', new.coupon_id));
    return new;
  end if;
  select id into cid from public.referral_codes where affiliate_id = aff.id and active;
  if cid is null then return new; end if;
  select * into s from public.growth_settings where id = 1;
  select * into r from public.platform_referrals where referred_business_id = new.business_id for update;
  if not found then
    insert into public.platform_referrals (code_id, referred_business_id, referred_user_id) values (cid, new.business_id, auth.uid());
    credited := aff.id; why := 'Coupon only (no referral link)';
  else
    select affiliate_id into link_aff from public.referral_codes where id = r.code_id;
    expired := r.created_at < now() - make_interval(days => coalesce(s.attribution_window_days, 30));
    if link_aff = aff.id then credited := aff.id; why := 'Link and coupon belong to the same affiliate';
    elsif r.status <> 'registered' then credited := link_aff; why := 'Existing referral already decided; kept';
    elsif expired then
      update public.platform_referrals set code_id = cid where id = r.id; credited := aff.id; why := 'Referral link expired; coupon credited';
    elsif coalesce(s.attribution_strategy, 'link') in ('coupon', 'last') then
      update public.platform_referrals set code_id = cid where id = r.id; credited := aff.id;
      why := case s.attribution_strategy when 'coupon' then 'Coupon priority' else 'Last touch: coupon came after the link' end;
    else
      credited := link_aff; why := case s.attribution_strategy when 'first' then 'First touch: link came before the coupon' else 'Referral link priority' end;
    end if;
  end if;
  insert into public.affiliate_attribution_decisions (business_id, payment_id, link_affiliate_id, coupon_affiliate_id, coupon_code, strategy, credited_affiliate_id, reason)
  values (new.business_id, new.id, link_aff, aff.id, code, coalesce(s.attribution_strategy, 'link'), credited, why)
  on conflict do nothing;
  return new;
end $$;