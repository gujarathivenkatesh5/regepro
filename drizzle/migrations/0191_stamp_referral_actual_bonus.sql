create or replace function public.loyalty_stamp(_code text, _count integer, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.loyalty_cards; p public.loyalty_programs; total int; gained int; ref public.loyalty_referrals; fb int := 0; rb int := 0; before_rewards int;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if _count is null or _count < 1 or _count > 10 then raise exception 'invalid_count'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(_code)) for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  if not public.has_business_permission(c.business_id, 'loyalty.manage', null) then raise exception 'card_not_found'; end if;
  select * into p from public.loyalty_programs where id = c.program_id;
  if not p.active then raise exception 'program_inactive'; end if;
  if c.last_stamp_at is not null and p.cooldown_minutes > 0 and c.last_stamp_at > now() - make_interval(mins => p.cooldown_minutes) then
    raise exception 'too_soon';
  end if;
  total := c.stamps + _count;
  gained := total / p.stamps_required;
  update public.loyalty_cards set stamps = total % p.stamps_required, total_stamps = total_stamps + _count,
    rewards_available = rewards_available + gained, last_stamp_at = now() where id = c.id
  returning * into c;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  values (c.id, c.business_id, 'stamp', _count, left(coalesce(_note, ''), 200), auth.uid());
  if gained > 0 then
    insert into public.loyalty_card_events (card_id, business_id, kind, amount, created_by) values (c.id, c.business_id, 'reward', gained, auth.uid());
  end if;

  select * into ref from public.loyalty_referrals where referred_card_id = c.id and status = 'pending' for update;
  if ref.id is not null then
    if ref.created_at < now() - interval '90 days' then
      update public.loyalty_referrals set status = 'expired' where id = ref.id;
    elsif not p.referral_enabled then
      update public.loyalty_referrals set status = 'rejected', reject_reason = 'referrals_off' where id = ref.id;
    else
      before_rewards := c.rewards_available;
      fb := public.loyalty_bonus_stamps(c.id, p.friend_bonus_stamps, 'Welcome bonus for joining through a friend');
      rb := public.loyalty_bonus_stamps(ref.referrer_card_id, p.referrer_bonus_stamps, 'Thanks for sharing with a friend');
      update public.loyalty_referrals set status = 'rewarded', rewarded_at = now(), referrer_bonus = rb, friend_bonus = fb where id = ref.id;
      select * into c from public.loyalty_cards where id = c.id;
      gained := gained + (c.rewards_available - before_rewards);
    end if;
  end if;
  return jsonb_build_object('stamps', c.stamps, 'rewards_available', c.rewards_available, 'gained', gained, 'name', c.name, 'referral_bonus', fb);
end $$;
revoke all on function public.loyalty_stamp(text, int, text) from public, anon;
grant execute on function public.loyalty_stamp(text, int, text) to authenticated, service_role;
