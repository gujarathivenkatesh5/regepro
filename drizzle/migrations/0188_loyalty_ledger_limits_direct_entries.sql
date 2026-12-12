create or replace function public.loyalty_ledger_limits() returns trigger language plpgsql security definer set search_path = public as $$
declare l jsonb; mx int; direct boolean := pg_trigger_depth() <= 1;
begin
  if new.points < 0 and new.reason in ('redeem', 'expire') then return new; end if;
  l := public.loyalty_limits_for(new.business_id);
  mx := (l->>'max_points_per_txn')::int;
  if new.points > 0 and not (l->>'points_enabled')::boolean then
    if direct then raise exception 'loyalty_points_disabled'; end if;
    return null;
  end if;
  if abs(new.points) > mx then
    if direct then raise exception 'loyalty_points_limit'; end if;
    new.points := sign(new.points)::int * mx;
  end if;
  return new;
end $$;