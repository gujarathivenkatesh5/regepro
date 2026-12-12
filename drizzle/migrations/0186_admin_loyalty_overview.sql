create or replace function public.admin_loyalty_overview(_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare since timestamptz; result jsonb;
begin
  if not (public.has_platform_permission('businesses.view') or public.has_platform_permission('growth.manage')) then
    raise exception 'Not allowed';
  end if;
  since := case when _days is null or _days <= 0 then '-infinity'::timestamptz else now() - make_interval(days => least(_days, 3650)) end;

  with progs as (
    select business_id, count(*) as programs, count(*) filter (where active) as active_programs
    from public.loyalty_programs group by business_id
  ), cards as (
    select business_id, count(*) as cards, count(*) filter (where created_at >= since) as new_cards,
           max(greatest(created_at, coalesce(last_stamp_at, created_at))) as last_card_at
    from public.loyalty_cards group by business_id
  ), ev as (
    select business_id,
      coalesce(sum(amount) filter (where kind = 'stamp'), 0) as stamps,
      coalesce(sum(greatest(amount,1)) filter (where kind = 'reward'), 0) as rewards_earned,
      coalesce(sum(greatest(amount,1)) filter (where kind = 'redeem'), 0) as rewards_redeemed,
      max(created_at) as last_event_at
    from public.loyalty_card_events where created_at >= since group by business_id
  ), pts as (
    select business_id,
      coalesce(sum(points) filter (where points > 0), 0) as points_earned,
      coalesce(-sum(points) filter (where points < 0 and reason = 'redeem'), 0) as points_redeemed,
      count(distinct customer_id) as point_members,
      max(created_at) as last_points_at
    from public.loyalty_ledger where created_at >= since group by business_id
  ), sett as (
    select business_id, enabled from public.loyalty_settings
  ), biz as (
    select b.id, b.bid, b.name, b.city, b.account_status,
      coalesce(p.programs,0) programs, coalesce(p.active_programs,0) active_programs,
      coalesce(c.cards,0) cards, coalesce(c.new_cards,0) new_cards,
      coalesce(e.stamps,0) stamps, coalesce(e.rewards_earned,0) rewards_earned, coalesce(e.rewards_redeemed,0) rewards_redeemed,
      coalesce(t.points_earned,0) points_earned, coalesce(t.points_redeemed,0) points_redeemed, coalesce(t.point_members,0) point_members,
      coalesce(s.enabled,false) points_enabled,
      greatest(c.last_card_at, e.last_event_at, t.last_points_at) as last_activity
    from public.businesses b
    left join progs p on p.business_id = b.id
    left join cards c on c.business_id = b.id
    left join ev e on e.business_id = b.id
    left join pts t on t.business_id = b.id
    left join sett s on s.business_id = b.id
    where b.deleted_at is null and (p.business_id is not null or c.business_id is not null or t.business_id is not null or coalesce(s.enabled,false))
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'businesses', (select count(*) from biz),
      'programs', coalesce((select sum(programs) from biz),0),
      'active_programs', coalesce((select sum(active_programs) from biz),0),
      'cards', coalesce((select sum(cards) from biz),0),
      'new_cards', coalesce((select sum(new_cards) from biz),0),
      'stamps', coalesce((select sum(stamps) from biz),0),
      'rewards_earned', coalesce((select sum(rewards_earned) from biz),0),
      'rewards_redeemed', coalesce((select sum(rewards_redeemed) from biz),0),
      'points_earned', coalesce((select sum(points_earned) from biz),0),
      'points_redeemed', coalesce((select sum(points_redeemed) from biz),0),
      'points_enabled', (select count(*) from biz where points_enabled)
    ),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.last_activity desc nulls last, x.cards desc) from (select * from biz order by last_activity desc nulls last, cards desc limit 500) x), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_loyalty_overview(int) from public, anon;
grant execute on function public.admin_loyalty_overview(int) to authenticated, service_role;