create or replace function public.loyalty_program_public(_program_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'reward', p.reward,
    'stamps_required', p.stamps_required, 'color', p.color, 'business_name', b.name, 'logo_url', b.logo_url,
    'referral_enabled', p.referral_enabled and (l.v->>'referrals_enabled')::boolean,
    'friend_bonus_stamps', least(p.friend_bonus_stamps, (l.v->>'max_friend_bonus')::int))
  from public.loyalty_programs p join public.businesses b on b.id = p.business_id
  cross join lateral (select public.loyalty_limits_for(p.business_id) as v) l
  where p.id = _program_id and p.active and public.business_publicly_listed(p.business_id)
$$;

create or replace function public.loyalty_card_public(_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', c.code, 'first_name', split_part(btrim(c.name), ' ', 1),
    'stamps', c.stamps, 'rewards_available', c.rewards_available, 'rewards_redeemed', c.rewards_redeemed,
    'program_name', p.name, 'reward', p.reward, 'stamps_required', p.stamps_required, 'color', p.color,
    'active', p.active, 'business_name', b.name, 'logo_url', b.logo_url,
    'program_id', p.id, 'ref_code', c.ref_code, 'referral_enabled', p.referral_enabled and (l.v->>'referrals_enabled')::boolean,
    'referrer_bonus_stamps', least(p.referrer_bonus_stamps, (l.v->>'max_referrer_bonus')::int),
    'friend_bonus_stamps', least(p.friend_bonus_stamps, (l.v->>'max_friend_bonus')::int),
    'friends_joined', (select count(*) from public.loyalty_referrals r where r.referrer_card_id = c.id and r.status in ('pending','rewarded')),
    'friends_rewarded', (select count(*) from public.loyalty_referrals r where r.referrer_card_id = c.id and r.status = 'rewarded'),
    'in_wallet', c.wallet_user_id is not null)
  from public.loyalty_cards c
  join public.loyalty_programs p on p.id = c.program_id
  join public.businesses b on b.id = c.business_id
  cross join lateral (select public.loyalty_limits_for(c.business_id) as v) l
  where c.code = upper(btrim(_code)) and public.business_publicly_listed(c.business_id)
$$;

create or replace function public.wallet_my_cards() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'linked_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('code', c.code, 'ref_code', c.ref_code, 'name', c.name,
      'stamps', c.stamps, 'total_stamps', c.total_stamps, 'rewards_available', c.rewards_available, 'rewards_redeemed', c.rewards_redeemed,
      'program_id', p.id, 'program_name', p.name, 'reward', p.reward, 'stamps_required', p.stamps_required, 'color', p.color, 'active', p.active,
      'referral_enabled', p.referral_enabled and (l.v->>'referrals_enabled')::boolean,
      'referrer_bonus_stamps', least(p.referrer_bonus_stamps, (l.v->>'max_referrer_bonus')::int),
      'friend_bonus_stamps', least(p.friend_bonus_stamps, (l.v->>'max_friend_bonus')::int),
      'business_name', b.name, 'logo_url', b.logo_url, 'linked_at', c.wallet_linked_at, 'joined_at', c.created_at,
      'friends_rewarded', (select count(*) from public.loyalty_referrals r where r.referrer_card_id = c.id and r.status = 'rewarded'),
      'history', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'amount', e.amount, 'note', e.note, 'at', e.created_at) order by e.created_at desc), '[]'::jsonb)
                  from (select * from public.loyalty_card_events e2 where e2.card_id = c.id order by e2.created_at desc limit 20) e)) as x
    from public.loyalty_cards c
    join public.loyalty_programs p on p.id = c.program_id
    join public.businesses b on b.id = c.business_id
    cross join lateral (select public.loyalty_limits_for(c.business_id) as v) l
    where auth.uid() is not null and c.wallet_user_id = auth.uid()
  ) t
$$;